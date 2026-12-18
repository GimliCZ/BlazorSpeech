// voice-catalog.test.mjs – voices/tools/scaffold-voices.mjs and check-catalog.mjs
// on a temporary repository, check-catalog against a local fake of piper-voices.
// Run: node tests/js/voice-catalog.test.mjs   (Node 18+; no dependencies)
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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
    mkdirSync(join(root, "BlazorSpeechExample"));
    writeFileSync(join(root, "voices", "catalog.json"), JSON.stringify({ revision, voices }));
    writeFileSync(join(root, "voices", "Directory.Build.props"),
        `<Project><PropertyGroup><PiperVoicesRevision Condition="'$(PiperVoicesRevision)' == ''">main</PiperVoicesRevision></PropertyGroup></Project>\n`);
    writeFileSync(join(root, "BlazorSpeechExample", "BlazorSpeechExample.csproj"),
        "<Project>\n    <!-- voices:begin -->\n    <!-- voices:end -->\n</Project>\n");
    return root;
}

const cs = { key: "cs_CZ-jirka-medium", name: "Jirka", status: "include", example: true, license: "CC0", base: "hifi_tts_92" };
const en = { key: "en_US-norman-medium", name: "Norman", status: "include", license: "Public domain" };
const bad = { key: "en_US-ryan-high", status: "exclude", reason: "NC" };
const pt = { key: "pt_PT-tugão-medium", name: "Tugão", status: "include", license: "CC0" };
const nb = { key: "no_NO-nvcc-medium", name: "NVCC", status: "include", license: "CC0" };

// ---------- scaffold-voices ----------
{
    const root = makeRepo([en, cs, bad, pt, nb]);
    execFileSync("dotnet", ["new", "sln", "--format", "sln", "-n", "BlazorSpeech", "-o", root], { stdio: "ignore" });
    let r = await run("scaffold-voices.mjs", ["--root", root]);
    assert.equal(r.code, 0, r.out);
    const proj = readFileSync(join(root, "voices", "packages", cs.key, `BlazorSpeech.Voice.${cs.key}.csproj`), "utf8");
    assert.match(proj, /<PiperVoiceKey>cs_CZ-jirka-medium<\/PiperVoiceKey>/);
    assert.match(proj, /<Title>BlazorSpeech voice: Czech \(Czechia\), Jirka \(Piper, medium\)<\/Title>/);
    assert.match(proj, /Model license: CC0; fine-tuned from hifi_tts_92 \(CC BY 4\.0, Hi-Fi TTS\)/, "the base model's terms are named");
    // Piper's "no" is Norwegian Bokmål, "nb" in browsers and OS voices
    assert.match(readFileSync(join(root, "voices", "packages", nb.key, "wwwroot", `BlazorSpeech.Voice.${nb.key}.lib.module.js`), "utf8"), /lang: "nb-NO"/);
    const js = readFileSync(join(root, "voices", "packages", cs.key, "wwwroot", `BlazorSpeech.Voice.${cs.key}.lib.module.js`), "utf8");
    assert.match(js, /name: "Jirka \(Piper\)",\n\s+lang: "cs-CZ"/);
    assert.ok(!existsSync(join(root, "voices", "packages", bad.key)), "no project for an excluded voice");
    const sln = readFileSync(join(root, "voices", "BlazorSpeech.Voices.sln"), "utf8");
    assert.ok(sln.includes(`"BlazorSpeech.Voice.${cs.key}"`) && sln.includes(`"BlazorSpeech.Voice.${en.key}"`) && sln.includes('"BlazorSpeechLibrary"'));
    const example = readFileSync(join(root, "BlazorSpeechExample", "BlazorSpeechExample.csproj"), "utf8");
    const [byDefault, all] = example.split("ExampleVoices)' == 'all'");
    assert.ok(byDefault.includes(cs.key) && !byDefault.includes(en.key), "by default only example voices in the example app");
    assert.ok(all.includes(cs.key) && all.includes(en.key) && !all.includes(bad.key), "-p:ExampleVoices=all: every included voice");
    assert.ok(byDefault.includes("voices\\packages\\cs_CZ-jirka-medium\\"), "projects live in voices/packages");
    const mainSln = () => execFileSync("dotnet", ["sln", join(root, "BlazorSpeech.sln"), "list"], { encoding: "utf8" });
    assert.ok(mainSln().includes(cs.key) && !mainSln().includes(en.key), "example voices in BlazorSpeech.sln (NU1105 in Rider otherwise)");
    assert.match(readFileSync(join(root, "voices", "Directory.Build.props"), "utf8"), new RegExp(`>${REV}<`));
    const md = readFileSync(join(root, "voices", "VOICES.md"), "utf8");
    assert.match(md, /Packaged voices \(4\)/);
    // a key with diacritics: ASCII folder and package id, the real key for the files
    const ptProj = readFileSync(join(root, "voices", "packages", "pt_PT-tugao-medium", "BlazorSpeech.Voice.pt_PT-tugao-medium.csproj"), "utf8");
    assert.match(ptProj, /<PiperVoiceKey>pt_PT-tugão-medium<\/PiperVoiceKey>/);
    assert.match(readFileSync(join(root, "voices", "packages", "pt_PT-tugao-medium", "wwwroot", "BlazorSpeech.Voice.pt_PT-tugao-medium.lib.module.js"), "utf8"),
        /new URL\("pt_PT-tugão-medium.onnx", files\)/);
    assert.match(md, /`en_US-ryan-high` \| NC/);

    r = await run("scaffold-voices.mjs", ["--root", root]);
    assert.match(r.out, /0 file\(s\) changed/, "second run changes nothing");

    // an entry and a folder from the layout before voices/packages
    mkdirSync(join(root, "voices", "de_DE-old-medium"));
    writeFileSync(join(root, "voices", "de_DE-old-medium", "BlazorSpeech.Voice.de_DE-old-medium.csproj"), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>');
    execFileSync("dotnet", ["sln", join(root, "BlazorSpeech.sln"), "add", join(root, "voices", "de_DE-old-medium", "BlazorSpeech.Voice.de_DE-old-medium.csproj")], { stdio: "ignore" });
    r = await run("scaffold-voices.mjs", ["--root", root]);
    assert.match(r.out, /voices\/de_DE-old-medium is the old layout/);
    assert.ok(!mainSln().includes("de_DE-old-medium"), "old-layout entry removed from BlazorSpeech.sln");
    rmSync(join(root, "voices", "de_DE-old-medium"), { recursive: true, force: true });

    // A voice dropped from the catalog: warned, then deleted with --prune.
    writeFileSync(join(root, "voices", "catalog.json"), JSON.stringify({ revision: REV, voices: [{ ...cs, example: false }] }));
    r = await run("scaffold-voices.mjs", ["--root", root]);
    assert.match(r.out, /en_US-norman-medium is not included/);
    assert.ok(existsSync(join(root, "voices", "packages", en.key)));
    r = await run("scaffold-voices.mjs", ["--root", root, "--prune"]);
    assert.ok(!existsSync(join(root, "voices", "packages", en.key)), "pruned");
    assert.ok(!readFileSync(join(root, "voices", "BlazorSpeech.Voices.sln"), "utf8").includes(en.key));
    assert.ok(!mainSln().includes(cs.key), "a voice no longer in the example leaves BlazorSpeech.sln");
    rmSync(root, { recursive: true, force: true });
}

// invalid catalogs are refused
for (const [voices, revision, why] of [
    [[{ ...cs, name: undefined }], REV, /needs "name"/],
    [[{ ...cs, name: 'Ji"rka' }], REV, /must not contain/],
    [[{ ...bad, reason: "" }], REV, /needs "reason"/],
    [[{ ...bad, example: true }], REV, /can't be in the example/],
    [[cs, cs], REV, /listed twice/],
    [[cs, { ...en, name: "Jirka" }], REV, /already used by cs_CZ-jirka-medium/],
    [[{ ...cs, base: "lessac" }], REV, /unknown base "lessac"/],
    [[{ ...cs, key: "pt_PT-tugao-medium" }, { ...cs, key: "pt_PT-tugão-medium" }], REV, /is taken by another voice/],
    [[{ ...cs, key: "../evil" }], REV, /not a Piper voice key/],
    [[cs], "main", /full piper-voices commit id/]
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

    // --only: a package id works, an unknown name fails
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
