// Controller tests for cleanspeech.js / cleanspeech.min.js with a mocked speechSynthesis.
// Run: node tests/js/controller.test.mjs   (Node 18+; no dependencies)
import assert from "node:assert/strict";
const dir = new URL("../../BlazorSpeechLibrary/wwwroot/BlazorSpeechLibrary", import.meta.url).href;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- mock native speechSynthesis ----------
let nativeVoices = [];
const listeners = {};
let current = null; let log = [];
globalThis.window = { speechSynthesis: {
  getVoices: () => nativeVoices,
  addEventListener: (e, f) => (listeners[e] ??= []).push(f),
  removeEventListener: (e, f) => { listeners[e] = (listeners[e] ?? []).filter(x => x !== f); },
  speak(u) { current = u; log.push("native:" + u.text + (u.voice ? "@" + u.voice.name : "")); setTimeout(() => { u.onstart?.(); setTimeout(() => { if (current === u) { current = null; u.onend?.(); } }, 20); }, 1); },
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

// 3) language fallback: bundled engines before native (exact, then primary subtag); underscores normalized
nativeVoices = [{ name: "PT", lang: "pt-PT", voiceURI: "pt", default: true, localService: true }];
listeners.voiceschanged.forEach(f => f());
A.registerProvider(fakeProvider("br", [{ name: "BR", lang: "pt_BR", voiceUri: "pt-br", isDefault: false, isLocalService: true }]));
log = [];
await B.speak({ text: "oi", lang: "pt-BR" });
await sleep(60);
assert.deepEqual(log, ["br:oi"]);
log = [];
await B.speak({ text: "ola", lang: "pt-AO" });   // no exact anywhere → bundled primary match beats native
await sleep(60);
assert.deepEqual(log, ["br:ola"]);
log = [];
await B.speak({ text: "hola", lang: "pt-PT" });  // bundled has only pt-BR (primary) → still bundled
await sleep(60);
assert.deepEqual(log, ["br:hola"]);
log = [];
await B.speak({ text: "x" });                    // no language → bundled default (marked isDefault)
await sleep(60);
assert.deepEqual(log, ["piper:x"]);
log = [];
await B.speak({ text: "y", lang: "pt-PT", voiceId: "native:pt" });  // explicit native voice still works
await sleep(60);
assert.deepEqual(log, ["native:y@PT"]);
assert.deepEqual((await B.getVoices()).map(v => v.engine), ["piper", "piper", "br", "native"], "bundled voices listed first");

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

// 9) default without a marked voice: browser languages pick the bundled voice, else the first one
for (const id of ["piper", "br", "hang"])
    A.unregisterProvider(id);
A.registerProvider(fakeProvider("eng", [{ name: "DE", lang: "de-DE", voiceUri: "de" }, { name: "CS", lang: "cs-CZ", voiceUri: "cs" }],
    { logVoice: true }));
const realNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
const setNavigator = value => Object.defineProperty(globalThis, "navigator", { value, configurable: true });
try {
    setNavigator({ language: "cs", languages: ["cs", "en-US"] });
    log = [];
    await A.speak({ text: "d1" });
    await sleep(60);
    assert.deepEqual(log, ["eng:d1@cs"], "browser language cs picks the Czech bundled voice");

    setNavigator({ language: "fr-FR", languages: ["fr-FR"] });
    log = [];
    await A.speak({ text: "d2" });
    await sleep(60);
    assert.deepEqual(log, ["eng:d2@de"], "no language match → first bundled voice");

    setNavigator({ language: "cs-CZ" });   // no languages list
    log = [];
    await A.speak({ text: "d3", lang: "de-AT" });
    await sleep(60);
    assert.deepEqual(log, ["eng:d3@de"], "explicit language beats the browser language");
} finally {
    if (realNavigator)
        Object.defineProperty(globalThis, "navigator", realNavigator);
    else
        delete globalThis.navigator;
}
console.log("ALL OK");
process.exit(0);
