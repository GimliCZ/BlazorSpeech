// Tests for BlazorSpeechLibrary/wwwroot/BlazorSpeechLibrary/piper/piper-text.js
// Run: node tests/js/piper-text.test.mjs   (Node 18+; no dependencies)
import assert from "node:assert/strict";
const { splitText, splitSentences, MAX_CHUNK_CHARS } =
    await import(new URL("../../BlazorSpeechLibrary/wwwroot/BlazorSpeechLibrary/piper/piper-text.js", import.meta.url).href);

// numbers, dates, ordinals, abbreviations, initials stay in one sentence
for (const text of [
    "Thanks for the $5.00 donation!",
    "Daroval 50.5 Kč.",
    "Dne 17.12.2026 jsme začali.",
    "Dne 17. 12. 2026 jsme začali.",
    "Narodil se 17. prosince.",
    "Dr. Smith is here.",
    "Přišel např. Petr a tj. konec.",
    "J. R. R. Tolkien wrote it.",
    "Version 2.0.1 is out."
]) {
    assert.deepEqual(splitSentences(text), [text], text);
}

// real sentence ends
assert.deepEqual(splitSentences("Dobrý den. Tohle je test! A co dál? Konec…"),
    ["Dobrý den.", "Tohle je test!", "A co dál?", "Konec…"]);
assert.deepEqual(splitSentences("Bylo jich 5. Pak odešli."), ["Bylo jich 5.", "Pak odešli."]);
assert.deepEqual(splitSentences("He said \"Hi.\" Then left."), ["He said \"Hi.\"", "Then left."]);
assert.deepEqual(splitSentences("line one\nline two"), ["line one", "line two"]);
assert.deepEqual(splitSentences("   "), []);

// first chunk is one sentence, the rest is merged up to the limit
assert.deepEqual(splitText("A b. C d. E f."), ["A b.", "C d. E f."]);

// long sentence: split at words, next sentence joined with a space (not glued)
const words = Array.from({ length: 80 }, (_, i) => `slovo${i}`).join(" ");
const long = `${words} end.`;
const chunks = splitText(`${long} Next one.`);
assert.ok(chunks.every(c => c.length <= MAX_CHUNK_CHARS), "chunk too long");
assert.equal(chunks.join(" "), `${long} Next one.`);
assert.ok(!chunks.some(c => c.includes("end.Next")), "sentences glued together");

console.log("ALL OK");
