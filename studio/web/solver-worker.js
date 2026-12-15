// ES6 Web Worker running real C-to-WASM MIFARE Classic solvers off the main thread.
import initSolvers from "./wasm/mf_solvers.js";

let wasmPromise = null;

async function getWasm() {
  if (!wasmPromise) {
    wasmPromise = initSolvers();
  }
  return wasmPromise;
}

function bytesToHexKeys(wasm, ptr, count) {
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

self.addEventListener("message", async (ev) => {
  const { id, action, payload } = ev.data || {};
  try {
    const wasm = await getWasm();
    let result = null;

    if (action === "warmup") {
      result = { ready: true };
    } else if (action === "mfkey32v2") {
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
        result = ok ? bytesToHexKeys(wasm, outPtr, 1)[0] || null : null;
      } finally {
        wasm._free(outPtr);
      }
    } else if (action === "nested") {
      const { uid, dist, samples, maxKeys = 50 } = payload;
      const count = Array.isArray(samples) ? samples.length : 0;
      if (count === 0) {
        result = [];
      } else {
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
          result = bytesToHexKeys(wasm, outPtr, found);
        } finally {
          wasm._free(triPtr);
          wasm._free(outPtr);
        }
      }
    } else if (action === "staticnested") {
      const { uid, keyType, samples, maxKeys = 50 } = payload;
      const count = Array.isArray(samples) ? samples.length : 0;
      if (count === 0) {
        result = [];
      } else {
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
          result = bytesToHexKeys(wasm, outPtr, found);
        } finally {
          wasm._free(pairPtr);
          wasm._free(outPtr);
        }
      }
    } else if (action === "darkside") {
      const { uid, samples, maxKeys = 64 } = payload;
      const count = Array.isArray(samples) ? samples.length : 0;
      if (count === 0) {
        result = [];
      } else {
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
          result = bytesToHexKeys(wasm, outPtr, found);
        } finally {
          wasm._free(triPtr);
          wasm._free(u64Ptr);
          wasm._free(outPtr);
        }
      }
    } else if (action === "rf08s_filter") {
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
        result = bytesToHexKeys(wasm, outPtr, found);
      } finally {
        wasm._free(outPtr);
      }
    } else if (action === "rf08s_1key") {
      const { uid, ntKnown, keyKnownHex, ntTarget, ntEncTarget, parErrTarget, maxKeys = 256 } = payload;
      const cleanHex = String(keyKnownHex || "").replace(/[^0-9a-fA-F]/g, "").padStart(12, "0").slice(0, 12);
      const keyPtr = wasm._malloc(6);
      const outPtr = wasm._malloc(maxKeys * 6);
      if (!keyPtr || !outPtr) {
        if (keyPtr) wasm._free(keyPtr);
        if (outPtr) wasm._free(outPtr);
        throw new Error("WASM OOM");
      }
      try {
        for (let i = 0; i < 6; i++) {
          wasm.HEAPU8[keyPtr + i] = parseInt(cleanHex.slice(i * 2, i * 2 + 2), 16);
        }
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
        result = bytesToHexKeys(wasm, outPtr, found);
      } finally {
        wasm._free(keyPtr);
        wasm._free(outPtr);
      }
    } else {
      throw new Error(`Unknown solver action: ${action}`);
    }

    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err && err.message ? err.message : String(err) });
  }
});
