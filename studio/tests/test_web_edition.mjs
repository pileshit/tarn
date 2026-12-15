import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "../web");

const transportMod = require(path.join(WEB_DIR, "web-transport.js"));
const solverMod = require(path.join(WEB_DIR, "web-solver.js"));
const bridgeMod = require(path.join(WEB_DIR, "web-bridge.js"));
const createMfSolvers = (await import(path.join(WEB_DIR, "wasm/mf_solvers.js"))).default;

function hexToU8(hex) {
  return solverMod.hexToBytes(hex);
}

function u8ToHex(u8) {
  return solverMod.bytesToHex(u8);
}

function oddParity8(v) {
  let x = v & 0xFF;
  let p = 1;
  while (x) {
    p ^= x & 1;
    x >>>= 1;
  }
  return p & 1;
}

function makeMfkey32Record({ block, isKeyB, uid, nt, nrPlain, keyHex }) {
  const key = hexToU8(keyHex);
  const c = new solverMod.Crypto1(key);
  c.u32((uid ^ nt) >>> 0, false);
  const nrEnc = (nrPlain ^ c.u32(nrPlain >>> 0, true)) >>> 0;
  // Wait: in Crypto1.u32(nrEnc, true), the cipher feeds decrypted bit!
  // Check exact Crypto1 parity with mfkey32ReaderHasKey:
  // If we want arEnc = p64 ^ ks2 and nrEnc decoded via u32(nrEnc, true):
  // Let's re-run cleanly using raw cipher stream bits so nrEnc decrypts to nrPlain or just feed nrEnc=nrPlain as encrypted bytes:
  // Actually mfkey32ReaderHasKey passes nrEnc directly to s.u32(nrEnc, true) and checks arEnc ^ ks2 == prngNext(nt, 64).
  const c2 = new solverMod.Crypto1(key);
  c2.u32((uid ^ nt) >>> 0, false);
  const nrTest = nrPlain >>> 0;
  c2.u32(nrTest, true);
  const ks2 = c2.u32(0, false);
  const arEnc = (solverMod.prngNext(nt >>> 0, 64) ^ ks2) >>> 0;
  const toU8 = (val) => new Uint8Array([(val >>> 24) & 0xFF, (val >>> 16) & 0xFF, (val >>> 8) & 0xFF, val & 0xFF]);
  return {
    block,
    is_key_b: Boolean(isKeyB),
    uid: toU8(uid),
    nt: toU8(nt),
    nr: toU8(nrTest),
    ar: toU8(arEnc),
    uidU32: uid >>> 0,
    ntU32: nt >>> 0,
    nrU32: nrTest >>> 0,
    arU32: arEnc >>> 0,
  };
}

function runTests() {
  // 1. FrameStreamParser & LRC framing tests (including 20-byte BLE fragmentation + garbage resync)
  {
    const { buildFrame, calcLrc, FrameStreamParser } = transportMod;
    const f1 = buildFrame(1001, new Uint8Array([0x01, 0x02, 0x03, 0x04]));
    const f2 = buildFrame(1002, new Uint8Array([0xAA, 0xBB, 0xCC, 0xDD, 0xEE, 0xFF, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88]));
    assert.equal(f1[0], 0x11);
    assert.equal(f1[1], 0xEF);
    assert.equal(calcLrc(f1.subarray(2, 8)), f1[8]);

    // Corrupted LRC frame should be ignored cleanly
    const bad = buildFrame(1009, new Uint8Array([0x42]));
    bad[bad.length - 1] ^= 0xFF;

    const noise = new Uint8Array([0x00, 0xFF, 0x11, 0x00, 0x99]);
    const stream = new Uint8Array(noise.length + bad.length + f1.length + f2.length);
    let off = 0;
    stream.set(noise, off); off += noise.length;
    stream.set(bad, off); off += bad.length;
    stream.set(f1, off); off += f1.length;
    stream.set(f2, off);

    const parsed = [];
    const parser = new FrameStreamParser((frame) => parsed.push(frame));
    // Feed in 20-byte BLE chunks (also exercises frames split mid-header and mid-payload)
    for (let i = 0; i < stream.length; i += 7) {
      parser.push(stream.subarray(i, Math.min(stream.length, i + 7)));
    }
    assert.equal(parsed.length, 2, "Expected 2 valid frames after noise + bad LRC");
    assert.equal(parsed[0].cmd, 1001);
    assert.deepEqual(Array.from(parsed[0].data), [0x01, 0x02, 0x03, 0x04]);
    assert.equal(parsed[1].cmd, 1002);
    assert.equal(parsed[1].data.length, 14);

    // 490B CHECK_KEYS_OF_SECTORS response fragmented into 20B BLE chunks
    const resp490 = new Uint8Array(490);
    for (let i = 0; i < 490; i++) resp490[i] = (i * 17) & 0xFF;
    const bigFrame = buildFrame(2012, resp490);
    const bigParsed = [];
    const bigParser = new FrameStreamParser((fr) => bigParsed.push(fr));
    for (let i = 0; i < bigFrame.length; i += 20) {
      bigParser.push(bigFrame.slice(i, Math.min(bigFrame.length, i + 20)));
    }
    assert.equal(bigParsed.length, 1);
    assert.equal(bigParsed[0].cmd, 2012);
    assert.equal(bigParsed[0].data.length, 490);
    assert.deepEqual(Array.from(bigParsed[0].data), Array.from(resp490));
  }

  // 2. Access-bit decoding (matching NXP MF1S50/70 & card_intel.py)
  {
    const { decodeAccessBits, buildSafeMf1Block0, sanitizeMf1TrailerForWrite, formatDump, mf1SkipMask } = bridgeMod;

    // Factory transport FF 07 80 69 -> data=000 (cond 0), trailer=001 (cond 4)
    const factory = decodeAccessBits(hexToU8("FF078069"));
    assert.equal(factory.valid, true);
    assert.equal(factory.corrupted, false);
    assert.equal(factory.gpb_hex, "69");
    for (const blk of factory.blocks) {
      assert.equal(blk.bits, "000");
      assert.equal(blk.condition, 0);
      assert.equal(blk.is_transport, true);
      assert.equal(blk.read, "A|B");
      assert.equal(blk.write, "A|B");
    }
    assert.equal(factory.trailer.bits, "001");
    assert.equal(factory.trailer.condition, 4);
    assert.equal(factory.trailer.key_b_readable, true);
    assert.equal(factory.trailer.permanently_locked, false);

    // Production 7F 07 88 00 -> data=000 (cond 0), trailer=011 in C1C2C3 order (cond 6)
    const prod = decodeAccessBits(hexToU8("7F078800"));
    assert.equal(prod.valid, true);
    assert.equal(prod.trailer.bits, "011");
    assert.equal(prod.trailer.condition, 6);
    assert.equal(prod.trailer.key_b_readable, false);
    assert.equal(prod.trailer.permanently_locked, false);
    assert.equal(prod.trailer.key_b_write, "B");

    // Corrupted 00 00 00 00
    const bad = decodeAccessBits(hexToU8("00000000"));
    assert.equal(bad.valid, false);
    assert.equal(bad.corrupted, true);
    assert.equal(bad.trailer.permanently_locked, true);

    // buildSafeMf1Block0: 4-byte UID repairs BCC at byte 4
    const uid4 = hexToU8("11223344");
    const existing4 = new Uint8Array(16);
    existing4.set(uid4, 0);
    existing4[4] = 0xFF; // wrong BCC
    existing4[5] = 0x08;
    const b4 = buildSafeMf1Block0(uid4, hexToU8("0400"), 0x08, existing4);
    assert.equal(b4.repaired, true);
    assert.equal(b4.block0[4], 0x11 ^ 0x22 ^ 0x33 ^ 0x44);

    // buildSafeMf1Block0: 7-byte UID writes continuous UID0..6 and SAK at byte 7 (no BCC)
    const uid7 = hexToU8("04A1B2C3D4E5F6");
    const b7 = buildSafeMf1Block0(uid7, hexToU8("4400"), 0x08, null);
    assert.equal(u8ToHex(b7.block0.subarray(0, 7)), "04A1B2C3D4E5F6");
    assert.equal(b7.block0[7], 0x08);
    assert.equal(b7.block0[8], 0x44);
    assert.equal(b7.block0[9], 0x00);

    // sanitizeMf1TrailerForWrite
    const validTr = hexToU8("A1A2A3A4A5A67F078800B1B2B3B4B5B6");
    assert.equal(sanitizeMf1TrailerForWrite(validTr).repaired, false);
    const badTr = hexToU8("A1A2A3A4A5A600000000B1B2B3B4B5B6");
    const fixedTr = sanitizeMf1TrailerForWrite(badTr);
    assert.equal(fixedTr.repaired, true);
    assert.equal(u8ToHex(fixedTr.trailer.subarray(6, 10)), "FF078069");

    // mf1SkipMask(16): 32 bits clear, remaining 48 bits set
    const mask = mf1SkipMask(16);
    assert.equal(mask.length, 10);
    assert.deepEqual(Array.from(mask.subarray(0, 4)), [0, 0, 0, 0]);
    assert.deepEqual(Array.from(mask.subarray(4)), [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]);

    // formatDump redaction & needs_data_read heuristic
    const blocks = [];
    for (let s = 0; s < 16; s++) {
      for (let b = 0; b < 4; b++) {
        const arr = new Uint8Array(16);
        if (s === 0 && b === 0) arr.set([0x11, 0x22, 0x33, 0x44, 0x44, 0x08, 0x04, 0x00], 0);
        if (b === 3) {
          arr.set(s === 2 ? hexToU8("A1B2C3D4E5F6") : hexToU8("FFFFFFFFFFFF"), 0);
          arr.set(hexToU8("FF078069"), 6);
          arr.set(s === 2 ? hexToU8("A1B2C3D4E5F6") : hexToU8("FFFFFFFFFFFF"), 10);
        }
        blocks.push(arr);
      }
    }
    const dump = formatDump(0, blocks, { hfType: 1001 });
    assert.equal(dump.sectors[2].blocks[3].hex, null, "Trailer hex must be redacted");
    assert.equal(dump.needs_data_read, true, "Custom key with empty sector payload should flag needs_data_read");
    assert.equal(dump.custom_key_empty_sectors, 1);
  }

  // 3. i18n parity test (zh-CN vs en)
  {
    const i18nSrc = fs
      .readFileSync(path.join(WEB_DIR, "i18n.js"), "utf8")
      .replace("window.ChameleonI18n = {", "window.ChameleonI18n = { _dicts: DICT,");
    const sandbox = {
      window: { location: { search: "" } },
      localStorage: { getItem: () => null, setItem: () => {} },
      navigator: { language: "zh-CN" },
      document: { documentElement: { lang: "zh-CN" } },
    };
    vm.runInNewContext(i18nSrc, sandbox);
    const dicts = sandbox.window.ChameleonI18n._dicts;
    const zhKeys = Object.keys(dicts["zh-CN"]);
    const enKeys = Object.keys(dicts.en);
    const enSet = new Set(enKeys);
    const zhSet = new Set(zhKeys);
    const missEn = zhKeys.filter((k) => !enSet.has(k));
    const missZh = enKeys.filter((k) => !zhSet.has(k));
    assert.deepEqual(missEn, [], `Missing in en: ${missEn.join(", ")}`);
    assert.deepEqual(missZh, [], `Missing in zh-CN: ${missZh.join(", ")}`);
    console.log(`i18n parity OK (${zhKeys.length} keys in zh-CN and en)`);
  }

  // 3b. Protocol Command ID parity test against studio/server.py
  {
    const serverSrc = fs.readFileSync(path.resolve(__dirname, "../server.py"), "utf8");
    const serverCmds = {};
    for (const line of serverSrc.split(/\r?\n/)) {
      const m = line.match(/^(CMD_[A-Z0-9_]+)\s*=\s*(\d+)\s*$/);
      if (m) serverCmds[m[1]] = Number(m[2]);
    }
    const bridgeCmds = bridgeMod.CMD_IDS;
    assert.ok(bridgeCmds && Object.keys(bridgeCmds).length > 30, "CMD_IDS must be exported");
    assert.equal(bridgeCmds.CMD_GET_APP_VERSION, 1000);
    assert.equal(bridgeCmds.CMD_CHANGE_MODE, 1001);
    assert.equal(bridgeCmds.CMD_GET_DEVICE_MODE, 1002);
    assert.equal(bridgeCmds.CMD_SET_SLOT_ACTIVATED, 1003);
    assert.equal(bridgeCmds.CMD_SET_SLOT_TAG_TYPE, 1004);
    assert.equal(bridgeCmds.CMD_SET_SLOT_DATA_DEFAULT, 1005);
    assert.equal(bridgeCmds.CMD_SET_SLOT_ENABLE, 1006);
    assert.equal(bridgeCmds.CMD_MF1_HARDNESTED_ACQUIRE, 2013);
    assert.equal(bridgeCmds.CMD_MF1_ENC_NESTED_ACQUIRE, 2014);
    assert.equal(bridgeCmds.CMD_MF1_CHECK_KEYS_ON_BLOCK, 2015);
    assert.equal(bridgeMod.reconstructRf08sNt(0x0001), 0x00016841);
    assert.equal(bridgeMod.reconstructRf08sNt(0x0120), 0x01200145);
    assert.equal(bridgeMod.reconstructRf08sNt(0x1234), 0x1234341e);
    assert.equal(bridgeMod.reconstructRf08sNt(0xabcd), 0xabcd1949);
    assert.equal(bridgeMod.reconstructRf08sNt(0xffff), 0xffff00d8);
    for (const [name, code] of Object.entries(bridgeCmds)) {
      assert.equal(code, serverCmds[name], `Command mismatch for ${name}: web=${code} vs server.py=${serverCmds[name]}`);
    }
    console.log(`CMD_IDS parity OK (${Object.keys(bridgeCmds).length} commands verified against server.py)`);
  }

  // 3c. v5 snapshot & atomic card scan parsers + dynamic BLE chunk clamping
  {
    const { parseStudioSnapshot, parseAtomicCardScan } = bridgeMod;
    const { createTransport } = transportMod;

    // Invalid snapshot inputs
    assert.equal(parseStudioSnapshot(new Uint8Array(10)), null);
    const badVer = new Uint8Array(64);
    badVer[0] = 2;
    assert.equal(parseStudioSnapshot(badVer), null);

    // Valid snapshot with 1 HF+LF nick, UTF-8 Chinese nick, and remaining empty
    const enc = new TextEncoder();
    const nick0Hf = enc.encode("小区门禁");
    const nick2Lf = enc.encode("ID-125");
    const nicksBytes = [];
    for (let s = 0; s < 8; s++) {
      if (s === 0) {
        nicksBytes.push(nick0Hf.length, ...nick0Hf, 0);
      } else if (s === 2) {
        nicksBytes.push(0, nick2Lf.length, ...nick2Lf);
      } else {
        nicksBytes.push(0, 0);
      }
    }
    const snap = new Uint8Array(64 + nicksBytes.length);
    snap[0] = 1; // ver
    snap[1] = 0; // EMULATOR
    snap[2] = 3; // active slot 3
    snap[3] = 92; // battery 92%
    snap[4] = 0x10; snap[5] = 0x18; // 4120 mV
    snap[6] = 0x00; snap[7] = 0xB9; // 185 bytes BLE MTU payload
    snap[8] = 1; // polling enabled
    snap[9] = 0x03; snap[10] = 0x20; // 800ms
    snap[11] = 1; // detect enabled
    snap[12] = 0; snap[13] = 0; snap[14] = 0; snap[15] = 7; // 7 detection logs
    // Slot 0 HF=1001, LF=0; Slot 2 HF=0, LF=100
    snap[16] = 0x03; snap[17] = 0xE9;
    snap[16 + 2 * 4 + 2] = 0x00; snap[16 + 2 * 4 + 3] = 0x64;
    snap[48] = 1; // slot 0 hf enabled
    snap[48 + 2 * 2 + 1] = 1; // slot 2 lf enabled
    snap.set(nicksBytes, 64);

    const parsedSnap = parseStudioSnapshot(snap);
    assert.ok(parsedSnap);
    assert.equal(parsedSnap.device_mode, "EMULATOR");
    assert.equal(parsedSnap.active_slot, 3);
    assert.equal(parsedSnap.battery_pct, 92);
    assert.equal(parsedSnap.battery_mv, 4120);
    assert.equal(parsedSnap.ble_mtu_payload, 185);
    assert.equal(parsedSnap.polling_enabled, true);
    assert.equal(parsedSnap.polling_interval_ms, 800);
    assert.equal(parsedSnap.detection_enabled, true);
    assert.equal(parsedSnap.detection_log_count, 7);
    assert.equal(parsedSnap.slots.length, 8);
    assert.equal(parsedSnap.slots[0].hf_type, 1001);
    assert.equal(parsedSnap.slots[0].hf_nick, "小区门禁");
    assert.equal(parsedSnap.slots[0].hf_enabled, true);
    assert.equal(parsedSnap.slots[2].lf_type, 100);
    assert.equal(parsedSnap.slots[2].lf_nick, "ID-125");
    assert.equal(parsedSnap.slots[2].lf_enabled, true);
    assert.equal(parsedSnap.slots[1].hf_type, 0);

    // parseAtomicCardScan: kind=0 (none), kind=1 (HF 7B UID + ATS), kind=2 (LF EM410X)
    assert.equal(parseAtomicCardScan(new Uint8Array([0])).kind, 0);
    const hfScan = new Uint8Array([1, 7, 0x04, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x44, 0x00, 0x20, 2, 0x75, 0x77]);
    const parsedHf = parseAtomicCardScan(hfScan);
    assert.equal(parsedHf.kind, 1);
    assert.equal(u8ToHex(parsedHf.uid), "04112233445566");
    assert.equal(u8ToHex(parsedHf.atqa), "4400");
    assert.equal(parsedHf.sak, 0x20);
    assert.equal(u8ToHex(parsedHf.ats), "7577");

    const lfScan = new Uint8Array([2, 0x00, 0x64, 5, 0x01, 0x02, 0x03, 0x04, 0x05]);
    const parsedLf = parseAtomicCardScan(lfScan);
    assert.equal(parsedLf.kind, 2);
    assert.equal(parsedLf.lfType, 100);
    assert.equal(u8ToHex(parsedLf.id), "0102030405");

    // setBleChunkBytes clamping [20, 180]
    const tr = createTransport();
    assert.equal(tr.getBleChunkBytes(), 20);
    assert.equal(tr.setBleChunkBytes(5), 20);
    assert.equal(tr.setBleChunkBytes(182), 180);
    assert.equal(tr.setBleChunkBytes(512), 180);
    assert.equal(tr.setBleChunkBytes(120), 120);

    // groupContiguousBlocks: full 64 blocks -> 4x16, sparse blocks never synthesize gaps
    const { groupContiguousBlocks } = bridgeMod;
    const all64 = Array.from({ length: 64 }, (_, i) => [i, new Uint8Array(16).fill(i & 0xFF)]);
    const g64 = groupContiguousBlocks(all64, 16);
    assert.equal(g64.length, 4);
    assert.deepEqual(g64.map((b) => [b.startBlock, b.count, b.data.length]), [
      [0, 16, 256],
      [16, 16, 256],
      [32, 16, 256],
      [48, 16, 256],
    ]);

    // Sparse gapped blocks (0,1,2,3 and 6,7 -> gap at 4,5 must NOT be bridged!)
    const sparse = [0, 1, 2, 3, 6, 7].map((idx) => [idx, new Uint8Array(16).fill(idx)]);
    const gSparse = groupContiguousBlocks(sparse, 16);
    assert.equal(gSparse.length, 2);
    assert.equal(gSparse[0].startBlock, 0);
    assert.equal(gSparse[0].count, 4);
    assert.equal(gSparse[1].startBlock, 6);
    assert.equal(gSparse[1].count, 2);
  }
}

async function runWasmTests() {
  const wasm = await createMfSolvers();
  assert.ok(typeof wasm._solve_mfkey32v2 === "function");
  assert.ok(typeof wasm._solve_staticnested === "function");
  assert.ok(typeof wasm._solve_nested === "function");
  assert.ok(typeof wasm._solve_darkside === "function");

  // 4a. WASM solve_mfkey32v2 + solveMfkey32Records
  {
    const keyHex = "A1B2C3D4E5F6";
    const keyBytes = hexToU8(keyHex);
    const r0 = makeMfkey32Record({ block: 4, isKeyB: false, uid: 0x12345678, nt: 0x11223344, nrPlain: 0xAABBCCDD, keyHex });
    const r1 = makeMfkey32Record({ block: 4, isKeyB: false, uid: 0x12345678, nt: 0x55667788, nrPlain: 0x99887766, keyHex });

    assert.equal(solverMod.mfkey32ReaderHasKey(r0.uidU32, r0.ntU32, r0.nrU32, r0.arU32, keyBytes), true);
    assert.equal(solverMod.mfkey32ReaderHasKey(r0.uidU32, r0.ntU32, r0.nrU32, r0.arU32, hexToU8("FFFFFFFFFFFF")), false);

    const outPtr = wasm._malloc(6);
    try {
      const ok = wasm._solve_mfkey32v2(
        r0.uidU32, r0.ntU32, r0.nrU32, r0.arU32,
        r1.ntU32, r1.nrU32, r1.arU32,
        outPtr,
      );
      assert.equal(ok, 1, "WASM solve_mfkey32v2 must find synthetic key");
      const recovered = u8ToHex(wasm.HEAPU8.subarray(outPtr, outPtr + 6));
      assert.equal(recovered, keyHex);
    } finally {
      wasm._free(outPtr);
    }

    // Batch solveMfkey32Records test using real WASM solver as solvePairFn
    const recoveredMap = await solverMod.solveMfkey32Records([r0, r1], [hexToU8("FFFFFFFFFFFF")], {
      solvePairFn: async (a, b) => {
        const ptr = wasm._malloc(6);
        try {
          const ok = wasm._solve_mfkey32v2(
            solverMod.u32be(a.uid), solverMod.u32be(a.nt), solverMod.u32be(a.nr), solverMod.u32be(a.ar),
            solverMod.u32be(b.nt), solverMod.u32be(b.nr), solverMod.u32be(b.ar),
            ptr,
          );
          return ok ? u8ToHex(wasm.HEAPU8.subarray(ptr, ptr + 6)) : null;
        } finally {
          wasm._free(ptr);
        }
      },
    });
    assert.equal(u8ToHex(recoveredMap.get(2)), keyHex, "Sector 1 Key A (pos=2) should match recovered key");
  }

  // 4b. WASM solve_staticnested
  {
    const uid = 0x11223344;
    const nt1 = 0x01200145;
    const targetHex = "112233445566";
    const targetBytes = hexToU8(targetHex);
    const samples = [];
    for (let i = 0; i < 3; i++) {
      const dist = 160 * (i + 1);
      const ntp = solverMod.prngNext(nt1, dist);
      const c = new solverMod.Crypto1(targetBytes);
      const ks1 = c.u32((ntp ^ uid) >>> 0, false);
      const nt2 = (ntp ^ ks1) >>> 0;
      samples.push({ nt1, nt2 });
    }
    const pairPtr = wasm._malloc(samples.length * 2 * 4);
    const outPtr = wasm._malloc(50 * 6);
    try {
      const base = pairPtr >>> 2;
      for (let i = 0; i < samples.length; i++) {
        wasm.HEAPU32[base + i * 2 + 0] = samples[i].nt1 >>> 0;
        wasm.HEAPU32[base + i * 2 + 1] = samples[i].nt2 >>> 0;
      }
      const n = wasm._solve_staticnested(uid >>> 0, 0x60, pairPtr, samples.length, outPtr, 50);
      assert.ok(n >= 1, "WASM solve_staticnested must return >= 1 candidate");
      const foundKeys = [];
      for (let i = 0; i < n; i++) {
        foundKeys.push(u8ToHex(wasm.HEAPU8.subarray(outPtr + i * 6, outPtr + i * 6 + 6)));
      }
      assert.ok(foundKeys.includes(targetHex), `Expected ${targetHex} in staticnested results: ${foundKeys.join(",")}`);
    } finally {
      wasm._free(pairPtr);
      wasm._free(outPtr);
    }
  }

  // 4c. WASM solve_nested
  {
    const uid = 0x22334455;
    const dist = 160;
    const targetHex = "B0B1B2B3B4B5";
    const targetBytes = hexToU8(targetHex);
    const nts = [0x10203040, 0x55667788, 0x99AABBCC];
    const samples = nts.map((nt1) => {
      const ntp = solverMod.prngNext(nt1, dist);
      const c = new solverMod.Crypto1(targetBytes);
      const ks1 = c.u32((ntp ^ uid) >>> 0, false);
      const nt2 = (ntp ^ ks1) >>> 0;
      const p0 = oddParity8((ntp >>> 24) & 0xFF) ^ oddParity8((nt2 >>> 24) & 0xFF) ^ ((ks1 >>> 16) & 1);
      const p1 = oddParity8((ntp >>> 16) & 0xFF) ^ oddParity8((nt2 >>> 16) & 0xFF) ^ ((ks1 >>> 8) & 1);
      const p2 = oddParity8((ntp >>> 8) & 0xFF) ^ oddParity8((nt2 >>> 8) & 0xFF) ^ (ks1 & 1);
      const par = (p0 & 1) | ((p1 & 1) << 1) | ((p2 & 1) << 2);
      return { nt1, nt2, par };
    });
    const triPtr = wasm._malloc(samples.length * 3 * 4);
    const outPtr = wasm._malloc(50 * 6);
    try {
      const base = triPtr >>> 2;
      for (let i = 0; i < samples.length; i++) {
        wasm.HEAPU32[base + i * 3 + 0] = samples[i].nt1 >>> 0;
        wasm.HEAPU32[base + i * 3 + 1] = samples[i].nt2 >>> 0;
        wasm.HEAPU32[base + i * 3 + 2] = samples[i].par >>> 0;
      }
      const n = wasm._solve_nested(uid >>> 0, dist >>> 0, triPtr, samples.length, outPtr, 50);
      assert.ok(n >= 1, "WASM solve_nested must return >= 1 candidate");
      const foundKeys = [];
      for (let i = 0; i < n; i++) {
        foundKeys.push(u8ToHex(wasm.HEAPU8.subarray(outPtr + i * 6, outPtr + i * 6 + 6)));
      }
      assert.ok(foundKeys.includes(targetHex), `Expected ${targetHex} in nested results: ${foundKeys.join(",")}`);
    } finally {
      wasm._free(triPtr);
      wasm._free(outPtr);
    }
  }

  // 4d. WASM solve_darkside smoke test (valid call returns cleanly without trapping)
  {
    const triPtr = wasm._malloc(3 * 4);
    const u64Ptr = wasm._malloc(2 * 8);
    const outPtr = wasm._malloc(16 * 6);
    try {
      const b32 = triPtr >>> 2;
      wasm.HEAPU32[b32 + 0] = 0x11223344;
      wasm.HEAPU32[b32 + 1] = 0x00000000;
      wasm.HEAPU32[b32 + 2] = 0x00000000;
      const b64 = u64Ptr >>> 3;
      wasm.HEAPU64[b64 + 0] = 0x0102030405060708n;
      wasm.HEAPU64[b64 + 1] = 0x0000000000000000n;
      const n = wasm._solve_darkside(0x12345678, triPtr, u64Ptr, 1, outPtr, 16);
      assert.ok(Number.isInteger(n) && n >= 0);
    } finally {
      wasm._free(triPtr);
      wasm._free(u64Ptr);
      wasm._free(outPtr);
    }
  }

  // 4e. WASM solve_rf08s_filter & solve_rf08s_1key cross-parity test
  {
    const outPtr = wasm._malloc(65536 * 6);
    const keyPtr = wasm._malloc(6);
    try {
      const nb = wasm._solve_rf08s_filter(
        0x11223344,
        0x1234341e,
        0x48c54fd7,
        1,
        0x56788b92,
        0x2652d0e8,
        0,
        1,
        outPtr,
        65536,
      );
      assert.ok(nb >= 1 && nb < 65536, `Expected bounded RF08S B candidate set, got ${nb}`);
      let foundB = false;
      for (let i = 0; i < nb; i++) {
        if (u8ToHex(wasm.HEAPU8.subarray(outPtr + i * 6, outPtr + i * 6 + 6)) === "B0B1B2B3F30A") {
          foundB = true;
          break;
        }
      }
      assert.ok(foundB, "WASM solve_rf08s_filter must recover synthetic key B B0B1B2B3F30A");

      wasm.HEAPU8.set(hexToU8("B0B1B2B3F30A"), keyPtr);
      const na = wasm._solve_rf08s_1key(
        0x11223344,
        0x56788b92,
        keyPtr,
        0x1234341e,
        0x48c54fd7,
        1,
        outPtr,
        256,
      );
      assert.ok(na >= 1 && na <= 10, `Expected <= 10 onekey candidates, got ${na}`);
      const aKeys = [];
      for (let i = 0; i < na; i++) {
        aKeys.push(u8ToHex(wasm.HEAPU8.subarray(outPtr + i * 6, outPtr + i * 6 + 6)));
      }
      assert.ok(aKeys.includes("A0A1A2A3A4A5"), `Expected A0A1A2A3A4A5 in ${aKeys.join(",")}`);
    } finally {
      wasm._free(outPtr);
      wasm._free(keyPtr);
    }
  }
}

runTests();
await runWasmTests();
console.log("ALL STATIC WEB EDITION TESTS PASSED");
