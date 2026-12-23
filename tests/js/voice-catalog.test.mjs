// voice-catalog.test.mjs – voices/tools/scaffold-voices.mjs, check-catalog.mjs and
// pin-voices.mjs on a temporary repository, against a local fake of piper-voices.
// Run: node tests/js/voice-catalog.test.mjs   (Node 18+; no dependencies)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const tools = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "voices", "tools");
const { redFlags, espeakVoices, espeakDict } = await import(join(tools, "check-catalog.mjs"));
const REV = "0123456789abcdef0123456789abcdef01234567";

function run(script, args, env = {}) {
    return new Promise(resolve => {
        const child = spawn(process.execPath, [join(tools, script), ...args], { env: { ...process.env, ...env } });
        let out = "";
        child.stdout.on("data", d => out += d);
        child.stderr.on("data", d => out += d);
        child.on("close", code => resolve({ code, out }));
    });
}

function makeRepo(voices, revision = REV) {
    const root = mkdtempSync(join(tmpdir(), "voice-catalog-"));
    mkdirSync(join(root, "voices"));
    writeFileSync(join(root, "voices", "catalog.json"), JSON.stringify({ revision, voices }));
    return root;
}

const pin = key => ({
    pinned: REV,
    path: `${key.slice(0, 2)}/${key.split("-")[0]}/x/medium/${key}`,
    model: { sha256: "a".repeat(64), size: 1000 },
    config: { sha256: "b".repeat(64), size: 10 }
});
const cs = { key: "cs_CZ-jirka-medium", name: "Jirka", status: "include", license: "CC0", base: "hifi_tts_92" };
const en = { key: "en_US-norman-medium", name: "Norman", status: "include", license: "Public domain" };
const bad = { key: "en_US-ryan-high", status: "exclude", reason: "NC" };
const pt = { key: "pt_PT-tugão-medium", name: "Tugão", status: "include", license: "CC0" };
const nb = { key: "no_NO-nvcc-medium", name: "NVCC", status: "include", license: "CC0" };
const pinned = v => ({ ...v, ...pin(v.key) });
const voiceList = root => join(root, "BlazorSpeechLibrary", "wwwroot", "BlazorSpeechLibrary", "piper", "piper-voices.js");

// ---------- scaffold-voices ----------
{
    const root = makeRepo([en, cs, bad, pt, nb].map(v => v.status === "include" ? pinned(v) : v));
    let r = await run("scaffold-voices.mjs", ["--root", root]);
    assert.equal(r.code, 0, r.out);
    const { PIPER_VOICES, PIPER_VOICES_BASE_URL } = await import(pathToFileURL(voiceList(root)).href);
    assert.equal(PIPER_VOICES_BASE_URL, `https://huggingface.co/rhasspy/piper-voices/resolve/${REV}/`, "pinned revision in the URL");
    assert.deepEqual(PIPER_VOICES.map(v => v.key), [cs.key, en.key, nb.key, pt.key], "included voices only, sorted");
    const jirka = PIPER_VOICES[0];
    assert.equal(jirka.name, "Jirka (Piper)");
    assert.equal(jirka.lang, "cs-CZ");
    assert.equal(jirka.license, "CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS)", "the base model's terms are named");
    assert.deepEqual(jirka.model, { sha256: "a".repeat(64), size: 1000 });
    assert.ok(Object.isFrozen(jirka) && Object.isFrozen(jirka.model), "the pinned list can't be changed at runtime");
    // Piper's "no" is Norwegian Bokmål, "nb" in browsers and OS voices
    assert.equal(PIPER_VOICES.find(v => v.key === nb.key).lang, "nb-NO");
    const md = readFileSync(join(root, "voices", "VOICES.md"), "utf8");
    assert.match(md, /## Voices \(4,/);
    assert.match(md, /`en_US-ryan-high` \| NC/);

    assert.equal(jirka.speakers, undefined, "one speaker: nothing to list");
    r = await run("scaffold-voices.mjs", ["--root", root]);
    assert.match(r.out, /0 file\(s\) changed/, "second run changes nothing");
    rmSync(root, { recursive: true, force: true });
}

// invalid catalogs are refused
for (const [voices, revision, why] of [
    [[{ ...pinned(cs), name: undefined }], REV, /needs "name"/],
    [[{ ...pinned(cs), name: 'Ji"rka' }], REV, /must not contain/],
    [[{ ...bad, reason: "" }], REV, /needs "reason"/],
    [[pinned(cs), pinned(cs)], REV, /listed twice/],
    [[pinned(cs), { ...pinned(en), name: "Jirka" }], REV, /already used by cs_CZ-jirka-medium/],
    [[{ ...pinned(cs), base: "lessac" }], REV, /unknown base "lessac"/],
    [[{ ...cs, key: "../evil" }], REV, /not a Piper voice key/],
    [[cs], REV, /not pinned/],
    [[{ ...pinned(cs), model: { sha256: "A".repeat(64), size: 1 } }], REV, /model needs sha256 and size/],
    [[{ ...pinned(cs), config: { sha256: "b".repeat(64), size: 0 } }], REV, /config needs sha256 and size/],
    [[{ ...pinned(cs), path: "cs/../../evil/cs_CZ-jirka-medium" }], REV, /relative piper-voices path/],
    [[{ ...pinned(cs), path: "cs/cs_CZ/jirka/medium/other" }], REV, /ending in the key/],
    [[{ ...pinned(cs), path: "cs/%2e%2e/%2e%2e/%2e%2e/%2e%2e/evil/repo/resolve/main/x/cs_CZ-jirka-medium" }], REV, /plain names/],
    [[{ ...pinned(cs), path: "http:evil.example/cs_CZ-jirka-medium" }], REV, /plain names/],
    [[{ ...pinned(cs), pinned: "f".repeat(40) }], REV, /not at the catalog's revision/],
    [[{ ...pinned(cs), speakers: ["a", 'b"'], defaultSpeaker: "a" }], REV, /"speakers" must be/],
    [[{ ...pinned(cs), speakers: ["a", "a"], defaultSpeaker: "a" }], REV, /"speakers" must be/],
    [[{ ...pinned(cs), speakers: ["a", "b"], defaultSpeaker: "c" }], REV, /"defaultSpeaker" must be/],
    [[pinned(cs)], "main", /full piper-voices commit id/]
]) {
    const root = makeRepo(voices, revision);
    const r = await run("scaffold-voices.mjs", ["--root", root]);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, why);
    rmSync(root, { recursive: true, force: true });
}

// ---------- check-catalog helpers ----------
assert.deepEqual(redFlags("Dataset: x\nLicense: CC0\nFine-tuned from: rdh"), []);
assert.equal(redFlags("Fine-tuned from U.S. English lessac (medium)").length, 1);
assert.equal(redFlags("License: CC BY-NC-SA 4.0").length, 1);
assert.equal(redFlags("License: See URL").length, 1);
assert.deepEqual(redFlags("License: CC0\n## Training\nSee URL"), [], "only the license line counts");
assert.deepEqual(redFlags("Base model for finetuning, replacing lessac."), []);
assert.equal(redFlags("Base: ryan (low)").length, 1);
assert.equal(redFlags("Fine-tuned from ja_JP-hi_fi_captain-medium").length, 1);
assert.equal(redFlags("For non commercial use only").length, 1);
assert.deepEqual(redFlags("Speaker: Bryan Park"), [], "no match inside a word");
const dicts = espeakVoices('{"filename":"/espeak-ng-data/cs_dict"},{"filename":"/espeak-ng-data/cmn_dict"},{"filename":"/espeak-ng-data/en_dict"}');
assert.deepEqual([...dicts].sort(), ["cmn", "cs", "en"]);
assert.equal(espeakDict("en-us"), "en");
assert.equal(espeakDict("cmn"), "cmn");
assert.equal(espeakDict("pt-br"), "pt");
assert.equal(espeakDict("nb"), "no", "nb uses the no dictionary");

// ---------- check-catalog against a fake piper-voices ----------
const cards = {
    [cs.key]: "License: CC0\nFine-tuned from hifi_tts_92",
    [en.key]: "License: public domain",
    "de_DE-lessacish-medium": "Fine-tuned from U.S. English lessac"
};
const configs = {
    [cs.key]: { espeak: { voice: "cs" } },
    [en.key]: { espeak: { voice: "en-us" } },
    "de_DE-lessacish-medium": { espeak: { voice: "de" } },
    "ja_JP-test-medium": { phoneme_type: "openjtalk" }
};
const dir = k => k.replace(/^(([a-z]+)_[A-Z]+)-([a-z_]+)-([a-z_]+)$/, "$2/$1/$3/$4");
const server = createServer((req, res) => {
    const [, revision, ...rest] = req.url.split("/");
    const path = decodeURIComponent(rest.join("/"));
    if (revision !== REV && revision !== "main") {
        res.statusCode = 404;
        return res.end();
    }
    if (path === "voices.json") {
        const listed = {};
        // main: en_US-norman-medium was removed upstream after the pinned revision
        for (const k of [...Object.keys(configs), "zz_ZZ-new-medium"].filter(k => revision === REV || k !== en.key))
            listed[k] = { key: k, files: { [`${dir(k)}/MODEL_CARD`]: {}, [`${dir(k)}/${k}.onnx.json`]: {} } };
        return res.end(JSON.stringify(listed));
    }
    const k = Object.keys(configs).find(k => path.startsWith(dir(k) + "/"));
    if (k && path.endsWith("MODEL_CARD"))
        return res.end(cards[k] ?? "License: CC0");
    if (k && path.endsWith(".onnx.json"))
        return res.end(JSON.stringify(configs[k]));
    res.statusCode = 404;
    res.end();
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const env = { PIPER_VOICES_BASE_URL: `http://127.0.0.1:${server.address().port}` };
try {
    let root = makeRepo([cs, bad]);
    let r = await run("check-catalog.mjs", ["--root", root], env);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /ok {3}cs_CZ-jirka-medium/);
    assert.match(r.out, /excluded, and no longer in voices.json/);
    assert.match(r.out, /Not in catalog.json yet \(4\): de_DE-lessacish-medium, en_US-norman-medium, ja_JP-test-medium, zz_ZZ-new-medium/);

    // started through a symlinked path: must still run (import.meta.url resolves symlinks, argv[1] doesn't)
    const link = join(root, "tools-link");
    symlinkSync(tools, link, "junction");
    r = await new Promise(resolve => {
        const child = spawn(process.execPath, [join(link, "check-catalog.mjs"), "--root", root], { env: { ...process.env, ...env } });
        let out = "";
        child.stdout.on("data", d => out += d);
        child.on("close", code => resolve({ code, out }));
    });
    assert.match(r.out, /ok {3}cs_CZ-jirka-medium/, "ran through the symlink: " + r.out);

    // --only: a key works, an unknown name fails
    r = await run("check-catalog.mjs", ["--root", root, "--only", "cs_CZ-jirka-medium"], env);
    assert.equal(r.code, 0, r.out);
    r = await run("check-catalog.mjs", ["--root", root, "--only", "xx_XX-nope-medium"], env);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /not in catalog.json: xx_XX-nope-medium/);
    rmSync(root, { recursive: true, force: true });

    // a voice removed from main since the pinned revision
    root = makeRepo([en]);
    r = await run("check-catalog.mjs", ["--root", root], env);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /FAIL en_US-norman-medium: removed from piper-voices main/);
    rmSync(root, { recursive: true, force: true });

    root = makeRepo([
        cs,
        { key: "de_DE-lessacish-medium", name: "X", status: "include", license: "CC0" },
        { key: "ja_JP-test-medium", name: "Y", status: "include", license: "CC0" },
        { key: "fr_FR-gone-medium", name: "Z", status: "include", license: "CC0" }]);
    r = await run("check-catalog.mjs", ["--root", root], env);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /FAIL de_DE-lessacish-medium: MODEL_CARD: fine-tuned from lessac/);
    assert.match(r.out, /FAIL ja_JP-test-medium: phoneme_type 'openjtalk'/);
    assert.match(r.out, /FAIL fr_FR-gone-medium: not in voices.json/);
    assert.match(r.out, /3 problem\(s\)/);
    assert.doesNotMatch(r.out, /ok {3}de_DE-lessacish-medium/, "no ok line after a FAIL");

    // espeak data check, with a restored runtime
    const vendor = join(root, "BlazorSpeechLibrary", "wwwroot", "BlazorSpeechLibrary", "piper", "vendor", "phonemize");
    mkdirSync(vendor, { recursive: true });
    writeFileSync(join(vendor, "piper_phonemize.mjs"), '"/espeak-ng-data/en_dict"');
    r = await run("check-catalog.mjs", ["--root", root, "--only", cs.key], env);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /espeak-ng voice 'cs' is not in the bundled espeak-ng data/);
    rmSync(root, { recursive: true, force: true });
} finally {
    server.close();
}

console.log("ALL OK");
