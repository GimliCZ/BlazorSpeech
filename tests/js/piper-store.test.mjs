// piper-store.test.mjs – download verification and cache of piper-store.js,
// onnx-audit.mjs and pin-voices.mjs (against a local fake of piper-voices).
// Run: node tests/js/piper-store.test.mjs   (Node 18+; no dependencies)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const store = await import(join(here, "../../BlazorSpeechLibrary/wwwroot/BlazorSpeechLibrary/piper/piper-store.js"));
const { auditOnnx } = await import(join(here, "../../voices/tools/onnx-audit.mjs"));
const { formatCatalog, speakersOf } = await import(join(here, "../../voices/tools/pin-voices.mjs"));
const tools = join(here, "../../voices/tools");

const sha = data => createHash("sha256").update(data).digest("hex");
const md5 = data => createHash("md5").update(data).digest("hex");
const enc = new TextEncoder();
const quiet = fn => async (...a) => {
    const warn = console.warn;
    console.warn = () => {};
    try {
        return await fn(...a);
    } finally {
        console.warn = warn;
    }
};

// ---------- SHA-256 ----------
for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 100000]) {
    const data = new Uint8Array(length).map((_, i) => (i * 31 + 7) & 0xff);
    assert.equal(Buffer.from(store.sha256Js(data)).toString("hex"), sha(data), `JS SHA-256, ${length} bytes`);
}
assert.equal(await store.sha256Hex(enc.encode("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

// ---------- fake fetch and Cache API ----------
function fakeFetch(files) {
    const calls = [];
    const fn = async (url, init) => {
        calls.push({ url, init });
        const body = files[url];
        if (body === undefined)
            return new Response(null, { status: 404 });
        if (body instanceof Error)
            throw body;
        return new Response(body, { headers: { "Content-Length": String(body.length) } });
    };
    fn.calls = calls;
    return fn;
}

class FakeCache {
    constructor() { this.map = new Map(); }
    async match(key) { const b = this.map.get(String(key)); return b && new Response(b); }
    async put(key, response) { this.map.set(String(key), new Uint8Array(await response.arrayBuffer())); }
    async delete(key) { return this.map.delete(typeof key === "string" ? key : key.url); }
    async keys() { return [...this.map.keys()].map(url => ({ url })); }
}
class FakeCaches {
    constructor() { this.caches = new Map(); }
    async open(name) { if (!this.caches.has(name)) this.caches.set(name, new FakeCache()); return this.caches.get(name); }
    async delete(name) { return this.caches.delete(name); }
}

const model = enc.encode("model bytes ".repeat(100));
const file = { url: "https://hf.example/m.onnx", sha256: sha(model), size: model.length };

{
    // download, verify, cache; second load comes from the cache
    const caches = new FakeCaches();
    const fetch = fakeFetch({ [file.url]: model });
    const bytes = await store.loadFile(file, { caches, fetch });
    assert.deepEqual(bytes, model);
    assert.equal(fetch.calls.length, 1);
    const init = fetch.calls[0].init;
    assert.equal(init.credentials, "same-origin", "no cookies to another origin");
    assert.equal(init.cache, "no-store", "HTTP cache bypassed when the Cache API keeps the file");
    assert.equal(init.referrerPolicy, "no-referrer", "the page's URL is not sent");
    assert.deepEqual(await store.loadFile(file, { caches, fetch }), model);
    assert.equal(fetch.calls.length, 1, "served from the cache");

    // a tampered cache entry is detected, deleted and downloaded again
    const cache = await caches.open(store.CACHE_NAME);
    const [key] = await cache.keys();
    assert.ok(key.url.endsWith(file.sha256), "cache key is the content hash");
    cache.map.set(key.url, enc.encode("evil"));
    assert.deepEqual(await quiet(store.loadFile)(file, { caches, fetch }), model);
    assert.equal(fetch.calls.length, 2, "downloaded again after the cache failed verification");
    assert.deepEqual(cache.map.get(key.url), model, "cache repaired");
    // same length, other content
    const forged = model.slice();
    forged[0] ^= 1;
    cache.map.set(key.url, forged);
    assert.deepEqual(await quiet(store.loadFile)(file, { caches, fetch }), model);
    assert.equal(fetch.calls.length, 3);

    // prune keeps listed hashes only; clear drops everything
    await cache.put("https://blazorspeech.invalid/piper/sha256/" + "c".repeat(64), new Response("old"));
    assert.equal(await store.pruneCache([file.sha256], caches), 1);
    assert.equal((await cache.keys()).length, 1);
    assert.equal(await store.clearCache(caches), true);
    assert.equal(caches.caches.size, 0);
}

{
    // wrong bytes from the network: refused and not cached
    const caches = new FakeCaches();
    const evil = model.slice();
    evil[5] ^= 0xff;
    await assert.rejects(store.loadFile(file, { caches, fetch: fakeFetch({ [file.url]: evil }) }), /SHA-256 mismatch/);
    assert.equal((await (await caches.open(store.CACHE_NAME)).keys()).length, 0, "nothing cached");
    // longer than expected: stopped by the size limit
    const longer = new Uint8Array(model.length + 1);
    await assert.rejects(store.loadFile(file, { caches, fetch: fakeFetch({ [file.url]: longer }) }), /more than the expected/);
    // shorter
    await assert.rejects(store.loadFile(file, { caches, fetch: fakeFetch({ [file.url]: model.slice(1) }) }), /expected \d+/);
    // HTTP and network errors
    await assert.rejects(store.loadFile(file, { caches, fetch: fakeFetch({}) }), /HTTP 404/);
    await assert.rejects(store.loadFile(file, { caches, fetch: fakeFetch({ [file.url]: new Error("offline") }) }), /download failed \(offline\)/);
    // malformed expectations
    await assert.rejects(store.loadFile({ ...file, sha256: "xyz" }, { caches, fetch: fakeFetch({}) }), /64 hex/);
    await assert.rejects(store.loadFile({ ...file, size: -1 }, { caches, fetch: fakeFetch({}) }), /whole number/);
}

{
    // no Cache API (insecure context, storage disabled): still verified, just not cached
    const fetch = fakeFetch({ [file.url]: model });
    assert.deepEqual(await store.loadFile(file, { caches: null, fetch }), model);
    await assert.rejects(store.loadFile(file, { caches: null, fetch: fakeFetch({ [file.url]: enc.encode("x") }) }));
    const broken = { open: async () => { throw new Error("SecurityError"); } };
    assert.deepEqual(await store.loadFile(file, { caches: broken, fetch }), model);
    assert.equal(fetch.calls[0].init.cache, "default", "without the Cache API the HTTP cache is used");
    // a file without hash (own same-origin voice) is never cached
    const caches = new FakeCaches();
    await store.loadFile({ url: file.url }, { caches, fetch });
    assert.equal(caches.caches.size, 0);
}

{
    // a stalled download fails instead of hanging; the stall timer restarts on every chunk
    const stalling = async (url, init) => new Response(new ReadableStream({
        start(c) { c.enqueue(new Uint8Array(10)); },
        cancel() {}
    }));
    const t0 = Date.now();
    await assert.rejects(store.loadFile(file, { caches: null, fetch: stalling, stallTimeoutMs: 200 }), /download stalled/);
    assert.ok(Date.now() - t0 < 2000);
    const hangingFetch = (url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
    await assert.rejects(store.loadFile(file, { caches: null, fetch: hangingFetch, stallTimeoutMs: 100 }), /download stalled/);
    const slow = async () => new Response(new ReadableStream({
        async start(c) {
            for (let i = 0; i < model.length; i += 300) {
                await new Promise(r => setTimeout(r, 60));
                c.enqueue(model.slice(i, i + 300));
            }
            c.close();
        }
    }));
    assert.deepEqual(await store.loadFile(file, { caches: null, fetch: slow, stallTimeoutMs: 150 }), model, "slow but steady is fine");
}

// ---------- cache size: only the most recently used voices ----------
{
    const caches = new FakeCaches();
    const voiceFiles = n => {
        const m = enc.encode(`model ${n} `.repeat(50)), c = enc.encode(`{"n":${n}}`);
        return {
            model: { url: `https://hf.example/${n}.onnx`, sha256: sha(m), size: m.length, bytes: m },
            config: { url: `https://hf.example/${n}.json`, sha256: sha(c), size: c.length, bytes: c }
        };
    };
    const [a, b, c] = [1, 2, 3].map(voiceFiles);
    const files = Object.fromEntries([a, b, c].flatMap(v => [[v.model.url, v.model.bytes], [v.config.url, v.config.bytes]]));
    const fetch = fakeFetch(files);
    const use = async (v, max, protect) => {
        await store.loadFile(v.model, { caches, fetch });
        await store.loadFile(v.config, { caches, fetch });
        return store.retainRecentVoices({ model: v.model.sha256, config: v.config.sha256 }, max, caches, protect);
    };
    const cached = async () => (await (await caches.open(store.CACHE_NAME)).keys())
        .map(r => r.url).filter(u => u.includes("/sha256/")).map(u => u.split("/").pop()).sort();
    const hashes = (...vs) => vs.flatMap(v => [v.model.sha256, v.config.sha256]).sort();

    assert.equal(store.DEFAULT_MAX_CACHED_VOICES, 1, "one voice by default");
    assert.equal(await use(a, 1), 0);
    assert.deepEqual(await cached(), hashes(a));
    assert.equal(await use(b, 1), 2, "switching voices deletes the other one");
    assert.deepEqual(await cached(), hashes(b));
    // limit 2: the two most recent stay
    await use(a, 2);
    await use(c, 2);
    assert.deepEqual(await cached(), hashes(a, c), "b dropped as least recently used");
    await use(a, 2);
    await use(b, 2);
    assert.deepEqual(await cached(), hashes(a, b), "a was used more recently than c");
    // files another load is writing right now are not deleted
    await store.loadFile(c.model, { caches, fetch });
    await use(a, 1, new Set([c.model.sha256]));
    assert.deepEqual(await cached(), [...hashes(a), c.model.sha256].sort());
    // a broken index is replaced, not fatal
    const cache = await caches.open(store.CACHE_NAME);
    await cache.put("https://blazorspeech.invalid/piper/index.json", new Response("not json"));
    await use(b, 1);
    assert.deepEqual(await cached(), hashes(b));
    // pruneCache leaves the index alone
    await store.pruneCache([], caches);
    assert.ok((await cache.keys()).some(r => r.url.endsWith("index.json")));
    assert.equal(await store.retainRecentVoices({ model: a.model.sha256, config: a.config.sha256 }, 1, null), 0, "no Cache API: nothing to do");
}

// ---------- voice config ----------
const config = obj => enc.encode(JSON.stringify(obj));
assert.equal(store.parseVoiceConfig(config({ audio: { sample_rate: 22050 }, espeak: { voice: "cs" }, num_speakers: 1 }), "c").espeak.voice, "cs");
for (const [obj, why] of [
    [{ phoneme_type: "openjtalk" }, /phoneme_type/],
    [{ audio: { sample_rate: 1e9 } }, /sample_rate/],
    [{ espeak: { voice: "cs\" --path /etc" } }, /espeak.voice/],
    [{ inference: { noise_scale: -1 } }, /noise_scale/],
    [{ num_speakers: 1.5 }, /num_speakers/],
    [[1, 2], /not a JSON object/]
])
    assert.throws(() => store.parseVoiceConfig(config(obj), "c"), why);
assert.throws(() => store.parseVoiceConfig(new Uint8Array([0xff, 0xfe]), "c"), /UTF-8 JSON/);

// ---------- ONNX audit ----------
// Minimal protobuf writer for test models.
const varint = n => {
    const out = [];
    let v = BigInt(n);
    do {
        let b = Number(v & 0x7fn);
        v >>= 7n;
        if (v) b |= 0x80;
        out.push(b);
    } while (v);
    return out;
};
const bytesField = (field, data) => [...varint((field << 3) | 2), ...varint(data.length), ...data];
const strField = (field, s) => bytesField(field, [...enc.encode(s)]);
const intField = (field, n) => [...varint(field << 3), ...varint(n)];
const node = (op, domain = "") => bytesField(1, [...strField(1, "x"), ...strField(2, "y"), ...strField(4, op), ...(domain ? strField(7, domain) : [])]);
const onnx = ({ nodes = [node("Identity")], initializers = [], opset = "", functions = false } = {}) => new Uint8Array([
    ...intField(1, 8),
    ...bytesField(8, [...(opset ? strField(1, opset) : []), ...intField(2, 13)]),
    ...bytesField(7, [...nodes.flat(), ...initializers.flatMap(t => bytesField(5, t))]),
    ...(functions ? bytesField(25, strField(1, "f")) : [])
]);

assert.ok(auditOnnx(onnx()).ok, JSON.stringify(auditOnnx(onnx()).problems));
assert.deepEqual([...auditOnnx(onnx({ nodes: [node("Conv"), node("Conv")] })).ops], [["Conv", 2]]);
assert.match(auditOnnx(onnx({ nodes: [node("Evil", "com.example")] })).problems.join(), /not in the standard ONNX domain/);
assert.match(auditOnnx(onnx({ opset: "com.microsoft" })).problems.join(), /imports operator set 'com.microsoft'/);
assert.match(auditOnnx(onnx({ initializers: [[...strField(8, "w"), ...bytesField(13, strField(1, "location"))]] })).problems.join(), /external data/);
assert.match(auditOnnx(onnx({ initializers: [intField(14, 1)] })).problems.join(), /data_location/);
assert.match(auditOnnx(onnx({ functions: true })).problems.join(), /functions/);
// a custom op hidden in an If subgraph
const ifNode = bytesField(1, [...strField(4, "If"), ...bytesField(5, [...strField(1, "then_branch"), ...bytesField(6, node("Evil", "x.y"))])]);
assert.match(auditOnnx(onnx({ nodes: [ifNode] })).problems.join(), /x\.y::Evil/);
assert.match(auditOnnx(enc.encode("<html>not a model</html>")).problems.join(), /no graph|well-formed/);
assert.match(auditOnnx(onnx().slice(0, 10)).problems.join(), /well-formed|no graph/);

// ---------- speakers and phoneme tables in a config ----------
for (const [bad, why] of [
    [{ num_speakers: 2, default_speaker_id: 2 }, /default_speaker_id/],
    [{ num_speakers: 2, speaker_id_map: { a: 0, b: 5 } }, /speaker_id_map/],
    [{ num_speakers: 2, speaker_id_map: [0, 1] }, /speaker_id_map/],
    [{ num_symbols: 0 }, /num_symbols/],
    [{ phoneme_id_map: { a: [256] } }, /phoneme_id_map/],
    [{ phoneme_id_map: { a: 14 } }, /phoneme_id_map/],
    [{ vowel_clusters: [["a"]] }, /vowel_clusters/],
    [{ vowel_clusters: "a" }, /vowel_clusters/]
])
    assert.throws(() => store.parseVoiceConfig(config(bad), "c"), why, JSON.stringify(bad));
store.parseVoiceConfig(config({ num_speakers: 2, default_speaker_id: 1, speaker_id_map: { a: 0, b: 1 },
    phoneme_id_map: { a: [14], "aɪ": [161] }, vowel_clusters: [["a", "ɪ"]] }), "c");
store.parseVoiceConfig(config({ num_speakers: 1, speaker_id_map: { x: 7 } }), "c");   // leftover map, unused

assert.deepEqual(speakersOf({ num_speakers: 1, speaker_id_map: {} }, "k"), {});
assert.deepEqual(speakersOf({ num_speakers: 2, speaker_id_map: { b: 1, a: 0 } }, "k"), { speakers: ["a", "b"], modelDefaultSpeaker: "a" });
assert.equal(speakersOf({ num_speakers: 2, default_speaker_id: 1, speaker_id_map: { a: 0, b: 1 } }, "k").modelDefaultSpeaker, "b");
assert.equal(speakersOf({ num_speakers: 2, default_speaker_id: 1, speaker_id_map: { a: 0, b: 1 } }, "k", "a").modelDefaultSpeaker, "b", "the catalog's choice stays separate");
assert.throws(() => speakersOf({ num_speakers: 2, speaker_id_map: { a: 0, b: 1 } }, "k", "c"), /not one of its speakers/);
assert.throws(() => speakersOf({ num_speakers: 2, speaker_id_map: { a: 0 } }, "k"), /does not name all 2/);

// ---------- pin-voices against a fake piper-voices ----------
const REV = "0123456789abcdef0123456789abcdef01234567";
const goodModel = onnx({ nodes: [node("Conv")] });
const goodConfig = config({ audio: { sample_rate: 22050 }, espeak: { voice: "cs" } });
const files = {
    "cs/cs_CZ/jirka/medium/cs_CZ-jirka-medium.onnx": goodModel,
    "cs/cs_CZ/jirka/medium/cs_CZ-jirka-medium.onnx.json": goodConfig,
    "pt/pt_PT/tugão/medium/pt_PT-tugão-medium.onnx": goodModel,
    "pt/pt_PT/tugão/medium/pt_PT-tugão-medium.onnx.json": goodConfig,
    "de/de_DE/evil/medium/de_DE-evil-medium.onnx": onnx({ nodes: [node("Evil", "com.example")] }),
    "de/de_DE/evil/medium/de_DE-evil-medium.onnx.json": goodConfig,
    "fr/fr_FR/bad/medium/fr_FR-bad-medium.onnx": goodModel,
    "fr/fr_FR/bad/medium/fr_FR-bad-medium.onnx.json": config({ phoneme_type: "text" })
};
let tamper = null;
const voicesJson = {};
for (const [path, data] of Object.entries(files)) {
    const key = path.split("/").pop().replace(/\.onnx(\.json)?$/, "");
    voicesJson[key] ??= { key, files: {} };
    voicesJson[key].files[path] = { size_bytes: data.length, md5_digest: md5(data) };
}
const server = createServer((req, res) => {
    const [, revision, ...rest] = req.url.split("/");
    const path = decodeURIComponent(rest.join("/"));
    if (revision !== REV) {
        res.statusCode = 404;
        return res.end();
    }
    if (path === "voices.json")
        return res.end(JSON.stringify(voicesJson));
    const data = files[path];
    if (!data) {
        res.statusCode = 404;
        return res.end();
    }
    res.end(Buffer.from(path === tamper ? data.map(b => b ^ 1) : data));
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const env = { PIPER_VOICES_BASE_URL: `http://127.0.0.1:${server.address().port}` };
const run = args => new Promise(resolve => {
    const child = spawn(process.execPath, [join(tools, "pin-voices.mjs"), "--trust-mirror", ...args], { env: { ...process.env, ...env } });
    let out = "";
    child.stdout.on("data", d => out += d);
    child.stderr.on("data", d => out += d);
    child.on("close", code => resolve({ code, out }));
});
const repo = voices => {
    const root = mkdtempSync(join(tmpdir(), "pin-voices-"));
    mkdirSync(join(root, "voices"));
    writeFileSync(join(root, "voices", "catalog.json"), formatCatalog({ revision: REV, voices }));
    return root;
};
const v = (key, status = "include") => ({ key, name: key, status, license: "CC0" });
try {
    let root = repo([v("cs_CZ-jirka-medium"), v("pt_PT-tugão-medium"), { key: "de_DE-evil-medium", status: "exclude", reason: "x" }]);
    let r = await run(["--root", root]);
    assert.equal(r.code, 0, r.out);
    const pinned = JSON.parse(readFileSync(join(root, "voices", "catalog.json"), "utf8")).voices;
    assert.equal(pinned[0].path, "cs/cs_CZ/jirka/medium/cs_CZ-jirka-medium");
    assert.deepEqual(pinned[0].model, { sha256: sha(goodModel), size: goodModel.length });
    assert.deepEqual(pinned[0].config, { sha256: sha(goodConfig), size: goodConfig.length });
    assert.equal(pinned[1].path, "pt/pt_PT/tugão/medium/pt_PT-tugão-medium", "keys with diacritics");
    assert.equal(pinned[0].pinned, REV, "records the revision");
    assert.equal(pinned[2].model, undefined, "excluded voices are not pinned");
    // a mirror without --trust-mirror is refused
    r = await new Promise(resolve => {
        const child = spawn(process.execPath, [join(tools, "pin-voices.mjs"), "--root", root], { env: { ...process.env, ...env } });
        let out = "";
        child.stderr.on("data", d => out += d);
        child.on("close", code => resolve({ code, out }));
    });
    assert.equal(r.code, 1);
    assert.match(r.out, /--trust-mirror/);
    rmSync(root, { recursive: true, force: true });

    // a hostile model, an unsupported config, a file that differs from voices.json: nothing is written
    for (const [voices, tamperPath, why] of [
        [[v("cs_CZ-jirka-medium"), v("de_DE-evil-medium")], null, /ONNX audit failed: operator com\.example::Evil/],
        [[v("fr_FR-bad-medium")], null, /phoneme_type 'text'/],
        [[v("cs_CZ-jirka-medium")], "cs/cs_CZ/jirka/medium/cs_CZ-jirka-medium.onnx", /MD5 does not match/],
        [[v("xx_XX-none-medium")], null, /not in voices.json/]
    ]) {
        tamper = tamperPath;
        root = repo(voices);
        const before = readFileSync(join(root, "voices", "catalog.json"), "utf8");
        r = await run(["--root", root]);
        assert.equal(r.code, 1, r.out);
        assert.match(r.out, why);
        assert.equal(readFileSync(join(root, "voices", "catalog.json"), "utf8"), before, "catalog untouched on failure");
        rmSync(root, { recursive: true, force: true });
    }
    tamper = null;
} finally {
    server.close();
}

console.log("ALL OK");
