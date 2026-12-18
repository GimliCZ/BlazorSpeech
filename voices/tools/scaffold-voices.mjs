// scaffold-voices.mjs – turns voices/catalog.json into voice packages.
//
// catalog.json is the one list of Piper voices this repository ships (and of
// those it deliberately does not, with the reason). For every voice with
// "status": "include" this writes:
//   voices/packages/<id>/BlazorSpeech.Voice.<id>.csproj
//   voices/packages/<id>/wwwroot/BlazorSpeech.Voice.<id>.lib.module.js
// (<id> = the key without diacritics; voices/packages holds nothing else)
// and regenerates from the same list:
//   voices/BlazorSpeech.Voices.sln          every voice project + the library
//   voices/VOICES.md                        table of voices and licenses
//   voices/Directory.Build.props            default PiperVoicesRevision = "revision"
//   BlazorSpeechExample/BlazorSpeechExample.csproj, between the
//   "voices:begin" / "voices:end" markers: the voices marked "example": true,
//   or every voice when built with -p:ExampleVoices=all
//   BlazorSpeech.sln: the "example": true voices, in the "voices" folder (with
//   `dotnet sln`; Rider and Visual Studio restore only projects in the
//   solution, so a referenced project missing there fails with NU1105)
// A folder of a voice that is no longer included is reported; --prune
// deletes it. Files are only written when their content changes, so a second
// run is a no-op. Runs offline: licenses are checked by check-catalog.mjs.
//
// Usage: node voices/tools/scaffold-voices.mjs [--prune] [--root <repo root>]

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const KEY_PATTERN = /^([a-z]{2,3})_([A-Z]{2})-([\p{Ll}\p{N}_]+)-(x_low|low|medium|high)$/u;
// Folder and package id: the key without diacritics (NuGet ids are ASCII), e.g. pt_PT-tugão-medium → pt_PT-tugao-medium.
const ID_PATTERN = /^[a-z]{2,3}_[A-Z]{2}-[a-z0-9_]+-(x_low|low|medium|high)$/;
const PROJECT_TYPE = "{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}";
const LIBRARY_GUID = "{6D616EA4-D32B-4145-8176-1929A52411E5}";
const VERSION = "1.0.0-preview.1";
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
const prune = args.includes("--prune");
const rootArg = args.indexOf("--root");
const root = rootArg >= 0 ? resolve(args[rootArg + 1]) : resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const voicesDir = join(root, "voices");
const packagesDir = join(voicesDir, "packages");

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

for (const voice of included) {
    const project = `BlazorSpeech.Voice.${voice.id}`;
    write(join(packagesDir, voice.id, `${project}.csproj`), csproj(voice));
    write(join(packagesDir, voice.id, "wwwroot", `${project}.lib.module.js`), libModule(voice));
}
write(join(voicesDir, "BlazorSpeech.Voices.sln"), solution(included));
write(join(voicesDir, "VOICES.md"), voicesMd(entries, catalog.revision));
updateExample(included.filter(v => v.example), included);
updateRevision(catalog.revision);
updateMainSolution(included.filter(v => v.example));

// Folders of voices that are no longer included.
const keep = new Set(included.map(v => v.id));
for (const dir of existsSync(packagesDir) ? readdirSync(packagesDir, { withFileTypes: true }) : []) {
    if (!dir.isDirectory() || keep.has(dir.name) || !ID_PATTERN.test(dir.name))
        continue;
    if (!existsSync(join(packagesDir, dir.name, `BlazorSpeech.Voice.${dir.name}.csproj`)))
        continue;
    if (prune) {
        rmSync(join(packagesDir, dir.name), { recursive: true, force: true });
        changed++;
        console.log(`scaffold-voices: deleted voices/packages/${dir.name} (not included in catalog.json)`);
    } else {
        console.warn(`scaffold-voices: warning: voices/packages/${dir.name} is not included in catalog.json (run with --prune to delete it)`);
    }
}
// The layout before voices/packages: voices/<id>/ with a voice project in it.
for (const dir of readdirSync(voicesDir, { withFileTypes: true })) {
    if (dir.isDirectory() && ID_PATTERN.test(dir.name) && existsSync(join(voicesDir, dir.name, `BlazorSpeech.Voice.${dir.name}.csproj`)))
        console.warn(`scaffold-voices: warning: voices/${dir.name} is the old layout (voice projects live in voices/packages now): move or delete it`);
}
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
        v.id = v.key.normalize("NFD").replace(/\p{M}/gu, "");
        if (!ID_PATTERN.test(v.id))
            fail(`${v.key}: no ASCII package id can be made from this key`);
        if (seen.has(`id:${v.id}`))
            fail(`${v.key}: package id ${v.id} is taken by another voice`);
        seen.add(`id:${v.id}`);
        if (v.status === "include") {
            for (const field of ["name", "license"])
                if (typeof v[field] !== "string" || !v[field].trim())
                    fail(`${v.key}: an included voice needs "${field}"`);
            if (v.base && !Object.hasOwn(BASE_LICENSES, v.base))
                fail(`${v.key}: unknown base "${v.base}": add its license to BASE_LICENSES in scaffold-voices.mjs`);
            if (/["\\<>&]/.test(v.name))
                fail(`${v.key}: "name" must not contain quotes, backslashes or markup characters`);
        } else if (v.status === "exclude") {
            if (typeof v.reason !== "string" || !v.reason.trim())
                fail(`${v.key}: an excluded voice needs "reason"`);
            if (v.example)
                fail(`${v.key}: an excluded voice can't be in the example`);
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

/* ---------- generated files ---------- */

function csproj(voice) {
    const { tag, quality } = parts(voice.key);
    const lang = languageName(tag);
    const title = `BlazorSpeech voice: ${lang}, ${voice.name} (Piper, ${quality})`;
    const description = `Offline ${lang} voice ${voice.name} (Piper, ${quality} quality) for BlazorSpeech. `
        + "Registers itself with BlazorSpeech's Piper engine when Blazor starts and plays entirely in the browser, without network access. "
        + `Model license: ${licenseText(voice)}; see LICENSE.md, which includes the voice's MODEL_CARD.`;
    return `<Project Sdk="Microsoft.NET.Sdk.Razor">

    <!-- Generated from voices/catalog.json by voices/tools/scaffold-voices.mjs: edit the catalog, not this file. -->
    <PropertyGroup>
        <PiperVoiceKey>${voice.key}</PiperVoiceKey>
        <Version>${VERSION}</Version>
        <Title>${xml(title)}</Title>
        <Description>${xml(description)}</Description>
    </PropertyGroup>

</Project>
`;
}

function libModule(voice) {
    const { tag } = parts(voice.key);
    return `// Registers the Piper voice "${voice.key}" with BlazorSpeech when Blazor starts
// (Blazor JS initializer). Outside Blazor, import this module and call register().
// Generated from voices/catalog.json by voices/tools/scaffold-voices.mjs.
import { addPiperVoice } from "../BlazorSpeech/BlazorSpeechLibrary/piper/piper-provider.js";

const files = new URL("./voice/", import.meta.url);
let registered = false;

export function register() {
    if (registered)
        return;
    registered = true;
    addPiperVoice({
        key: ${JSON.stringify(voice.key)},
        name: ${JSON.stringify(`${voice.name} (Piper)`)},
        lang: ${JSON.stringify(tag)},
        modelUrl: new URL(${JSON.stringify(`${voice.key}.onnx`)}, files).href,
        configUrl: new URL(${JSON.stringify(`${voice.key}.onnx.json`)}, files).href
    });
}

// Blazor Web App
export function afterWebStarted() {
    register();
}

// Blazor Server / WebAssembly with blazor.server.js / blazor.webassembly.js
export function afterStarted() {
    register();
}
`;
}

/** A project GUID derived from the key, so the solution file is stable. */
function guid(text) {
    const h = createHash("sha256").update(`BlazorSpeech.Voice/${text}`).digest("hex").toUpperCase();
    return `{${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}}`;
}

function solution(voices) {
    const projects = [
        { name: "BlazorSpeechLibrary", path: "..\\BlazorSpeechLibrary\\BlazorSpeechLibrary.csproj", id: LIBRARY_GUID },
        ...voices.map(v => ({
            name: `BlazorSpeech.Voice.${v.id}`,
            path: `packages\\${v.id}\\BlazorSpeech.Voice.${v.id}.csproj`,
            id: guid(v.id)
        }))
    ];
    const lines = [
        "Microsoft Visual Studio Solution File, Format Version 12.00",
        "# Visual Studio Version 17",
        "VisualStudioVersion = 17.0.31903.59",
        "MinimumVisualStudioVersion = 10.0.40219.1"
    ];
    for (const p of projects)
        lines.push(`Project("${PROJECT_TYPE}") = "${p.name}", "${p.path}", "${p.id}"`, "EndProject");
    lines.push("Global", "\tGlobalSection(SolutionConfigurationPlatforms) = preSolution");
    for (const c of ["Debug", "Release"])
        lines.push(`\t\t${c}|Any CPU = ${c}|Any CPU`);
    lines.push("\tEndGlobalSection", "\tGlobalSection(ProjectConfigurationPlatforms) = postSolution");
    for (const p of projects)
        for (const c of ["Debug", "Release"])
            lines.push(`\t\t${p.id}.${c}|Any CPU.ActiveCfg = ${c}|Any CPU`, `\t\t${p.id}.${c}|Any CPU.Build.0 = ${c}|Any CPU`);
    lines.push("\tEndGlobalSection", "\tGlobalSection(SolutionProperties) = preSolution",
        "\t\tHideSolutionNode = FALSE", "\tEndGlobalSection", "EndGlobal");
    return lines.join("\r\n") + "\r\n";
}

function voicesMd(voices, revision) {
    const cell = s => String(s ?? "").replaceAll("|", "\\|");
    const rows = voices.filter(v => v.status === "include").map(v => {
        const { tag, quality } = parts(v.key);
        return `| ${cell(languageName(tag))} | ${cell(v.name)} | ${cell(v.gender ?? "")} | ${quality} | ${cell(licenseText(v) + (v.note ? ` (note: ${v.note})` : ""))} | \`BlazorSpeech.Voice.${v.id}\` |`;
    });
    const excluded = voices.filter(v => v.status === "exclude")
        .map(v => `| \`${v.key}\` | ${cell(v.reason)} |`);
    return `# Piper voices

Generated from [catalog.json](catalog.json) by \`tools/scaffold-voices.mjs\`;
edit the catalog, not this file. Voices come from
[rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) at revision
\`${revision}\`. Each package's LICENSE.md holds the voice's full MODEL_CARD.

A voice fine-tuned from another model also carries that model's terms; the
license column names both (attribution is due for CC BY and CC BY-SA). A note
marks what the MODEL_CARD leaves open. Before publishing a package,
run \`node voices/tools/check-catalog.mjs\` (needs huggingface.co) and read the
MODEL_CARD yourself.

## Packaged voices (${rows.length})

| Language | Voice | Gender | Quality | License | Package |
| --- | --- | --- | --- | --- | --- |
${rows.join("\n")}

## Not packaged (${excluded.length})

| Voice | Why |
| --- | --- |
${excluded.join("\n")}
`;
}

function updateExample(exampleVoices, allVoices) {
    const path = join(root, "BlazorSpeechExample", "BlazorSpeechExample.csproj");
    const text = readFileSync(path, "utf8");
    const pattern = /( *)<!-- voices:begin[^>]*-->\r?\n[\s\S]*?<!-- voices:end -->/;
    const match = pattern.exec(text);
    if (!match)
        fail(`${path}: no <!-- voices:begin --> ... <!-- voices:end --> markers`);
    const indent = match[1];
    const refs = list => list.map(v => `${indent}    <ProjectReference Include="..\\voices\\packages\\${v.id}\\BlazorSpeech.Voice.${v.id}.csproj" />`);
    const block = [
        `${indent}<!-- voices:begin (generated from voices/catalog.json by voices/tools/scaffold-voices.mjs) -->`,
        `${indent}<!-- Default: the voices marked "example": true. -->`,
        `${indent}<ItemGroup Condition="'$(ExampleVoices)' != 'all'">`, ...refs(exampleVoices), `${indent}</ItemGroup>`,
        `${indent}<!-- dotnet run -p:ExampleVoices=all: every voice in the catalog (downloads a few GB on the first build). -->`,
        `${indent}<ItemGroup Condition="'$(ExampleVoices)' == 'all'">`, ...refs(allVoices), `${indent}</ItemGroup>`,
        `${indent}<!-- voices:end -->`].join("\n");
    write(path, text.replace(pattern, block));
}

/** The voice's license plus the terms it inherits from its base model. */
function licenseText(voice) {
    if (!voice.base)
        return voice.license;
    const inherited = BASE_LICENSES[voice.base];
    return `${voice.license}; fine-tuned from ${voice.base}${inherited ? ` (${inherited})` : ""}`;
}

function updateMainSolution(voices) {
    const sln = join(root, "BlazorSpeech.sln");
    if (!existsSync(sln))
        return;
    const dotnet = (...a) => {
        try {
            return execFileSync("dotnet", ["sln", sln, ...a], { encoding: "utf8" });
        } catch (err) {
            fail(err.code === "ENOENT"
                ? "dotnet is not on the PATH: BlazorSpeech.sln was not updated (everything else was)"
                : `dotnet sln ${a[0]} failed: ${err.stderr || err.message}`);
        }
    };
    const pattern = /^voices[\\/]packages[\\/]([^\\/]+)[\\/]BlazorSpeech\.Voice\.\1\.csproj$/;
    // voices/<id>/ is the layout before voices/packages: such entries are always stale.
    const oldLayout = /^voices[\\/]([^\\/]+)[\\/]BlazorSpeech\.Voice\.\1\.csproj$/;
    const lines = dotnet("list").split(/\r?\n/).map(l => l.trim());
    const listed = lines.map(l => pattern.exec(l)).filter(Boolean);
    const present = new Map(listed.map(m => [m[1], m[0]]));
    const wanted = new Set(voices.map(v => v.id));
    const stale = [...present].filter(([key]) => !wanted.has(key)).map(([, path]) => path)
        .concat(lines.filter(l => oldLayout.test(l)));
    const missing = voices.filter(v => !present.has(v.id))
        .map(v => join("voices", "packages", v.id, `BlazorSpeech.Voice.${v.id}.csproj`));
    if (stale.length) {
        dotnet("remove", ...stale.map(p => join(root, p)));
        changed++;
        console.log(`scaffold-voices: removed from BlazorSpeech.sln: ${stale.join(", ")}`);
    }
    if (missing.length) {
        dotnet("add", "--solution-folder", "voices", ...missing.map(p => join(root, p)));
        changed++;
        console.log(`scaffold-voices: added to BlazorSpeech.sln: ${missing.join(", ")}`);
    }
}

/** Default PiperVoicesRevision in voices/Directory.Build.props = the catalog's revision. */
function updateRevision(revision) {
    const path = join(voicesDir, "Directory.Build.props");
    const text = readFileSync(path, "utf8");
    const pattern = /(<PiperVoicesRevision Condition="'\$\(PiperVoicesRevision\)' == ''">)[^<]*(<\/PiperVoicesRevision>)/;
    if (!pattern.test(text))
        fail(`${path}: no default <PiperVoicesRevision>`);
    write(path, text.replace(pattern, `$1${revision}$2`));
}

function xml(s) {
    return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
