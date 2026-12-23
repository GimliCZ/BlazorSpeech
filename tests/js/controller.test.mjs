// Controller tests for cleanspeech.js / cleanspeech.min.js with a mocked speechSynthesis.
// Run: node tests/js/controller.test.mjs   (Node 18+; no dependencies)
import assert from "node:assert/strict";
const dir = new URL("../../BlazorSpeechLibrary/wwwroot/BlazorSpeechLibrary", import.meta.url).href;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- mock native speechSynthesis ----------
let nativeVoices = [];
const listeners = {};
let current = null; let log = [];
let nativeFail = null;        // u => error code for an utterance that fails before it starts, or null
let nativeEndless = false;    // true: utterances never end by themselves (long text)
const synthCalls = [];        // pause/resume calls that reach speechSynthesis
globalThis.window = { speechSynthesis: {
  getVoices: () => nativeVoices,
  addEventListener: (e, f) => (listeners[e] ??= []).push(f),
  removeEventListener: (e, f) => { listeners[e] = (listeners[e] ?? []).filter(x => x !== f); },
  speak(u) {
    current = u; log.push("native:" + u.text + (u.voice ? "@" + u.voice.name : ""));
    const fail = nativeFail?.(u);
    if (fail) { setTimeout(() => { if (current === u) { current = null; u.onerror?.({ error: fail }); } }, 1); return; }
    setTimeout(() => { u.onstart?.(); if (!nativeEndless) setTimeout(() => { if (current === u) { current = null; u.onend?.(); } }, 20); }, 1);
  },
  cancel() { const u = current; current = null; u?.onerror?.({ error: "interrupted" }); },
  get speaking() { return current !== null; },
  paused: false,
  pause() { synthCalls.push("pause"); this.paused = true; }, resume() { synthCalls.push("resume"); this.paused = false; } } };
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

// 6b) one synthesizer leaving the page must not touch the others; the last one stops speech
{
    const first = A.attach(), second = B.attach();   // shared between .js and .min.js
    const seen = [];
    await A.onSpeakingStateChanged({ invokeMethodAsync: async (n, v) => seen.push(v) }, "x");
    await A.speak({ text: "still talking" });
    await sleep(8);
    assert.deepEqual(seen, [true]);
    A.detach(first);
    A.detach(first);                                  // twice: must not count for the second one
    assert.ok(A.getSpeaking(), "speech goes on");
    await sleep(60);
    assert.deepEqual(seen, [true, false], "the other's subscription still works");
    await A.speak({ text: "cut" });
    await sleep(8);
    B.detach(second);
    assert.equal(A.getSpeaking(), false, "the last one stops speech");

    // whoever leaves takes its own texts along, a paused one included
    const page = A.attach(), layout = A.attach();
    log = [];
    await A.speak({ text: "article", client: page });
    await A.speak({ text: "article 2", client: page, queue: true });
    await A.speak({ text: "layout", client: layout, queue: true });
    await sleep(8);
    A.pause();
    A.detach(page);
    await sleep(60);
    assert.deepEqual(log.map(l => l.split(":")[1]), ["article", "layout"]);
    assert.equal(A.isSpeaking(), false);
    await A.speak({ text: "ghost", client: page });
    assert.equal(A.isSpeaking(), false, "a client that left does not speak");
    A.detach(layout);
}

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

// 9) default without a marked voice: the browser's languages, in order, pick the bundled voice
for (const id of ["piper", "br", "hang"])
    A.unregisterProvider(id);
A.registerProvider(fakeProvider("eng", [{ name: "DE", lang: "de-DE", voiceUri: "de" }, { name: "EN", lang: "en-US", voiceUri: "en" },
    { name: "CS", lang: "cs-CZ", voiceUri: "cs" }], { logVoice: true }));
let flakyError = new Error("model 404");
let flakyDelay = 1;
let flakyStarts = false;                       // true: part of the text is heard before the error
const flaky = { id: "flaky", disposed: false, init: async () => {},
    getVoices: () => [{ name: "PTX", lang: "pt-PT", voiceUri: "ptx" }],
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
    assert.deepEqual(log, ["eng:d1@cs"], "first browser language (cs, by primary subtag) beats an exact en-US match");

    setNavigator({ language: "fr-FR", languages: ["fr-FR"] });
    log = [];
    await A.speak({ text: "d2" });
    await sleep(60);
    assert.deepEqual(log, ["native:d2"], "no bundled voice for the browser language → the browser's default voice");

    setNavigator({ language: "cs-CZ" });                                 // no languages list
    log = [];
    await A.speak({ text: "d3", lang: "de-AT" });
    await sleep(60);
    assert.deepEqual(log, ["eng:d3@de"], "explicit language beats the browser language");

    // 10) a failing bundled voice chosen by language or as default → the browser's own voice says it, once
    A.registerProvider(flaky);
    log = [];
    await A.speak({ text: "f1", lang: "pt-PT" });
    await sleep(80);
    assert.deepEqual(log, ["flaky:f1", "native:f1@PT"], "falls back to the browser voice");
    log = [];
    await A.speak({ text: "f2", voiceId: "flaky:ptx" });
    await sleep(80);
    assert.deepEqual(log, ["flaky:f2"], "no fallback for a voice asked for by id");
    // Web Audio blocked until a click: the browser's own voice may still be allowed (Firefox).
    flakyError = "not-allowed";
    log = [];
    await A.speak({ text: "f3", lang: "pt-PT" });
    await sleep(80);
    assert.deepEqual(log, ["flaky:f3", "native:f3@PT"], "Piper audio blocked → the browser voice gets a try");
    flakyError = new Error("model 404");

    flakyStarts = true;
    flakyDelay = 10;
    log = [];
    await A.speak({ text: "f4", lang: "pt-PT" });
    await sleep(80);
    assert.deepEqual(log, ["flaky:f4"], "no fallback after part of the text was heard: it would be repeated");
    flakyStarts = false;

    flakyDelay = 30;
    log = [];
    await A.speak({ text: "f5", lang: "pt-PT" });
    A.pause();
    await sleep(80);
    assert.deepEqual(log, ["flaky:f5"], "no fallback while paused");
    assert.equal(A.getSpeaking(), false);
    flakyDelay = 1;

    // 11) no browser voices at all (OBS on Linux): first bundled voice as default, no fallback attempt
    A.dispose();
    nativeVoices = [];
    setNavigator({ language: "fr-FR", languages: ["fr-FR"] });
    log = [];
    await A.speak({ text: "n1" });
    await sleep(60);
    assert.deepEqual(log, ["eng:n1@de"], "no browser voices → the first bundled voice");
    log = [];
    await A.speak({ text: "n2", lang: "pt-PT" });
    await sleep(80);
    assert.deepEqual(log, ["flaky:n2"], "no fallback without browser voices");
    assert.equal(A.getSpeaking(), false);

    // 12) order among the browser's voices: cloud before local, an exact tag before cloud
    const nv = (name, lang, cloud, isDefault = false) => ({ name, lang, voiceURI: name, default: isDefault, localService: !cloud });
    A.dispose();
    nativeVoices = [
        nv("Filip", "sk-SK", false, true), nv("Laura Online", "sk-SK", true),
        nv("Sabina", "es-MX", false), nv("Elvira Online", "es-ES", true),
        nv("Helia", "pt-PT", false), nv("Raquel Online", "pt-PT", true),
        nv("Noemi Online", "hu-HU", true)];
    listeners.voiceschanged.forEach(f => f());
    log = [];
    await A.speak({ text: "o1", lang: "sk-SK" });
    await sleep(60);
    assert.deepEqual(log, ["native:o1@Laura Online"], "cloud voice before the local (even default) one");
    log = [];
    await A.speak({ text: "o2", lang: "es-MX" });
    await sleep(60);
    assert.deepEqual(log, ["native:o2@Sabina"], "an exact local match beats a cloud voice of another region");
    assert.deepEqual((await A.getVoices()).filter(v => v.engine === "native").length, 7);

    // 13) default by the browser's languages also reaches the browser's voices, cloud first
    setNavigator({ language: "sk-SK", languages: ["sk-SK", "en-US"] });
    log = [];
    await A.speak({ text: "o3" });
    await sleep(60);
    assert.deepEqual(log, ["native:o3@Laura Online"], "the first browser language wins over the engine: its cloud voice, not English Piper");
    setNavigator({ language: "en-US", languages: ["en-US"] });
    log = [];
    await A.speak({ text: "o4" });
    await sleep(60);
    assert.deepEqual(log, ["eng:o4@en"], "a bundled voice for the browser language still comes first");

    // 14) runtime chain in the same language: bundled → cloud → local
    nativeFail = u => u.voice?.localService === false ? "network" : null;   // offline: cloud voices fail
    log = [];
    await A.speak({ text: "c1", lang: "pt-PT" });
    await sleep(120);
    assert.deepEqual(log, ["flaky:c1", "native:c1@Raquel Online", "native:c1@Helia"], "bundled → cloud → local");
    log = [];
    await A.speak({ text: "c2", lang: "sk-SK" });
    await sleep(120);
    assert.deepEqual(log, ["native:c2@Laura Online", "native:c2@Filip"], "cloud offline → local voice");
    log = [];
    await A.speak({ text: "c3", lang: "hu-HU" });
    await sleep(120);
    assert.deepEqual(log, ["native:c3@Noemi Online"], "no voice left in the language → no retry in another language");
    assert.equal(A.getSpeaking(), false);
    log = [];
    await A.speak({ text: "c4", voiceId: "native:Laura Online" });
    await sleep(120);
    assert.deepEqual(log, ["native:c4@Laura Online"], "no retry for a voice asked for by id");
    nativeFail = () => "synthesis-failed";                                    // every browser voice fails
    log = [];
    await A.speak({ text: "c5", lang: "pt-PT" });
    await sleep(120);
    assert.deepEqual(log, ["flaky:c5", "native:c5@Raquel Online", "native:c5@Helia"], "the chain ends after the local voice");
    assert.equal(A.getSpeaking(), false);
    nativeFail = null;

    // 15) keep-alive for Chrome's Google voices: pause/resume every 14 s while speaking, not while paused
    A.dispose();
    nativeVoices = [nv("Google US English", "en-US", true), nv("Microsoft David", "en-US", false, true)];
    listeners.voiceschanged.forEach(f => f());
    nativeEndless = true;
    // A hand-made interval clock (node:test's mock.timers needs Node 20.11+).
    const realSetInterval = globalThis.setInterval, realClearInterval = globalThis.clearInterval;
    const intervals = new Map(); let nextInterval = 1;
    globalThis.setInterval = (fn, ms) => { const id = nextInterval++; intervals.set(id, { fn, ms, left: ms }); return id; };
    globalThis.clearInterval = id => { intervals.delete(id); };
    const tick = ms => {
        for (let step = 0; step < ms; step += 1000)
            for (const [id, iv] of [...intervals]) {
                if (!intervals.has(id)) continue;
                iv.left -= 1000;
                if (iv.left <= 0) { iv.left += iv.ms; iv.fn(); }
            }
    };
    const mock = { timers: { tick } };
    try {
        synthCalls.length = 0;
        await A.speak({ text: "k1", voiceId: "native:Google US English" });
        await sleep(20);                                   // onstart (real setTimeout)
        mock.timers.tick(14000);
        assert.deepEqual(synthCalls, ["pause", "resume"], "keep-alive after 14 s");
        A.pause();
        synthCalls.length = 0;
        mock.timers.tick(28000);
        assert.deepEqual(synthCalls, [], "no keep-alive while the app paused");
        A.resume();
        synthCalls.length = 0;
        mock.timers.tick(14000);
        assert.deepEqual(synthCalls, ["pause", "resume"], "keep-alive again after resume");
        A.cancel();
        synthCalls.length = 0;
        mock.timers.tick(28000);
        assert.deepEqual(synthCalls, [], "keep-alive stops with the utterance");
        await A.speak({ text: "k2", voiceId: "native:Microsoft David" });
        await sleep(20);
        mock.timers.tick(28000);
        assert.deepEqual(synthCalls, [], "no keep-alive for other voices");
        A.cancel();
        // A Google utterance that ends by itself must not leave its keep-alive running for the next voice.
        nativeEndless = false;
        await A.speak({ text: "k3", voiceId: "native:Google US English" });
        await sleep(60);                                   // started and ended
        nativeEndless = true;
        await A.speak({ text: "k4", voiceId: "native:Microsoft David", queue: true });   // queued: no cancel in between
        await sleep(20);
        synthCalls.length = 0;
        mock.timers.tick(28000);
        assert.deepEqual(synthCalls, [], "keep-alive stops when the utterance ends");
        A.cancel();
    } finally {
        globalThis.setInterval = realSetInterval;
        globalThis.clearInterval = realClearInterval;
        nativeEndless = false;
    }

    // 16) no voice for the requested language: the browser-language voice chosen instead
    //     fails → the next voice in that same language still gets the text
    A.dispose();
    A.unregisterProvider("eng");
    A.unregisterProvider("flaky");
    nativeVoices = [nv("Google US English", "en-US", true), nv("Microsoft David", "en-US", false, true)];
    listeners.voiceschanged.forEach(f => f());
    setNavigator({ language: "en-US", languages: ["en-US"] });
    nativeFail = u => u.voice?.localService === false ? "network" : null;
    log = [];
    await A.speak({ text: "j1", lang: "ja-JP" });
    await sleep(120);
    assert.deepEqual(log, ["native:j1@Google US English", "native:j1@Microsoft David"], "cloud default offline → local voice of the same language");
    A.registerProvider(flaky);   // pt-PT only: a failure must not hop to English
    log = [];
    await A.speak({ text: "j2", lang: "pt-PT" });
    await sleep(120);
    assert.deepEqual(log, ["flaky:j2"], "no retry in another language");
    A.unregisterProvider("flaky");
    nativeFail = null;

    // 16b) a voice still downloading: the next voice in its language says the text meanwhile
    {
        let handlers = null, cancels = 0;
        const slow = { id: "slow", init: async () => {}, getVoices: () => [{ name: "Slow", lang: "en-US", voiceUri: "s", isDefault: false, isLocalService: true }],
            speak(item, v, h) { log.push("slow:" + item.text); handlers = h; }, cancel() { cancels++; }, pause() {}, resume() {} };
        A.registerProvider(slow);
        log = [];
        await A.speak({ text: "d1", lang: "en-US" });
        await A.speak({ text: "d2", voiceId: "slow:s", queue: true });
        assert.equal(handlers.ondelay(), true);
        assert.equal(cancels, 1, "the waiting engine is told to drop the item");
        assert.equal(handlers.ondelay(), false, "only once");
        await sleep(120);
        assert.deepEqual(log, ["slow:d1", "native:d1@Google US English", "slow:d2"], "spoken once, in order");
        assert.equal(handlers.ondelay(), false, "a voice asked for by id is waited for");
        A.cancel();

        // every stand-in fails: the downloading voice gets the text back and is waited for
        nativeFail = () => "network";
        log = [];
        await A.speak({ text: "d3", lang: "en-US" });
        handlers.ondelay();
        await sleep(120);
        assert.deepEqual(log, ["slow:d3", "native:d3@Google US English", "native:d3@Microsoft David", "slow:d3"]);
        assert.equal(handlers.ondelay(), false, "no second round");
        nativeFail = null;
        A.cancel();

        // no other voice in the language, or paused: wait
        nativeVoices = [nv("Google Deutsch", "de-DE", true)];
        listeners.voiceschanged.forEach(f => f());
        await A.speak({ text: "d4", lang: "en-US" });
        assert.equal(handlers.ondelay(), false, "never in another language");
        A.cancel();
        nativeVoices = [nv("Google US English", "en-US", true), nv("Microsoft David", "en-US", false, true)];
        listeners.voiceschanged.forEach(f => f());
        await A.speak({ text: "d5", lang: "en-US" });
        A.pause();
        assert.equal(handlers.ondelay(), false, "not while paused");
        A.cancel();
        A.unregisterProvider("slow");
    }

    // 17) Firefox keeps speechSynthesis paused after cancel(): stop and speak must resume it
    synthCalls.length = 0;
    await A.speak({ text: "p1", voiceId: "native:Microsoft David" });
    await sleep(5);
    A.pause();
    A.cancel();
    assert.deepEqual(synthCalls, ["pause", "resume"], "cancel while paused resumes the queue");
    assert.equal(window.speechSynthesis.paused, false);
    window.speechSynthesis.paused = true;            // paused by someone else (another script, a lost resume)
    synthCalls.length = 0;
    log = [];
    await A.speak({ text: "p2", voiceId: "native:Microsoft David", queue: true });   // queued: no cancel first
    await sleep(60);
    assert.deepEqual(synthCalls, ["resume"], "speak on a paused queue resumes it first");
    assert.deepEqual(log, ["native:p2@Microsoft David"]);
    window.speechSynthesis.paused = false;
} finally {
    if (realNavigator)
        Object.defineProperty(globalThis, "navigator", realNavigator);
    else
        delete globalThis.navigator;
}

console.log("ALL OK");
process.exit(0);
