(function (root) {
  "use strict";

  // Faithful BigInt port of ChameleonUltra Crypto1 reader verification (server.py:_Crypto1).
  const FILTER_A = 0x9E98;
  const FILTER_B = 0xB48E;
  const FILTER_C = 0xEC57E80A;
  const LFSR_POLY = 0xE882B0AD621n;

  const EVEN_PARITY_U8 = new Uint8Array(256);
  const U8_TO_ODD4 = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    let bits = 0;
    let x = i;
    while (x) {
      bits ^= x & 1;
      x >>>= 1;
    }
    EVEN_PARITY_U8[i] = bits;
    U8_TO_ODD4[i] =
      ((i & 0x80) >>> 4) +
      ((i & 0x20) >>> 3) +
      ((i & 0x08) >>> 2) +
      ((i & 0x02) >>> 1);
  }

  function parity48(x) {
    const v = Number(((x >> 32n) ^ (x >> 16n) ^ x) & 0xFFFFn);
    return EVEN_PARITY_U8[((v >>> 8) ^ v) & 0xFF];
  }

  function prngNext(lfsr32, n = 1) {
    let x =
      (((lfsr32 & 0xFF) << 24) |
        ((lfsr32 & 0xFF00) << 8) |
        ((lfsr32 >>> 8) & 0xFF00) |
        (lfsr32 >>> 24)) >>> 0;
    for (let i = 0; i < n; i++) {
      const fb = EVEN_PARITY_U8[0x2D & (x >>> 16)];
      x = (((fb << 31) | (x >>> 1)) >>> 0);
    }
    return (
      (((x & 0xFF) << 24) |
        ((x & 0xFF00) << 8) |
        ((x >>> 8) & 0xFF00) |
        (x >>> 24)) >>> 0
    );
  }

  class Crypto1 {
    constructor(keyBytes) {
      let val = 0n;
      for (let i = keyBytes.length - 1; i >= 0; i--) {
        val = (val << 8n) | BigInt(keyBytes[i] & 0xFF);
      }
      this.lfsr = val;
    }

    _filter() {
      const s = this.lfsr;
      let f = (FILTER_B >>> U8_TO_ODD4[Number((s >> 8n) & 0xFFn)]) & 1;
      f |= ((FILTER_A >>> U8_TO_ODD4[Number((s >> 16n) & 0xFFn)]) & 1) << 1;
      f |= ((FILTER_A >>> U8_TO_ODD4[Number((s >> 24n) & 0xFFn)]) & 1) << 2;
      f |= ((FILTER_B >>> U8_TO_ODD4[Number((s >> 32n) & 0xFFn)]) & 0x1) << 3;
      f |= ((FILTER_A >>> U8_TO_ODD4[Number((s >> 40n) & 0xFFn)]) & 1) << 4;
      return (FILTER_C >>> f) & 1;
    }

    _byte(byteIn, encrypted) {
      let out = 0;
      for (let i = 0; i < 8; i++) {
        const ob = this._filter();
        const fb = parity48(LFSR_POLY & this.lfsr) ^ ((byteIn >>> i) & 1) ^ (encrypted ? ob : 0);
        this.lfsr = (BigInt(fb) << 47n) | (this.lfsr >> 1n);
        out |= ob << i;
      }
      return out & 0xFF;
    }

    u32(value, encrypted = false) {
      const v = value >>> 0;
      let out = 0;
      out |= this._byte((v >>> 24) & 0xFF, encrypted) << 24;
      out |= this._byte((v >>> 16) & 0xFF, encrypted) << 16;
      out |= this._byte((v >>> 8) & 0xFF, encrypted) << 8;
      out |= this._byte(v & 0xFF, encrypted);
      return out >>> 0;
    }
  }

  function u32be(bytes) {
    return (((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0);
  }

  function hexToBytes(hex) {
    const clean = String(hex || "").replace(/[^0-9a-fA-F]/g, "");
    const out = new Uint8Array(clean.length >> 1);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  function bytesToHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0").toUpperCase()).join("");
  }

  function mfkey32ReaderHasKey(uid, nt, nrEnc, arEnc, keyBytes) {
    const s = new Crypto1(keyBytes);
    s.u32((uid ^ nt) >>> 0, false);
    s.u32(nrEnc >>> 0, true);
    const ks2 = s.u32(0, false);
    return ((arEnc ^ ks2) >>> 0) === prngNext(nt >>> 0, 64);
  }

  async function yieldMainThread() {
    if (typeof globalThis.scheduler === "object" && globalThis.scheduler && typeof globalThis.scheduler.yield === "function") {
      await globalThis.scheduler.yield();
    } else {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  let worker = null;
  let workerBroken = false;
  let directWasmPromise = null;
  let seq = 0;
  const inflight = new Map();

  async function getDirectWasm() {
    if (!directWasmPromise) {
      directWasmPromise = import("./wasm/mf_solvers.js?v=51").then((m) => m.default());
    }
    return directWasmPromise;
  }

  function wasmBytesToHexKeys(wasm, ptr, count) {
    if (!count || count <= 0) return [];
    const u8 = wasm.HEAPU8;
    const seen = new Set();
    const out = [];
    for (let i = 0; i < count; i++) {
      let hex = "";
      const base = ptr + i * 6;
      for (let j = 0; j < 6; j++) {
        hex += u8[base + j].toString(16).padStart(2, "0").toUpperCase();
      }
      if (!seen.has(hex)) {
        seen.add(hex);
        out.push(hex);
      }
    }
    return out;
  }

  async function runDirectWasm(action, payload) {
    await yieldMainThread();
    const wasm = await getDirectWasm();
    if (action === "warmup") {
      return { ready: true, direct: true };
    }
    if (action === "mfkey32v2") {
      const { uid, nt0, nr0, ar0, nt1, nr1, ar1 } = payload;
      const outPtr = wasm._malloc(6);
      if (!outPtr) throw new Error("WASM OOM");
      try {
        const ok = wasm._solve_mfkey32v2(
          uid >>> 0,
          nt0 >>> 0,
          nr0 >>> 0,
          ar0 >>> 0,
          nt1 >>> 0,
          nr1 >>> 0,
          ar1 >>> 0,
          outPtr,
        );
        return ok ? wasmBytesToHexKeys(wasm, outPtr, 1)[0] || null : null;
      } finally {
        wasm._free(outPtr);
      }
    }
    if (action === "nested") {
      const { uid, dist, samples, maxKeys = 50 } = payload;
      const count = Array.isArray(samples) ? samples.length : 0;
      if (count === 0) return [];
      const triPtr = wasm._malloc(count * 3 * 4);
      const outPtr = wasm._malloc(maxKeys * 6);
      if (!triPtr || !outPtr) {
        if (triPtr) wasm._free(triPtr);
        if (outPtr) wasm._free(outPtr);
        throw new Error("WASM OOM");
      }
      try {
        const u32 = wasm.HEAPU32;
        const base = triPtr >>> 2;
        for (let i = 0; i < count; i++) {
          const s = samples[i];
          u32[base + i * 3 + 0] = (s.nt1 ?? s[0]) >>> 0;
          u32[base + i * 3 + 1] = (s.nt2 ?? s[1]) >>> 0;
          u32[base + i * 3 + 2] = (s.par ?? s[2]) >>> 0;
        }
        const found = wasm._solve_nested(uid >>> 0, dist >>> 0, triPtr, count, outPtr, maxKeys | 0);
        return wasmBytesToHexKeys(wasm, outPtr, found);
      } finally {
        wasm._free(triPtr);
        wasm._free(outPtr);
      }
    }
    if (action === "staticnested") {
      const { uid, keyType, samples, maxKeys = 50 } = payload;
      const count = Array.isArray(samples) ? samples.length : 0;
      if (count === 0) return [];
      const pairPtr = wasm._malloc(count * 2 * 4);
      const outPtr = wasm._malloc(maxKeys * 6);
      if (!pairPtr || !outPtr) {
        if (pairPtr) wasm._free(pairPtr);
        if (outPtr) wasm._free(outPtr);
        throw new Error("WASM OOM");
      }
      try {
        const u32 = wasm.HEAPU32;
        const base = pairPtr >>> 2;
        for (let i = 0; i < count; i++) {
          const s = samples[i];
          u32[base + i * 2 + 0] = (s.nt1 ?? s[0]) >>> 0;
          u32[base + i * 2 + 1] = (s.nt2 ?? s[1]) >>> 0;
        }
        const found = wasm._solve_staticnested(uid >>> 0, keyType >>> 0, pairPtr, count, outPtr, maxKeys | 0);
        return wasmBytesToHexKeys(wasm, outPtr, found);
      } finally {
        wasm._free(pairPtr);
        wasm._free(outPtr);
      }
    }
    if (action === "darkside") {
      const { uid, samples, maxKeys = 64 } = payload;
      const count = Array.isArray(samples) ? samples.length : 0;
      if (count === 0) return [];
      const triPtr = wasm._malloc(count * 3 * 4);
      const u64Ptr = wasm._malloc(count * 2 * 8);
      const outPtr = wasm._malloc(maxKeys * 6);
      if (!triPtr || !u64Ptr || !outPtr) {
        if (triPtr) wasm._free(triPtr);
        if (u64Ptr) wasm._free(u64Ptr);
        if (outPtr) wasm._free(outPtr);
        throw new Error("WASM OOM");
      }
      try {
        const u32 = wasm.HEAPU32;
        const u64 = wasm.HEAPU64;
        const base32 = triPtr >>> 2;
        const base64 = u64Ptr >>> 3;
        for (let i = 0; i < count; i++) {
          const s = samples[i];
          u32[base32 + i * 3 + 0] = s.nt1 >>> 0;
          u32[base32 + i * 3 + 1] = s.nr >>> 0;
          u32[base32 + i * 3 + 2] = s.ar >>> 0;
          u64[base64 + i * 2 + 0] = BigInt(s.ks1);
          u64[base64 + i * 2 + 1] = BigInt(s.par);
        }
        const found = wasm._solve_darkside(uid >>> 0, triPtr, u64Ptr, count, outPtr, maxKeys | 0);
        return wasmBytesToHexKeys(wasm, outPtr, found);
      } finally {
        wasm._free(triPtr);
        wasm._free(u64Ptr);
        wasm._free(outPtr);
      }
    }
    if (action === "rf08s_filter") {
      const { uid, ntA, ntEncA, parErrA, ntB, ntEncB, parErrB, side = 1, maxKeys = 65536 } = payload;
      const outPtr = wasm._malloc(maxKeys * 6);
      if (!outPtr) throw new Error("WASM OOM");
      try {
        const found = wasm._solve_rf08s_filter(
          uid >>> 0,
          ntA >>> 0,
          ntEncA >>> 0,
          parErrA >>> 0,
          ntB >>> 0,
          ntEncB >>> 0,
          parErrB >>> 0,
          side >>> 0,
          outPtr,
          maxKeys | 0,
        );
        return wasmBytesToHexKeys(wasm, outPtr, found);
      } finally {
        wasm._free(outPtr);
      }
    }
    if (action === "rf08s_1key") {
      const { uid, ntKnown, keyKnownHex, ntTarget, ntEncTarget, parErrTarget, maxKeys = 256 } = payload;
      const keyBytes = hexToBytes(keyKnownHex);
      if (keyBytes.length !== 6) throw new Error("Invalid known key length");
      const keyPtr = wasm._malloc(6);
      const outPtr = wasm._malloc(maxKeys * 6);
      if (!keyPtr || !outPtr) {
        if (keyPtr) wasm._free(keyPtr);
        if (outPtr) wasm._free(outPtr);
        throw new Error("WASM OOM");
      }
      try {
        wasm.HEAPU8.set(keyBytes, keyPtr);
        const found = wasm._solve_rf08s_1key(
          uid >>> 0,
          ntKnown >>> 0,
          keyPtr,
          ntTarget >>> 0,
          ntEncTarget >>> 0,
          parErrTarget >>> 0,
          outPtr,
          maxKeys | 0,
        );
        return wasmBytesToHexKeys(wasm, outPtr, found);
      } finally {
        wasm._free(keyPtr);
        wasm._free(outPtr);
      }
    }
    throw new Error(`Unknown solver action: ${action}`);
  }

  function ensureWorker() {
    if (worker) return worker;
    if (workerBroken || typeof Worker !== "function") {
      throw new Error("Web Worker unavailable");
    }
    worker = new Worker("./solver-worker.js?v=51", { type: "module" });
    worker.addEventListener("message", (ev) => {
      const { id, ok, result, error } = ev.data || {};
      const entry = inflight.get(id);
      if (!entry) return;
      inflight.delete(id);
      if (entry.timer) clearTimeout(entry.timer);
      if (ok) entry.resolve(result);
      else entry.reject(new Error(error || "WASM solver error"));
    });
    worker.addEventListener("error", (ev) => {
      workerBroken = true;
      const err = new Error(ev.message || "WASM solver worker failed");
      for (const entry of inflight.values()) {
        if (entry.timer) clearTimeout(entry.timer);
        entry.reject(err);
      }
      inflight.clear();
      worker = null;
    });
    return worker;
  }

  async function callWorker(action, payload) {
    if (workerBroken) {
      return runDirectWasm(action, payload);
    }
    try {
      const w = ensureWorker();
      const id = ++seq;
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          inflight.delete(id);
          workerBroken = true;
          try { worker?.terminate(); } catch (_) {}
          worker = null;
          reject(new Error("WASM worker startup timeout"));
        }, action === "warmup" ? 5000 : 120000);
        inflight.set(id, { resolve, reject, timer });
        w.postMessage({ id, action, payload });
      });
    } catch (_) {
      workerBroken = true;
      return runDirectWasm(action, payload);
    }
  }

  function mf1BlockSector(block) {
    return block < 128 ? (block >> 2) : 32 + ((block - 128) >> 4);
  }

  async function solveMfkey32Records(records, dictBytesList, { maxPairs = 500, solvePairFn = null } = {}) {
    const known = Array.isArray(dictBytesList) ? dictBytesList.slice() : [];
    const recovered = new Map();
    const groups = new Map();
    const seen = new Set();

    for (const r of records || []) {
      const tup = `${r.block}|${r.is_key_b ? 1 : 0}|${bytesToHex(r.uid)}|${bytesToHex(r.nt)}|${bytesToHex(r.nr)}|${bytesToHex(r.ar)}`;
      if (seen.has(tup)) continue;
      seen.add(tup);
      const gk = `${r.block}:${r.is_key_b ? 1 : 0}`;
      if (!groups.has(gk)) groups.set(gk, []);
      groups.get(gk).push(r);
    }

    const sortedGroups = Array.from(groups.entries()).sort((a, b) => {
      const [ba, ka] = a[0].split(":").map(Number);
      const [bb, kb] = b[0].split(":").map(Number);
      return ba !== bb ? ba - bb : ka - kb;
    });

    const solvePair = solvePairFn || ((a, b) => callWorker("mfkey32v2", {
      uid: u32be(a.uid),
      nt0: u32be(a.nt),
      nr0: u32be(a.nr),
      ar0: u32be(a.ar),
      nt1: u32be(b.nt),
      nr1: u32be(b.nr),
      ar1: u32be(b.ar),
    }));

    let deadline = typeof performance !== "undefined" ? performance.now() + 45 : 0;

    for (const [gk, recs] of sortedGroups) {
      const [block, isKbNum] = gk.split(":").map(Number);
      const pos = mf1BlockSector(block) * 2 + isKbNum;
      if (recovered.has(pos)) continue;

      let foundKey = null;
      for (const k of known) {
        if (recs.every((r) => mfkey32ReaderHasKey(u32be(r.uid), u32be(r.nt), u32be(r.nr), u32be(r.ar), k))) {
          foundKey = k;
          break;
        }
        if (typeof performance !== "undefined" && performance.now() >= deadline) {
          await yieldMainThread();
          deadline = performance.now() + 45;
        }
      }

      if (!foundKey) {
        let pairs = 0;
        outer:
        for (let i = 0; i < recs.length; i++) {
          for (let j = i + 1; j < recs.length; j++) {
            if (pairs >= maxPairs) break outer;
            pairs++;
            const candHex = await solvePair(recs[i], recs[j]);
            if (candHex) {
              const candBytes = hexToBytes(candHex);
              if (recs.every((r) => mfkey32ReaderHasKey(u32be(r.uid), u32be(r.nt), u32be(r.nr), u32be(r.ar), candBytes))) {
                foundKey = candBytes;
                known.push(candBytes);
                break outer;
              }
            }
          }
        }
      }

      if (foundKey) {
        recovered.set(pos, foundKey);
      }
    }
    return recovered;
  }

  const api = {
    Crypto1,
    prngNext,
    mfkey32ReaderHasKey,
    solveMfkey32Records,
    hexToBytes,
    bytesToHex,
    u32be,
    warmup: () => callWorker("warmup", {}),
    solveMfkey32Pair: (params) => callWorker("mfkey32v2", params),
    solveNested: (params) => callWorker("nested", params),
    solveStaticNested: (params) => callWorker("staticnested", params),
    solveDarkside: (params) => callWorker("darkside", params),
    solveRf08sFilter: (params) => callWorker("rf08s_filter", params),
    solveRf08s1Key: (params) => callWorker("rf08s_1key", params),
  };

  if (typeof window !== "undefined") {
    window.ChameleonSolver = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
