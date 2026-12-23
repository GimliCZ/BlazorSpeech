// piper-phonemes.js – adapts the phoneme ids of the bundled piper_phonemize to
// the voice that will speak them. Used by piper-worker.js; no browser APIs, so
// it is unit-tested in Node.
//
// piper_phonemize knows only Piper's original phoneme table (one id per
// codepoint). Voices trained with Piper 1.5 also have one id for a whole
// diphthong ("aɪ", "eɪ", ...), listed in the config's vowel_clusters. Fed the
// two vowels separately, they pronounce every diphthong wrong (a foreign accent).

const PAD = 0;
const BOS = 1;
const EOS = 2;

/**
 * The voice's diphthongs as id sequences: [{ from: [14, 0, 74], to: 161 }], longest first.
 * @param {{vowel_clusters?: string[][], phoneme_id_map?: Record<string, number[]>}} config
 */
export function clusterRules(config) {
    const map = config?.phoneme_id_map;
    const single = phoneme => {
        const ids = map && Object.hasOwn(map, phoneme) ? map[phoneme] : undefined;
        return ids?.length === 1 ? ids[0] : undefined;
    };
    const rules = [];
    for (const cluster of config?.vowel_clusters ?? []) {
        const parts = cluster.map(single);
        const to = single(cluster.join(""));
        if (to !== undefined && parts.length > 1 && parts.every(id => id !== undefined))
            rules.push({ from: parts.flatMap((id, i) => (i ? [PAD, id] : [id])), to });
    }
    return rules.sort((a, b) => b.from.length - a.from.length);
}

/** Replace the separate vowels of each known diphthong by its own id. */
export function mergeClusters(ids, rules) {
    if (rules.length === 0)
        return ids;
    const out = [];
    for (let i = 0; i < ids.length;) {
        const rule = rules.find(r => r.from.every((id, n) => ids[i + n] === id));
        out.push(rule ? rule.to : ids[i]);
        i += rule ? rule.from.length : 1;
    }
    return out;
}

/**
 * Drop sounds the voice doesn't know (with their padding), as Piper does. The
 * phonemizer's table can be larger than the voice's; an unknown id would make
 * the model fail.
 * @param {Set<number> | null} known - ids of the voice's phoneme_id_map; null = keep all
 */
export function dropUnknown(ids, known) {
    if (!known || ids.every(id => known.has(id)))
        return ids;
    const out = [];
    for (let i = 0; i < ids.length; i++) {
        if (known.has(ids[i]))
            out.push(ids[i]);
        else if (ids[i + 1] === PAD)
            i++;
    }
    return out;
}

/** Function that turns the phonemizer's ids into the ids this voice was trained on. */
export function idAdapter(config) {
    const rules = clusterRules(config);
    const map = config?.phoneme_id_map;
    const known = map && Object.keys(map).length ? new Set([PAD, BOS, EOS, ...Object.values(map).flat()]) : null;
    return ids => dropUnknown(mergeClusters(ids, rules), known);
}

/** Whether there is anything to say, not only start, end and padding. */
export function hasSound(ids) {
    return ids.some(id => id !== PAD && id !== BOS && id !== EOS);
}

/**
 * Phoneme ids from the phonemizer's output lines, one list per text. A text
 * with a sound missing from its table is reported on stderr as
 * "Missing phoneme: \\u0361 for: {json}"; its ids are complete except for that sound.
 * @param {string[]} lines - stdout and stderr lines in order
 */
export function parsePhonemizerOutput(lines) {
    const results = [];
    for (const line of lines) {
        try {
            const parsed = JSON.parse(line.replace(/^Missing phoneme.*? for: (?=\{)/, ""));
            if (Array.isArray(parsed?.phoneme_ids))
                results.push(parsed.phoneme_ids);
        } catch {
            // not a result line
        }
    }
    return results;
}
