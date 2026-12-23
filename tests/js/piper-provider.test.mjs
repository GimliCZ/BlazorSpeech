// piper-provider.test.mjs – voice registration of the Piper engine (no worker, no audio).
// Run: node tests/js/piper-provider.test.mjs   (Node 18+; no dependencies)
import assert from "node:assert/strict";
const dir = new URL("../../BlazorSpeechLibrary/wwwroot/BlazorSpeechLibrary", import.meta.url).href;
globalThis.window = globalThis;
const { addPiperVoice } = await import(dir + "/piper/piper-provider.js");
const { getVoices } = await import(dir + "/cleanspeech.min.js");

// Voices may be added in any order: the list (and so the voice a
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

// Integrity data is validated; a voice from another origin needs it.
const { PiperProvider } = await import(dir + "/piper/piper-provider.js");
const { PIPER_VOICES, PIPER_VOICES_BASE_URL } = await import(dir + "/piper/piper-voices.js");
globalThis.location = new URL("https://app.example/page");
const p = new PiperProvider();
const hex = "ab".repeat(32);
assert.throws(() => p.addVoice({ ...voice("en_US-x-medium", "X", "en-US"), modelSha256: "nothex" }), /modelSha256 must be 64 hex/);
assert.throws(() => p.addVoice({ ...voice("en_US-x-medium", "X", "en-US"), configSize: 1.5 }), /configSize/);
assert.throws(() => p.addVoice(voice("en_US-x-medium", "X", "en-US")), /need modelSha256 and configSha256/, "cross-origin without hashes");
assert.throws(() => p.addVoice({ ...voice("en_US-x-medium", "X", "en-US"), modelUrl: "data:,x", modelSha256: hex, configSha256: hex }), /http\(s\)/);
p.addVoice({ ...voice("en_US-x-medium", "X", "en-US"), modelSha256: hex.toUpperCase(), configSha256: hex });
assert.equal(p._voices.get("en_US-x-medium").model.sha256, hex, "hash normalized to lower case");
assert.equal(p._options.maxCachedVoices, 1, "one cached voice by default");
p.configure({ maxCachedVoices: 3 });
assert.equal(p._options.maxCachedVoices, 3);
p.configure({ maxCachedVoices: 0 });
assert.throws(() => p.configure({ maxCachedVoices: -1 }), /maxCachedVoices/);
assert.throws(() => p.configure({ maxCachedVoices: 1.5 }), /maxCachedVoices/);
p.addVoice({ key: "own", name: "Own", lang: "en", modelUrl: "/v/own.onnx", configUrl: "/v/own.onnx.json" });
assert.equal(p._voices.get("own").model.url, "https://app.example/v/own.onnx", "same origin without hashes is fine");
p.addVoice({ key: "blob", name: "Blob", lang: "en", modelUrl: "blob:https://app.example/1", configUrl: "blob:https://app.example/2" });
assert.ok(p._voices.has("blob"), "same-origin blob: URLs (a file the user picked) work");
assert.throws(() => p.addVoice({ key: "b2", name: "B2", lang: "en", modelUrl: "blob:https://other.example/1", configUrl: "/x.json", modelSha256: hex, configSha256: hex }), /http\(s\) URL or on this origin/);

// The catalog: every voice registered, URLs on the pinned revision, hashes passed to the worker.
assert.ok(PIPER_VOICES_BASE_URL.startsWith("https://huggingface.co/rhasspy/piper-voices/resolve/") && /\/[0-9a-f]{40}\/$/.test(PIPER_VOICES_BASE_URL), "pinned to a commit");
assert.throws(() => PIPER_VOICES.push({}), TypeError, "catalog is frozen");
if (PIPER_VOICES.length === 0) {
    // Fails once voices/catalog.json is pinned but piper-voices.js was not regenerated (voice-catalog.test.mjs).
    console.log("note: voice catalog not pinned yet; catalog checks skipped");
} else {
    // An own voice added before the catalog (a page script that ran before Blazor started) is kept.
    const ownFirst = PIPER_VOICES[1];
    p.addVoice({ key: ownFirst.key, name: "Own first", lang: "en", modelUrl: "/own.onnx", configUrl: "/own.onnx.json" });
    p.addCatalogVoices();
    assert.equal(p._voices.get(ownFirst.key).name, "Own first");
    p.removeVoice(ownFirst.key);
    p.addCatalogVoices([ownFirst.key]);
    assert.ok(PIPER_VOICES.length > 0);
    for (const entry of PIPER_VOICES) {
        const d = p._voices.get(entry.key);
        if (entry === ownFirst && !d) continue;
        assert.ok(d, entry.key);
        assert.equal(d.model.url, new URL(entry.path + ".onnx", PIPER_VOICES_BASE_URL).href);
        assert.equal(d.config.sha256, entry.config.sha256);
        assert.equal(d.modelId, `sha256:${entry.model.sha256}|${entry.config.sha256}`);
    }
    assert.ok(PIPER_VOICES_BASE_URL.startsWith("https://huggingface.co/rhasspy/piper-voices/resolve/") && /\/[0-9a-f]{40}\/$/.test(PIPER_VOICES_BASE_URL), "pinned to a commit");
    const first = PIPER_VOICES[0];
    assert.deepEqual(p._workerVoice(p._voices.get(first.key)).model, { url: new URL(first.path + ".onnx", PIPER_VOICES_BASE_URL).href, ...first.model });
    // A mirror (or the app itself) can serve the same files; hashes stay the catalog's.
    p.configure({ voiceBaseUrl: "/mirror" });
    assert.equal(p._voices.get(first.key).model.url, new URL(`/mirror/${first.path}.onnx`, "https://app.example").href);
    assert.equal(p._voices.get(first.key).model.sha256, first.model.sha256);
    assert.throws(() => p.configure({ voiceBaseUrl: "file:///etc/" }), /http\(s\)/);
    // An own voice under a catalog key is not replaced by a later base change.
    p.addVoice({ key: first.key, name: "Mine", lang: "en", modelUrl: "/mine.onnx", configUrl: "/mine.onnx.json" });
    p.configure({ voiceBaseUrl: "/other/" });
    assert.equal(p._voices.get(first.key).name, "Mine");
    assert.throws(() => PIPER_VOICES.push({}), TypeError, "catalog is frozen");
    assert.throws(() => { "use strict"; PIPER_VOICES[0].model.sha256 = hex; }, TypeError);
}

// A model the worker evicted while it was still loading: the preload settles, but a later
// preload loads it again instead of reporting a model the worker no longer has.
{
    const q = new PiperProvider();
    const sent = [];
    q._worker = { postMessage: m => sent.push(m), terminate() {} };
    q.addVoice({ key: "own", name: "Own", lang: "en", modelUrl: "/v/own.onnx", configUrl: "/v/own.onnx.json" });
    const first = q.preload("own");
    const loadMsg = sent.find(m => m.type === "load");
    q._onWorkerMessage({ type: "unloaded", modelId: loadMsg.voice.modelId });
    q._onWorkerMessage({ type: "loaded", loadId: loadMsg.loadId });
    await first;
    const before = sent.filter(m => m.type === "load").length;
    q.preload("own");
    assert.equal(sent.filter(m => m.type === "load").length, before + 1, "loads again");
    // dispose rejects a load that is still pending
    const pending = q.preload("own");
    q.dispose();
    await assert.rejects(pending, /disposed/);
}

// Speakers and Piper's own settings: listed in getVoices(), checked, and sent to the worker.
{
    const sent = [];
    const node = { connect() {}, disconnect() {}, gain: {} };
    globalThis.AudioContext = class {
        state = "running"; currentTime = 0; destination = {};
        createGain() { return node; }
        resume() { return Promise.resolve(); }
        suspend() { return Promise.resolve(); }
        close() { return Promise.resolve(); }
    };
    globalThis.Worker = class { postMessage(m) { sent.push(m); } terminate() {} };
    const q = new PiperProvider();
    const own = { lang: "en", modelUrl: "/m.onnx", configUrl: "/m.onnx.json" };
    q.addVoice({ ...own, key: "two", name: "Two", speakers: ["anna", "petr"], defaultSpeaker: "petr" });
    q.addVoice({ ...own, key: "old", name: "Old", speakerId: 3 });
    assert.throws(() => q.addVoice({ ...own, key: "bad", name: "Bad", speakers: [1] }), /speakers must be/);
    const listed = Object.fromEntries(q.getVoices().map(v => [v.voiceUri, v]));
    assert.deepEqual(listed.two.speakers, ["anna", "petr"]);
    assert.equal(listed.two.defaultSpeaker, "petr");
    assert.equal(listed.old.speakers, undefined);
    const synth = (voiceUri, piper) => {
        q.speak({ text: "x", piper }, { voiceUri }, { onstart() {}, onend() {}, onerror(e) { throw e; } });
        const { speaker, defaultSpeaker, lengthScale, noiseScale, noiseW, normalizeAudio } = sent.filter(m => m.type === "synth").at(-1);
        return { speaker, defaultSpeaker, lengthScale, noiseScale, noiseW, normalizeAudio };
    };
    const defaults = { lengthScale: undefined, noiseScale: undefined, noiseW: undefined, normalizeAudio: false };
    assert.deepEqual(synth("two"), { speaker: undefined, defaultSpeaker: "petr", ...defaults });
    assert.deepEqual(synth("old"), { speaker: undefined, defaultSpeaker: 3, ...defaults }, "speakerId still works");
    // null is what C# sends for a setting left out
    assert.deepEqual(synth("two", { speaker: null, lengthScale: null, noiseScale: null, noiseW: null, normalizeAudio: false }), { speaker: undefined, defaultSpeaker: "petr", ...defaults });
    assert.deepEqual(synth("two", { speaker: "anna", lengthScale: 99, noiseScale: 0, noiseW: -1, normalizeAudio: true }),
        { speaker: "anna", defaultSpeaker: "petr", lengthScale: 10, noiseScale: 0, noiseW: 0, normalizeAudio: true }, "clamped");
    q.speak({ text: "x", piper: { sentenceSilence: 0.5 } }, { voiceUri: "two" }, { onstart() {}, onend() {}, onerror() {} });
    assert.equal(q._job.sentenceSilence, 0.5);
    q.dispose();
}

// Downloads: progress reaches listeners, and an utterance is offered to another voice after the grace time.
{
    const { onPiperDownload } = await import(dir + "/piper/piper-provider.js");
    const q = new PiperProvider();
    q.addVoice({ key: "own", name: "Own", lang: "en", modelUrl: "/m.onnx", configUrl: "/m.onnx.json" });
    const modelId = q._voices.get("own").modelId;
    const seen = [];
    const off = onPiperDownload(e => seen.push(e));
    let delays = 0;
    const handlers = { onstart() {}, onend() {}, onerror() {}, ondelay() { delays++; return false; } };
    const progress = received => q._onWorkerMessage({ type: "download", modelId, key: "own", received, total: 100 });
    const realNow = Date.now;
    let now = 1000;
    Date.now = () => now;
    try {
        q.speak({ text: "x" }, { voiceUri: "own" }, handlers);
        progress(10);
        assert.equal(delays, 0, "a fast download is waited for");
        now += 1600;
        q.pause();
        progress(20);
        assert.equal(delays, 0, "not while paused");
        q.resume();
        assert.equal(delays, 1);
        q.speak({ text: "y" }, { voiceUri: "own" }, handlers);
        assert.equal(delays, 2, "the next utterance does not wait again");
        q._onWorkerMessage({ type: "downloadEnd", modelId, key: "own" });
        q.speak({ text: "z" }, { voiceUri: "own" }, handlers);
        assert.equal(delays, 2, "ready");
        progress(1);
        now += 5000;
        progress(2);
        assert.equal(delays, 2, "downloading again after it was ready once: waited for");
        q._onWorkerMessage({ type: "downloadEnd", modelId, key: "own", error: "offline" });
        seen.splice(3);
        q._wasReady.clear();
        q.configure({ speakWhileDownloading: false });
        progress(1);
        now += 5000;
        progress(2);
        assert.equal(delays, 2, "switched off");
        q._onWorkerMessage({ type: "downloadEnd", modelId, key: "own", error: "offline" });
        assert.equal(seen.pop().state, "failed");
        seen.splice(3);
        globalThis.obsstudio = {};
        assert.equal(new PiperProvider()._options.speakWhileDownloading, false, "off in OBS");
        delete globalThis.obsstudio;
        assert.deepEqual(seen.map(e => [e.key, e.state, e.received]), [["own", "downloading", 10], ["own", "downloading", 20], ["own", "ready", 100]]);
        progress(5);
        q._onWorkerCrash({ message: "boom" });
        assert.equal(seen.at(-1).state, "failed", "a crash ends the download");
        off();
        progress(6);
        assert.equal(seen.length, 5, "unsubscribed");
    } finally {
        Date.now = realNow;
    }
    q.dispose();
}
p.dispose();

console.log("ALL OK");
process.exit(0);
