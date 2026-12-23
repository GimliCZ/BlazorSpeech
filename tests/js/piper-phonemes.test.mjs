// piper-phonemes.test.mjs – phoneme ids adapted to the voice (diphthongs, sentences).
// Run: node tests/js/piper-phonemes.test.mjs   (Node 18+; no dependencies)
import assert from "node:assert/strict";
const { clusterRules, mergeClusters, dropUnknown, idAdapter, hasSound, parsePhonemizerOutput } =
    await import(new URL("../../BlazorSpeechLibrary/wwwroot/BlazorSpeechLibrary/piper/piper-phonemes.js", import.meta.url).href);

const config = {
    vowel_clusters: [["a", "ɪ"], ["a", "ʊ"], ["x", "y"]],
    phoneme_id_map: { a: [14], "ɪ": [74], "ʊ": [100], "aɪ": [161], "aʊ": [162], x: [36], y: [37] }
};
const rules = clusterRules(config);
assert.deepEqual(rules, [{ from: [14, 0, 74], to: 161 }, { from: [14, 0, 100], to: 162 }], "a cluster without its own id is left alone");

// German "seid." as piper_phonemize returns it, and as Piper 1.5 feeds it to the voice
const seid = [1, 0, 38, 0, 120, 0, 14, 0, 74, 0, 32, 0, 10, 0, 2];
assert.deepEqual(mergeClusters(seid, rules), [1, 0, 38, 0, 120, 0, 161, 0, 32, 0, 10, 0, 2]);
assert.deepEqual(mergeClusters([1, 0, 14, 0, 32, 0, 74, 0, 2], rules), [1, 0, 14, 0, 32, 0, 74, 0, 2], "not next to each other");
assert.deepEqual(mergeClusters([14, 0], rules), [14, 0], "cut at the end");

// older voices list no clusters: nothing changes
assert.deepEqual(clusterRules({}), []);
assert.deepEqual(clusterRules({ vowel_clusters: [["a", "ɪ"]] }), []);
assert.equal(mergeClusters(seid, []), seid);

// a sound the voice doesn't know is skipped with its padding
assert.deepEqual(dropUnknown([1, 0, 14, 0, 131, 0, 32, 0, 2], new Set([0, 1, 2, 14, 32])), [1, 0, 14, 0, 32, 0, 2]);
assert.deepEqual(dropUnknown([1, 0, 131, 0, 2], null), [1, 0, 131, 0, 2]);
const adapt = idAdapter(config);
assert.deepEqual(adapt([1, 0, 14, 0, 74, 0, 141, 0, 36, 0, 2]), [1, 0, 161, 0, 36, 0, 2]);
assert.deepEqual(idAdapter({})([1, 0, 141, 0, 2]), [1, 0, 141, 0, 2], "no table: nothing dropped");

assert.equal(hasSound([1, 0, 14, 0, 2]), true);
assert.equal(hasSound([1, 0, 2]), false);
assert.equal(hasSound([]), false);

// a text with a sound missing from the phonemizer's table comes on stderr, in order
assert.deepEqual(parsePhonemizerOutput([
    '{"phoneme_ids":[1,0,2]}',
    'Missing phoneme: \\u0361 for: {"phoneme_ids":[1,0,25,0,2],"text":"x for: {y"}',
    "some warning",
    '{"phoneme_ids":[1,0,14,0,2]}'
]), [[1, 0, 2], [1, 0, 25, 0, 2], [1, 0, 14, 0, 2]]);

console.log("ALL OK");
