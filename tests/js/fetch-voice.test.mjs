// fetch-voice.test.mjs – voices/tools/fetch-voice.mjs against a local fake of
// the piper-voices repository. Run: node tests/js/fetch-voice.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "voices", "tools", "fetch-voice.mjs");
const key = "xx_XX-test-medium";
const files = {
    [`${key}.onnx`]: Buffer.from("model-bytes-0123456789"),
    [`${key}.onnx.json`]: Buffer.from('{"audio":{"sample_rate":22050}}'),
    MODEL_CARD: Buffer.from("# Model card\n\nLicense: CC0\n")
};
const md5 = data => createHash("md5").update(data).digest("hex");

// GET /<revision>/voices.json and /<revision>/xx/xx_XX/test/medium/<file>.
// Revision "bad" lists a wrong MD5 for the model.
let requests = 0;
const server = createServer((req, res) => {
    requests++;
    const [, revision, ...rest] = req.url.split("/");
    const path = rest.join("/");
    if (path === "voices.json") {
        const listed = {};
        for (const [name, data] of Object.entries(files))
            listed[`xx/xx_XX/test/medium/${name}`] = {
                size_bytes: data.length,
                md5_digest: revision === "bad" && name.endsWith(".onnx") ? "0".repeat(32) : md5(data)
            };
        res.end(JSON.stringify({ [key]: { key, files: listed } }));
        return;
    }
    const data = files[path.split("/").pop()];
    if (data && path.startsWith("xx/xx_XX/test/medium/")) {
        res.end(data);
        return;
    }
    res.statusCode = 404;
    res.end();
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const dir = mkdtempSync(join(tmpdir(), "fetch-voice-"));
const out = join(dir, "wwwroot", "voice");
const state = join(dir, "obj", "verified.json");
const license = join(dir, "obj", "LICENSE.md");
const template = join(dir, "VOICE-LICENSE.md");
writeFileSync(template, "# Licenses in this package\n");

// Async on purpose: the fake server runs in this process.
function run({ revision = "main", voiceKey = key, baseUrl = base } = {}) {
    return new Promise(resolve => {
        const child = spawn(process.execPath, [script, "--key", voiceKey, "--revision", revision, "--out", out,
            "--state", state, "--license-template", template, "--license-out", license],
            { env: { ...process.env, PIPER_VOICES_BASE_URL: baseUrl, NODE_USE_ENV_PROXY: "" } });
        let stdout = "", stderr = "";
        child.stdout.on("data", d => stdout += d);
        child.stderr.on("data", d => stderr += d);
        child.on("close", code => resolve({ code, stdout, stderr }));
    });
}
const model = join(out, `${key}.onnx`);
let passed = 0;
async function test(name, fn) {
    await fn();
    passed++;
    console.log(`ok - ${name}`);
}

try {
    await test("fresh download writes files, lock, state and license", async () => {
        const r = await run();
        assert.equal(r.code, 0, r.stderr);
        for (const [name, data] of Object.entries(files))
            assert.deepEqual(readFileSync(join(out, name)), data);
        const lock = JSON.parse(readFileSync(join(out, "voice.lock.json"), "utf8"));
        assert.equal(lock.key, key);
        assert.equal(lock.revision, "main");
        assert.equal(lock.source, "mirror of rhasspy/piper-voices");
        assert.ok(!JSON.stringify(lock).includes("127.0.0.1"), "lock must not record the mirror URL");
        assert.equal(Object.keys(JSON.parse(readFileSync(state, "utf8"))[key]).length, 3);
        const text = readFileSync(license, "utf8");
        assert.ok(text.startsWith("# Licenses in this package") && text.includes("License: CC0"));
    });

    await test("up to date: no request, no output", async () => {
        const before = requests;
        const r = await run();
        assert.equal(r.code, 0, r.stderr);
        assert.equal(requests, before);
        assert.equal(r.stdout, "");
    });

    await test("up to date works offline, also without state and license", async () => {
        rmSync(join(dir, "obj"), { recursive: true });
        const r = await run({ baseUrl: "http://127.0.0.1:1" });
        assert.equal(r.code, 0, r.stderr);
        assert.ok(existsSync(state) && readFileSync(license, "utf8").includes("License: CC0"));
    });

    await test("modified file (same size) is downloaded again", async () => {
        const data = Buffer.from(readFileSync(model));
        data[0] ^= 0xff;
        writeFileSync(model, data);
        const before = requests;
        const r = await run();
        assert.equal(r.code, 0, r.stderr);
        assert.ok(requests > before);
        assert.deepEqual(readFileSync(model), files[`${key}.onnx`]);
    });

    await test("deleted file is downloaded again", async () => {
        rmSync(model);
        const r = await run();
        assert.equal(r.code, 0, r.stderr);
        assert.deepEqual(readFileSync(model), files[`${key}.onnx`]);
    });

    await test("unknown key fails and leaves the voice alone", async () => {
        const r = await run({ voiceKey: "yy_YY-nobody-low" });
        assert.equal(r.code, 1);
        assert.match(r.stderr, /fetch-voice: error: voice 'yy_YY-nobody-low' is not listed/);
        assert.ok(existsSync(model));
    });

    await test("MD5 mismatch fails the build and writes no lock", async () => {
        const r = await run({ revision: "bad" });
        assert.equal(r.code, 1);
        assert.match(r.stderr, /fetch-voice: error: .*MD5 .* does not match voices\.json/);
        assert.ok(!existsSync(join(out, "voice.lock.json")));
    });

    await test("next good run recovers", async () => {
        const r = await run();
        assert.equal(r.code, 0, r.stderr);
        assert.ok(existsSync(join(out, "voice.lock.json")));
    });

    await test("bad arguments are rejected", async () => {
        assert.equal((await run({ revision: "../x" })).code, 1);
        assert.equal((await run({ voiceKey: "../x" })).code, 1);
    });
} finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
}
console.log(`ALL OK (${passed} tests)`);
