// Copies the browser runtimes of BlazorSpeech's Piper engine from node_modules
// into wwwroot/BlazorSpeechLibrary/piper/vendor. Run `npm ci` first (the .csproj does both automatically when
// the files are missing). Nothing here is downloaded at runtime: the browser
// loads these files from the app's own origin.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const modules = join(root, "node_modules");
const vendor = join(root, "wwwroot", "BlazorSpeechLibrary", "piper", "vendor");

const version = pkg => JSON.parse(readFileSync(join(modules, pkg, "package.json"), "utf8")).version;
const sha256 = file => createHash("sha256").update(readFileSync(file)).digest("hex");

rmSync(vendor, { recursive: true, force: true });
mkdirSync(join(vendor, "ort"), { recursive: true });
mkdirSync(join(vendor, "phonemize"), { recursive: true });

const files = [];
function copy(from, to) {
    copyFileSync(from, to);
    files.push(to);
}

// ONNX Runtime Web, WASM backend only. The bundle build embeds the Emscripten
// glue, so only the .wasm binary is fetched next to it.
const ortDist = join(modules, "onnxruntime-web", "dist");
copy(join(ortDist, "ort.wasm.bundle.min.mjs"), join(vendor, "ort", "ort.wasm.bundle.min.mjs"));
copy(join(ortDist, "ort-wasm-simd-threaded.wasm"), join(vendor, "ort", "ort-wasm-simd-threaded.wasm"));

// piper_phonemize (espeak-ng compiled to WASM). The upstream glue is a classic
// script; append an ES export so the module worker can import it.
const phonemizeBuild = join(modules, "@diffusionstudio", "piper-wasm", "build");
const glue = readFileSync(join(phonemizeBuild, "piper_phonemize.js"), "utf8");
const glueOut = join(vendor, "phonemize", "piper_phonemize.mjs");
writeFileSync(glueOut, `${glue}\nexport default createPiperPhonemize;\n`);
files.push(glueOut);
copy(join(phonemizeBuild, "piper_phonemize.wasm"), join(vendor, "phonemize", "piper_phonemize.wasm"));
copy(join(phonemizeBuild, "piper_phonemize.data"), join(vendor, "phonemize", "piper_phonemize.data"));

const manifest = {
    generatedBy: "tools/copy-vendor-assets.mjs",
    packages: {
        "onnxruntime-web": version("onnxruntime-web"),
        "@diffusionstudio/piper-wasm": version(join("@diffusionstudio", "piper-wasm"))
    },
    files: Object.fromEntries(files.map(f => [f.slice(vendor.length + 1).replaceAll("\\", "/"), sha256(f)]))
};
writeFileSync(join(vendor, "versions.json"), JSON.stringify(manifest, null, 2) + "\n");

for (const f of files) {
    if (!existsSync(f))
        throw new Error(`missing ${f}`);
}
console.log(`BlazorSpeech: copied ${files.length} Piper runtime files to wwwroot/BlazorSpeechLibrary/piper/vendor`);
