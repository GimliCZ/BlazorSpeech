#!/usr/bin/env node
// Starts BlazorSpeechExample on a free port, opens it in headless Chrome and
// runs commands from stdin, one per line. See SKILL.md next to this file.
//
//   node .claude/skills/run-blazorspeech/driver.mjs [--fake-voices] [--root <checkout>] <<'EOF'
//   say piper:cs_CZ-jirka-medium Dobrý den.
//   ss
//   EOF
//
// Exit code 1 when any command failed.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const option = (name, fallback) => {
    const i = args.indexOf(name);
    return i < 0 ? fallback : args[i + 1];
};
const root = resolve(option("--root", join(dirname(fileURLToPath(import.meta.url)), "../../..")));
const out = resolve(option("--out", "/tmp/blazorspeech"));
const fakeVoices = args.includes("--fake-voices");
mkdirSync(out, { recursive: true });

const sleep = ms => new Promise(done => setTimeout(done, ms));

async function until(what, timeoutMs, probe) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        const value = await probe();
        if (value)
            return value;
        if (Date.now() > deadline)
            throw new Error(`timed out after ${timeoutMs / 1000} s waiting for ${what}`);
        await sleep(100);
    }
}

function loadPlaywright() {
    const globalRoot = execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim();
    for (const base of [join(root, "x.js"), join(globalRoot, "x.js")]) {
        for (const name of ["playwright", "playwright-core"]) {
            try {
                return createRequire(base)(name);
            } catch (err) {
                if (err.code !== "MODULE_NOT_FOUND")
                    throw err;
            }
        }
    }
    throw new Error("Playwright not found: npm install -g playwright-core");
}

function freePort() {
    return new Promise((done, fail) => {
        const server = createServer().on("error", fail);
        server.listen(0, "127.0.0.1", () => {
            const { port } = server.address();
            server.close(() => done(port));
        });
    });
}

// ---- the app -------------------------------------------------------------

const url = `http://localhost:${await freePort()}`;
const serverLog = join(out, "server.log");
const log = openSync(serverLog, "w");
// Its own process group: `dotnet run` starts the app as a child, and killing
// only `dotnet run` would leave the app running.
const server = spawn("dotnet", ["run", "--project", join(root, "BlazorSpeechExample"), "--no-launch-profile", "--urls", url], {
    detached: true,
    stdio: ["ignore", log, log],
    env: { ...process.env, ASPNETCORE_ENVIRONMENT: "Development" }
});
let browser;
function stopServer() {
    try {
        process.kill(-server.pid, "SIGTERM");
    } catch {
        // Already gone.
    }
}
process.on("exit", stopServer);
for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => process.exit(130));

// ---- code that runs in the page before the app's own scripts ---------------

/** Records every Web Audio buffer played, so "it spoke" can be checked on the samples. */
function recordAudio() {
    const rec = globalThis.__rec = { chunks: [], reset() { this.chunks = []; } };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) {
        if (this.buffer)
            rec.chunks.push({ at: performance.now(), rate: this.buffer.sampleRate, samples: this.buffer.getChannelData(0).slice() });
        return start.apply(this, a);
    };
}

/** Headless Chrome on Linux has no voices of its own; these stand in for the browser's. */
function installFakeVoices() {
    const voice = (voiceURI, name, lang, localService) => ({ name, lang, localService, voiceURI, default: false });
    const voices = [
        voice("fake-cloud-en", "Fake Cloud English", "en-US", false),
        voice("fake-local-en", "Fake Local English", "en-US", true),
        voice("fake-local-cs", "Fake Local Czech", "cs-CZ", true)
    ];
    // The real class refuses a voice that isn't a SpeechSynthesisVoice.
    globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    const synth = new EventTarget();
    let timer = 0, current = null;
    Object.assign(synth, {
        speaking: false, pending: false, paused: false, spoken: [],
        getVoices: () => voices,
        speak(u) {
            current = u;
            synth.speaking = true;
            synth.spoken.push({ voice: u.voice?.name ?? null, text: u.text });
            setTimeout(() => u.onstart?.({}), 20);
            timer = setTimeout(() => { synth.speaking = false; u.onend?.({}); }, 500 + 20 * u.text.length);
        },
        cancel() {
            clearTimeout(timer);
            if (synth.speaking) {
                synth.speaking = false;
                current?.onerror?.({ error: "canceled" });
            }
        },
        pause() { synth.paused = true; },
        resume() { synth.paused = false; }
    });
    Object.defineProperty(globalThis, "speechSynthesis", { value: synth, configurable: true });
}

// ---- commands --------------------------------------------------------------

let page;
let shots = 0;
const errors = [];
const speakButton = () => page.locator(".actions .btn-primary");
const isSpeaking = async () => (await speakButton().innerText()).includes("Speaking");

async function open(path) {
    await page.goto(new URL(path, url).href);
    // The page is prerendered, and input before the circuit connects is silently
    // lost. The player shows its voice list, or the "No voices found" alert, only
    // once it is live ("No voices available" is already in the prerendered HTML);
    // the OBS page changes its status from "Loading…".
    const { pathname } = new URL(page.url());
    if (pathname === "/")
        await page.waitForSelector("select, .alert-danger", { timeout: 30_000 });
    else if (pathname === "/obs")
        await page.waitForFunction(() => !document.querySelector("#status").textContent.startsWith("Loading"), null, { timeout: 30_000 });
}

async function player() {
    if (new URL(page.url()).pathname !== "/")
        await open("/");
}

function saveWav(chunks, file) {
    const length = chunks.reduce((n, c) => n + c.samples.length, 0);
    const wav = Buffer.alloc(44 + 2 * length);
    const rate = chunks[0].rate;
    wav.write("RIFF", 0); wav.writeUInt32LE(36 + 2 * length, 4); wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(2 * rate, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
    wav.write("data", 36); wav.writeUInt32LE(2 * length, 40);
    let i = 44, sum = 0;
    for (const { samples } of chunks) {
        for (const s of samples) {
            sum += s * s;
            wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), i);
            i += 2;
        }
    }
    writeFileSync(file, wav);
    return { seconds: length / rate, rms: Math.sqrt(sum / length) };
}

let says = 0;
const commands = {
    /** voices [filter]: the voices in the player's list */
    async voices(filter = "") {
        await player();
        const list = await page.$$eval("optgroup option", os => os.map(o => `${o.value}  ${o.parentElement.label}  ${o.textContent}`));
        const hits = list.filter(v => v.toLowerCase().includes(filter.toLowerCase()));
        return [`${hits.length} of ${list.length} voices`, ...hits].join("\n");
    },

    /** say <voiceId|lang:TAG> <text>: speaks through the player and waits for the end */
    async say(rest) {
        const [, who, text] = rest.match(/^(\S+)\s+(.+)$/s) ?? [];
        if (!text)
            throw new Error("usage: say <voiceId|lang:TAG> <text>");
        await player();
        await page.fill("textarea", text);
        if (who.startsWith("lang:")) {
            if (await page.$("select"))
                await page.selectOption("select >> nth=0", "");
            await page.fill('input[type="text"]', who.slice(5));
        } else {
            await page.selectOption("select >> nth=0", who, { timeout: 5000 });
        }
        await page.evaluate(() => { __rec.reset(); if (speechSynthesis.spoken) speechSynthesis.spoken.length = 0; });
        const before = errors.length;
        const t0 = Date.now();
        await speakButton().click();
        await until("the first sound", 120_000, async () => {
            if (errors.length > before)
                throw new Error(errors.slice(before).join("; "));
            // Speaking clears an alert left from before; give that a moment to arrive.
            const alert = Date.now() - t0 > 2000 && await page.$(".alert-danger");
            if (alert)
                throw new Error(await alert.innerText());
            return isSpeaking();
        });
        const started = Date.now() - t0;
        await until("the end of speech", 180_000, async () => !(await isSpeaking()));
        const total = Date.now() - t0;
        const native = await page.evaluate(() => speechSynthesis.spoken ?? []);
        if (native.length)
            return `native voice "${native[0].voice}", start ${started} ms, total ${total} ms`;
        const chunks = await page.evaluate(() => __rec.chunks.map(c => ({ rate: c.rate, samples: Array.from(c.samples) })));
        if (!chunks.length)
            throw new Error("the player went through speaking, but no Web Audio was played");
        const file = join(out, `say-${++says}.wav`);
        const { seconds, rms } = saveWav(chunks, file);
        if (rms < 0.005)
            throw new Error(`the audio is silent (RMS ${rms.toFixed(4)}): ${file}`);
        return `piper, start ${started} ms, total ${total} ms, audio ${seconds.toFixed(1)} s, RMS ${rms.toFixed(3)} -> ${file}`;
    },

    /** obs: runs the automatic test at /obs and prints its table */
    async obs() {
        await open("/obs");
        await page.click("#start", { timeout: 30_000 });
        await page.waitForSelector("#saved", { timeout: 600_000 });
        const rows = await page.$$eval("#results tr", trs => trs.slice(1).map(tr => [...tr.cells].map(c => c.innerText)));
        const text = rows.map(([step, result, start, total, detail]) =>
            `${result.padEnd(6)} ${step.padEnd(34)} ${start.padStart(6)} ${total.padStart(6)}  ${detail.slice(0, 160)}`).join("\n");
        if (rows.some(r => r[1].startsWith("FAIL")))
            throw new Error(`the OBS test has failures\n${text}`);
        return text;
    },

    async nav(path) { await open(path || "/"); return page.url(); },
    async click(selector) { await page.click(selector, { timeout: 10_000 }); },
    async fill(rest) {
        const [, selector, value] = rest.match(/^(\S+)\s*(.*)$/s);
        await page.fill(selector, value, { timeout: 10_000 });
    },
    async text(selector) { return page.innerText(selector || "main", { timeout: 10_000 }); },
    async wait(selector) { await page.waitForSelector(selector, { timeout: 60_000 }); },
    async sleep(ms) { await sleep(Number(ms)); },
    async eval(js) { return JSON.stringify(await page.evaluate(js), null, 1); },
    /** ss [name]: screenshot of the whole page */
    async ss(name) {
        const file = join(out, `${name || `shot-${++shots}`}.png`);
        // Not fullPage: after a scroll it paints the sticky sidebar over the content,
        // and it cuts off the OBS page, which scrolls inside its own element.
        const size = page.viewportSize();
        const height = await page.evaluate(() => Math.max(...[document.documentElement, ...document.querySelectorAll("body, body *")].map(e => e.scrollHeight)));
        await page.setViewportSize({ width: size.width, height: Math.max(size.height, Math.min(height + 50, 6000)) });
        await page.evaluate(() => scrollTo(0, 0));
        await page.screenshot({ path: file });
        await page.setViewportSize(size);
        return file;
    },
    /** errors: page errors and failed requests since the last call */
    async errors() { return errors.splice(0).join("\n") || "none"; }
};

// ---- main --------------------------------------------------------------------

let failed = false;
try {
    await until(`the app at ${url}`, 180_000, async () => {
        if (server.exitCode !== null)
            throw new Error(`the app did not start:\n${readFileSync(serverLog, "utf8").slice(-3000)}`);
        return fetch(url).then(r => r.ok, () => false);
    });
    const chrome = process.env.CHROME ?? "/usr/bin/google-chrome";
    browser = await loadPlaywright().chromium.launch({
        executablePath: existsSync(chrome) ? chrome : undefined,
        args: ["--no-sandbox"]
    });
    page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on("console", m => m.type() === "error" && errors.push(`console: ${m.text()}`));
    page.on("pageerror", e => errors.push(`page: ${e.message}`));
    page.on("requestfailed", r => errors.push(`request: ${r.url()} ${r.failure()?.errorText}`));
    await page.addInitScript(recordAudio);
    if (fakeVoices)
        await page.addInitScript(installFakeVoices);
    await open("/");
    console.log(`ready: ${url} (server log ${serverLog})`);

    for await (const line of createInterface({ input: process.stdin })) {
        const [, name, rest] = line.trim().match(/^(\S*)\s*(.*)$/s);
        if (!name || name.startsWith("#"))
            continue;
        if (name === "quit")
            break;
        console.log(`> ${line.trim()}`);
        try {
            if (!Object.hasOwn(commands, name))
                throw new Error(`unknown command; known: ${Object.keys(commands).join(", ")}, quit`);
            console.log(await commands[name](rest) ?? "ok");
        } catch (err) {
            failed = true;
            console.log(`FAILED: ${err.message.split("\nCall log:")[0]}`);
        }
    }
} catch (err) {
    failed = true;
    console.error(err.message);
} finally {
    await browser?.close();
}
process.exit(failed ? 1 : 0);
