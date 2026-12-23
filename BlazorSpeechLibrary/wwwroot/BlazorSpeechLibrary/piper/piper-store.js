// piper-store.js – downloads voice files, verifies them and keeps them in the
// browser's Cache API. Used by piper-worker.js.
//
// Security model: a voice file is trusted only by its SHA-256, never by where
// it came from. The expected hash and size ship with the library (generated
// from voices/catalog.json), so a changed file on the server, a proxy, a
// redirect or a tampered cache entry can only make loading fail, never load
// different bytes.
//  - Network: no cookies to other origins, no referrer, a stall timeout; the
//    body is read with a hard size limit (the expected size) and hashed before
//    anything uses it.
//  - Cache: only files whose hash was verified are stored, under a key derived
//    from the hash. Every read hashes the bytes again; a mismatch deletes the
//    entry and downloads the file again.
//  - Size: only the most recently used voices stay cached (default 1, see
//    retainRecentVoices); files of other voices are deleted.
//  - Files without a known hash (custom voices from the app's own origin) are
//    neither cached here nor verified; addVoice() allows them only same-origin.

export const CACHE_NAME = "blazorspeech-piper-v1";
const CACHE_KEY_PREFIX = "https://blazorspeech.invalid/piper/sha256/";
const HEX64 = /^[0-9a-f]{64}$/;

/** Upper bounds for files without an expected size. */
export const MAX_UNKNOWN_SIZE = { model: 512 * 1024 * 1024, config: 1024 * 1024 };

/** A download that receives no bytes for this long is aborted (stalled connection, captive portal). */
export const STALL_TIMEOUT_MS = 30000;

export class IntegrityError extends Error {}

/**
 * Bytes of a voice file, verified against file.sha256 when it is given.
 * @param {{url: string, sha256?: string, size?: number}} file
 * @param {object} [options]
 * @param {"model"|"config"} [options.kind="model"]
 * @param {CacheStorage|null} [options.caches] - defaults to globalThis.caches (absent outside secure contexts); null = don't cache
 * @param {RequestCache} [options.cacheMode] - fetch cache mode; default "no-store" when the Cache API keeps the file, else "default"
 * @param {typeof fetch} [options.fetch]
 * @param {(bytes: number, total: number|undefined) => void} [options.onProgress] - only for downloads; first with 0 when the request starts
 * @returns {Promise<Uint8Array>}
 */
export async function loadFile(file, options = {}) {
    const kind = options.kind ?? "model";
    const fetchFn = options.fetch ?? globalThis.fetch.bind(globalThis);
    const sha256 = file.sha256?.toLowerCase();
    if (sha256 !== undefined && !HEX64.test(sha256))
        throw new IntegrityError(`${file.url}: expected SHA-256 is not 64 hex digits`);
    const size = file.size;
    if (size !== undefined && (!Number.isSafeInteger(size) || size < 0))
        throw new IntegrityError(`${file.url}: expected size is not a whole number`);

    const cache = sha256 ? await openCache(options.caches) : null;
    if (cache) {
        const cached = await readCached(cache, sha256, size);
        if (cached)
            return cached;
    }

    // Bypass the HTTP cache only when the verified bytes go into the Cache API,
    // so files that can't be cached here still benefit from the HTTP cache.
    const bytes = await download(fetchFn, file.url, size ?? MAX_UNKNOWN_SIZE[kind], size !== undefined,
        options.onProgress, options.cacheMode ?? (cache ? "no-store" : "default"), options.stallTimeoutMs ?? STALL_TIMEOUT_MS);
    if (sha256) {
        const actual = await sha256Hex(bytes);
        if (actual !== sha256)
            throw new IntegrityError(`${file.url}: SHA-256 mismatch (expected ${sha256}, got ${actual}); the file was not used`);
    }
    if (cache)
        await writeCached(cache, sha256, bytes);
    return bytes;
}

/** Default number of voices kept in the cache (a medium voice is about 60 MB). */
export const DEFAULT_MAX_CACHED_VOICES = 1;
const INDEX_KEY = "https://blazorspeech.invalid/piper/index.json";

/**
 * Record that a voice (its model and config hashes) was just used, and delete
 * cached files of all but the maxVoices most recently used voices, so the
 * cache never grows past that many voices. Order is kept in a small index in
 * the same cache; files not listed there (older versions, other tabs' leftovers)
 * are deleted too. Resolves to the number of deleted files.
 * @param {{model: string, config: string}} voice - SHA-256 hex of both files
 * @param {number} maxVoices - at least 1
 * @param {{has(hash: string): boolean}} [protect] - hashes not to delete (files another load is
 *   writing right now); checked at deletion time
 */
export async function retainRecentVoices(voice, maxVoices, cachesArg, protect = new Set()) {
    const cache = await openCache(cachesArg);
    if (!cache)
        return 0;
    let index = [];
    try {
        const parsed = await (await cache.match(INDEX_KEY))?.json();
        if (Array.isArray(parsed))
            index = parsed.filter(v => v && HEX64.test(v.model) && HEX64.test(v.config));
    } catch {
        // missing or broken index: start a new one
    }
    index = [voice, ...index.filter(v => v.model !== voice.model || v.config !== voice.config)].slice(0, maxVoices);
    try {
        await cache.put(INDEX_KEY, new Response(JSON.stringify(index), { headers: { "Content-Type": "application/json" } }));
    } catch {
        // quota: eviction below still frees space
    }
    const keep = new Set(index.flatMap(v => [v.model, v.config]));
    let deleted = 0;
    for (const request of await cache.keys()) {
        if (!request.url.startsWith(CACHE_KEY_PREFIX))
            continue;
        const hash = request.url.slice(CACHE_KEY_PREFIX.length);
        if (!keep.has(hash) && !protect.has(hash) && await cache.delete(request))
            deleted++;
    }
    return deleted;
}

/** Delete every cached voice file. Resolves to true when a cache existed. */
export async function clearCache(cachesArg) {
    const storage = cachesArg === undefined ? globalThis.caches : cachesArg;
    if (!storage)
        return false;
    try {
        return await storage.delete(CACHE_NAME);
    } catch {
        return false;
    }
}

/**
 * Remove cached files whose hash is not in keep (e.g. files of voices that are
 * no longer in the catalog). Returns the number of deleted entries.
 * @param {Iterable<string>} keep - SHA-256 hex digests to keep
 */
export async function pruneCache(keep, cachesArg) {
    const cache = await openCache(cachesArg);
    if (!cache)
        return 0;
    const wanted = new Set([...keep].map(h => h.toLowerCase()));
    let deleted = 0;
    for (const request of await cache.keys()) {
        if (!request.url.startsWith(CACHE_KEY_PREFIX))
            continue;
        const hash = request.url.slice(CACHE_KEY_PREFIX.length);
        if (!wanted.has(hash) && await cache.delete(request))
            deleted++;
    }
    return deleted;
}

/* ---------- cache ---------- */

async function openCache(cachesArg) {
    const storage = cachesArg === undefined ? globalThis.caches : cachesArg;
    if (!storage)
        return null;
    try {
        return await storage.open(CACHE_NAME);
    } catch {
        // Storage disabled (private mode, quota, opaque origin): work without the cache.
        return null;
    }
}

async function readCached(cache, sha256, size) {
    const key = CACHE_KEY_PREFIX + sha256;
    let response;
    try {
        response = await cache.match(key);
    } catch {
        return null;
    }
    if (!response)
        return null;
    let bytes = null;
    try {
        bytes = new Uint8Array(await response.arrayBuffer());
    } catch {
        // unreadable entry: treated like a mismatch below
    }
    if (bytes && (size === undefined || bytes.length === size) && await sha256Hex(bytes) === sha256)
        return bytes;
    console.warn(`CLEAN SPEECH: cached Piper file ${sha256} failed verification and was deleted; downloading it again.`);
    try {
        await cache.delete(key);
    } catch {
        // nothing more to do
    }
    return null;
}

async function writeCached(cache, sha256, bytes) {
    try {
        await cache.put(CACHE_KEY_PREFIX + sha256, new Response(bytes, {
            headers: { "Content-Type": "application/octet-stream", "Content-Length": String(bytes.length) }
        }));
    } catch (err) {
        // Quota or storage errors only cost a download next time.
        console.warn(`CLEAN SPEECH: could not cache Piper file ${sha256}:`, err?.message ?? err);
    }
}

/* ---------- network ---------- */

async function download(fetchFn, url, limit, exact, onProgress, cacheMode, stallTimeoutMs) {
    const controller = new AbortController();
    let stalled = false;
    let timer;
    const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            stalled = true;
            controller.abort();
        }, stallTimeoutMs);
    };
    const failure = err => new Error(stalled
        ? `${url}: download stalled (no data for ${Math.round(stallTimeoutMs / 1000)} s)`
        : `${url}: download failed (${err?.message ?? err})`);
    arm();
    onProgress?.(0, exact ? limit : undefined);
    try {
        return await receive();
    } catch (err) {
        if (!stalled && (err instanceof IntegrityError || err?.httpStatus))
            throw err;
        throw failure(err);
    } finally {
        clearTimeout(timer);
    }

    async function receive() {
        const response = await fetchFn(url, {
            // Cookies only for the app's own origin (e.g. self-hosted voices behind a login), never for Hugging Face.
            credentials: "same-origin",
            referrerPolicy: "no-referrer",
            cache: cacheMode,
            redirect: "follow",
            signal: controller.signal
        });
        arm();
        if (!response.ok)
            throw Object.assign(new Error(`${url}: HTTP ${response.status}`), { httpStatus: response.status });

        const declared = Number(response.headers.get("Content-Length"));
        if (Number.isFinite(declared) && declared > limit) {
            await response.body?.cancel().catch(() => {});
            throw new IntegrityError(`${url}: ${declared} bytes is more than the expected ${limit}`);
        }

        const tooBig = () => new IntegrityError(`${url}: more than the expected ${limit} bytes`);
        let bytes;
        if (!response.body) {
            bytes = new Uint8Array(await response.arrayBuffer());
            if (bytes.length > limit)
                throw tooBig();
        } else {
            const reader = response.body.getReader();
            // A stream that ignores the abort signal still ends here.
            controller.signal.addEventListener("abort", () => reader.cancel().catch(() => {}), { once: true });
            const parts = [];
            let received = 0;
            for (;;) {
                const { done, value } = await reader.read();
                if (stalled)
                    throw new Error("stalled");
                if (done)
                    break;
                arm();
                received += value.length;
                if (received > limit) {
                    await reader.cancel().catch(() => {});
                    throw tooBig();
                }
                parts.push(value);
                onProgress?.(received, exact ? limit : undefined);
            }
            bytes = new Uint8Array(received);
            let offset = 0;
            for (const part of parts) {
                bytes.set(part, offset);
                offset += part.length;
            }
        }
        if (exact && bytes.length !== limit)
            throw new IntegrityError(`${url}: ${bytes.length} bytes, expected ${limit}`);
        return bytes;
    }
}

/* ---------- SHA-256 ---------- */

/** Lower-case hex SHA-256. WebCrypto where available, else a JS fallback (insecure contexts have no crypto.subtle). */
export async function sha256Hex(bytes) {
    const subtle = globalThis.crypto?.subtle;
    if (subtle) {
        const digest = await subtle.digest("SHA-256", bytes);
        return toHex(new Uint8Array(digest));
    }
    return toHex(sha256Js(bytes));
}

function toHex(bytes) {
    let hex = "";
    for (const b of bytes)
        hex += b.toString(16).padStart(2, "0");
    return hex;
}

const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

/** Plain SHA-256 (FIPS 180-4). Exported for tests. */
export function sha256Js(bytes) {
    const h = new Uint32Array([
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ]);
    const w = new Uint32Array(64);
    const length = bytes.length;
    const fullBlocks = Math.floor(length / 64);
    // Tail: remaining bytes + 0x80 + zero padding + 64-bit big-endian bit length.
    const tailLength = (length % 64) < 56 ? 64 : 128;
    const tail = new Uint8Array(tailLength);
    tail.set(bytes.subarray(fullBlocks * 64));
    tail[length % 64] = 0x80;
    const view = new DataView(tail.buffer);
    view.setUint32(tailLength - 8, Math.floor(length / 0x20000000));
    view.setUint32(tailLength - 4, (length * 8) >>> 0);

    const block = (data, offset) => {
        for (let i = 0; i < 16; i++) {
            const j = offset + i * 4;
            w[i] = (data[j] << 24) | (data[j + 1] << 16) | (data[j + 2] << 8) | data[j + 3];
        }
        for (let i = 16; i < 64; i++) {
            const a = w[i - 15], b = w[i - 2];
            const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
            const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
        }
        let [a, b, c, d, e, f, g, hh] = h;
        for (let i = 0; i < 64; i++) {
            const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
            const ch = (e & f) ^ (~e & g);
            const t1 = (hh + S1 + ch + K[i] + w[i]) | 0;
            const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const t2 = (S0 + maj) | 0;
            hh = g; g = f; f = e; e = (d + t1) | 0;
            d = c; c = b; b = a; a = (t1 + t2) | 0;
        }
        h[0] += a; h[1] += b; h[2] += c; h[3] += d;
        h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
    };

    for (let i = 0; i < fullBlocks; i++)
        block(bytes, i * 64);
    for (let i = 0; i < tailLength; i += 64)
        block(tail, i);

    const out = new Uint8Array(32);
    const outView = new DataView(out.buffer);
    for (let i = 0; i < 8; i++)
        outView.setUint32(i * 4, h[i]);
    return out;
}

/* ---------- voice config ---------- */

const ESPEAK_VOICE = /^[A-Za-z0-9_+-]{1,32}$/;

/**
 * Parse and check a voice's .onnx.json: only the fields the worker uses, with
 * types and ranges, so a broken or hostile config fails here and not deep in
 * the phonemizer or audio code.
 */
export function parseVoiceConfig(bytes, url) {
    let config;
    try {
        config = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch (err) {
        throw new IntegrityError(`${url}: not valid UTF-8 JSON (${err?.message ?? err})`);
    }
    const bad = what => new IntegrityError(`${url}: ${what}`);
    if (!config || typeof config !== "object" || Array.isArray(config))
        throw bad("not a JSON object");
    if (config.phoneme_type !== undefined && config.phoneme_type !== "espeak")
        throw bad(`phoneme_type '${config.phoneme_type}' is not supported (espeak only)`);
    const rate = config.audio?.sample_rate;
    if (rate !== undefined && !(Number.isInteger(rate) && rate >= 8000 && rate <= 96000))
        throw bad("audio.sample_rate must be a whole number from 8000 to 96000");
    const voice = config.espeak?.voice;
    if (voice !== undefined && !(typeof voice === "string" && ESPEAK_VOICE.test(voice)))
        throw bad("espeak.voice must be a short espeak-ng voice name");
    for (const field of ["noise_scale", "length_scale", "noise_w"]) {
        const value = config.inference?.[field];
        if (value !== undefined && !(typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 10))
            throw bad(`inference.${field} must be a number above 0 and at most 10`);
    }
    const speakers = config.num_speakers;
    if (speakers !== undefined && !(Number.isInteger(speakers) && speakers >= 1 && speakers <= 10000))
        throw bad("num_speakers must be a whole number from 1 to 10000");
    const isSpeaker = id => Number.isInteger(id) && id >= 0 && id < (speakers ?? 1);
    if (config.default_speaker_id != null && !isSpeaker(config.default_speaker_id))
        throw bad("default_speaker_id must be one of the voice's speakers");
    const isMap = value => typeof value === "object" && value !== null && !Array.isArray(value);
    // Single-speaker configs may carry a leftover map; it is not used.
    if ((speakers ?? 1) > 1 && config.speaker_id_map != null &&
        !(isMap(config.speaker_id_map) && Object.values(config.speaker_id_map).every(isSpeaker)))
        throw bad("speaker_id_map must map names to the voice's speakers");
    const symbols = config.num_symbols ?? 256;
    if (!(Number.isInteger(symbols) && symbols >= 1 && symbols <= 10000))
        throw bad("num_symbols must be a whole number from 1 to 10000");
    if (config.phoneme_id_map != null && !(isMap(config.phoneme_id_map) && Object.values(config.phoneme_id_map)
        .every(ids => Array.isArray(ids) && ids.every(id => Number.isInteger(id) && id >= 0 && id < symbols))))
        throw bad("phoneme_id_map must map phonemes to lists of ids below num_symbols");
    if (config.vowel_clusters != null && !(Array.isArray(config.vowel_clusters) && config.vowel_clusters.length <= 100 &&
        config.vowel_clusters.every(c => Array.isArray(c) && c.length >= 2 && c.length <= 8 && c.every(p => typeof p === "string" && p))))
        throw bad("vowel_clusters must be a short list of phoneme lists");
    return config;
}
