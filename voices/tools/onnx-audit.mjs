// onnx-audit.mjs – static checks of an ONNX model before its hash is pinned.
//
// Reads the protobuf directly (no dependencies) and reports what a hostile or
// broken model could use beyond plain tensor math:
//   - operators outside the standard ONNX domain (custom ops, contrib domains)
//   - tensors stored in external files (external_data / data_location)
//   - model-local functions
//   - files that are not a well-formed ModelProto
// Subgraphs (If/Loop/Scan attributes) are checked too.
//
// Usage as a module: auditOnnx(bytes) → { ok, problems[], ops: Map, opsets[] }
// Usage as a script: node onnx-audit.mjs <file.onnx>...

import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const STANDARD_DOMAINS = new Set(["", "ai.onnx"]);
const MAX_DEPTH = 64;

class Reader {
    constructor(bytes, start = 0, end = bytes.length) {
        this.b = bytes;
        this.pos = start;
        this.end = end;
    }

    done() {
        return this.pos >= this.end;
    }

    varint() {
        let result = 0n;
        let shift = 0n;
        for (let i = 0; i < 10; i++) {
            if (this.pos >= this.end)
                throw new Error("truncated varint");
            const byte = this.b[this.pos++];
            result |= BigInt(byte & 0x7f) << shift;
            if (!(byte & 0x80))
                return result;
            shift += 7n;
        }
        throw new Error("varint too long");
    }

    /** Next field: { field, wire, start, end } for length-delimited, else { field, wire, value }. */
    next() {
        const tag = this.varint();
        const field = Number(tag >> 3n);
        const wire = Number(tag & 7n);
        if (field === 0)
            throw new Error("field number 0");
        switch (wire) {
            case 0:
                return { field, wire, value: this.varint() };
            case 1:
                this.skip(8);
                return { field, wire };
            case 2: {
                const length = this.varint();
                if (length > BigInt(this.end - this.pos))
                    throw new Error("length-delimited field runs past its message");
                const start = this.pos;
                this.pos += Number(length);
                return { field, wire, start, end: this.pos };
            }
            case 5:
                this.skip(4);
                return { field, wire };
            default:
                throw new Error(`unsupported wire type ${wire}`);
        }
    }

    skip(n) {
        if (this.pos + n > this.end)
            throw new Error("truncated field");
        this.pos += n;
    }
}

const decoder = new TextDecoder("utf-8", { fatal: true });
const text = (bytes, f) => decoder.decode(bytes.subarray(f.start, f.end));

export function auditOnnx(bytes) {
    const problems = [];
    const ops = new Map();
    const opsets = [];
    let nodes = 0;
    let initializers = 0;

    function tensor(start, end, where) {
        const r = new Reader(bytes, start, end);
        while (!r.done()) {
            const f = r.next();
            if (f.field === 13 && f.wire === 2)
                problems.push(`${where}: tensor refers to external data`);
            if (f.field === 14 && f.wire === 0 && f.value !== 0n)
                problems.push(`${where}: tensor data_location is not DEFAULT`);
        }
    }

    function attribute(start, end, where, depth) {
        const r = new Reader(bytes, start, end);
        while (!r.done()) {
            const f = r.next();
            if (f.wire !== 2)
                continue;
            if (f.field === 5)            // t: TensorProto
                tensor(f.start, f.end, where);
            else if (f.field === 10)      // tensors
                tensor(f.start, f.end, where);
            else if (f.field === 6 || f.field === 11)   // g / graphs: subgraph
                graph(f.start, f.end, `${where} subgraph`, depth + 1);
            else if (f.field === 22 || f.field === 23)  // sparse_tensor(s)
                problems.push(`${where}: sparse tensor attribute`);
        }
    }

    function node(start, end, depth) {
        const r = new Reader(bytes, start, end);
        let opType = "";
        let domain = "";
        const attrs = [];
        while (!r.done()) {
            const f = r.next();
            if (f.wire !== 2)
                continue;
            if (f.field === 4)
                opType = text(bytes, f);
            else if (f.field === 7)
                domain = text(bytes, f);
            else if (f.field === 5)
                attrs.push(f);
        }
        nodes++;
        const name = domain ? `${domain}::${opType}` : opType;
        ops.set(name, (ops.get(name) ?? 0) + 1);
        if (!STANDARD_DOMAINS.has(domain))
            problems.push(`operator ${name} is not in the standard ONNX domain`);
        for (const a of attrs)
            attribute(a.start, a.end, `node ${name}`, depth);
    }

    function graph(start, end, where, depth) {
        if (depth > MAX_DEPTH)
            throw new Error("subgraphs nested too deep");
        const r = new Reader(bytes, start, end);
        while (!r.done()) {
            const f = r.next();
            if (f.wire !== 2)
                continue;
            if (f.field === 1)
                node(f.start, f.end, depth);
            else if (f.field === 5) {
                initializers++;
                tensor(f.start, f.end, `${where} initializer`);
            } else if (f.field === 15)
                problems.push(`${where}: sparse initializer`);
        }
    }

    let sawGraph = false;
    try {
        const r = new Reader(bytes);
        while (!r.done()) {
            const f = r.next();
            if (f.field === 7 && f.wire === 2) {
                sawGraph = true;
                graph(f.start, f.end, "graph", 0);
            } else if (f.field === 8 && f.wire === 2) {
                const o = new Reader(bytes, f.start, f.end);
                let domain = "";
                let version = 0n;
                while (!o.done()) {
                    const g = o.next();
                    if (g.field === 1 && g.wire === 2)
                        domain = text(bytes, g);
                    else if (g.field === 2 && g.wire === 0)
                        version = g.value;
                }
                opsets.push(`${domain || "ai.onnx"}:${version}`);
                if (!STANDARD_DOMAINS.has(domain))
                    problems.push(`imports operator set '${domain}'`);
            } else if (f.field === 25 && f.wire === 2) {
                problems.push("defines model-local functions");
            }
        }
    } catch (err) {
        problems.push(`not a well-formed ONNX model: ${err.message}`);
    }
    if (!sawGraph)
        problems.push("no graph");
    if (sawGraph && nodes === 0)
        problems.push("graph has no nodes");

    return { ok: problems.length === 0, problems, ops, opsets, nodes, initializers };
}

function isMain() {
    try {
        return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
    } catch {
        return false;
    }
}

if (isMain()) {
    let failed = false;
    for (const path of process.argv.slice(2)) {
        const result = auditOnnx(readFileSync(path));
        const opList = [...result.ops].sort().map(([op, n]) => `${op}×${n}`).join(", ");
        console.log(`${path}: ${result.ok ? "ok" : "PROBLEMS"} (${result.nodes} nodes, ${result.initializers} initializers, opsets ${result.opsets.join(" ")})`);
        console.log(`  ops: ${opList}`);
        for (const p of result.problems)
            console.log(`  - ${p}`);
        failed ||= !result.ok;
    }
    process.exit(failed ? 1 : 0);
}
