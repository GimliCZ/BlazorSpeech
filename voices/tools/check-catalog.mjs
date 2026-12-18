// check-catalog.mjs – checks voices/catalog.json against rhasspy/piper-voices.
//
// Needs huggingface.co (or PIPER_VOICES_BASE_URL, like fetch-voice.mjs). At the
// catalog's revision, for every voice in the catalog:
//   - it must still be listed in voices.json (voices are removed, e.g. at a
//     speaker's request);
// and for every included voice, from its MODEL_CARD and <key>.onnx.json:
//   - no sign of non-free terms: a lessac, ryan or Hi-Fi CAPTAIN base,
//     "non-commercial"/"NC", or a license given only as "see URL";
//   - phoneme_type espeak (the only one BlazorSpeech's Piper engine supports);
//   - its espeak-ng voice is in the bundled espeak-ng data (when the Piper
//     runtime has been restored, i.e. the library was built once).
// Voices in voices.json that the catalog doesn't mention are listed as new.
// Exit code 1 when an included voice fails a check. The checks are a safety
// net, not a license review: read each MODEL_CARD before adding a voice.
//
// Usage: node voices/tools/check-catalog.mjs [--only <key>,<key>] [--root <repo root>]

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_BASE = "https://huggingface.co/rhasspy/piper-voices/resolve";

// Words in a MODEL_CARD that point at terms we can't ship. Matched case-insensitively.
export const RED_FLAGS = [
    { pattern: /\blessac\b/i, why: "fine-tuned from lessac (Blizzard 2013 terms)" },
    { pattern: /\bryan\b/i, why: "fine-tuned from ryan (RyanSpeech, CC BY-NC-SA 4.0)" },
    { pattern: /hi-?fi[ _-]?captain|\bhfc_/i, why: "Hi-Fi CAPTAIN (CC BY-NC-SA 4.0)" },
    { pattern: /non-?commercial|\bBY-NC\b|\bNC\b/i, why: "non-commercial terms" },
    { pattern: /see url/i, why: "license given only as \"see URL\"" }
];

export function redFlags(modelCard) {
    return RED_FLAGS.filter(f => f.pattern.test(modelCard)).map(f => f.why);
}

/** espeak-ng voices in the bundled data: the *_dict files listed in piper_phonemize.mjs. */
export function espeakVoices(phonemizeModule) {
    const names = new Set();
    for (const m of phonemizeModule.matchAll(/espeak-ng-data\/([A-Za-z0-9_-]+)_dict/g))
        names.add(m[1].toLowerCase());
    return names;
}

/** The dictionary an espeak voice name needs: "en-us" → "en", "cmn" → "cmn". */
export function espeakDict(voice) {
    const v = voice.toLowerCase();
    if (v === "cmn" || v.startsWith("cmn-") || v === "yue")
        return v.split("-")[0];
    return v.split(/[-_]/)[0];
}

async function main() {
    const args = process.argv.slice(2);
    const arg = name => {
        const i = args.indexOf(name);
        return i >= 0 ? args[i + 1] : undefined;
    };
    const root = arg("--root") ? resolve(arg("--root")) : resolve(dirname(fileURLToPath(import.meta.url)), "../..");
    const only = arg("--only")?.split(",").map(s => s.trim()).filter(Boolean);
    const catalog = JSON.parse(readFileSync(join(root, "voices", "catalog.json"), "utf8"));
    const base = (process.env.PIPER_VOICES_BASE_URL || DEFAULT_BASE).replace(/\/+$/, "");
    const rootUrl = `${base}/${encodeURIComponent(catalog.revision)}`;

    const phonemize = join(root, "BlazorSpeechLibrary", "wwwroot", "BlazorSpeechLibrary", "piper", "vendor", "phonemize", "piper_phonemize.mjs");
    const dicts = existsSync(phonemize) ? espeakVoices(readFileSync(phonemize, "utf8")) : null;
    if (!dicts)
        console.log("check-catalog: note: Piper runtime not restored (build BlazorSpeechLibrary once); espeak data not checked");

    const listed = JSON.parse(await text(`${rootUrl}/voices.json`));
    let failures = 0;
    const problem = (key, message) => {
        failures++;
        console.log(`FAIL ${key}: ${message}`);
    };

    for (const voice of catalog.voices) {
        if (only && !only.includes(voice.key))
            continue;
        const entry = listed[voice.key];
        if (!entry) {
            if (voice.status === "include")
                problem(voice.key, `not in voices.json at ${catalog.revision}`);
            else
                console.log(`note ${voice.key}: excluded, and no longer in voices.json`);
            continue;
        }
        if (voice.status !== "include")
            continue;
        const path = name => Object.keys(entry.files ?? {}).find(p => p.split("/").pop() === name);
        const cardPath = path("MODEL_CARD");
        const configPath = path(`${voice.key}.onnx.json`);
        if (!cardPath || !configPath) {
            problem(voice.key, "voices.json lists no MODEL_CARD or .onnx.json");
            continue;
        }
        const card = await text(`${rootUrl}/${cardPath}`);
        for (const why of redFlags(card))
            problem(voice.key, `MODEL_CARD: ${why}`);
        let config;
        try {
            config = JSON.parse(await text(`${rootUrl}/${configPath}`));
        } catch (err) {
            problem(voice.key, `.onnx.json: ${err.message}`);
            continue;
        }
        const type = config.phoneme_type ?? "espeak";
        if (type !== "espeak")
            problem(voice.key, `phoneme_type '${type}' (BlazorSpeech supports espeak only)`);
        const espeak = config.espeak?.voice;
        if (type === "espeak" && dicts && espeak && !dicts.has(espeakDict(espeak)))
            problem(voice.key, `espeak-ng voice '${espeak}' is not in the bundled espeak-ng data`);
        console.log(`ok   ${voice.key}: ${voice.license}`);
    }

    if (!only) {
        const known = new Set(catalog.voices.map(v => v.key));
        const fresh = Object.keys(listed).filter(k => !known.has(k)).sort();
        if (fresh.length)
            console.log(`\nNot in catalog.json yet (${fresh.length}): ${fresh.join(", ")}`);
    }
    console.log(failures ? `\ncheck-catalog: ${failures} problem(s)` : "\ncheck-catalog: all included voices pass");
    process.exit(failures ? 1 : 0);
}

async function text(url) {
    let lastError;
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            const response = await fetch(url, { redirect: "follow" });
            if (!response.ok)
                throw new Error(`HTTP ${response.status}`);
            return await response.text();
        } catch (err) {
            lastError = err;
            if (attempt < 3)
                await new Promise(r => setTimeout(r, 1000 * attempt));
        }
    }
    const u = new URL(url);
    u.username = u.password = u.search = "";
    console.error(`check-catalog: error: could not download ${u.href}: ${lastError?.cause?.message ?? lastError?.message}`);
    process.exit(2);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    await main();
