// fetch-voice.mjs – downloads one Piper voice for a BlazorSpeech.Voice.* package.
//
// Runs at BUILD time on the developer's machine, never in the browser: the
// files end up in the package's wwwroot and are served by the app itself.
// Source is the rhasspy/piper-voices repository on Hugging Face. Exactly three
// files are taken: <key>.onnx, <key>.onnx.json and MODEL_CARD (the license).
// Each is checked against the size and MD5 listed in that repository's
// voices.json at the same revision, and voice.lock.json records what was
// downloaded (including SHA-256). When voice.lock.json already matches the key
// and revision and the files are intact, nothing is downloaded.
//
// Usage:
//   node fetch-voice.mjs --key cs_CZ-jirka-medium --out <dir> [--revision main]
//                        [--license-template <VOICE-LICENSE.md> --license-out <LICENSE.md>]
// With --license-template, --license-out is written: the template followed by
// the voice's MODEL_CARD, so the package license shows the model's own terms.
// Environment:
//   PIPER_VOICES_BASE_URL  replaces https://huggingface.co/rhasspy/piper-voices/resolve
//                          (a mirror, or a local server in tests)
//   NODE_USE_ENV_PROXY=1   makes Node's fetch use HTTP(S)_PROXY (Node 22.21+);
//                          the MSBuild target sets it

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const DEFAULT_BASE = "https://huggingface.co/rhasspy/piper-voices/resolve";
const KEY_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N}_.\-]*$/u;
const REVISION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.\-]*$/;

function fail(message) {
    // MSBuild's Exec task reports lines in this format as build errors.
    console.error(`fetch-voice: error: ${message}`);
    process.exit(1);
}

function parseArgs(argv) {
    const args = {};
    for (let i = 0; i < argv.length; i += 2) {
        if (!argv[i].startsWith("--") || i + 1 >= argv.length)
            fail(`bad arguments: ${argv.join(" ")}`);
        args[argv[i].slice(2)] = argv[i + 1];
    }
    return args;
}

async function download(url) {
    let lastError;
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            const response = await fetch(url, { redirect: "follow" });
            if (!response.ok)
                throw new Error(`HTTP ${response.status}`);
            return Buffer.from(await response.arrayBuffer());
        } catch (err) {
            lastError = err;
            if (attempt < 3)
                await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
        }
    }
    fail(`could not download ${redact(url)}: ${lastError?.cause?.message ?? lastError?.message ?? lastError}`);
}

// voice.lock.json ships inside the package: never record credentials or tokens.
function redact(url) {
    try {
        const u = new URL(url);
        u.username = "";
        u.password = "";
        u.search = "";
        u.hash = "";
        return u.href;
    } catch {
        return "(custom source)";
    }
}

const hash = (algorithm, data) => createHash(algorithm).update(data).digest("hex");

const args = parseArgs(process.argv.slice(2));
const key = args.key;
const out = args.out;
const revision = args.revision || "main";
if (!key || !KEY_PATTERN.test(key))
    fail("--key must be a Piper voice key such as cs_CZ-jirka-medium");
if (!out)
    fail("--out is required");
if (!REVISION_PATTERN.test(revision))
    fail("--revision must be a branch, tag or commit id");

const licenseTemplate = args["license-template"];
const licenseOut = args["license-out"];
if (!licenseTemplate !== !licenseOut)
    fail("--license-template and --license-out go together");
const expected = [`${key}.onnx`, `${key}.onnx.json`, "MODEL_CARD"];
const lockPath = join(out, "voice.lock.json");

function writeLicense() {
    if (!licenseTemplate)
        return;
    let template;
    try {
        template = readFileSync(licenseTemplate, "utf8").trimEnd();
    } catch (err) {
        fail(`cannot read --license-template: ${err.message}`);
    }
    const card = readFileSync(join(out, "MODEL_CARD"), "utf8").trimEnd();
    const text = `${template}\n\n---\n\n# Voice model card (MODEL_CARD of ${key})\n\n${card}\n`;
    let current;
    try {
        current = readFileSync(licenseOut, "utf8");
    } catch {
        current = undefined;
    }
    if (current !== text) {
        mkdirSync(dirname(licenseOut), { recursive: true });
        writeFileSync(licenseOut, text);
    }
}

function upToDate() {
    let lock;
    try {
        lock = JSON.parse(readFileSync(lockPath, "utf8"));
    } catch {
        return false;
    }
    if (lock?.key !== key || lock?.revision !== revision || typeof lock.files !== "object")
        return false;
    return expected.every(name => {
        const meta = lock.files[name];
        try {
            const data = readFileSync(join(out, name));
            return !!meta && data.length === meta.size && hash("sha256", data) === meta.sha256;
        } catch {
            return false;
        }
    });
}

if (upToDate()) {
    writeLicense();
    // Newer than the MSBuild inputs again, so the target is skipped next time.
    const now = new Date();
    utimesSync(lockPath, now, now);
    console.log(`fetch-voice: ${key} (${revision}) is up to date`);
    process.exit(0);
}

const base = (process.env.PIPER_VOICES_BASE_URL || DEFAULT_BASE).replace(/\/+$/, "");
const root = `${base}/${encodeURIComponent(revision)}`;

let catalog;
try {
    catalog = JSON.parse((await download(`${root}/voices.json`)).toString("utf8"));
} catch (err) {
    fail(`voices.json at revision '${revision}' is not valid JSON: ${err.message}`);
}
if (!catalog || typeof catalog !== "object")
    fail(`voices.json at revision '${revision}' is not a voice catalog`);
const voice = Object.hasOwn(catalog, key) ? catalog[key] : undefined;
if (!voice || typeof voice.files !== "object" || voice.files === null)
    fail(`voice '${key}' is not listed in voices.json at revision '${revision}'`);

const wanted = expected.map(name => {
    const entry = Object.entries(voice.files).find(([path]) => path.split("/").pop() === name);
    if (!entry)
        fail(`voices.json lists no ${name} for '${key}'`);
    const [path, meta] = entry;
    if (typeof meta?.size_bytes !== "number" || typeof meta?.md5_digest !== "string")
        fail(`voices.json has no size/MD5 for ${path}`);
    return { name, path, meta };
});

// Start clean so a changed key or revision can't leave stale files behind.
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const lock = { key, revision, source: redact(root), files: {} };
for (const { name, path, meta } of wanted) {
    const url = `${root}/${path.split("/").map(encodeURIComponent).join("/")}`;
    console.log(`fetch-voice: ${name} (${(meta.size_bytes / 1024 / 1024).toFixed(1)} MB)`);

    const data = await download(url);
    if (data.length !== meta.size_bytes)
        fail(`${name}: size ${data.length} does not match voices.json (${meta.size_bytes})`);
    const md5 = hash("md5", data);
    if (md5 !== meta.md5_digest)
        fail(`${name}: MD5 ${md5} does not match voices.json (${meta.md5_digest})`);

    const target = join(out, name);
    writeFileSync(`${target}.part`, data);
    renameSync(`${target}.part`, target);
    lock.files[name] = { path, size: data.length, md5, sha256: hash("sha256", data) };
}

writeLicense();

// Written last: MSBuild treats this file as "voice is complete".
writeFileSync(lockPath, JSON.stringify(lock, null, 2) + "\n");
console.log(`fetch-voice: ${key} ready in ${out}`);
