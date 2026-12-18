// Controller tests for cleanspeech.js / cleanspeech.min.js with a mocked speechSynthesis.
// Run: node tests/js/controller.test.mjs   (Node 18+; no dependencies)
import assert from "node:assert/strict";
const dir = new URL("../../BlazorSpeechLibrary/wwwroot/BlazorSpeechLibrary", import.meta.url).href;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- mock native speechSynthesis ----------
let nativeVoices = [];
const listeners = {};
let current = null; let log = [];
let nativeError = null;                        // set: the next native utterances fail with this error
let cloudOffline = false;                      // true: cloud voices (localService false) fail with "network"
globalThis.window = { speechSynthesis: {
  getVoices: () => nativeVoices,
  addEventListener: (e, f) => (listeners[e] ??= []).push(f),
  removeEventListener: (e, f) => { listeners[e] = (listeners[e] ?? []).filter(x => x !== f); },
  speak(u) {
    current = u; log.push("native:" + u.text + (u.voice ? "@" + u.voice.name : ""));
    const error = nativeError ?? (cloudOffline && u.voice?.localService === false ? "network" : null);
    if (error) { setTimeout(() => { if (current === u) { current = null; u.onerror?.({ error }); } }, 1); return; }
    setTimeout(() => { u.onstart?.(); setTimeout(() => { if (current === u) { current = null; u.onend?.(); } }, 20); }, 1); },
  cancel() { const u = current; current = null; u?.onerror?.({ error: "interrupted" }); },
  pause() {}, resume() {} } };
globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };

function fakeProvider(id, voices, opts = {}) {
  let cur = null;
  return { id, disposed: false,
    init: opts.init ?? (async () => {}),
    getVoices: () => voices,
    speak(item, v, h) { log.push(`${id}:${item.text}` + (opts.logVoice && v ? "@" + v.voiceUri : "")); const me = {}; cur = me; setTimeout(() => { if (cur !== me) return; h.onstart(); setTimeout(() => { if (cur === me) { cur = null; h.onend(); } }, opts.dur ?? 20); }, 1); },
    cancel() { if (opts.throwCancel) throw new Error("boom"); cur = null; },
    pause() {}, resume() {}, dispose() { this.disposed = true; } };
}

const A = await import(dir + "/cleanspeech.js?a");
const B = await import(dir + "/cleanspeech.min.js?b");
const states = [];
const sub = await B.onSpeakingStateChanged({ invokeMethodAsync: (n, v) => states.push(v) }, "x");

// 1) zero native voices + slow (never-resolving) init must not block more than ~3 s
const piper = fakeProvider("piper", [{ name: "Jirka", lang: "cs_CZ", voiceUri: "cs_CZ-jirka", isDefault: true, isLocalService: true },
                                     { name: "Amy", lang: "en-US", voiceUri: "en_US-amy", isDefault: false, isLocalService: true }]);
A.registerProvider(piper);                    // registered via .js
A.registerProvider(fakeProvider("hang", [], { init: () => new Promise(() => {}) }));
let t = Date.now();
const voices = await B.getVoices();          // read via .min.js – shared state
assert.ok(Date.now() - t < 4500, "getVoices blocked too long");
assert.deepEqual(voices.map(v => v.id), ["piper:cs_CZ-jirka", "piper:en_US-amy"]);
// the init timeout is paid once, not on every call
t = Date.now();
await B.getVoices();
assert.ok(Date.now() - t < 200, "second getVoices waited for the init timeout again");

// 2) default voice with no native voices → other engine's default
log = [];
await B.speak({ text: "hello" });
await sleep(60);
assert.deepEqual(log, ["piper:hello"], "default should route to piper");

// 3) language: the browser's voices first (exact, then primary subtag), bundled ones fill the gaps; underscores normalized
nativeVoices = [{ name: "PT", lang: "pt-PT", voiceURI: "pt", default: true, localService: true }];
listeners.voiceschanged.forEach(f => f());
A.registerProvider(fakeProvider("br", [{ name: "BR", lang: "pt_BR", voiceUri: "pt-br", isDefault: false, isLocalService: true }]));
log = [];
await B.speak({ text: "oi", lang: "pt-BR" });    // the browser speaks Portuguese (pt-PT) → it wins over bundled pt-BR
await sleep(60);
assert.deepEqual(log, ["native:oi@PT"]);
log = [];
await B.speak({ text: "hola", lang: "pt-PT" });  // exact browser voice
await sleep(60);
assert.deepEqual(log, ["native:hola@PT"]);
log = [];
await B.speak({ text: "ahoj", lang: "cs-CZ" });  // no browser voice for Czech → bundled (cs_CZ normalized)
await sleep(60);
assert.deepEqual(log, ["piper:ahoj"]);
log = [];
await B.speak({ text: "x" });                    // no language → the browser's default voice, not the bundled default
await sleep(60);
assert.deepEqual(log, ["native:x"]);
log = [];
await B.speak({ text: "y", voiceId: "br:pt-br" });  // explicit bundled voice still works
await sleep(60);
assert.deepEqual(log, ["br:y"]);
assert.deepEqual((await B.getVoices()).map(v => v.engine), ["native", "piper", "piper", "br"], "the browser's voices listed first");

// 4) pause then speak(queue=false) must emit true again
states.length = 0;
await B.speak({ text: "long1", voiceId: "piper:cs_CZ-jirka" });
await sleep(5);
B.pause();
await B.speak({ text: "after-pause", voiceId: "piper:cs_CZ-jirka" });
await sleep(60);
assert.deepEqual(states, [true, false, true, false], "states: " + JSON.stringify(states));
assert.equal(B.getPaused(), false);

// 5) replacing a provider while speaking keeps the queue moving on the NEW provider
log = [];
await B.speak({ text: "q1", voiceId: "piper:cs_CZ-jirka" });
await B.speak({ text: "q2", voiceId: "piper:cs_CZ-jirka", queue: true });
await sleep(5);
const piper2 = fakeProvider("piper", piper.getVoices());
A.registerProvider(piper2);
await sleep(80);
assert.ok(piper.disposed, "old provider disposed");
assert.deepEqual(log, ["piper:q1", "piper:q2"]);
assert.equal(B.isSpeaking(), false);

// 6) dispose keeps registered providers; next controller still has them
B.dispose();
const v2 = await A.getVoices();
assert.ok(v2.some(v => v.id === "piper:cs_CZ-jirka"), "piper survives dispose");
assert.equal(piper2.disposed, false);

// 7) throwing cancel doesn't break dispose/cancel
A.registerProvider(fakeProvider("bad", [{ name: "Bad", lang: "xx", voiceUri: "bad" }], { throwCancel: true, dur: 200 }));
await A.speak({ text: "b", voiceId: "bad:bad" });
await sleep(5);
A.cancel();
A.dispose();
assert.equal((await A.getVoices()).length > 0, true);

// 8) unregister
A.unregisterProvider("bad");
assert.ok(!(await A.getVoices()).some(v => v.engine === "bad"));
assert.throws(() => A.registerProvider({ id: "native" }));

// 9) the browser's voices win; bundled engines fill in languages the browser has no voice for
for (const id of ["piper", "br", "hang"])
    A.unregisterProvider(id);
A.registerProvider(fakeProvider("eng", [{ name: "DE", lang: "de-DE", voiceUri: "de" }, { name: "EN", lang: "en-US", voiceUri: "en" },
    { name: "CS", lang: "cs-CZ", voiceUri: "cs" }], { logVoice: true }));
let flakyError = new Error("model 404");
let flakyDelay = 1;
let flakyStarts = false;                       // true: part of the text is heard before the error
const flaky = { id: "flaky", disposed: false, init: async () => {},
    getVoices: () => [{ name: "PTX", lang: "pt_PT", voiceUri: "ptx" }],
    speak(item, v, h) {
        log.push(`flaky:${item.text}`);
        if (flakyStarts)
            setTimeout(() => h.onstart(), 1);
        setTimeout(() => h.onerror(flakyError), flakyDelay);
    },
    cancel() {}, pause() {}, resume() {}, dispose() {} };
const realNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
const setNavigator = value => Object.defineProperty(globalThis, "navigator", { value, configurable: true });
try {
    setNavigator({ language: "cs", languages: ["cs", "en-US", "en"] });   // typical Czech browser
    log = [];
    await A.speak({ text: "d1" });
    await sleep(60);
    assert.deepEqual(log, ["native:d1"], "the browser has voices → its default voice, even with a bundled voice for the browser language");
    log = [];
    await A.speak({ text: "c1", lang: "cs-CZ" });
    await sleep(60);
    assert.deepEqual(log, ["eng:c1@cs"], "no browser voice for the language → the bundled one");
    log = [];
    await A.speak({ text: "c2", lang: "de-AT" });
    await sleep(60);
    assert.deepEqual(log, ["eng:c2@de"], "no browser voice for the language → bundled voice of another region");

    // 10) redundancy: an engine that fails before anything is heard hands the text on, same language, each engine once
    nativeError = "network";                     // e.g. a cloud voice while offline
    log = [];
    await A.speak({ text: "f1", voiceId: "native:pt" });
    await sleep(80);
    assert.deepEqual(log, ["native:f1@PT"], "no other engine speaks Portuguese → no retry in another language");
    log = [];
    await A.speak({ text: "f2" });
    await sleep(80);
    assert.deepEqual(log, ["native:f2", "eng:f2@cs"], "the browser's default voice fails → the bundled voice for the browser language");
    A.registerProvider(flaky);
    log = [];
    await A.speak({ text: "f3", voiceId: "native:pt" });
    await sleep(80);
    assert.deepEqual(log, ["native:f3@PT", "flaky:f3"], "a failing browser voice → the bundled voice for its language, also when asked for by id; then no engine left");
    nativeError = null;

    log = [];
    await A.speak({ text: "f4", voiceId: "flaky:ptx" });
    await sleep(80);
    assert.deepEqual(log, ["flaky:f4", "native:f4@PT"], "a failing bundled voice → the browser's voice for its language");
    flakyError = "not-allowed";                  // Web Audio blocked until a click
    log = [];
    await A.speak({ text: "f5", lang: "pt-PT", voiceId: "flaky:ptx" });
    await sleep(80);
    assert.deepEqual(log, ["flaky:f5", "native:f5@PT"], "audio blocked → the other engine gets a try");
    flakyError = new Error("model 404");

    flakyStarts = true;
    flakyDelay = 10;
    log = [];
    await A.speak({ text: "f6", voiceId: "flaky:ptx" });
    await sleep(80);
    assert.deepEqual(log, ["flaky:f6"], "no retry after part of the text was heard: it would be repeated");
    flakyStarts = false;

    flakyDelay = 30;
    log = [];
    await A.speak({ text: "f7", voiceId: "flaky:ptx" });
    A.pause();
    await sleep(80);
    assert.deepEqual(log, ["flaky:f7"], "no retry while paused");
    assert.equal(A.getSpeaking(), false);
    flakyDelay = 1;

    // 11) no browser voices at all (OBS on Linux): bundled voice for the browser languages, else the first one
    A.dispose();
    nativeVoices = [];
    setNavigator({ language: "cs", languages: ["cs", "en"] });
    log = [];
    await A.speak({ text: "n1" });
    await sleep(60);
    assert.deepEqual(log, ["eng:n1@cs"], "no browser voices → the bundled voice for the first browser language");
    setNavigator({ language: "fr-FR", languages: ["fr-FR"] });
    log = [];
    await A.speak({ text: "n2" });
    await sleep(60);
    assert.deepEqual(log, ["eng:n2@de"], "no bundled voice for the browser language either → the first bundled voice");
    log = [];
    await A.speak({ text: "n3", lang: "pt-PT" });
    await sleep(80);
    assert.deepEqual(log, ["flaky:n3"], "no browser voices → nothing to hand the text to");
    assert.equal(A.getSpeaking(), false);

    // 12) the browser's cloud voices before its local ones; a failing cloud voice hands over to a local one, then to bundled
    A.dispose();
    nativeVoices = [
        { name: "Jakub", lang: "cs-CZ", voiceURI: "jakub", default: false, localService: true },
        { name: "Vlasta", lang: "cs-CZ", voiceURI: "vlasta", default: false, localService: false },
        { name: "David", lang: "en-US", voiceURI: "david", default: true, localService: true }];
    log = [];
    await A.speak({ text: "k1", lang: "cs-CZ" });
    await sleep(60);
    assert.deepEqual(log, ["native:k1@Vlasta"], "cloud voice before the local one");
    log = [];
    await A.speak({ text: "k2", lang: "en-GB" });
    await sleep(60);
    assert.deepEqual(log, ["native:k2@David"], "a local voice of the language when there is no cloud one");
    cloudOffline = true;
    log = [];
    await A.speak({ text: "k3", lang: "cs-CZ" });
    await sleep(100);
    assert.deepEqual(log, ["native:k3@Vlasta", "native:k3@Jakub"], "cloud voice offline → the local voice");
    log = [];
    await A.speak({ text: "k4", voiceId: "native:vlasta" });
    await sleep(100);
    assert.deepEqual(log, ["native:k4@Vlasta", "native:k4@Jakub"], "also when the cloud voice was asked for by id");
    nativeError = "synthesis-failed";
    log = [];
    await A.speak({ text: "k5", lang: "cs-CZ" });
    await sleep(120);
    assert.deepEqual(log, ["native:k5@Vlasta", "native:k5@Jakub", "eng:k5@cs"], "the local voice fails too → the bundled one");
    nativeError = null;
    cloudOffline = false;
    assert.equal(A.getSpeaking(), false);
} finally {
    if (realNavigator)
        Object.defineProperty(globalThis, "navigator", realNavigator);
    else
        delete globalThis.navigator;
}

console.log("ALL OK");
process.exit(0);
