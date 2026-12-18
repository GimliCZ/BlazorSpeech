// piper-provider.test.mjs – voice registration of the Piper engine (no worker, no audio).
// Run: node tests/js/piper-provider.test.mjs   (Node 18+; no dependencies)
import assert from "node:assert/strict";
const dir = new URL("../../BlazorSpeechLibrary/wwwroot/BlazorSpeechLibrary", import.meta.url).href;
globalThis.window = globalThis;
const { addPiperVoice } = await import(dir + "/piper/piper-provider.js");
const { getVoices } = await import(dir + "/cleanspeech.min.js");

// Voice packages register in no fixed order: the list (and so the voice a
// language picks) must not depend on it.
const voice = (key, name, lang) => ({ key, name, lang, modelUrl: `https://x/${key}.onnx`, configUrl: `https://x/${key}.onnx.json` });
addPiperVoice(voice("en_US-norman-medium", "Norman", "en-US"));
addPiperVoice(voice("cs_CZ-kasandra-medium", "Kasandra", "cs-CZ"));
addPiperVoice(voice("en_US-ljspeech-medium", "LJSpeech", "en-US"));
addPiperVoice(voice("cs_CZ-jirka-medium", "Jirka", "cs-CZ"));
addPiperVoice(voice("pt_PT-tugão-medium", "Tugão", "pt-PT"));   // a real piper-voices key with a diacritic
const ids = (await getVoices()).filter(v => v.engine === "piper").map(v => v.id);
assert.deepEqual(ids, ["piper:cs_CZ-jirka-medium", "piper:cs_CZ-kasandra-medium", "piper:en_US-ljspeech-medium",
    "piper:en_US-norman-medium", "piper:pt_PT-tugão-medium"]);
assert.throws(() => addPiperVoice(voice("../evil", "Evil", "en-US")), /key/);

console.log("ALL OK");
process.exit(0);
