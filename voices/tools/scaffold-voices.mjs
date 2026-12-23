// scaffold-voices.mjs – turns voices/catalog.json into the library's voice list.
//
// catalog.json is the one list of Piper voices BlazorSpeech offers (and of
// those it deliberately does not, with the reason). No voice file is part of
// the repository or of any package: browsers download a voice from the
// pinned piper-voices revision on Hugging Face when it is first used and
// check it against the SHA-256 recorded here (see piper-store.js).
// This writes, from the catalog:
//   BlazorSpeechLibrary/wwwroot/BlazorSpeechLibrary/piper/piper-voices.js
//       every included voice: key, name, language, path, SHA-256 and size
//   voices/VOICES.md   table of voices and licenses
// Every included voice must be pinned first (voices/tools/pin-voices.mjs
// writes path, model and config). Files are only written when their content
// changes, so a second run is a no-op. Runs offline.
//
// Usage: node voices/tools/scaffold-voices.mjs [--root <repo root>]

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const KEY_PATTERN = /^([a-z]{2,3})_([A-Z]{2})-([\p{Ll}\p{N}_]+)-(x_low|low|medium|high)$/u;
// Piper's language code → the BCP 47 language browsers and OS voices use.
const LANGUAGE_ALIASES = { no: "nb" };
// Terms of the models voices are fine-tuned from; a voice inherits them.
const BASE_LICENSES = {
    hifi_tts_92: "CC BY 4.0, Hi-Fi TTS",
    rdh: "CC0",
    kristin: "public domain",
    bryce: "public domain",
    libritts_r: "CC BY 4.0, LibriTTS-R"
};

function fail(message) {
    console.error(`scaffold-voices: error: ${message}`);
    process.exit(1);
}

const args = process.argv.slice(2);
const rootArg = args.indexOf("--root");
const root = rootArg >= 0 ? resolve(args[rootArg + 1]) : resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const voicesDir = join(root, "voices");
const voiceListPath = join(root, "BlazorSpeechLibrary", "wwwroot", "BlazorSpeechLibrary", "piper", "piper-voices.js");

let catalog;
try {
    catalog = JSON.parse(readFileSync(join(voicesDir, "catalog.json"), "utf8"));
} catch (err) {
    fail(`voices/catalog.json: ${err.message}`);
}
const entries = validate(catalog);
const included = entries.filter(v => v.status === "include");

let changed = 0;
function write(path, text) {
    let current;
    try {
        current = readFileSync(path, "utf8");
    } catch {
        current = undefined;
    }
    if (current === text)
        return;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    changed++;
    console.log(`scaffold-voices: wrote ${path.slice(root.length + 1)}`);
}

write(voiceListPath, voiceList(included, catalog.revision));
write(join(voicesDir, "VOICES.md"), voicesMd(entries, catalog.revision));
console.log(`scaffold-voices: ${included.length} voices, ${changed} file(s) changed`);

/* ---------- catalog ---------- */

function validate(data) {
    if (!data || !Array.isArray(data.voices))
        fail("catalog.json has no \"voices\" list");
    if (typeof data.revision !== "string" || !/^[0-9a-f]{40}$/.test(data.revision))
        fail("catalog.json \"revision\" must be a full piper-voices commit id");
    const seen = new Set();
    for (const v of data.voices) {
        if (!KEY_PATTERN.test(v?.key ?? ""))
            fail(`not a Piper voice key: ${JSON.stringify(v?.key)}`);
        if (seen.has(v.key))
            fail(`${v.key} is listed twice`);
        seen.add(v.key);
        if (v.status === "include") {
            for (const field of ["name", "license"])
                if (typeof v[field] !== "string" || !v[field].trim())
                    fail(`${v.key}: an included voice needs "${field}"`);
            if (v.base && !Object.hasOwn(BASE_LICENSES, v.base))
                fail(`${v.key}: unknown base "${v.base}": add its license to BASE_LICENSES in scaffold-voices.mjs`);
            checkPin(v, data.revision);
            checkSpeakers(v);
            if (/["\\<>&]/.test(v.name))
                fail(`${v.key}: "name" must not contain quotes, backslashes or markup characters`);
        } else if (v.status === "exclude") {
            if (typeof v.reason !== "string" || !v.reason.trim())
                fail(`${v.key}: an excluded voice needs "reason"`);
        } else {
            fail(`${v.key}: "status" must be "include" or "exclude"`);
        }
    }
    const names = new Map();
    for (const v of data.voices.filter(v => v.status === "include")) {
        if (names.has(v.name))
            fail(`${v.key}: name "${v.name}" is already used by ${names.get(v.name)} (VoiceName must pick one voice)`);
        names.set(v.name, v.key);
    }
    // Code-unit order, not localeCompare: the output must not depend on the machine's locale.
    return [...data.voices].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

function parts(key) {
    const [, piperLanguage, region, , quality] = KEY_PATTERN.exec(key);
    const language = LANGUAGE_ALIASES[piperLanguage] ?? piperLanguage;
    return { language, region, tag: `${language}-${region}`, quality: quality.replace("_", "-") };
}

function languageName(tag) {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(tag) ?? tag;
}

/** An included voice needs path, model and config from pin-voices.mjs, taken at the catalog's revision. */
function checkPin(v, revision) {
    const unpinned = `${v.key}: not pinned (run node voices/tools/pin-voices.mjs --only ${v.key})`;
    if (typeof v.path !== "string" || !v.path)
        fail(unpinned);
    // Plain names only: no "%", ":", "?", "#" or dot segments that could make the URL leave the pinned revision.
    const segments = v.path.split("/");
    if (segments.length < 2 || segments.some(s => !/^[\p{L}\p{N}_.\-]+$/u.test(s) || /^\.+$/.test(s)) || segments.at(-1) !== v.key)
        fail(`${v.key}: "path" must be a relative piper-voices path of plain names, ending in the key`);
    const base = `https://huggingface.co/rhasspy/piper-voices/resolve/${revision}/`;
    if (!new URL(`${v.path}.onnx`, base).href.startsWith(base))
        fail(`${v.key}: "path" leaves the pinned revision`);
    if (v.pinned !== revision)
        fail(`${v.key}: pinned at ${v.pinned ?? "no revision"}, not at the catalog's revision ${revision} (run pin-voices.mjs again)`);
    for (const kind of ["model", "config"]) {
        const f = v[kind];
        if (!f || !/^[0-9a-f]{64}$/.test(f.sha256 ?? "") || !Number.isSafeInteger(f.size) || f.size <= 0)
            fail(unpinned + ` (${kind} needs sha256 and size)`);
    }
}

/** Speaker names come from the voice's config (pin-voices.mjs) and end up in generated JavaScript and app UIs. */
function checkSpeakers(v) {
    if (v.speakers === undefined && v.defaultSpeaker === undefined && v.modelDefaultSpeaker === undefined)
        return;
    if (!Array.isArray(v.speakers) || v.speakers.length < 2 || new Set(v.speakers).size !== v.speakers.length ||
        v.speakers.some(s => typeof s !== "string" || !/^[\p{L}\p{N}_.\- ]{1,64}$/u.test(s)))
        fail(`${v.key}: "speakers" must be a list of different plain names`);
    if (!v.speakers.includes(v.defaultSpeaker ?? v.modelDefaultSpeaker))
        fail(`${v.key}: "defaultSpeaker" must be one of its speakers`);
}

/* ---------- generated files ---------- */

function voiceList(voices, revision) {
    const lines = voices.map(v => {
        const { tag } = parts(v.key);
        return "    " + JSON.stringify({
            key: v.key,
            name: `${v.name} (Piper)`,
            lang: tag,
            license: licenseText(v),
            path: v.path,
            model: { sha256: v.model.sha256, size: v.model.size },
            config: { sha256: v.config.sha256, size: v.config.size },
            speakers: v.speakers,
            defaultSpeaker: v.defaultSpeaker ?? v.modelDefaultSpeaker
        });
    });
    return `// Generated from voices/catalog.json by voices/tools/scaffold-voices.mjs: edit the catalog, not this file.
//
// The Piper voices BlazorSpeech offers. Files are downloaded from
// PIPER_VOICES_BASE_URL + path + ".onnx" / ".onnx.json" when a voice is first
// used, and used only when they match the SHA-256 and size below
// (piper-store.js). The revision is a commit, so these URLs never change.

export const PIPER_VOICES_REVISION = ${JSON.stringify(revision)};

export const PIPER_VOICES_BASE_URL = \`https://huggingface.co/rhasspy/piper-voices/resolve/\${PIPER_VOICES_REVISION}/\`;

/** @type {ReadonlyArray<{key: string, name: string, lang: string, license: string, path: string, model: {sha256: string, size: number}, config: {sha256: string, size: number}, speakers?: string[], defaultSpeaker?: string}>} */
export const PIPER_VOICES = Object.freeze([
${lines.join(",\n")}
].map(v => Object.freeze({ ...v, model: Object.freeze(v.model), config: Object.freeze(v.config), ...(v.speakers && { speakers: Object.freeze(v.speakers) }) })));
`;
}

function voicesMd(voices, revision) {
    const cell = s => String(s ?? "").replaceAll("|", "\\|");
    const mb = bytes => (bytes / 1048576).toFixed(0);
    const rows = voices.filter(v => v.status === "include").map(v => {
        const { tag, quality } = parts(v.key);
        return `| ${cell(languageName(tag))} | ${cell(v.name)} | ${cell(v.gender ?? "")} | ${quality} | ${v.speakers?.length ?? 1} | ${mb(v.model.size)} MB | ${cell(licenseText(v) + (v.note ? ` (note: ${v.note})` : ""))} | \`${v.key}\` |`;
    });
    const total = voices.filter(v => v.status === "include").reduce((sum, v) => sum + v.model.size, 0);
    const excluded = voices.filter(v => v.status === "exclude")
        .map(v => `| \`${v.key}\` | ${cell(v.reason)} |`);
    return `# Piper voices

Generated from [catalog.json](catalog.json) by \`tools/scaffold-voices.mjs\`;
edit the catalog, not this file. Voices come from
[rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) at revision
\`${revision}\`. No voice file ships with BlazorSpeech: the browser downloads a
voice when it is first used and keeps it only if its SHA-256 matches the one
pinned here (see [README.md](README.md#security)).

A voice fine-tuned from another model also carries that model's terms; the
license column names both (attribution is due for CC BY and CC BY-SA). A note
marks what the MODEL_CARD leaves open. Each voice's MODEL_CARD is next to its
model on Hugging Face.

## Voices (${rows.length}, ${(total / 1073741824).toFixed(1)} GB if all are used)

| Language | Voice | Gender | Quality | Speakers | Download | License | Key |
| --- | --- | --- | --- | --- | --- | --- | --- |
${rows.join("\n")}

## Not offered (${excluded.length})

| Voice | Why |
| --- | --- |
${excluded.join("\n")}
`;
}

/** The voice's license plus the terms it inherits from its base model. */
function licenseText(voice) {
    if (!voice.base)
        return voice.license;
    const inherited = BASE_LICENSES[voice.base];
    return `${voice.license}; fine-tuned from ${voice.base}${inherited ? ` (${inherited})` : ""}`;
}
