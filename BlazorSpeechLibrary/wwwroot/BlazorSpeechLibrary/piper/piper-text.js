// piper-text.js – splits text into chunks for Piper synthesis.
// Used by piper-worker.js; no browser APIs, so it is unit-tested in Node.

/** Longest text handed to one inference run; shorter chunks start playing sooner. */
export const MAX_CHUNK_CHARS = 250;

/** Abbreviations whose trailing dot does not end a sentence (lower case). */
const ABBREVIATIONS = new Set([
    "dr", "mr", "mrs", "ms", "prof", "doc", "ing", "mgr", "bc", "mudr", "judr", "phdr", "rndr",
    "st", "sv", "vs", "etc", "např", "tzv", "tj", "resp", "cca", "apod", "č", "str", "ul", "no"
]);

/** More of them in German; "bzw." etc. are followed by a capitalized noun there. */
const GERMAN_ABBREVIATIONS = new Set([
    "z", "d", "h", "u", "a", "o", "ä", "bzw", "ca", "nr", "hr", "fr", "evtl", "ggf", "inkl", "max", "min", "mio", "mrd"
]);

/**
 * Split text into sentences, each synthesized on its own as Piper does, so the
 * first one plays while the rest is synthesized. A sentence longer than
 * MAX_CHUNK_CHARS comes in pieces; only the last one ends the sentence.
 * @param {string} text
 * @param {string} [lang] - language of the voice, e.g. "de"
 * @returns {{text: string, endsSentence: boolean}[]}
 */
export function splitText(text, lang) {
    return splitSentences(String(text ?? ""), lang).flatMap(sentence =>
        limitLength(sentence).map((piece, i, all) => ({ text: piece, endsSentence: i === all.length - 1 })));
}

/**
 * Sentences end at ! ? … , at a dot followed by whitespace and an upper-case
 * letter, a quote or a digit (or the end of the text), and at line breaks.
 * Dots inside numbers ("$5.00", "17.12.2026"), after ordinals ("17. prosince"),
 * initials ("J. R. R.") and common abbreviations ("Dr.", "např.") do not.
 * German writes months and nouns with a capital, so there a one- or two-digit
 * number with a dot ("17. Dezember") does not end a sentence either.
 * @param {string} text
 * @param {string} [lang]
 * @returns {string[]}
 */
export function splitSentences(text, lang) {
    const german = /^de\b/i.test(lang ?? "");
    const sentences = [];
    const boundary = /([.!?…]+)["'”’»)\]]*(?=\s|$)|\n+/gu;
    let start = 0;
    let match;
    while ((match = boundary.exec(text))) {
        const end = match.index + match[0].length;
        if (match[0][0] === "\n" || isSentenceEnd(text, match.index, match[1], end, german)) {
            const sentence = text.slice(start, end).trim();
            if (sentence)
                sentences.push(sentence);
            start = end;
        }
    }
    const rest = text.slice(start).trim();
    if (rest)
        sentences.push(rest);
    return sentences;
}

function isSentenceEnd(text, index, terminator, end, german) {
    if (/[!?…]/u.test(terminator))
        return true;

    const before = /[\p{L}\p{N}]+$/u.exec(text.slice(Math.max(0, index - 24), index))?.[0] ?? "";
    if (ABBREVIATIONS.has(before.toLowerCase()) || /^\p{Lu}$/u.test(before))
        return false;

    const next = /^\s*(\S)/u.exec(text.slice(end))?.[1];
    if (next === undefined)
        return true;
    if (german && (/^\p{N}{1,2}$/u.test(before) || GERMAN_ABBREVIATIONS.has(before.toLowerCase())))
        return false;
    if (/\p{Lu}/u.test(next) || /["'„“«(\[]/u.test(next))
        return true;
    // "Bylo jich 5. 6 jich přišlo" is rare; "17. 12. 2026" is common: a number
    // followed by a number is a date, a word followed by a number is a new sentence.
    return /\p{N}/u.test(next) && !/^\p{N}+$/u.test(before);
}

/** Split a sentence longer than MAX_CHUNK_CHARS at word boundaries. */
function limitLength(sentence) {
    if (sentence.length <= MAX_CHUNK_CHARS)
        return [sentence];

    const pieces = [];
    let piece = "";
    for (const word of sentence.split(/\s+/)) {
        if (!word)
            continue;
        if (piece && piece.length + 1 + word.length > MAX_CHUNK_CHARS) {
            pieces.push(piece);
            piece = "";
        }
        piece = piece ? `${piece} ${word}` : word;
    }
    if (piece)
        pieces.push(piece);
    return pieces;
}
