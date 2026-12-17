// piper-text.js – splits text into chunks for Piper synthesis.
// Used by piper-worker.js; no browser APIs, so it is unit-tested in Node.

/** Longest text handed to one inference run; shorter chunks start playing sooner. */
export const MAX_CHUNK_CHARS = 250;

/** Abbreviations whose trailing dot does not end a sentence (lower case). */
const ABBREVIATIONS = new Set([
    "dr", "mr", "mrs", "ms", "prof", "doc", "ing", "mgr", "bc", "mudr", "judr", "phdr", "rndr",
    "st", "sv", "vs", "etc", "např", "tzv", "tj", "resp", "cca", "apod", "č", "str", "ul", "no"
]);

/**
 * Split text into chunks of at most MAX_CHUNK_CHARS made of whole sentences.
 * The first chunk is a single sentence so it starts playing while the rest is
 * synthesized. Pieces are joined with a space, never glued together.
 * @param {string} text
 * @returns {string[]}
 */
export function splitText(text) {
    const chunks = [];
    let current = "";

    const flush = () => {
        if (current)
            chunks.push(current);
        current = "";
    };

    for (const sentence of splitSentences(String(text ?? ""))) {
        for (const piece of limitLength(sentence)) {
            if (current && (chunks.length === 0 || current.length + 1 + piece.length > MAX_CHUNK_CHARS))
                flush();
            current = current ? `${current} ${piece}` : piece;
        }
    }
    flush();
    return chunks;
}

/**
 * Sentences end at ! ? … , at a dot followed by whitespace and an upper-case
 * letter, a quote or a digit (or the end of the text), and at line breaks.
 * Dots inside numbers ("$5.00", "17.12.2026"), after ordinals ("17. prosince"),
 * initials ("J. R. R.") and common abbreviations ("Dr.", "např.") do not.
 * @param {string} text
 * @returns {string[]}
 */
export function splitSentences(text) {
    const sentences = [];
    const boundary = /([.!?…]+)["'”’»)\]]*(?=\s|$)|\n+/gu;
    let start = 0;
    let match;
    while ((match = boundary.exec(text))) {
        const end = match.index + match[0].length;
        if (match[0][0] === "\n" || isSentenceEnd(text, match.index, match[1], end)) {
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

function isSentenceEnd(text, index, terminator, end) {
    if (/[!?…]/u.test(terminator))
        return true;

    const before = /[\p{L}\p{N}]+$/u.exec(text.slice(Math.max(0, index - 24), index))?.[0] ?? "";
    if (ABBREVIATIONS.has(before.toLowerCase()) || /^\p{Lu}$/u.test(before))
        return false;

    const next = /^\s*(\S)/u.exec(text.slice(end))?.[1];
    if (next === undefined)
        return true;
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
