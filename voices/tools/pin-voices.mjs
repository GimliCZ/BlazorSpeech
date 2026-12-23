// pin-voices.mjs – records, for every included voice of voices/catalog.json,
// the path, size and SHA-256 of its model and config at the catalog's revision,
// and the speaker names of multi-speaker models.
//
// Browsers download a voice from the pinned piper-voices revision on Hugging
// Face only when it is used, and use the bytes only when they match the
// SHA-256 and size written here (piper-store.js). So this tool is the point
// where trust is decided: run it on a trusted machine and review the diff of
// catalog.json like code.
//
// For each voice it records the revision it was pinned at ("pinned"), so
// scaffold-voices.mjs refuses hashes taken at another revision. It downloads
// <key>.onnx and <key>.onnx.json and checks:
//   - size and MD5 against voices.json at the same revision;
//   - for the model on huggingface.co, SHA-256 and size against the Git LFS
//     pointer Hugging Face reports (X-Linked-ETag / X-Linked-Size), a second
//     independent source;
//   - the model with onnx-audit.mjs: standard ONNX operators only, no external
//     data, no model-local functions, well-formed protobuf;
//   - the config with the same parser the browser uses (parseVoiceConfig).
// Any failure stops the tool; catalog.json is written only when every voice
// passed. Needs huggingface.co (or PIPER_VOICES_BASE_URL for a mirror, used in
// tests); downloads about 4 GB for the whole catalog, one file at a time.
//
// Usage: node voices/tools/pin-voices.mjs [--only <key>,<key>] [--root <repo root>] [--trust-mirror]
//        then node voices/tools/scaffold-voices.mjs
// Environment:
//   PIPER_VOICES_BASE_URL  replaces https://huggingface.co/rhasspy/piper-voices/resolve;
//                          needs --trust-mirror, because the LFS check against
//                          Hugging Face is then not possible
//   NODE_USE_ENV_PROXY=1   makes Node's fetch use HTTP(S)_PROXY (Node 22.21+)

import { createHash } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { auditOnnx } from "./onnx-audit.mjs";
import { parseVoiceConfig } from "../../BlazorSpeechLibrary/wwwroot/BlazorSpeechLibrary/piper/piper-store.js";

const DEFAULT_BASE = "https://huggingface.co/rhasspy/piper-voices/resolve";

function fail(message) {
    console.error(`pin-voices: error: ${message}`);
    process.exit(1);
}

const hash = (algorithm, data) => createHash(algorithm).update(data).digest("hex");

async function fetchWithRetry(url, init) {
    let lastError;
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            const response = await fetch(url, init);
            if (!response.ok && !(init?.redirect === "manual" && response.status >= 300 && response.status < 400))
                throw new Error(`HTTP ${response.status}`);
            return response;
        } catch (err) {
            lastError = err;
            if (attempt < 3)
                await new Promise(r => setTimeout(r, 1000 * attempt));
        }
    }
    throw new Error(`${url}: ${lastError?.cause?.message ?? lastError?.message ?? lastError}`);
}

async function download(url) {
    const response = await fetchWithRetry(url, { redirect: "follow" });
    return Buffer.from(await response.arrayBuffer());
}

/** SHA-256 and size of a Git LFS file as Hugging Face reports them, without downloading it. */
async function lfsInfo(url) {
    const response = await fetchWithRetry(url, { method: "HEAD", redirect: "manual" });
    const etag = response.headers.get("x-linked-etag")?.replaceAll('"', "").toLowerCase();
    const size = Number(response.headers.get("x-linked-size"));
    return { sha256: /^[0-9a-f]{64}$/.test(etag ?? "") ? etag : undefined, size: Number.isFinite(size) ? size : undefined };
}

/**
 * Speaker names of a multi-speaker voice in id order, and the model's own default one.
 * `wanted` is the catalog's choice (defaultSpeaker), only checked here.
 */
export function speakersOf(config, key, wanted) {
    const count = config.num_speakers ?? 1;
    if (count <= 1)
        return {};
    const names = Object.entries(config.speaker_id_map ?? {}).sort((a, b) => a[1] - b[1]);
    if (names.length !== count || names.some(([, id], i) => id !== i))
        throw new Error(`${key}: speaker_id_map does not name all ${count} speakers`);
    const speakers = names.map(([name]) => name);
    if (wanted !== undefined && !speakers.includes(wanted))
        throw new Error(`${key}: "defaultSpeaker" ${JSON.stringify(wanted)} is not one of its speakers`);
    return { speakers, modelDefaultSpeaker: speakers[config.default_speaker_id ?? 0] };
}

/** JSON on one line with ", " and ": " separators. */
function inline(value) {
    if (Array.isArray(value))
        return `[${value.map(inline).join(", ")}]`;
    if (value && typeof value === "object")
        return `{${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${inline(v)}`).join(", ")}}`;
    return JSON.stringify(value);
}

/** catalog.json with one voice per line, as the repository keeps it. */
export function formatCatalog(catalog) {
    const { voices, ...head } = catalog;
    const headLines = Object.entries(head).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
    return `{\n${headLines.join(",\n")},\n  "voices": [\n${voices.map(v => `    ${inline(v)}`).join(",\n")}\n  ]\n}\n`;
}

async function main() {
    const args = process.argv.slice(2);
    const arg = name => {
        const i = args.indexOf(name);
        return i >= 0 ? args[i + 1] : undefined;
    };
    const root = arg("--root") ? resolve(arg("--root")) : resolve(dirname(fileURLToPath(import.meta.url)), "../..");
    const only = arg("--only")?.split(",").map(s => s.trim()).filter(Boolean);
    const catalogPath = join(root, "voices", "catalog.json");
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
    const revision = catalog.revision;
    if (!/^[0-9a-f]{40}$/.test(revision ?? ""))
        fail("catalog.json \"revision\" must be a full commit id");

    const custom = !!process.env.PIPER_VOICES_BASE_URL;
    if (custom && !args.includes("--trust-mirror"))
        fail("PIPER_VOICES_BASE_URL is set: a mirror can't be checked against Hugging Face's Git LFS SHA-256, " +
            "so the pinned hashes would rest on the mirror alone. Unset it, or pass --trust-mirror if you trust it.");
    if (custom)
        console.warn("pin-voices: warning: --trust-mirror: the Git LFS SHA-256 check against Hugging Face is skipped");
    const base = `${(process.env.PIPER_VOICES_BASE_URL || DEFAULT_BASE).replace(/\/+$/, "")}/${revision}`;
    const voicesJson = JSON.parse((await download(`${base}/voices.json`)).toString("utf8"));

    const targets = catalog.voices.filter(v => v.status === "include" && (!only || only.includes(v.key)));
    if (only) {
        const unknown = only.filter(k => !targets.some(v => v.key === k));
        if (unknown.length)
            fail(`not included voices: ${unknown.join(", ")}`);
    }

    for (const [index, voice] of targets.entries()) {
        const listed = Object.hasOwn(voicesJson, voice.key) ? voicesJson[voice.key] : undefined;
        if (!listed?.files)
            fail(`${voice.key} is not in voices.json at ${revision}`);
        const find = suffix => {
            const entry = Object.entries(listed.files).find(([p]) => p.split("/").pop() === `${voice.key}${suffix}`);
            if (!entry)
                fail(`voices.json lists no ${voice.key}${suffix}`);
            return entry;
        };
        const [modelPath, modelMeta] = find(".onnx");
        const [configPath, configMeta] = find(".onnx.json");
        const path = modelPath.slice(0, -".onnx".length);
        if (configPath !== `${path}.onnx.json`)
            fail(`${voice.key}: model and config are in different folders`);
        const url = p => `${base}/${p.split("/").map(encodeURIComponent).join("/")}`;

        const record = {};
        let speakers;
        for (const [kind, filePath, meta] of [["config", configPath, configMeta], ["model", modelPath, modelMeta]]) {
            const data = await download(url(filePath));
            if (data.length !== meta.size_bytes)
                fail(`${filePath}: ${data.length} bytes, voices.json says ${meta.size_bytes}`);
            if (hash("md5", data) !== meta.md5_digest)
                fail(`${filePath}: MD5 does not match voices.json`);
            const sha256 = hash("sha256", data);
            if (kind === "model") {
                if (!custom) {
                    const lfs = await lfsInfo(url(filePath));
                    if (lfs.sha256 !== sha256 || lfs.size !== data.length)
                        fail(`${filePath}: SHA-256/size differ from Hugging Face's LFS pointer (${lfs.sha256}, ${lfs.size})`);
                }
                const audit = auditOnnx(new Uint8Array(data.buffer, data.byteOffset, data.length));
                if (!audit.ok)
                    fail(`${filePath}: ONNX audit failed: ${audit.problems.join("; ")}`);
            } else {
                try {
                    speakers = speakersOf(parseVoiceConfig(new Uint8Array(data.buffer, data.byteOffset, data.length), filePath),
                        voice.key, voice.defaultSpeaker);
                } catch (err) {
                    fail(err.message);
                }
            }
            record[kind] = { sha256, size: data.length };
        }
        voice.path = path;
        voice.pinned = revision;
        voice.model = record.model;
        voice.config = record.config;
        delete voice.speakers;
        delete voice.modelDefaultSpeaker;
        Object.assign(voice, speakers);
        console.log(`pin-voices: [${index + 1}/${targets.length}] ${voice.key} ${record.model.sha256.slice(0, 12)}… ${(record.model.size / 1048576).toFixed(1)} MB`);
    }

    writeFileSync(catalogPath, formatCatalog(catalog));
    console.log(`pin-voices: ${targets.length} voice(s) pinned in voices/catalog.json; now run scaffold-voices.mjs`);
}

function isMain() {
    try {
        return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
    } catch {
        return false;
    }
}

if (isMain())
    await main().catch(err => fail(err.message));
