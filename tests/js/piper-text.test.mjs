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

// German: capitalized months and nouns don't start a sentence after "17." or "z. B."
for (const text of ["Am 17. Dezember 2026 ist es kalt.", "Obst, z. B. Äpfel.", "Nr. Fünf, bzw. Sechs."])
    assert.deepEqual(splitSentences(text, "de"), [text], text);
assert.deepEqual(splitSentences("Es war 2026. Dann kam er.", "de"), ["Es war 2026.", "Dann kam er."]);

// every sentence on its own
assert.deepEqual(splitText("A b. C d! E f"), ["A b.", "C d!", "E f"].map(text => ({ text, endsSentence: true })));
assert.deepEqual(splitText("Mléko\nChléb…"), ["Mléko", "Chléb…"].map(text => ({ text, endsSentence: true })), "lines are sentences");
assert.deepEqual(splitText(null), []);

// long sentence: split at words, only the last piece ends it
const words = Array.from({ length: 80 }, (_, i) => `slovo${i}`).join(" ");
const long = `${words} end.`;
const chunks = splitText(`${long} Next one.`);
assert.ok(chunks.every(c => c.text.length <= MAX_CHUNK_CHARS), "chunk too long");
assert.equal(chunks.map(c => c.text).join(" "), `${long} Next one.`);
assert.deepEqual(chunks.map(c => c.endsSentence), [...Array(chunks.length - 2).fill(false), true, true]);

console.log("ALL OK");
