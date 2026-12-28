(function () {
  "use strict";

  // Chameleon Ultra / Lite Protocol Command IDs (verified against firmware data_cmd.h & studio/server.py)
  const CMD_GET_APP_VERSION = 1000;
  const CMD_CHANGE_MODE = 1001;
  const CMD_GET_DEVICE_MODE = 1002;
  const CMD_SET_SLOT_ACTIVATED = 1003;
  const CMD_SET_SLOT_TAG_TYPE = 1004;
  const CMD_SET_SLOT_DATA_DEFAULT = 1005;
  const CMD_SET_SLOT_ENABLE = 1006;
  const CMD_SET_SLOT_TAG_NICK = 1007;
  const CMD_GET_SLOT_TAG_NICK = 1008;
  const CMD_SLOT_DATA_CONFIG_SAVE = 1009;
  const CMD_SAVE_SETTINGS = 1013;
  const CMD_GET_GIT_VERSION = 1017;
  const CMD_GET_ACTIVE_SLOT = 1018;
  const CMD_GET_SLOT_INFO = 1019;
  const CMD_DELETE_SLOT_TAG_NICK = 1021;
  const CMD_GET_ENABLED_SLOTS = 1023;
  const CMD_DELETE_SLOT_SENSE_TYPE = 1024;
  const CMD_GET_BATTERY_INFO = 1025;
  const CMD_GET_DEVICE_MODEL = 1033;
  const CMD_GET_DEVICE_CAPABILITIES = 1035;
  const CMD_GET_POLLING_CONFIG = 1050;
  const CMD_SET_POLLING_CONFIG = 1051;
  const CMD_GET_STUDIO_SNAPSHOT = 1052;
  const CMD_ATOMIC_CARD_SCAN = 1053;

  const CMD_HF14A_SCAN = 2000;
  const CMD_MF1_DETECT_PRNG = 2002;
  const CMD_MF1_STATIC_NESTED_ACQUIRE = 2003;
  const CMD_MF1_DARKSIDE_ACQUIRE = 2004;
  const CMD_MF1_DETECT_NT_DIST = 2005;
  const CMD_MF1_NESTED_ACQUIRE = 2006;
  const CMD_MF1_AUTH_ONE_KEY_BLOCK = 2007;
  const CMD_MF1_READ_ONE_BLOCK = 2008;
  const CMD_MF1_WRITE_ONE_BLOCK = 2009;
  const CMD_HF14A_RAW = 2010;
  const CMD_MF1_CHECK_KEYS_OF_SECTORS = 2012;
  const CMD_MF1_HARDNESTED_ACQUIRE = 2013;
  const CMD_MF1_ENC_NESTED_ACQUIRE = 2014;
  const CMD_MF1_CHECK_KEYS_ON_BLOCK = 2015;
  const CMD_MF1_READ_SECTOR_BLOCKS = 2023;
  const CMD_MF1_WRITE_SECTOR_BLOCKS = 2024;
  const CMD_EM410X_SCAN = 3000;
  const CMD_EM410X_WRITE_TO_T55XX = 3001;
  const CMD_HIDPROX_WRITE_TO_T55XX = 3003;

  const CMD_MF1_WRITE_EMU_BLOCK_DATA = 4000;
  const CMD_HF14A_SET_ANTI_COLL_DATA = 4001;
  const CMD_MF1_SET_DETECTION_ENABLE = 4004;
  const CMD_MF1_GET_DETECTION_COUNT = 4005;
  const CMD_MF1_GET_DETECTION_LOG = 4006;
  const CMD_MF1_GET_DETECTION_ENABLE = 4007;
  const CMD_MF1_READ_EMU_BLOCK_DATA = 4008;
  const CMD_HF14A_GET_ANTI_COLL_DATA = 4018;
  const CMD_EM410X_SET_EMU_ID = 5000;
  const CMD_EM410X_GET_EMU_ID = 5001;
  const CMD_HIDPROX_GET_EMU_ID = 5003;

  const CMD_IDS = {
    CMD_GET_APP_VERSION,
    CMD_CHANGE_MODE,
    CMD_GET_DEVICE_MODE,
    CMD_SET_SLOT_ACTIVATED,
    CMD_SET_SLOT_TAG_TYPE,
    CMD_SET_SLOT_DATA_DEFAULT,
    CMD_SET_SLOT_ENABLE,
    CMD_SET_SLOT_TAG_NICK,
    CMD_GET_SLOT_TAG_NICK,
    CMD_SLOT_DATA_CONFIG_SAVE,
    CMD_SAVE_SETTINGS,
    CMD_GET_GIT_VERSION,
    CMD_GET_ACTIVE_SLOT,
    CMD_GET_SLOT_INFO,
    CMD_DELETE_SLOT_TAG_NICK,
    CMD_GET_ENABLED_SLOTS,
    CMD_DELETE_SLOT_SENSE_TYPE,
    CMD_GET_BATTERY_INFO,
    CMD_GET_DEVICE_MODEL,
    CMD_GET_DEVICE_CAPABILITIES,
    CMD_GET_POLLING_CONFIG,
    CMD_SET_POLLING_CONFIG,
    CMD_GET_STUDIO_SNAPSHOT,
    CMD_ATOMIC_CARD_SCAN,
    CMD_HF14A_SCAN,
    CMD_MF1_DETECT_PRNG,
    CMD_MF1_STATIC_NESTED_ACQUIRE,
    CMD_MF1_DARKSIDE_ACQUIRE,
    CMD_MF1_DETECT_NT_DIST,
    CMD_MF1_NESTED_ACQUIRE,
    CMD_MF1_AUTH_ONE_KEY_BLOCK,
    CMD_MF1_READ_ONE_BLOCK,
    CMD_MF1_WRITE_ONE_BLOCK,
    CMD_HF14A_RAW,
    CMD_MF1_CHECK_KEYS_OF_SECTORS,
    CMD_MF1_HARDNESTED_ACQUIRE,
    CMD_MF1_ENC_NESTED_ACQUIRE,
    CMD_MF1_CHECK_KEYS_ON_BLOCK,
    CMD_MF1_READ_SECTOR_BLOCKS,
    CMD_MF1_WRITE_SECTOR_BLOCKS,
    CMD_EM410X_SCAN,
    CMD_EM410X_WRITE_TO_T55XX,
    CMD_HIDPROX_WRITE_TO_T55XX,
    CMD_MF1_WRITE_EMU_BLOCK_DATA,
    CMD_HF14A_SET_ANTI_COLL_DATA,
    CMD_MF1_SET_DETECTION_ENABLE,
    CMD_MF1_GET_DETECTION_COUNT,
    CMD_MF1_GET_DETECTION_LOG,
    CMD_MF1_GET_DETECTION_ENABLE,
    CMD_MF1_READ_EMU_BLOCK_DATA,
    CMD_HF14A_GET_ANTI_COLL_DATA,
    CMD_EM410X_SET_EMU_ID,
    CMD_EM410X_GET_EMU_ID,
    CMD_HIDPROX_GET_EMU_ID,
  };

  const STATUS_SUCCESS = 0x68;
  const STATUS_DEVICE_MODE_ERROR = 0x66;
  const STATUS_HF_TAG_OK = 0x00;
  const STATUS_LF_TAG_OK = 0x40;

  const PICC_AUTHENT1A = 0x60;
  const PICC_AUTHENT1B = 0x61;

  const T55XX_NEW_KEY = new Uint8Array([0x20, 0x20, 0x66, 0x66]);
  const T55XX_OLD_KEYS = [
    new Uint8Array([0x20, 0x20, 0x66, 0x66]),
    new Uint8Array([0x51, 0x24, 0x36, 0x48]),
    new Uint8Array([0x19, 0x92, 0x04, 0x27]),
    new Uint8Array([0x00, 0x00, 0x00, 0x00]),
  ];

  const MF1_TYPES = new Set([1000, 1001, 1002, 1003]);
  const RF08S_BACKDOOR_KEYS = ["A396EFA4E24F", "A31667A8CEC1", "518B3354E760"];

  function reconstructRf08sNt(ntHi16) {
    const hi = ntHi16 & 0xFFFF;
    if (typeof globalThis !== "undefined" && globalThis.ChameleonSolver && typeof globalThis.ChameleonSolver.prngNext === "function") {
      const lo = globalThis.ChameleonSolver.prngNext(hi, 16) & 0xFFFF;
      return (((hi << 16) | lo) >>> 0);
    }
    let x = ((hi & 0xFF) << 24) | ((hi & 0xFF00) << 8);
    for (let i = 0; i < 16; i++) {
      let masked = 0x2D & (x >>> 16);
      let fb = 0;
      while (masked) { fb ^= masked & 1; masked >>>= 1; }
      x = (((fb << 31) | (x >>> 1)) >>> 0);
    }
    const lo = (((x & 0xFF) << 24) | ((x & 0xFF00) << 8) | ((x >>> 8) & 0xFF00) | (x >>> 24)) & 0xFFFF;
    return (((hi << 16) | lo) >>> 0);
  }

  const TAG_NAMES = {
    0: "未配置",
    100: "EM410X (125kHz)",
    101: "EM410X Electra",
    200: "HID Prox",
    201: "ioProx",
    202: "Viking",
    203: "PAC",
    204: "Jablotron",
    205: "Idteck",
    206: "Farpointe Pyramid",
    1000: "MIFARE Mini",
    1001: "MIFARE Classic 1K",
    1002: "MIFARE Classic 2K",
    1003: "MIFARE Classic 4K",
    1100: "NTAG 213",
    1101: "NTAG 215",
    1102: "NTAG 216",
    1103: "MIFARE Ultralight",
    1104: "MIFARE Ultralight C",
    1105: "MIFARE Ultralight EV1 (48B)",
    1106: "MIFARE Ultralight EV1 (128B)",
    1107: "NTAG 210",
    1108: "NTAG 212",
    1200: "ISO14443-4",
    1300: "iCLASS / Seos",
  };

  const DEFAULT_FAST_KEYS = [
    "FFFFFFFFFFFF", "A0A1A2A3A4A5", "D3F7D3F7D3F7", "D3F7F3F7F3F7", "000000000000",
    "B0B1B2B3B4B5", "4D3A99C351DD", "1A982C7E459A", "AAFF489B94F8", "714C5C886E97",
    "587EE5F9350F", "A0478CC39091", "5CAD78F8BA12", "E98106E29A3E", "010203040506",
    "112233445566", "123456123456", "D0D1D2D3D4D5", "C0C1C2C3C4C5", "0123456789AB",
    "5A5A5A5A5A5A", "1234567890AB", "ABCDEF123456", "A1B2C3D4E5F6", "111111111111",
    "222222222222", "333333333333", "444444444444", "555555555555", "666666666666",
    "777777777777", "888888888888", "999999999999",
  ];

  const DEFAULT_STYLES = {
    "0": { icon: "office", theme: "graphite" },
    "1": { icon: "elevator", theme: "navy" },
    "2": { icon: "home", theme: "silver" },
    "3": { icon: "garage", theme: "pine" },
    "4": { icon: "card", theme: "graphite" },
    "5": { icon: "card", theme: "graphite" },
    "6": { icon: "card", theme: "graphite" },
    "7": { icon: "card", theme: "graphite" },
  };

  const DEMO_SLOTS_TEMPLATE = [
    { slot: 0, hf_type: 1001, hf_name: "MIFARE Classic 1K", hf_nick: "公司门禁卡", hf_enabled: true, hf_uid: "11 22 33 44", lf_type: 100, lf_name: "EM410X (125kHz)", lf_nick: "公司门禁卡", lf_enabled: true, lf_uid: "01 02 03 04 05" },
    { slot: 1, hf_type: 1100, hf_name: "NTAG 213", hf_nick: "小区电梯卡", hf_enabled: true, hf_uid: "04 A1 B2 C3 D4 E5 F6", lf_type: 0, lf_name: "未配置", lf_nick: "", lf_enabled: false, lf_uid: "" },
    { slot: 2, hf_type: 0, hf_name: "未配置", hf_nick: "", hf_enabled: false, hf_uid: "", lf_type: 100, lf_name: "EM410X (125kHz)", lf_nick: "老单元门禁", lf_enabled: true, lf_uid: "00 1A 2B 3C 4D" },
    { slot: 3, hf_type: 1001, hf_name: "MIFARE Classic 1K", hf_nick: "地库道闸卡", hf_enabled: true, hf_uid: "AA BB CC DD", lf_type: 0, lf_name: "未配置", lf_nick: "", lf_enabled: false, lf_uid: "" },
    { slot: 4, hf_type: 0, hf_name: "未配置", hf_nick: "", hf_enabled: false, hf_uid: "", lf_type: 0, lf_name: "未配置", lf_nick: "", lf_enabled: false, lf_uid: "" },
    { slot: 5, hf_type: 0, hf_name: "未配置", hf_nick: "", hf_enabled: false, hf_uid: "", lf_type: 0, lf_name: "未配置", lf_nick: "", lf_enabled: false, lf_uid: "" },
    { slot: 6, hf_type: 0, hf_name: "未配置", hf_nick: "", hf_enabled: false, hf_uid: "", lf_type: 0, lf_name: "未配置", lf_nick: "", lf_enabled: false, lf_uid: "" },
    { slot: 7, hf_type: 0, hf_name: "未配置", hf_nick: "", hf_enabled: false, hf_uid: "", lf_type: 0, lf_name: "未配置", lf_nick: "", lf_enabled: false, lf_uid: "" },
  ];

  const DEMO_NICK_EN = {
    "公司门禁卡": "Office Access",
    "小区电梯卡": "Apartment Lift",
    "老单元门禁": "Building Gate",
    "地库道闸卡": "Garage Barrier",
  };
  function localizeDemoSlots(slots, lang) {
    if (!String(lang || "").toLowerCase().startsWith("en")) return slots;
    return slots.map((s) => ({
      ...s,
      hf_nick: DEMO_NICK_EN[s.hf_nick] || s.hf_nick,
      lf_nick: DEMO_NICK_EN[s.lf_nick] || s.lf_nick,
      hf_name: s.hf_name === "未配置" ? "Empty" : s.hf_name,
      lf_name: s.lf_name === "未配置" ? "Empty" : s.lf_name,
    }));
  }

  const STYLES_KEY = "chameleon_web_styles_v1";
  const KNOWN_KEY = "chameleon_web_known_cards_v1";
  const DATA_ACCESS_TABLE = {
    0: { read: "A|B", write: "A|B", inc: "A|B", dec: "A|B", is_transport: true, is_read_only: false, is_locked: false, summary_zh: "出厂传输配置：Key A/B 均可读写及增减值", summary_en: "Transport config: R/W/Inc/Dec with Key A or B" },
    1: { read: "A|B", write: "B", inc: "never", dec: "never", is_transport: false, is_read_only: false, is_locked: false, summary_zh: "读写块：Key A/B 可读，仅 Key B 可写", summary_en: "R/W block: Read A|B, Write Key B only" },
    2: { read: "A|B", write: "never", inc: "never", dec: "never", is_transport: false, is_read_only: true, is_locked: false, summary_zh: "只读块：Key A/B 可读，不可写入", summary_en: "Read-only: Read A|B, write disabled" },
    3: { read: "A|B", write: "B", inc: "B", dec: "A|B", is_transport: false, is_read_only: false, is_locked: false, summary_zh: "钱包值块：Key B 充值/写入，Key A/B 可扣款", summary_en: "Value block: Key B write/inc, A|B read/dec" },
    4: { read: "A|B", write: "never", inc: "never", dec: "A|B", is_transport: false, is_read_only: false, is_locked: false, summary_zh: "只减值块：Key A/B 可读与扣款，不可充值", summary_en: "Decrement-only value block: A|B read/dec, no inc/write" },
    5: { read: "B", write: "never", inc: "never", dec: "never", is_transport: false, is_read_only: true, is_locked: false, summary_zh: "只读块：仅 Key B 可读，不可写入", summary_en: "Read-only (Key B): Read B only, write disabled" },
    6: { read: "B", write: "B", inc: "never", dec: "never", is_transport: false, is_read_only: false, is_locked: false, summary_zh: "私有读写块：仅 Key B 可读可写", summary_en: "Private R/W: Read/Write Key B only" },
    7: { read: "never", write: "never", inc: "never", dec: "never", is_transport: false, is_read_only: false, is_locked: true, summary_zh: "完全锁定：Key A/B 均不可读写", summary_en: "Locked: No read/write access with any key" },
  };
  const TRAILER_ACCESS_TABLE = {
    0: { key_a_write: "A", access_read: "A", access_write: "never", key_b_read: "A", key_b_write: "A", key_b_readable: true, permanently_locked: true, summary_zh: "Key A 可改密钥且可直接读取 Key B；访问控制位已永久锁定", summary_en: "Key A writes keys & reads Key B; access bits permanently locked" },
    1: { key_a_write: "B", access_read: "A|B", access_write: "never", key_b_read: "never", key_b_write: "B", key_b_readable: false, permanently_locked: true, summary_zh: "Key B 可改密钥（Key B 隐藏）；访问控制位已永久锁定", summary_en: "Key B writes keys (Key B hidden); access bits permanently locked" },
    2: { key_a_write: "never", access_read: "A", access_write: "never", key_b_read: "A", key_b_write: "never", key_b_readable: true, permanently_locked: true, summary_zh: "密钥与控制位均只读锁定，且 Key A 可读取 Key B", summary_en: "Keys & access bits locked; Key B readable via Key A" },
    3: { key_a_write: "never", access_read: "A|B", access_write: "never", key_b_read: "never", key_b_write: "never", key_b_readable: false, permanently_locked: true, summary_zh: "尾块完全永久锁定：密钥与访问控制位均不可改写", summary_en: "Trailer permanently locked: keys and access bits immutable" },
    4: { key_a_write: "A", access_read: "A", access_write: "A", key_b_read: "A", key_b_write: "A", key_b_readable: true, permanently_locked: false, summary_zh: "出厂传输配置：Key A 可改密钥与控制位，且可直接读取 Key B", summary_en: "Transport config: Key A controls all; Key B readable as data" },
    5: { key_a_write: "never", access_read: "A|B", access_write: "B", key_b_read: "never", key_b_write: "never", key_b_readable: false, permanently_locked: false, summary_zh: "仅 Key B 可改控制位，A/B 密钥本身不可改写", summary_en: "Key B writes access bits; Key A/B cannot be changed" },
    6: { key_a_write: "B", access_read: "A|B", access_write: "B", key_b_read: "never", key_b_write: "B", key_b_readable: false, permanently_locked: false, summary_zh: "标准生产配置：Key B 隐藏且掌控密钥与控制位改写权限", summary_en: "Standard production config: Key B hidden & controls trailer writes" },
    7: { key_a_write: "never", access_read: "A|B", access_write: "never", key_b_read: "never", key_b_write: "never", key_b_readable: false, permanently_locked: true, summary_zh: "尾块完全永久锁定：密钥与访问控制位均不可改写", summary_en: "Trailer permanently locked: keys and access bits immutable" },
  };
  const COPYABILITY_TEXT = {
    full: ["可完整克隆", "Full Clone Supported"],
    partial_uid_only: ["仅支持 UID / 部分扇区", "Partial / UID-Only"],
    emulation_uid_only: ["仅 UID / 防冲突模拟", "UID / Anti-Collision Emulation Only"],
    unsupported_crypto: ["加密硬件卡（不支持破译）", "Encrypted Hardware Card (Unsupported)"],
  };

  function tMsg(lang, zh, en) {
    return String(lang || "").toLowerCase().startsWith("en") ? en : zh;
  }

  function bytesToHex(u8, sep = "") {
    return Array.from(u8, (b) => b.toString(16).padStart(2, "0").toUpperCase()).join(sep);
  }

  function hexToBytes(hex) {
    const clean = String(hex || "").replace(/[^0-9a-fA-F]/g, "");
    const out = new Uint8Array(clean.length >> 1);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  function concatBytes(...arrays) {
    const total = arrays.reduce((sum, a) => sum + (a ? a.length : 0), 0);
    const out = new Uint8Array(total);
    let off = 0;
    for (const a of arrays) {
      if (!a || !a.length) continue;
      out.set(a, off);
      off += a.length;
    }
    return out;
  }

  function bytesEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function readU16BE(u8, off = 0) {
    return ((u8[off] << 8) | u8[off + 1]) >>> 0;
  }

  function readU32BE(u8, off = 0) {
    return (((u8[off] << 24) | (u8[off + 1] << 16) | (u8[off + 2] << 8) | u8[off + 3]) >>> 0);
  }

  function readU64BigIntBE(u8, off = 0) {
    let v = 0n;
    for (let i = 0; i < 8; i++) v = (v << 8n) | BigInt(u8[off + i]);
    return v;
  }

  function writeU16BE(val) {
    return new Uint8Array([(val >>> 8) & 0xFF, val & 0xFF]);
  }

  function writeU32BE(val) {
    return new Uint8Array([(val >>> 24) & 0xFF, (val >>> 16) & 0xFF, (val >>> 8) & 0xFF, val & 0xFF]);
  }

  function parseStudioSnapshot(u8) {
    if (!(u8 instanceof Uint8Array) || u8.length < 64 || u8[0] !== 1) {
      return null;
    }
    const dec = new TextDecoder();
    const deviceMode = u8[1] === 1 ? "READER" : "EMULATOR";
    const activeSlot = u8[2];
    const batteryPct = u8[3];
    const batteryMv = readU16BE(u8, 4);
    const bleMtuPayload = readU16BE(u8, 6);
    const pollingEnabled = Boolean(u8[8]);
    const pollingIntervalMs = readU16BE(u8, 9);
    const detectEnabled = Boolean(u8[11]);
    const rawDetCnt = readU32BE(u8, 12);
    const detectionLogCount = rawDetCnt === 0xFFFFFFFF ? 0 : rawDetCnt;

    const slots = [];
    let nickOff = 64;
    const readNick = () => {
      if (nickOff >= u8.length) return "";
      const nlen = u8[nickOff++];
      if (nlen === 0) return "";
      const end = Math.min(u8.length, nickOff + nlen);
      const text = dec.decode(u8.subarray(nickOff, end));
      nickOff = end;
      return text;
    };

    for (let s = 0; s < 8; s++) {
      const hfType = readU16BE(u8, 16 + s * 4);
      const lfType = readU16BE(u8, 16 + s * 4 + 2);
      const hfEn = Boolean(u8[48 + s * 2]);
      const lfEn = Boolean(u8[48 + s * 2 + 1]);
      const hfNick = readNick();
      const lfNick = readNick();
      slots.push({
        slot: s,
        hf_type: hfType,
        hf_name: TAG_NAMES[hfType] || `HF-${hfType}`,
        hf_nick: hfNick,
        hf_enabled: hfEn,
        lf_type: lfType,
        lf_name: TAG_NAMES[lfType] || `LF-${lfType}`,
        lf_nick: lfNick,
        lf_enabled: lfEn,
      });
    }

    const slotsFp = [
      String(activeSlot),
      bytesToHex(u8.subarray(16, 48)),
      bytesToHex(u8.subarray(48, 64)),
    ].join(":").slice(0, 24);

    return {
      version: 1,
      device_mode: deviceMode,
      active_slot: activeSlot,
      battery_pct: batteryPct,
      battery_mv: batteryMv,
      ble_mtu_payload: bleMtuPayload,
      polling_enabled: pollingEnabled,
      polling_interval_ms: pollingIntervalMs,
      detection_enabled: detectEnabled,
      detection_log_count: detectionLogCount,
      slots_fingerprint: slotsFp,
      slots,
    };
  }

  function parseAtomicCardScan(u8) {
    if (!(u8 instanceof Uint8Array) || u8.length < 1) {
      return { kind: 0 };
    }
    const kind = u8[0];
    if (kind === 1 && u8.length >= 2) {
      const ulen = u8[1];
      if (u8.length < 2 + ulen + 3) return { kind: 0 };
      const uid = u8.subarray(2, 2 + ulen).slice();
      const atqa = u8.subarray(2 + ulen, 4 + ulen).slice();
      const sak = u8[4 + ulen];
      const atsLen = u8.length > 5 + ulen ? u8[5 + ulen] : 0;
      const ats = atsLen && u8.length >= 6 + ulen + atsLen ? u8.subarray(6 + ulen, 6 + ulen + atsLen).slice() : null;
      return { kind: 1, uid, atqa, sak, ats };
    }
    if (kind === 2 && u8.length >= 4) {
      const lfType = readU16BE(u8, 1);
      const idSize = u8[3];
      if (u8.length < 4 + idSize) return { kind: 0 };
      const id = u8.subarray(4, 4 + idSize).slice();
      return { kind: 2, lfType, id };
    }
    return { kind: 0 };
  }

  function groupContiguousBlocks(blockEntries, maxBatch = 16) {
    if (!Array.isArray(blockEntries) || !blockEntries.length) return [];
    const sorted = blockEntries
      .filter((item) => Array.isArray(item) && item.length === 2 && item[1] && item[1].length === 16)
      .slice()
      .sort((a, b) => a[0] - b[0]);
    if (!sorted.length) return [];
    const batches = [];
    let curStart = sorted[0][0];
    let curChunks = [sorted[0][1]];
    for (let i = 1; i < sorted.length; i++) {
      const [blk, data] = sorted[i];
      if (blk === curStart + curChunks.length && curChunks.length < maxBatch) {
        curChunks.push(data);
      } else {
        batches.push({ startBlock: curStart, count: curChunks.length, data: concatBytes(...curChunks) });
        curStart = blk;
        curChunks = [data];
      }
    }
    batches.push({ startBlock: curStart, count: curChunks.length, data: concatBytes(...curChunks) });
    return batches;
  }

  function mf1SectorCount(hfType) {
    if (hfType === 1000) return 5;
    if (hfType === 1002) return 32;
    if (hfType === 1003) return 40;
    return 16;
  }

  function mf1FirstBlock(sec) {
    return sec < 32 ? sec * 4 : 128 + (sec - 32) * 16;
  }

  function mf1TrailerBlock(sec) {
    return mf1FirstBlock(sec) + (sec < 32 ? 4 : 16) - 1;
  }

  function mf1BlockSector(blk) {
    return blk < 128 ? (blk >> 2) : 32 + ((blk - 128) >> 4);
  }

  function mf1SkipMask(sectors) {
    const mask = new Uint8Array(10);
    for (let p = sectors * 2; p < 80; p++) {
      mask[p >> 3] |= 1 << (7 - (p % 8));
    }
    return mask;
  }

  function isKeyBlank(key) {
    if (!key || key.length !== 6) return true;
    const allZero = key.every((b) => b === 0x00);
    const allFf = key.every((b) => b === 0xFF);
    return allZero || allFf;
  }

  function friendlyCardType(hfType, hfEn, lfType, lfEn) {
    const hasHf = hfType !== 0 && hfEn;
    const hasLf = lfType !== 0 && lfEn;
    if (hasHf && hasLf) return "双频门禁卡";
    if (hasHf) return "高频门禁卡";
    if (hasLf) return "低频 ID 卡";
    if (hfType !== 0 || lfType !== 0) return "已暂停";
    return "空卡位";
  }

  function encodeSafeUtf8(str, maxBytes) {
    const enc = new TextEncoder();
    let s = String(str || "");
    while (enc.encode(s).length > maxBytes && s.length > 0) {
      s = s.slice(0, -1);
    }
    return enc.encode(s);
  }

  function calcBlock0Bcc(u4) {
    return (u4[0] ^ u4[1] ^ u4[2] ^ u4[3]) & 0xFF;
  }

  function decodeAccessBits(accessBytes) {
    if (!accessBytes || (accessBytes.length !== 3 && accessBytes.length !== 4)) {
      throw new Error("access_bytes must be 3 or 4 bytes");
    }
    const b6 = accessBytes[0];
    const b7 = accessBytes[1];
    const b8 = accessBytes[2];
    const gpb = accessBytes.length === 4 ? accessBytes[3] : 0x00;
    const rawHex = bytesToHex(accessBytes.subarray(0, 3));
    const gpbHex = gpb.toString(16).padStart(2, "0").toUpperCase();

    const c1Inv = b6 & 0x0F;
    const c2Inv = (b6 >> 4) & 0x0F;
    const c3Inv = b7 & 0x0F;
    const c1All = (b7 >> 4) & 0x0F;
    const c2All = b8 & 0x0F;
    const c3All = (b8 >> 4) & 0x0F;

    const valid =
      ((~c1All) & 0x0F) === c1Inv &&
      ((~c2All) & 0x0F) === c2Inv &&
      ((~c3All) & 0x0F) === c3Inv;

    if (!valid) {
      const blocks = [0, 1, 2].map((i) => ({
        index: i,
        bits: "???",
        condition: -1,
        read: "never",
        write: "never",
        inc: "never",
        dec: "never",
        is_transport: false,
        is_read_only: false,
        is_locked: true,
        summary_zh: "控制位反码校验失败，禁止访问",
        summary_en: "Access bits corrupted; access denied",
      }));
      return {
        valid: false,
        corrupted: true,
        raw_hex: rawHex,
        gpb_hex: gpbHex,
        blocks,
        trailer: {
          bits: "???",
          condition: -1,
          key_a_write: "never",
          access_read: "never",
          access_write: "never",
          key_b_read: "never",
          key_b_write: "never",
          key_b_readable: false,
          permanently_locked: true,
          summary_zh: "控制位反码校验失败，尾块不可写",
          summary_en: "Access bits corrupted; trailer locked",
        },
        summary_zh: "访问控制位校验失败（反码不匹配，该扇区在实卡上可能永久锁死）",
        summary_en: "Access bits complement check failed (corrupted; sector may be permanently locked on card)",
      };
    }

    const blocks = [0, 1, 2].map((i) => {
      const c1 = (c1All >> i) & 1;
      const c2 = (c2All >> i) & 1;
      const c3 = (c3All >> i) & 1;
      const cond = (c3 << 2) | (c2 << 1) | c1;
      const spec = DATA_ACCESS_TABLE[cond];
      return {
        index: i,
        bits: `${c1}${c2}${c3}`,
        condition: cond,
        ...spec,
      };
    });

    const tc1 = (c1All >> 3) & 1;
    const tc2 = (c2All >> 3) & 1;
    const tc3 = (c3All >> 3) & 1;
    const tcond = (tc3 << 2) | (tc2 << 1) | tc1;
    const tspec = TRAILER_ACCESS_TABLE[tcond];
    const trailer = { bits: `${tc1}${tc2}${tc3}`, condition: tcond, ...tspec };

    let summaryZh;
    let summaryEn;
    if (blocks.every((b) => b.is_transport) && tcond === 4) {
      summaryZh = "出厂默认传输配置（Key A 可控全部，Key B 可读）";
      summaryEn = "Factory transport config (Key A full control, Key B readable)";
    } else if (tspec.permanently_locked && (tcond === 3 || tcond === 7)) {
      summaryZh = "尾块已永久锁定（密钥与控制位均不可改）";
      summaryEn = "Trailer permanently locked (keys and access bits immutable)";
    } else if (tcond === 6) {
      summaryZh = `生产保护配置（Key B 隐藏；数据块 ${blocks.map((b) => b.bits).join(",")}）`;
      summaryEn = `Production config (Key B hidden; data ${blocks.map((b) => b.bits).join(",")})`;
    } else {
      summaryZh = `尾块 ${trailer.bits}（${tspec.key_b_readable ? "Key B 可读" : "Key B 隐藏"}）`;
      summaryEn = `Trailer ${trailer.bits} (${tspec.key_b_readable ? "Key B readable" : "Key B hidden"})`;
    }

    return {
      valid: true,
      corrupted: false,
      raw_hex: rawHex,
      gpb_hex: gpbHex,
      blocks,
      trailer,
      summary_zh: summaryZh,
      summary_en: summaryEn,
    };
  }

  function buildSafeMf1Block0(uid, atqa, sak, existingBlock0) {
    const hasCustomExisting = Boolean(existingBlock0 && existingBlock0.length === 16 && existingBlock0.some((b) => b !== 0));
    const arr = hasCustomExisting ? existingBlock0.slice() : new Uint8Array(16);
    if (uid.length === 4) {
      const bcc = calcBlock0Bcc(uid);
      const changed = !bytesEqual(arr.subarray(0, 4), uid) || arr[4] !== bcc;
      arr.set(uid, 0);
      arr[4] = bcc;
      if (!hasCustomExisting) {
        arr[5] = sak & 0xFF;
        arr[6] = atqa && atqa.length >= 2 ? atqa[0] : 0x04;
        arr[7] = atqa && atqa.length >= 2 ? atqa[1] : 0x00;
      }
      return { block0: arr, repaired: changed };
    }
    if (uid.length === 7) {
      const changed = !bytesEqual(arr.subarray(0, 7), uid);
      arr.set(uid, 0);
      if (!hasCustomExisting) {
        arr[7] = sak & 0xFF;
        arr[8] = atqa && atqa.length >= 2 ? atqa[0] : 0x04;
        arr[9] = atqa && atqa.length >= 2 ? atqa[1] : 0x00;
      }
      return { block0: arr, repaired: changed };
    }
    throw new Error(`Unsupported UID length ${uid.length}`);
  }

  function sanitizeMf1TrailerForWrite(trailer) {
    if (!trailer || trailer.length !== 16) {
      return { trailer: new Uint8Array([0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x07, 0x80, 0x69, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]), repaired: true };
    }
    const out = trailer.slice();
    const decoded = decodeAccessBits(out.subarray(6, 10));
    if (decoded.valid) {
      return { trailer: out, repaired: false };
    }
    out.set([0xFF, 0x07, 0x80, 0x69], 6);
    return { trailer: out, repaired: true };
  }

  function parseUserKeys(rawKeys, useFactory, lang = "zh-CN") {
    const seen = new Set();
    const parsed = [];
    if (Array.isArray(rawKeys)) {
      if (rawKeys.length > 8) {
        throw new Error(tMsg(lang, "单次最多输入 8 组已知密钥", "Maximum 8 known keys per request"));
      }
      for (const item of rawKeys) {
        const cleaned = String(item || "").replace(/[\s:-]+/g, "").toUpperCase();
        if (!cleaned) continue;
        if (!/^[0-9A-F]{12}$/.test(cleaned)) {
          throw new Error(tMsg(lang, `密钥格式无效（需 12 位十六进制字符）：${item}`, `Invalid key format (requires 12 hex characters): ${item}`));
        }
        if (!seen.has(cleaned)) {
          seen.add(cleaned);
          parsed.push(hexToBytes(cleaned));
        }
      }
    }
    if (useFactory) {
      for (const fk of DEFAULT_FAST_KEYS.slice(0, 4)) {
        if (!seen.has(fk)) {
          seen.add(fk);
          parsed.push(hexToBytes(fk));
        }
      }
    }
    return parsed;
  }

  function parseDicText(text, maxKeys = 2000) {
    const keys = [];
    const seen = new Set();
    const lines = String(text || "").split(/\r?\n/);
    let invalid = 0;
    for (const rawLine of lines) {
      const stripped = rawLine.split(/#|\/\/|;/)[0].trim();
      if (!stripped) continue;
      for (const tok of stripped.split(/[\s,;]+/)) {
        if (!tok) continue;
        const up = tok.toUpperCase();
        if (/^[0-9A-F]{12}$/.test(up)) {
          if (!seen.has(up)) {
            seen.add(up);
            keys.push(up);
            if (keys.length >= maxKeys) {
              return { keys, truncated: true, invalid_tokens: invalid };
            }
          }
        } else {
          invalid++;
        }
      }
    }
    return { keys, truncated: false, invalid_tokens: invalid };
  }

  function decodeLfBitstream(lfType, uidHex) {
    let cleaned = String(uidHex || "").replace(/[^0-9A-Fa-f]/g, "").toUpperCase();
    if (cleaned.length % 2 === 1) cleaned = "0" + cleaned;
    const raw = cleaned ? hexToBytes(cleaned) : new Uint8Array(0);
    const spaced = bytesToHex(raw, " ");

    if (lfType === 100 || lfType === 101) {
      const padded = new Uint8Array(5);
      const src = raw.subarray(0, 5);
      padded.set(src, 5 - src.length);
      const b0 = padded[0];
      const b2 = padded[2];
      const dec32 = readU32BE(padded, 1);
      const dec40 = BigInt("0x" + bytesToHex(padded));
      const dec24 = ((padded[2] << 16) | (padded[3] << 8) | padded[4]) >>> 0;
      const wgCn = ((padded[3] << 8) | padded[4]) >>> 0;
      return {
        lf_type: lfType,
        protocol: lfType === 101 ? "EM410X Electra" : "EM410X",
        uid_hex: bytesToHex(padded, " "),
        uid_compact: bytesToHex(padded),
        customer_id: b0,
        customer_id_hex: `0x${b0.toString(16).padStart(2, "0").toUpperCase()}`,
        dec_32: dec32,
        dec_32_str: String(dec32).padStart(10, "0"),
        dec_40: dec40 <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(dec40) : dec40.toString(),
        dec_40_str: dec40.toString().padStart(13, "0"),
        dec_24: dec24,
        fmt_8h10d: String(dec32).padStart(10, "0"),
        fmt_10h13d: dec40.toString().padStart(13, "0"),
        fmt_6h8d: String(dec24).padStart(8, "0"),
        wiegand26: {
          fc: b2,
          cn: wgCn,
          fc_hex: `0x${b2.toString(16).padStart(2, "0").toUpperCase()}`,
          cn_hex: `0x${wgCn.toString(16).padStart(4, "0").toUpperCase()}`,
          fmt_6h8d: String(dec24).padStart(8, "0"),
        },
        parity_note_zh: "EM4100 64-bit Manchester 帧（9 bit 帧头 + 10×4 数据 + 行偶校验 + 4 位列偶校验 + 停止位）",
        parity_note_en: "EM4100 64-bit Manchester frame (9-bit header + 10x4 nibbles + row/col even parity + stop bit)",
      };
    }

    if (lfType === 200) {
      if (raw.length === 13) {
        const fmtCode = raw[0];
        const fc = readU32BE(raw, 1);
        let cnBig = 0n;
        for (let i = 5; i < 10; i++) cnBig = (cnBig << 8n) | BigInt(raw[i]);
        const cn = Number(cnBig);
        const il = raw[10];
        const oem = readU16BE(raw, 11);
        return {
          lf_type: lfType,
          protocol: "HID Prox",
          format: fmtCode === 1 ? "H10301 (26-bit)" : `HID Format #${fmtCode}`,
          uid_hex: spaced,
          uid_compact: cleaned,
          facility_code: fc,
          card_number: cn,
          issue_level: il,
          oem,
          wiegand26: { fc: fc & 0xFF, cn: cn & 0xFFFF, parity_ok: true },
        };
      }
      const rawDec = raw.length ? Number(BigInt("0x" + cleaned)) : 0;
      const fc = raw.length === 3 ? raw[0] : ((rawDec >>> 17) & 0xFF);
      const cn = raw.length === 3 ? readU16BE(raw, 1) : ((rawDec >>> 1) & 0xFFFF);
      return {
        lf_type: lfType,
        protocol: "HID Prox",
        format: "H10301 (26-bit)",
        uid_hex: spaced,
        uid_compact: cleaned,
        raw_dec: rawDec,
        facility_code: fc,
        card_number: cn,
        wiegand26: { fc, cn, parity_ok: null },
      };
    }

    return {
      lf_type: lfType,
      protocol: `LF (${lfType})`,
      uid_hex: spaced,
      uid_compact: cleaned,
    };
  }

  function classifyCard({ hfType = 0, lfType = 0, atqa = "", sak = "", ats = "", uidHex = "", prngType = null, blocks = null } = {}) {
    let sakNorm = String(sak || "").replace(/[^0-9A-Fa-f]/g, "").toUpperCase();
    if (sakNorm.length === 1) sakNorm = "0" + sakNorm;
    const atqaClean = String(atqa || "").replace(/[^0-9A-Fa-f]/g, "").toUpperCase();
    const atqaVars = new Set(atqaClean.length === 4 ? [atqaClean, atqaClean.slice(2, 4) + atqaClean.slice(0, 2)] : []);
    const atsNorm = String(ats || "").replace(/[^0-9A-Fa-f]/g, "").toUpperCase();
    const uidNorm = String(uidHex || "").replace(/[^0-9A-Fa-f]/g, "").toUpperCase();

    let uidSize = uidNorm ? Math.floor(uidNorm.length / 2) : 0;
    if (!uidSize && blocks && blocks.length && blocks[0].length >= 4) uidSize = 4;
    if (!uidSize && (atqaVars.has("0044") || atqaVars.has("0344"))) uidSize = 7;
    else if (!uidSize && ["08", "09", "18", "88"].includes(sakNorm)) uidSize = 4;
    else if (!uidSize && (lfType === 100 || lfType === 101)) uidSize = 5;

    const prngMap = { 0: "static", 1: "weak", 2: "hard" };
    const prng = prngType !== null && prngType !== undefined ? (prngMap[prngType] || null) : null;
    const diagnostics = [];

    let chipId = "unknown";
    let family = "Unknown";
    let labelZh = "未识别卡片";
    let labelEn = "Unknown Card";
    let copyability = "emulation_uid_only";

    const hasHf = hfType !== 0 || Boolean(sakNorm) || atqaVars.size > 0 || Boolean(atsNorm);
    const diag = (severity, code, title_zh, title_en, detail_zh, detail_en) => ({
      severity, code, title_zh, title_en, detail_zh, detail_en,
    });

    if (hasHf) {
      if (hfType === 1200 || hfType === 1300 || (["20", "24", "28"].includes(sakNorm) && (atqaVars.has("0344") || atqaVars.has("0304") || (atsNorm && !atqaVars.has("0004") && !atqaVars.has("0044") && !atqaVars.has("0002"))))) {
        chipId = hfType === 1300 ? "iclass_seos" : "desfire_cpu";
        family = hfType === 1300 ? "iCLASS / Seos" : "DESFire / ISO14443-4";
        labelZh = hfType === 1300 ? "HID iCLASS / Seos 加密卡" : "MIFARE DESFire / ISO14443-4 CPU 卡";
        labelEn = hfType === 1300 ? "HID iCLASS / Seos" : "MIFARE DESFire / ISO14443-4 CPU";
        copyability = "unsupported_crypto";
        diagnostics.push(diag(
          "warn", "cpu_crypto_boundary", "AES/3DES 硬件加密边界", "Hardware Crypto Boundary",
          "DESFire / CPU 卡采用 AES 或 3DES 双向认证，无法通过嗅探或字典恢复数据，仅支持对纯 UID 校验读卡器做卡号模拟。",
          "DESFire / CPU cards use mutual AES/3DES authentication; data cannot be cracked or cloned. Only UID emulation works on UID-only readers.",
        ));
      } else if (MF1_TYPES.has(hfType) || ["08", "09", "18", "88"].includes(sakNorm)) {
        if (hfType === 1000 || sakNorm === "09") [chipId, labelZh, labelEn] = ["mf1_mini", "MIFARE Classic Mini (320B)", "MIFARE Classic Mini"];
        else if (hfType === 1002) [chipId, labelZh, labelEn] = ["mf1_2k", "MIFARE Classic 2K", "MIFARE Classic 2K"];
        else if (hfType === 1003 || sakNorm === "18") [chipId, labelZh, labelEn] = ["mf1_4k", "MIFARE Classic 4K", "MIFARE Classic 4K"];
        else [chipId, labelZh, labelEn] = ["mf1_1k", "MIFARE Classic 1K / EV1", "MIFARE Classic 1K / EV1"];
        family = "MIFARE Classic";
        copyability = "full";
      } else if ((hfType >= 1100 && hfType <= 1108) || (sakNorm === "00" && (!atqaVars.size || atqaVars.has("0044")))) {
        const ntagMap = {
          1100: ["ntag_213", "NTAG 213"],
          1101: ["ntag_215", "NTAG 215"],
          1102: ["ntag_216", "NTAG 216"],
          1103: ["ultralight", "MIFARE Ultralight"],
          1104: ["ultralight_c", "MIFARE Ultralight C"],
          1105: ["ultralight_ev1_48", "MIFARE Ultralight EV1 (48B)"],
          1106: ["ultralight_ev1_128", "MIFARE Ultralight EV1 (128B)"],
          1107: ["ntag_210", "NTAG 210"],
          1108: ["ntag_212", "NTAG 212"],
        };
        const hit = ntagMap[hfType] || ["ultralight_ntag", "MIFARE Ultralight / NTAG"];
        chipId = hit[0];
        labelZh = hit[1];
        labelEn = hit[1];
        family = "NTAG / Ultralight";
        copyability = "full";
        diagnostics.push(diag(
          "info", "ntag_ul_layout", "页式明文存储结构", "Page-Based Unencrypted Memory",
          "NTAG/Ultralight 不使用 Crypto1 扇区密钥；ChameleonUltra 可直接模拟 UID 与页面数据。",
          "NTAG/Ultralight uses page-based memory without Crypto1 keys; UID & user pages can be emulated directly.",
        ));
      } else {
        chipId = "hf_other";
        family = "ISO14443-A";
        labelZh = `ISO14443-A 高频卡 (SAK=${sakNorm || "--"})`;
        labelEn = `ISO14443-A Card (SAK=${sakNorm || "--"})`;
      }
    }

    if (lfType) {
      const lfLabels = {
        100: ["em410x", "EM410X", "EM410X (125 kHz)"],
        101: ["em410x_electra", "EM410X", "EM410X Electra (125 kHz)"],
        200: ["hid_prox", "HID Prox", "HID Prox (125 kHz)"],
      };
      const entry = lfLabels[lfType] || [`lf_${lfType}`, "LF 125kHz", `LF (${lfType})`];
      if (!hasHf) {
        chipId = entry[0];
        family = entry[1];
        labelZh = entry[2];
        labelEn = entry[2];
        copyability = "full";
      } else {
        chipId = `dual_${chipId}_${entry[0]}`;
        labelZh = `${labelZh} + ${entry[2]}`;
        labelEn = `${labelEn} + ${entry[2]}`;
      }
    }

    const [copyZh, copyEn] = COPYABILITY_TEXT[copyability];
    return {
      chip_id: chipId,
      family,
      label_zh: labelZh,
      label_en: labelEn,
      uid_size: uidSize,
      prng,
      copyability,
      copyability_zh: copyZh,
      copyability_en: copyEn,
      diagnostics,
    };
  }

  function analyzeSlotDump(slot, blocks, { hfType = 1001, lfType = 0, lfUidHex = "", sak = "", atqa = "", demoMode = false } = {}) {
    const totalBlocks = blocks ? blocks.length : 0;
    const totalSectors = totalBlocks > 128 ? 32 + Math.floor((totalBlocks - 128) / 16) : Math.floor(totalBlocks / 4);
    const isMf1 = MF1_TYPES.has(hfType) && totalBlocks > 0;
    const sectorAccess = [];
    if (isMf1) {
      for (let sec = 0; sec < totalSectors; sec++) {
        const tIdx = mf1TrailerBlock(sec);
        if (tIdx < totalBlocks && blocks[tIdx].length >= 10) {
          const decoded = decodeAccessBits(blocks[tIdx].subarray(6, 10));
          decoded.sector = sec;
          sectorAccess.push(decoded);
        }
      }
    }
    const uidHex = blocks && blocks.length && blocks[0].length >= 4 ? bytesToHex(blocks[0].subarray(0, 4), " ") : "";
    const lfInfo = lfType ? decodeLfBitstream(lfType, lfUidHex) : null;
    const chip = classifyCard({
      hfType,
      lfType,
      atqa,
      sak,
      uidHex: uidHex || lfUidHex,
      blocks,
    });
    const diagnostics = chip.diagnostics.slice();
    if (demoMode) {
      diagnostics.push({
        severity: "info",
        code: "demo_slot",
        title_zh: "演示模式示例数据",
        title_en: "Demo Mode Sample Data",
        detail_zh: "当前为离线演示卡位数据，通过蓝牙或 USB 连接 ChameleonUltra 后将显示真实硬件读数。",
        detail_en: "Showing offline demo slot data; connect ChameleonUltra via BLE or USB for live telemetry.",
      });
    }
    return {
      chip,
      diagnostics,
      mad: { present: false, version: null, crc_ok: null, multi_app: false, entries: [] },
      ndef: [],
      lf: lfInfo,
      sector_access: sectorAccess,
    };
  }

  function formatDump(slot, blocks, { demoMode = false, hfType = 1001, lfType = 0, lfUidHex = "", sak = "", atqa = "", needsDataReadFlag = false } = {}) {
    const commonDefaults = new Set(["000000000000", "FFFFFFFFFFFF", "A0A1A2A3A4A5", "D3F7D3F7D3F7"]);
    const totalBlocks = blocks.length;
    const totalSectors = totalBlocks > 128 ? 32 + Math.floor((totalBlocks - 128) / 16) : Math.floor(totalBlocks / 4);
    const sectors = [];
    const maskedBlocks = [];
    let customKeyEmptySectors = 0;
    let hasAnyPayload = false;

    for (let sec = 0; sec < totalSectors; sec++) {
      const first = mf1FirstBlock(sec);
      const blkCnt = sec < 32 ? 4 : 16;
      const secBlocks = [];
      let secHasData = false;
      let secHasCustomKey = false;
      for (let off = 0; off < blkCnt; off++) {
        const idx = first + off;
        const b = blocks[idx];
        if (off === blkCnt - 1) {
          const ka = bytesToHex(b.subarray(0, 6));
          const kb = bytesToHex(b.subarray(10, 16));
          if (sec > 0 && (!commonDefaults.has(ka) || !commonDefaults.has(kb))) {
            secHasCustomKey = true;
          }
          const accessBytes = b.subarray(6, 10);
          const accessHex = bytesToHex(accessBytes);
          const masked = new Uint8Array(16);
          masked.set(accessBytes, 6);
          maskedBlocks.push(masked);
          secBlocks.push({
            index: idx,
            is_trailer: true,
            access: accessHex,
            access_decoded: decodeAccessBits(accessBytes),
            hex: null,
          });
        } else {
          maskedBlocks.push(b);
          if (sec > 0 && b.some((v) => v !== 0)) {
            hasAnyPayload = true;
            secHasData = true;
          }
          secBlocks.push({ index: idx, is_trailer: false, hex: bytesToHex(b) });
        }
      }
      if (sec > 0 && secHasCustomKey && !secHasData) customKeyEmptySectors++;
      sectors.push({ sector: sec, blocks: secBlocks });
    }

    const uidBytes = blocks.length && blocks[0].length >= 4 ? blocks[0].subarray(0, 4) : new Uint8Array(4);
    const uidBe = readU32BE(uidBytes, 0);
    const uidLe = ((uidBytes[3] << 24) | (uidBytes[2] << 16) | (uidBytes[1] << 8) | uidBytes[0]) >>> 0;
    const needsDataRead = (!demoMode && Boolean(needsDataReadFlag)) || (customKeyEmptySectors > 0 && !hasAnyPayload);
    const anatomy = analyzeSlotDump(slot, maskedBlocks, { hfType, lfType, lfUidHex, sak, atqa, demoMode });

    return {
      supported: true,
      kind: "mf1",
      demo_mode: demoMode,
      slot,
      uid_hex: bytesToHex(uidBytes, " "),
      uid_dec_be: uidBe,
      uid_dec_le: uidLe,
      entropy: 0.0,
      printable_ratio: 0.0,
      custom_key_empty_sectors: customKeyEmptySectors,
      needs_data_read: needsDataRead,
      sectors,
      anatomy,
    };
  }

  function createWebBridge() {
    let webMode = false;
    let demoActiveSlot = 0;
    let demoSlots = DEMO_SLOTS_TEMPLATE.map((s) => ({ ...s }));
    let dictCache = null;
    let sessionChain = Promise.resolve();
    let sessionActive = false;
    let pendingUserOps = 0;
    let slotUidCache = null;
    let slotUidFp = "";
    let staticInfoCache = null;
    let staticInfoKey = "";
    let lastStatusCache = null;
    let lastSlotsCache = null;
    let lastSnapshotAt = 0;

    function invalidateSlotUidCache() {
      slotUidCache = null;
      slotUidFp = "";
    }

    function clearConnCaches() {
      staticInfoCache = null;
      staticInfoKey = "";
      lastStatusCache = null;
      lastSlotsCache = null;
      lastSnapshotAt = 0;
      invalidateSlotUidCache();
    }

    function runSession(fn) {
      pendingUserOps++;
      const task = sessionChain.then(async () => {
        sessionActive = true;
        try {
          return await fn();
        } finally {
          sessionActive = false;
          pendingUserOps = Math.max(0, pendingUserOps - 1);
        }
      });
      sessionChain = task.catch(() => {});
      return task;
    }

    function runSessionNowait(fn) {
      if (sessionActive || pendingUserOps > 0 || completionState.running || autoRecoverState.running) {
        return Promise.resolve({ skipped: true, value: null });
      }
      const task = sessionChain.then(async () => {
        if (pendingUserOps > 0 || completionState.running || autoRecoverState.running) {
          return { skipped: true, value: null };
        }
        sessionActive = true;
        try {
          return { skipped: false, value: await fn() };
        } finally {
          sessionActive = false;
        }
      });
      sessionChain = task.catch(() => {});
      return task;
    }

    const completionState = {
      running: false,
      slot: null,
      mode: "",
      phase_zh: "",
      phase_en: "",
      stage: "",
      started_at: 0,
      message: "",
    };

    const autoRecoverState = {
      running: false,
      status: "idle",
      run_id: 0,
      records_total: 0,
      phase_zh: "",
      phase_en: "",
      message_zh: "",
      message_en: "",
      updated_slots: [],
      last_sig: "",
    };

    const transport = typeof window !== "undefined" && window.ChameleonWebTransport
      ? window.ChameleonWebTransport.createTransport()
      : null;

    function loadStyles() {
      const merged = JSON.parse(JSON.stringify(DEFAULT_STYLES));
      try {
        const raw = localStorage.getItem(STYLES_KEY);
        if (raw) {
          const data = JSON.parse(raw);
          if (data && typeof data === "object") {
            for (const [k, v] of Object.entries(data)) {
              if (k in merged && v && typeof v === "object") {
                if (v.icon) merged[k].icon = String(v.icon);
                if (v.theme) merged[k].theme = String(v.theme);
                if ("needs_data_read" in v) merged[k].needs_data_read = Boolean(v.needs_data_read);
              }
            }
          }
        }
      } catch (_) {}
      return merged;
    }

    function saveStyles(styles) {
      try {
        localStorage.setItem(STYLES_KEY, JSON.stringify(styles));
      } catch (_) {}
    }

    function setSlotNeedsDataRead(slot, needed) {
      const styles = loadStyles();
      const key = String(Number(slot));
      const entry = styles[key] && typeof styles[key] === "object" ? styles[key] : { icon: "card", theme: "graphite" };
      entry.needs_data_read = Boolean(needed);
      styles[key] = entry;
      saveStyles(styles);
    }

    function loadKnownCards() {
      try {
        const raw = localStorage.getItem(KNOWN_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch (_) {
        return {};
      }
    }

    function saveKnownCards(data) {
      try {
        localStorage.setItem(KNOWN_KEY, JSON.stringify(data));
      } catch (_) {}
    }

    async function loadDictionaries() {
      if (dictCache) return dictCache;
      try {
        const res = await fetch("./dictionaries.json");
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.fast) && Array.isArray(data.extended)) {
            dictCache = {
              fast: data.fast,
              extended: data.extended,
              fast_count: data.fast.length,
              extended_count: data.extended.length,
              max_custom_keys: 2000,
            };
            return dictCache;
          }
        }
      } catch (_) {}
      dictCache = {
        fast: DEFAULT_FAST_KEYS,
        extended: DEFAULT_FAST_KEYS,
        fast_count: DEFAULT_FAST_KEYS.length,
        extended_count: DEFAULT_FAST_KEYS.length,
        max_custom_keys: 2000,
      };
      return dictCache;
    }

    async function buildDictBytes({ userKeys = [], dictTier = "fast", useFactory = true, existing = null, customDicKeys = null, currentSlot = null } = {}) {
      const dicts = await loadDictionaries();
      const tier = dictTier === null || dictTier === undefined ? (useFactory ? "fast" : "none") : String(dictTier).toLowerCase();
      const keys = [];
      const seen = new Set();

      const add = (kb, allowBlank) => {
        if (!kb || kb.length !== 6) return;
        if (!allowBlank && isKeyBlank(kb)) return;
        const hex = bytesToHex(kb);
        if (seen.has(hex) || keys.length >= 2000) return;
        seen.add(hex);
        keys.push(kb);
      };

      for (const k of userKeys || []) add(k, true);
      if (customDicKeys && customDicKeys.length) {
        for (const khex of customDicKeys) add(hexToBytes(khex), true);
      }
      if (tier === "fast" || tier === "extended") {
        const list = tier === "extended" ? dicts.extended : dicts.fast;
        for (const khex of list) add(hexToBytes(khex), true);
      }
      if (existing) {
        for (const tr of existing.values()) {
          if (tr && tr.length === 16) {
            add(tr.subarray(0, 6), false);
            add(tr.subarray(10, 16), false);
          }
        }
      }
      if (currentSlot !== null && keys.length < 2000 && transport && transport.isConnected()) {
        const rInfo = await sendCmd(CMD_GET_SLOT_INFO);
        if (rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32) {
          try {
            for (let s = 0; s < 8; s++) {
              if (s === currentSlot || keys.length >= 2000) continue;
              const t = readU16BE(rInfo.data, s * 4);
              if (!MF1_TYPES.has(t)) continue;
              await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([s]));
              const trailers = await readSlotTrailers(mf1SectorCount(t));
              for (const tr of trailers.values()) {
                if (tr && tr.length === 16) {
                  add(tr.subarray(0, 6), false);
                  add(tr.subarray(10, 16), false);
                }
              }
            }
          } finally {
            await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([currentSlot])).catch(() => {});
          }
        }
      }
      return keys;
    }

    function enrichSlots(rawSlots) {
      const styles = loadStyles();
      return rawSlots.map((s) => {
        const st = styles[String(s.slot)] || { icon: "card", theme: "graphite" };
        return {
          ...s,
          icon: st.icon || "card",
          theme: st.theme || "graphite",
          needs_data_read: s.hf_type !== 0 && s.hf_enabled ? Boolean(st.needs_data_read) : false,
          friendly_type: friendlyCardType(s.hf_type, s.hf_enabled, s.lf_type, s.lf_enabled),
        };
      });
    }

    function inferCompletionStage(phaseZh) {
      const p = String(phaseZh || "").toLowerCase();
      if (p.includes("字典") || p.includes("dict")) return "dict";
      if (p.includes("darkside") || p.includes("后门") || p.includes("rf08s") || p.includes("探测")) return "probe";
      if (p.includes("hardnested") || p.includes("nested") || p.includes("解密") || p.includes("反推")) return "crack";
      if (p.includes("下载") || p.includes("解析侦测")) return "logs_read";
      if (p.includes("读取")) return "read";
      if (p.includes("写入") || p.includes("同步")) return "write";
      return "";
    }

    function setProgress(phaseZh, phaseEn, stage = null) {
      completionState.phase_zh = phaseZh;
      completionState.phase_en = phaseEn;
      completionState.stage = stage !== null ? stage : inferCompletionStage(phaseZh);
    }

    async function sendCmd(cmd, data = new Uint8Array(0), timeoutMs = 4000) {
      if (!transport || !transport.isConnected()) {
        throw new Error("Device not connected");
      }
      const paddedTimeout = transport.getMode() === "ble" ? Math.max(timeoutMs, 5000) : timeoutMs;
      return transport.send(cmd, data, paddedTimeout);
    }

    async function readActiveUid() {
      const r = await sendCmd(CMD_HF14A_GET_ANTI_COLL_DATA);
      if (r.status !== STATUS_SUCCESS || r.data.length < 2) return null;
      const ulen = r.data[0];
      if (!ulen || r.data.length < 1 + ulen) return null;
      return r.data.subarray(1, 1 + ulen);
    }

    async function readSlotTrailers(sectors) {
      const trailers = new Map();
      const totalBlocks = sectors <= 5 ? 20 : (sectors <= 16 ? 64 : (sectors <= 32 ? 128 : 256));
      const fullBlocks = new Array(totalBlocks);
      let batchOk = true;
      for (let start = 0; start < totalBlocks; start += 32) {
        const cnt = Math.min(32, totalBlocks - start);
        const r = await sendCmd(CMD_MF1_READ_EMU_BLOCK_DATA, new Uint8Array([start, cnt]), 5000);
        if (r.status !== STATUS_SUCCESS || r.data.length !== cnt * 16) {
          batchOk = false;
          break;
        }
        for (let i = 0; i < cnt; i++) {
          fullBlocks[start + i] = r.data.subarray(i * 16, (i + 1) * 16).slice();
        }
      }
      if (batchOk) {
        for (let sec = 0; sec < sectors; sec++) {
          const tb = mf1TrailerBlock(sec);
          if (fullBlocks[tb]) trailers.set(sec, fullBlocks[tb]);
        }
        return trailers;
      }
      for (let sec = 0; sec < sectors; sec++) {
        const tblock = mf1TrailerBlock(sec);
        const r = await sendCmd(CMD_MF1_READ_EMU_BLOCK_DATA, new Uint8Array([tblock, 1]));
        if (r.status === STATUS_SUCCESS && r.data.length === 16) {
          trailers.set(sec, r.data);
        }
      }
      return trailers;
    }

    async function writeSlotBlocksBatched(blockEntries) {
      const batches = groupContiguousBlocks(blockEntries, 16);
      for (const batch of batches) {
        await sendCmd(CMD_MF1_WRITE_EMU_BLOCK_DATA, concatBytes(new Uint8Array([batch.startBlock]), batch.data), 5000);
      }
    }

    async function readSectorBlocksFast(sec, ka, kb, canBurstRead) {
      const first = mf1FirstBlock(sec);
      const n = sec < 32 ? 4 : 16;
      const tblock = first + n - 1;
      const blocksMap = new Map();

      if (canBurstRead) {
        const tryOrder = [];
        if (ka) tryOrder.push([PICC_AUTHENT1A, ka]);
        if (kb) tryOrder.push([PICC_AUTHENT1B, kb]);
        for (const [kt, key] of tryOrder) {
          if (blocksMap.size >= n) break;
          const r = await sendCmd(CMD_MF1_READ_SECTOR_BLOCKS, concatBytes(new Uint8Array([first, n, kt]), key), 4500);
          if (r.status === STATUS_HF_TAG_OK && r.data.length === 2 + n * 16) {
            const okMask = readU16BE(r.data, 0);
            for (let i = 0; i < n; i++) {
              const blk = first + i;
              if (((okMask >> i) & 1) && !blocksMap.has(blk)) {
                blocksMap.set(blk, r.data.subarray(2 + i * 16, 2 + (i + 1) * 16).slice());
              }
            }
          }
        }
        return blocksMap;
      }

      let trailerRaw = ka ? await readOneBlock(tblock, PICC_AUTHENT1A, ka) : null;
      if (!trailerRaw && kb) trailerRaw = await readOneBlock(tblock, PICC_AUTHENT1B, kb);
      if (trailerRaw) blocksMap.set(tblock, trailerRaw);
      for (let blk = first; blk < tblock; blk++) {
        for (const [kt, k] of [[PICC_AUTHENT1B, kb], [PICC_AUTHENT1A, ka]]) {
          if (!k) continue;
          const d = await readOneBlock(blk, kt, k);
          if (d) {
            blocksMap.set(blk, d);
            break;
          }
        }
      }
      return blocksMap;
    }

    async function checkKeysOfSectors(sectors, keys, lang, showProgress = true) {
      if (!keys.length || sectors <= 0) return new Map();
      const totalPairs = Math.min(sectors * 2, 80);
      const found = new Map();
      const isBle = transport && transport.getMode() === "ble";
      const bleMtu = isBle && typeof transport.getBleChunkBytes === "function" ? transport.getBleChunkBytes() : 20;
      const batchSize = isBle ? (bleMtu >= 120 ? 40 : 20) : 80;
      const totalBatches = Math.ceil(keys.length / batchSize);
      const baseMask = mf1SkipMask(sectors);

      for (let b = 0; b < keys.length; b += batchSize) {
        if (found.size >= totalPairs) break;
        const batch = keys.slice(b, b + batchSize);
        const batchIdx = Math.floor(b / batchSize) + 1;
        if (showProgress) {
          setProgress(
            `字典比对第 ${batchIdx}/${totalBatches} 批（${batch.length} 把密钥，已解 ${found.size}/${totalPairs}）`,
            `Dictionary batch ${batchIdx}/${totalBatches} (${batch.length} keys, ${found.size}/${totalPairs} found)`,
          );
        }
        const mask = baseMask.slice();
        for (const p of found.keys()) {
          if (p >= 0 && p < 80) mask[p >> 3] |= 1 << (7 - (p % 8));
        }
        let unsetBits = 0;
        for (let i = 0; i < 80; i++) {
          if (((mask[i >> 3] >> (7 - (i % 8))) & 1) === 0) unsetBits++;
        }
        const payload = concatBytes(mask, ...batch);
        const timeoutMs = Math.round((3.0 + (unsetBits + 1) * batch.length * 0.16) * 1000);
        const resp = await sendCmd(CMD_MF1_CHECK_KEYS_OF_SECTORS, payload, timeoutMs);
        if (resp.status !== STATUS_HF_TAG_OK || resp.data.length !== 490) break;
        for (let k = 0; k < totalPairs; k++) {
          const hit = (resp.data[k >> 3] >> (7 - (k % 8))) & 1;
          if (hit && !found.has(k)) {
            found.set(k, resp.data.subarray(10 + 6 * k, 16 + 6 * k).slice());
          }
        }
      }
      return found;
    }

    async function authOneKey(block, ktype, key) {
      const r = await sendCmd(CMD_MF1_AUTH_ONE_KEY_BLOCK, concatBytes(new Uint8Array([ktype, block]), key), 3000);
      return r.status === STATUS_HF_TAG_OK;
    }

    async function readOneBlock(block, ktype, key) {
      const r = await sendCmd(CMD_MF1_READ_ONE_BLOCK, concatBytes(new Uint8Array([ktype, block]), key), 3500);
      return r.status === STATUS_HF_TAG_OK && r.data.length === 16 ? r.data : null;
    }

    async function writeOneBlock(block, ktype, key, blockData) {
      const r = await sendCmd(CMD_MF1_WRITE_ONE_BLOCK, concatBytes(new Uint8Array([ktype, block]), key, blockData), 3500);
      return r.status === STATUS_HF_TAG_OK;
    }

    async function hf14aRaw(data, { bitlen = null, activateRf = false, waitResp = true, appendCrc = false, autoSelect = false, keepRf = true, checkRespCrc = false, timeoutMs = 120 } = {}) {
      const opts =
        ((activateRf ? 1 : 0) << 7) |
        ((waitResp ? 1 : 0) << 6) |
        ((appendCrc ? 1 : 0) << 5) |
        ((autoSelect ? 1 : 0) << 4) |
        ((keepRf ? 1 : 0) << 3) |
        ((checkRespCrc ? 1 : 0) << 2);
      const blen = bitlen !== null ? bitlen : data.length * 8;
      const hdr = new Uint8Array([opts, (timeoutMs >>> 8) & 0xFF, timeoutMs & 0xFF, (blen >>> 8) & 0xFF, blen & 0xFF]);
      const r = await sendCmd(CMD_HF14A_RAW, concatBytes(hdr, data), timeoutMs + 2000);
      return { status: r.status, data: r.data };
    }

    async function gen1aUnlock() {
      const r1 = await hf14aRaw(new Uint8Array([0x40]), { bitlen: 7, activateRf: true, waitResp: true, keepRf: true });
      if (r1.status !== STATUS_HF_TAG_OK || r1.data.length !== 1 || r1.data[0] !== 0x0A) return false;
      const r2 = await hf14aRaw(new Uint8Array([0x43]), { bitlen: 8, activateRf: false, waitResp: true, keepRf: true });
      return r2.status === STATUS_HF_TAG_OK && r2.data.length === 1 && r2.data[0] === 0x0A;
    }

    async function gen1aWriteBlock(block, blockData) {
      const r1 = await hf14aRaw(new Uint8Array([0xA0, block]), { appendCrc: true, waitResp: true, keepRf: true });
      if (r1.status !== STATUS_HF_TAG_OK || r1.data.length !== 1 || r1.data[0] !== 0x0A) return false;
      const r2 = await hf14aRaw(blockData, { appendCrc: true, waitResp: true, keepRf: true });
      return r2.status === STATUS_HF_TAG_OK && r2.data.length === 1 && r2.data[0] === 0x0A;
    }

    async function finishSlot(slot, uid, complete, anyKeys) {
      const rNick = await sendCmd(CMD_GET_SLOT_TAG_NICK, new Uint8Array([slot, 2]));
      const curNick = rNick.status === STATUS_SUCCESS ? new TextDecoder().decode(rNick.data).trim() : "";
      const base = curNick.replace(/[~?]$/, "").trim() || `HF-${bytesToHex(uid)}`;
      let nick = base;
      if (complete) {
        await sendCmd(CMD_MF1_SET_DETECTION_ENABLE, new Uint8Array([0]));
      } else {
        const rDetEn = await sendCmd(CMD_MF1_GET_DETECTION_ENABLE);
        const detWasOn = rDetEn.status === STATUS_SUCCESS && rDetEn.data.length ? Boolean(rDetEn.data[0]) : false;
        if (!detWasOn) {
          await sendCmd(CMD_MF1_SET_DETECTION_ENABLE, new Uint8Array([1]));
        }
        nick = base + (anyKeys ? "~" : "?");
      }
      const encNick = encodeSafeUtf8(nick.replace(/[~?]$/, ""), complete ? 32 : 31);
      const finalBytes = complete ? encNick : concatBytes(encNick, new TextEncoder().encode(anyKeys ? "~" : "?"));
      await sendCmd(CMD_SET_SLOT_TAG_NICK, concatBytes(new Uint8Array([slot, 2]), finalBytes));
      await sendCmd(CMD_SLOT_DATA_CONFIG_SAVE);
      return new TextDecoder().decode(finalBytes);
    }

    async function patchSlotTrailers(sectors, existing, keysByPos) {
      let patched = 0;
      for (let sec = 0; sec < sectors; sec++) {
        const ka = keysByPos.get(sec * 2);
        const kb = keysByPos.get(sec * 2 + 1);
        if (!ka && !kb) continue;
        const arr = (existing.get(sec) || new Uint8Array([0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x07, 0x80, 0x69, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF])).slice();
        if (ka) arr.set(ka, 0);
        if (kb) arr.set(kb, 10);
        const r = await sendCmd(CMD_MF1_WRITE_EMU_BLOCK_DATA, concatBytes(new Uint8Array([mf1TrailerBlock(sec)]), arr));
        if (r.status === STATUS_SUCCESS) patched++;
      }
      return patched;
    }

    async function fetchDetectionLogs(count) {
      const records = [];
      let index = 0;
      while (index < count) {
        const r = await sendCmd(CMD_MF1_GET_DETECTION_LOG, writeU32BE(index), 5000);
        if (r.status !== STATUS_SUCCESS) break;
        const n = Math.floor(r.data.length / 18);
        if (n === 0) break;
        for (let i = 0; i < n; i++) {
          const base = i * 18;
          records.push({
            block: r.data[base],
            is_key_b: Boolean(r.data[base + 1] & 1),
            uid: r.data.subarray(base + 2, base + 6).slice(),
            nt: r.data.subarray(base + 6, base + 10).slice(),
            nr: r.data.subarray(base + 10, base + 14).slice(),
            ar: r.data.subarray(base + 14, base + 18).slice(),
          });
        }
        index += n;
      }
      return records;
    }

    async function solveNestedWithWasm(kblock, ktype, kkey, tblock, ttype, prng) {
      const solver = window.ChameleonSolver;
      if (!solver) throw new Error("WASM solver not loaded");
      for (let attempt = 0; attempt < 2; attempt++) {
        let candidates = [];
        if (prng === 0) {
          const r = await sendCmd(CMD_MF1_STATIC_NESTED_ACQUIRE, concatBytes(new Uint8Array([ktype, kblock]), kkey, new Uint8Array([ttype, tblock])), 18000);
          if (r.status !== STATUS_HF_TAG_OK || r.data.length < 20) continue;
          const uid = readU32BE(r.data, 0);
          const samples = [];
          for (let off = 4; off + 8 <= r.data.length; off += 8) {
            samples.push({ nt1: readU32BE(r.data, off), nt2: readU32BE(r.data, off + 4) });
          }
          candidates = await solver.solveStaticNested({ uid, keyType: ttype, samples });
        } else if (prng === 1) {
          const rDist = await sendCmd(CMD_MF1_DETECT_NT_DIST, concatBytes(new Uint8Array([ktype, kblock]), kkey), 15000);
          if (rDist.status !== STATUS_HF_TAG_OK || rDist.data.length !== 8) return null;
          const duid = readU32BE(rDist.data, 0);
          const dist = readU32BE(rDist.data, 4);
          const rSam = await sendCmd(CMD_MF1_NESTED_ACQUIRE, concatBytes(new Uint8Array([ktype, kblock]), kkey, new Uint8Array([ttype, tblock])), 18000);
          if (rSam.status !== STATUS_HF_TAG_OK || rSam.data.length < 18) continue;
          const samples = [];
          for (let off = 0; off + 9 <= rSam.data.length; off += 9) {
            samples.push({ nt1: readU32BE(rSam.data, off), nt2: readU32BE(rSam.data, off + 4), par: rSam.data[off + 8] });
          }
          candidates = await solver.solveNested({ uid: duid, dist, samples });
        } else {
          return null;
        }

        for (const candHex of candidates) {
          const kb = hexToBytes(candHex);
          if (await authOneKey(tblock, ttype, kb)) {
            return kb;
          }
        }
      }
      return null;
    }

    async function darksideWithWasm(maxRounds = 3) {
      const solver = window.ChameleonSolver;
      if (!solver) return null;
      const samples = [];
      let first = 1;
      for (let i = 0; i <= maxRounds; i++) {
        const r = await sendCmd(CMD_MF1_DARKSIDE_ACQUIRE, new Uint8Array([PICC_AUTHENT1A, 3, first, 30]), 330000);
        first = 0;
        if (r.status !== STATUS_HF_TAG_OK || r.data.length !== 33 || r.data[0] !== 0) break;
        const uid = readU32BE(r.data, 1);
        const nt1 = readU32BE(r.data, 5);
        const par = readU64BigIntBE(r.data, 9);
        const ks1 = readU64BigIntBE(r.data, 17);
        const nr = readU32BE(r.data, 25);
        const ar = readU32BE(r.data, 29);
        if (par !== 0n) samples.length = 0;
        samples.push({ nt1, nr, ar, ks1: ks1.toString(), par: par.toString() });
        const cands = await solver.solveDarkside({ uid, samples });
        for (const candHex of cands) {
          const kb = hexToBytes(candHex);
          if (await authOneKey(3, PICC_AUTHENT1A, kb)) return kb;
        }
      }
      return null;
    }

    async function checkKeysOnBlock(block, keyType, keyBytesList) {
      if (!Array.isArray(keyBytesList) || !keyBytesList.length) return null;
      const bleChunk = transport && typeof transport.getBleChunkBytes === "function" ? transport.getBleChunkBytes() : 20;
      const batchSize = transport && transport.getMode() === "ble" ? (bleChunk >= 120 ? 48 : 24) : 80;
      for (let off = 0; off < keyBytesList.length; off += batchSize) {
        const chunk = keyBytesList.slice(off, off + batchSize);
        const payload = concatBytes(new Uint8Array([block & 0xFF, keyType & 0xFF, chunk.length & 0xFF]), ...chunk);
        const r = await sendCmd(CMD_MF1_CHECK_KEYS_ON_BLOCK, payload, 15000);
        if (r.status === STATUS_HF_TAG_OK && r.data.length === 7 && r.data[0] === 1) {
          return r.data.slice(1, 7);
        }
      }
      return null;
    }

    async function rf08sAcquireAll(sectors) {
      const acqSectors = Math.max(1, Math.min(sectors, 36));
      for (const bkeyHex of RF08S_BACKDOOR_KEYS) {
        const bkey = hexToBytes(bkeyHex);
        // Always pass starting_sector=0 (firmware copies starting at sector_data[0]).
        const rProbe = await sendCmd(CMD_MF1_ENC_NESTED_ACQUIRE, concatBytes(bkey, new Uint8Array([1, 0])), 6000);
        if (rProbe.status !== STATUS_HF_TAG_OK || rProbe.data.length < 18) continue;
        let raw = rProbe.data;
        if (acqSectors > 1) {
          const rFull = await sendCmd(CMD_MF1_ENC_NESTED_ACQUIRE, concatBytes(bkey, new Uint8Array([acqSectors, 0])), 30000);
          if (rFull.status === STATUS_HF_TAG_OK && rFull.data.length >= 18) raw = rFull.data;
        }
        const uid = readU32BE(raw, 0);
        const entries = [];
        for (let off = 4; off + 14 <= raw.length; off += 14) {
          const ntAHi = readU16BE(raw, off);
          const parA = raw[off + 2] & 0x0F;
          const ntEncA = readU32BE(raw, off + 3);
          const ntBHi = readU16BE(raw, off + 7);
          const parB = raw[off + 9] & 0x0F;
          const ntEncB = readU32BE(raw, off + 10);
          entries.push({
            sector: entries.length,
            ntA: reconstructRf08sNt(ntAHi),
            parA,
            ntEncA,
            ntB: reconstructRf08sNt(ntBHi),
            parB,
            ntEncB,
          });
        }
        if (entries.length) return { uid, entries };
      }
      return null;
    }

    async function rf08sAttackWithWasm(sectors, found, caps, lang, setProgress) {
      const solver = window.ChameleonSolver;
      if (!solver || typeof solver.solveRf08sFilter !== "function" || typeof solver.solveRf08s1Key !== "function") {
        return false;
      }
      if (caps && caps.size && (!caps.has(CMD_MF1_ENC_NESTED_ACQUIRE) || !caps.has(CMD_MF1_CHECK_KEYS_ON_BLOCK))) {
        return false;
      }
      setProgress("探测 FM11RF08S 后门机制…", "Probing FM11RF08S backdoor…");
      const acq = await rf08sAcquireAll(sectors);
      if (!acq) return false;
      const { uid, entries } = acq;
      let recoveredAny = false;

      const pending = [];
      for (const entry of entries) {
        const sec = entry.sector;
        if (found.has(sec * 2) && found.has(sec * 2 + 1)) continue;
        if (entry.ntA === entry.ntB) continue;
        const candsB = await solver.solveRf08sFilter({
          uid,
          ntA: entry.ntA,
          ntEncA: entry.ntEncA,
          parErrA: entry.parA,
          ntB: entry.ntB,
          ntEncB: entry.ntEncB,
          parErrB: entry.parB,
          side: 1,
        });
        pending.push({ entry, candsB });
      }
      pending.sort((x, y) => x.candsB.length - y.candsB.length);

      for (let idx = 0; idx < pending.length; idx++) {
        const { entry, candsB } = pending[idx];
        const sec = entry.sector;
        if (found.has(sec * 2) && found.has(sec * 2 + 1)) continue;
        const tblock = mf1TrailerBlock(sec);
        setProgress(
          `WASM FM11RF08S 后门解扇区 S${String(sec).padStart(2, "0")}（${idx + 1}/${pending.length}，${candsB.length} 候选）`,
          `WASM FM11RF08S sector S${String(sec).padStart(2, "0")} (${idx + 1}/${pending.length}, ${candsB.length} cands)`,
        );

        let kb = found.get(sec * 2 + 1) || null;
        const ka = found.get(sec * 2) || null;
        if (!kb && candsB.length) {
          const kbHit = await checkKeysOnBlock(tblock, PICC_AUTHENT1B, candsB.map(hexToBytes));
          if (kbHit) {
            kb = kbHit;
            found.set(sec * 2 + 1, kbHit);
            recoveredAny = true;
            const prop = await checkKeysOfSectors(sectors, [kbHit], lang, false);
            for (const [pk, pv] of prop.entries()) if (!found.has(pk)) found.set(pk, pv);
          }
        }
        if (!ka) {
          let candsA = [];
          if (kb) {
            candsA = await solver.solveRf08s1Key({
              uid,
              ntKnown: entry.ntB,
              keyKnownHex: bytesToHex(kb),
              ntTarget: entry.ntA,
              ntEncTarget: entry.ntEncA,
              parErrTarget: entry.parA,
            });
          }
          if (!candsA.length) {
            candsA = await solver.solveRf08sFilter({
              uid,
              ntA: entry.ntA,
              ntEncA: entry.ntEncA,
              parErrA: entry.parA,
              ntB: entry.ntB,
              ntEncB: entry.ntEncB,
              parErrB: entry.parB,
              side: 0,
            });
          }
          if (candsA.length) {
            const kaHit = await checkKeysOnBlock(tblock, PICC_AUTHENT1A, candsA.map(hexToBytes));
            if (kaHit) {
              found.set(sec * 2, kaHit);
              recoveredAny = true;
              const prop = await checkKeysOfSectors(sectors, [kaHit], lang, false);
              for (const [pk, pv] of prop.entries()) if (!found.has(pk)) found.set(pk, pv);
            }
          }
        }
      }
      return recoveredAny;
    }

    function apiErr(message, { status = 400, code = "" } = {}) {
      const err = new Error(message);
      err.status = status;
      err.code = code;
      return err;
    }

    async function ensureStaticInfoAndCaps() {
      const curKey = `${transport.getMode()}:${transport.getDeviceName()}`;
      if (staticInfoCache && staticInfoKey === curKey) return staticInfoCache;
      const rVer = await sendCmd(CMD_GET_APP_VERSION);
      const rGit = await sendCmd(CMD_GET_GIT_VERSION);
      const rMod = await sendCmd(CMD_GET_DEVICE_MODEL);
      const caps = new Set();
      try {
        const rCaps = await sendCmd(CMD_GET_DEVICE_CAPABILITIES);
        if (rCaps.status === STATUS_SUCCESS && rCaps.data.length >= 2) {
          for (let off = 0; off + 1 < rCaps.data.length; off += 2) {
            caps.add(readU16BE(rCaps.data, off));
          }
        }
      } catch (_) {}
      staticInfoCache = {
        appVer: rVer.status === STATUS_SUCCESS && rVer.data.length >= 2 ? `v${rVer.data[0]}.${rVer.data[1]}` : "v2.3",
        gitVer: rGit.status === STATUS_SUCCESS ? new TextDecoder().decode(rGit.data) : "unknown",
        modelCode: rMod.status === STATUS_SUCCESS && rMod.data.length ? rMod.data[0] : 0,
        caps,
      };
      staticInfoKey = curKey;
      return staticInfoCache;
    }

    function applySnapshotCaches(snap) {
      if (transport.getMode() === "ble" && typeof transport.setBleChunkBytes === "function") {
        const safeChunk = snap.ble_mtu_payload > 23 ? Math.min(180, snap.ble_mtu_payload - 3) : 20;
        transport.setBleChunkBytes(safeChunk);
      }
      if (slotUidFp && snap.slots_fingerprint && snap.slots_fingerprint !== slotUidFp) {
        invalidateSlotUidCache();
      }
      const modeName = transport.getMode() === "ble" ? "Web BLE" : "Web Serial";
      const statusPayload = {
        connected: true,
        demo_mode: false,
        static_web_mode: true,
        busy: false,
        transport: transport.getMode(),
        port: `${modeName} · ${transport.getDeviceName()}`,
        rtt_ms: transport.getRttMs(),
        model: staticInfoCache.modelCode === 1 ? "ChameleonLite" : "ChameleonUltra",
        model_code: staticInfoCache.modelCode,
        app_version: staticInfoCache.appVer,
        git_version: staticInfoCache.gitVer,
        active_slot: snap.active_slot,
        battery_mv: snap.battery_mv,
        battery_pct: snap.battery_pct,
        device_mode: snap.device_mode,
        slots_fingerprint: snap.slots_fingerprint,
        detection_log_count: snap.detection_log_count,
        ble_mtu_payload: snap.ble_mtu_payload,
      };
      const slotsPayload = {
        demo_mode: false,
        busy: false,
        active_slot: snap.active_slot,
        slots: enrichSlots(snap.slots),
      };
      lastStatusCache = statusPayload;
      lastSlotsCache = slotsPayload;
      lastSnapshotAt = performance.now();
      return { statusPayload, slotsPayload };
    }

    async function handleStatus(lang) {
      if (!transport || !transport.isConnected()) {
        clearConnCaches();
        return {
          connected: false,
          demo_mode: true,
          static_web_mode: true,
          transport: null,
          port: tMsg(lang, "未连接（点击顶部选择蓝牙 / USB）", "Not connected (click to pair BLE / USB)"),
          rtt_ms: 0,
          model: "ChameleonUltra",
          app_version: "v2.3",
          git_version: "Web Edition",
          active_slot: demoActiveSlot,
          battery_mv: 4080,
          battery_pct: 88,
          device_mode: "EMULATOR",
          slots_fingerprint: "",
          detection_log_count: 0,
        };
      }
      const res = await runSessionNowait(async () => {
        await ensureStaticInfoAndCaps();
        if (staticInfoCache.caps.has(CMD_GET_STUDIO_SNAPSHOT)) {
          const rSnap = await sendCmd(CMD_GET_STUDIO_SNAPSHOT);
          if (rSnap.status === STATUS_SUCCESS) {
            const snap = parseStudioSnapshot(rSnap.data);
            if (snap) {
              return applySnapshotCaches(snap).statusPayload;
            }
          }
        }
        const rAct = await sendCmd(CMD_GET_ACTIVE_SLOT);
        const rBat = await sendCmd(CMD_GET_BATTERY_INFO);
        const rMode = await sendCmd(CMD_GET_DEVICE_MODE);
        const rInfo = await sendCmd(CMD_GET_SLOT_INFO);
        const rEn = await sendCmd(CMD_GET_ENABLED_SLOTS);
        const rDet = await sendCmd(CMD_MF1_GET_DETECTION_COUNT);

        const pct = rBat.status === STATUS_SUCCESS && rBat.data.length >= 3 ? rBat.data[2] : 0;
        const mv = rBat.status === STATUS_SUCCESS && rBat.data.length >= 2 ? readU16BE(rBat.data, 0) : 0;
        const devModeByte = rMode.status === STATUS_SUCCESS && rMode.data.length ? rMode.data[0] : 0;
        const detCnt = rDet.status === STATUS_SUCCESS && rDet.data.length === 4 ? readU32BE(rDet.data, 0) : 0;
        const activeSlot = rAct.status === STATUS_SUCCESS && rAct.data.length ? rAct.data[0] : 0;

        // Simple lightweight fingerprint from slot info + enabled bytes + activeSlot
        const fpParts = [String(activeSlot)];
        if (rInfo.status === STATUS_SUCCESS) fpParts.push(bytesToHex(rInfo.data));
        if (rEn.status === STATUS_SUCCESS) fpParts.push(bytesToHex(rEn.data));
        const slotsFp = fpParts.join(":").slice(0, 24);
        if (slotUidFp && slotsFp && slotsFp !== slotUidFp) {
          invalidateSlotUidCache();
        }

        const modeName = transport.getMode() === "ble" ? "Web BLE" : "Web Serial";
        const payload = {
          connected: true,
          demo_mode: false,
          static_web_mode: true,
          busy: false,
          transport: transport.getMode(),
          port: `${modeName} · ${transport.getDeviceName()}`,
          rtt_ms: transport.getRttMs(),
          model: staticInfoCache.modelCode === 1 ? "ChameleonLite" : "ChameleonUltra",
          model_code: staticInfoCache.modelCode,
          app_version: staticInfoCache.appVer,
          git_version: staticInfoCache.gitVer,
          active_slot: activeSlot,
          battery_mv: mv,
          battery_pct: pct,
          device_mode: devModeByte === 1 ? "READER" : "EMULATOR",
          slots_fingerprint: slotsFp,
          detection_log_count: detCnt === 0xFFFFFFFF ? 0 : detCnt,
        };
        lastStatusCache = payload;
        return payload;
      });
      if (res.skipped) {
        if (lastStatusCache) return { ...lastStatusCache, busy: true, rtt_ms: 0 };
        return {
          connected: true,
          demo_mode: false,
          static_web_mode: true,
          busy: true,
          transport: transport.getMode(),
          port: `${transport.getMode() === "ble" ? "Web BLE" : "Web Serial"} · ${transport.getDeviceName()}`,
          rtt_ms: 0,
          model: "ChameleonUltra",
          model_code: 0,
          app_version: "v2.3",
          git_version: "",
          active_slot: 0,
          battery_mv: 0,
          battery_pct: 0,
          device_mode: "EMULATOR",
          slots_fingerprint: "",
          detection_log_count: 0,
        };
      }
      return res.value;
    }

    async function handleSlots(lang = "zh-CN") {
      if (!transport || !transport.isConnected()) {
        clearConnCaches();
        return { demo_mode: true, busy: false, active_slot: demoActiveSlot, slots: enrichSlots(localizeDemoSlots(demoSlots, lang)) };
      }
      if (lastSlotsCache && lastSnapshotAt && (performance.now() - lastSnapshotAt) < 1500) {
        return lastSlotsCache;
      }
      const querySlots = async () => {
        await ensureStaticInfoAndCaps();
        if (staticInfoCache.caps.has(CMD_GET_STUDIO_SNAPSHOT)) {
          const rSnap = await sendCmd(CMD_GET_STUDIO_SNAPSHOT);
          if (rSnap.status === STATUS_SUCCESS) {
            const snap = parseStudioSnapshot(rSnap.data);
            if (snap) {
              return applySnapshotCaches(snap).slotsPayload;
            }
          }
        }
        const rAct = await sendCmd(CMD_GET_ACTIVE_SLOT);
        const rInfo = await sendCmd(CMD_GET_SLOT_INFO);
        const rEn = await sendCmd(CMD_GET_ENABLED_SLOTS);
        const dec = new TextDecoder();
        const slots = [];
        for (let s = 0; s < 8; s++) {
          const hfType = rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32 ? readU16BE(rInfo.data, s * 4) : 0;
          const lfType = rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32 ? readU16BE(rInfo.data, s * 4 + 2) : 0;
          const hfEn = rEn.status === STATUS_SUCCESS && rEn.data.length >= 16 ? Boolean(rEn.data[s * 2]) : hfType !== 0;
          const lfEn = rEn.status === STATUS_SUCCESS && rEn.data.length >= 16 ? Boolean(rEn.data[s * 2 + 1]) : lfType !== 0;
          let hfNick = "";
          let lfNick = "";
          if (hfType !== 0) {
            const rHn = await sendCmd(CMD_GET_SLOT_TAG_NICK, new Uint8Array([s, 2]));
            if (rHn.status === STATUS_SUCCESS) hfNick = dec.decode(rHn.data);
          }
          if (lfType !== 0) {
            const rLn = await sendCmd(CMD_GET_SLOT_TAG_NICK, new Uint8Array([s, 1]));
            if (rLn.status === STATUS_SUCCESS) lfNick = dec.decode(rLn.data);
          }
          slots.push({
            slot: s,
            hf_type: hfType,
            hf_name: TAG_NAMES[hfType] || `HF-${hfType}`,
            hf_nick: hfNick,
            hf_enabled: hfEn,
            lf_type: lfType,
            lf_name: TAG_NAMES[lfType] || `LF-${lfType}`,
            lf_nick: lfNick,
            lf_enabled: lfEn,
          });
        }
        const payload = {
          demo_mode: false,
          busy: false,
          active_slot: rAct.status === STATUS_SUCCESS && rAct.data.length ? rAct.data[0] : 0,
          slots: enrichSlots(slots),
        };
        lastSlotsCache = payload;
        return payload;
      };

      if (!lastSlotsCache) {
        return runSession(querySlots);
      }
      const res = await runSessionNowait(querySlots);
      if (res.skipped) {
        return { ...lastSlotsCache, busy: true };
      }
      return res.value;
    }

    async function handleDump(slot, lang) {
      if (!transport || !transport.isConnected()) {
        const s = demoSlots[slot] || {};
        const hfType = s.hf_type || 0;
        const lfType = s.lf_type || 0;
        if (hfType === 0 && lfType !== 0) {
          const lfUidHex = s.lf_uid || "00 1A 2B 3C 4D";
          return {
            supported: true,
            kind: "lf",
            demo_mode: true,
            slot,
            lf_type: lfType,
            uid_hex: lfUidHex,
            anatomy: analyzeSlotDump(slot, [], { hfType: 0, lfType, lfUidHex, demoMode: true }),
          };
        }
        if (!MF1_TYPES.has(hfType)) {
          if (hfType === 0 && lfType === 0) {
            return { supported: false, demo_mode: true, slot, reason: tMsg(lang, "该卡位为空卡位，暂无可透视数据。", "This slot is empty; no card data to inspect.") };
          }
          const tname = TAG_NAMES[hfType] || hfType;
          const chip = classifyCard({ hfType, lfType, uidHex: s.hf_uid || s.lf_uid || "" });
          return {
            supported: false,
            demo_mode: true,
            slot,
            hf_type: hfType,
            lf_type: lfType,
            uid_hex: s.hf_uid || s.lf_uid || "",
            reason: tMsg(lang, `该卡位当前高频类型为 ${tname}，仅 MIFARE Classic 卡支持 16 扇区透视。`, `Current HF type is ${tname}; only MIFARE Classic cards support sector-map inspection.`),
            anatomy: { chip, diagnostics: chip.diagnostics },
          };
        }
        const uidBytes = hexToBytes(s.hf_uid || "DEADBEEF").subarray(0, 4);
        const block0 = new Uint8Array(16);
        block0.set(uidBytes, 0);
        block0.set(hexToBytes("55880400C102030405060708"), 4);
        const trDefault = new Uint8Array([0, 0, 0, 0, 0, 0, 0xFF, 0x07, 0x80, 0x69, 0, 0, 0, 0, 0, 0]);
        const blocks = Array.from({ length: hfType === 1000 ? 20 : 64 }, (_, idx) => (idx === 0 ? block0 : (idx % 4 === 3 ? trDefault : new Uint8Array(16))));
        return formatDump(slot, blocks, { demoMode: true, hfType, lfType, lfUidHex: s.lf_uid || "" });
      }

      const rAct = await sendCmd(CMD_GET_ACTIVE_SLOT);
      const prevSlot = rAct.status === STATUS_SUCCESS && rAct.data.length ? rAct.data[0] : 0;
      const rMode = await sendCmd(CMD_GET_DEVICE_MODE);
      const prevMode = rMode.status === STATUS_SUCCESS && rMode.data.length ? rMode.data[0] : 0;
      const rInfo = await sendCmd(CMD_GET_SLOT_INFO);
      const hfType = rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32 ? readU16BE(rInfo.data, slot * 4) : 0;
      const lfType = rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32 ? readU16BE(rInfo.data, slot * 4 + 2) : 0;

      try {
        if (prevMode === 1) await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0]));
        await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([slot]));
        let lfUidHex = "";
        if (lfType === 100) {
          const rLf = await sendCmd(CMD_EM410X_GET_EMU_ID);
          if (rLf.status === STATUS_SUCCESS && rLf.data.length >= 7) {
            lfUidHex = bytesToHex(rLf.data.subarray(2, 7), " ");
          }
        } else if (lfType === 200) {
          const rLf = await sendCmd(CMD_HIDPROX_GET_EMU_ID);
          if (rLf.status === STATUS_SUCCESS && rLf.data.length >= 13) {
            lfUidHex = bytesToHex(rLf.data.subarray(0, 13), " ");
          }
        }
        if (hfType === 0 && lfType !== 0) {
          return {
            supported: true,
            kind: "lf",
            demo_mode: false,
            slot,
            lf_type: lfType,
            uid_hex: lfUidHex,
            anatomy: analyzeSlotDump(slot, [], { hfType: 0, lfType, lfUidHex, demoMode: false }),
          };
        }
        if (!MF1_TYPES.has(hfType)) {
          const uidB = await readActiveUid();
          const hfUid = uidB ? bytesToHex(uidB, " ") : "";
          const tname = TAG_NAMES[hfType] || hfType;
          const chip = classifyCard({ hfType, lfType, uidHex: hfUid || lfUidHex });
          return {
            supported: false,
            demo_mode: false,
            slot,
            hf_type: hfType,
            lf_type: lfType,
            uid_hex: hfUid || lfUidHex,
            reason: tMsg(lang, `该卡位类型为 ${tname}，仅 MIFARE Classic 卡支持 16 扇区透视。`, `This slot is ${tname}; only MIFARE Classic slots support sector-map inspection.`),
            anatomy: { chip, diagnostics: chip.diagnostics },
          };
        }

        const rAc = await sendCmd(CMD_HF14A_GET_ANTI_COLL_DATA);
        let atqaHex = "";
        let sakHex = "";
        if (rAc.status === STATUS_SUCCESS && rAc.data.length >= 4) {
          const ulen = rAc.data[0];
          if (rAc.data.length >= 3 + ulen) atqaHex = bytesToHex(rAc.data.subarray(1 + ulen, 3 + ulen));
          if (rAc.data.length >= 4 + ulen) sakHex = rAc.data[3 + ulen].toString(16).padStart(2, "0").toUpperCase();
        }
        const totalBlocks = hfType === 1000 ? 20 : (hfType === 1001 ? 64 : (hfType === 1002 ? 128 : 256));
        const blocks = [];
        for (let start = 0; start < totalBlocks; start += 32) {
          const cnt = Math.min(32, totalBlocks - start);
          const rRd = await sendCmd(CMD_MF1_READ_EMU_BLOCK_DATA, new Uint8Array([start, cnt]), 5000);
          if (rRd.status !== STATUS_SUCCESS || rRd.data.length !== cnt * 16) {
            return { supported: false, demo_mode: false, reason: tMsg(lang, "读取卡槽块数据失败。", "Failed to read slot block data.") };
          }
          for (let i = 0; i < cnt; i++) {
            blocks.push(rRd.data.subarray(i * 16, (i + 1) * 16).slice());
          }
        }
        const flag = Boolean(loadStyles()[String(slot)]?.needs_data_read);
        return formatDump(slot, blocks, {
          demoMode: false,
          hfType,
          lfType,
          lfUidHex,
          sak: sakHex,
          atqa: atqaHex,
          needsDataReadFlag: flag,
        });
      } finally {
        await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([prevSlot])).catch(() => {});
        if (prevMode === 1) await sendCmd(CMD_CHANGE_MODE, new Uint8Array([1])).catch(() => {});
      }
    }

    function normUidStr(u) {
      return String(u || "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
    }

    async function collectDeviceSlotUids() {
      const rAct = await sendCmd(CMD_GET_ACTIVE_SLOT);
      const prevSlot = rAct.status === STATUS_SUCCESS && rAct.data.length ? rAct.data[0] : 0;
      const rInfo = await sendCmd(CMD_GET_SLOT_INFO);
      const dec = new TextDecoder();
      const records = [];
      try {
        for (let s = 0; s < 8; s++) {
          const hfType = rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32 ? readU16BE(rInfo.data, s * 4) : 0;
          const lfType = rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32 ? readU16BE(rInfo.data, s * 4 + 2) : 0;
          const rHn = await sendCmd(CMD_GET_SLOT_TAG_NICK, new Uint8Array([s, 2]));
          const rLn = await sendCmd(CMD_GET_SLOT_TAG_NICK, new Uint8Array([s, 1]));
          const hfNick = rHn.status === STATUS_SUCCESS ? dec.decode(rHn.data) : "";
          const lfNick = rLn.status === STATUS_SUCCESS ? dec.decode(rLn.data) : "";
          let hfUid = "";
          let lfUid = "";
          if (hfType !== 0 || lfType === 100 || lfType === 101) {
            await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([s]));
            if (hfType !== 0) {
              const rAc = await sendCmd(CMD_HF14A_GET_ANTI_COLL_DATA);
              if (rAc.status === STATUS_SUCCESS && rAc.data.length >= 1) {
                const ulen = rAc.data[0];
                if ((ulen === 4 || ulen === 7 || ulen === 10) && rAc.data.length >= 1 + ulen) {
                  hfUid = bytesToHex(rAc.data.subarray(1, 1 + ulen), " ");
                }
              }
            }
            if (lfType === 100 || lfType === 101) {
              const rLf = await sendCmd(CMD_EM410X_GET_EMU_ID);
              if (rLf.status === STATUS_SUCCESS && rLf.data.length >= 7) {
                lfUid = bytesToHex(rLf.data.subarray(2, 7), " ");
              }
            }
          }
          records.push({
            slot: s,
            hf_uid: hfUid,
            lf_uid: lfUid,
            nick: hfNick || lfNick,
            is_empty: hfType === 0 && lfType === 0,
          });
        }
      } finally {
        await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([prevSlot])).catch(() => {});
      }
      slotUidCache = records;
      slotUidFp = lastStatusCache && lastStatusCache.slots_fingerprint ? lastStatusCache.slots_fingerprint : "";
      return records;
    }

    async function getCachedDeviceSlotUids() {
      if (slotUidCache) return slotUidCache;
      return collectDeviceSlotUids();
    }

    function findDuplicateAndEmpty(records, isLf, uidHex, lang = "zh-CN") {
      const emptyRec = records.find((r) => Boolean(r.is_empty));
      const suggestedSlot = emptyRec ? emptyRec.slot : null;
      const targetNorm = normUidStr(uidHex);
      let duplicate = null;
      for (const rec of records) {
        const existingUid = isLf ? rec.lf_uid : rec.hf_uid;
        if (existingUid && normUidStr(existingUid) === targetNorm) {
          duplicate = {
            slot: rec.slot,
            nick: rec.nick || tMsg(lang, `卡槽 ${String(rec.slot + 1).padStart(2, "0")}`, `Slot ${String(rec.slot + 1).padStart(2, "0")}`),
            source: "device",
          };
          break;
        }
      }
      if (!duplicate) {
        const known = loadKnownCards()[`${isLf ? "LF" : "HF"}:${targetNorm}`];
        if (known && typeof known === "object") {
          duplicate = {
            slot: known.slot,
            nick: known.nick || "",
            source: "history",
          };
        }
      }
      return { duplicate, suggested_slot: suggestedSlot };
    }

    function formatHfScanHit(uid, atqa, sak, ats) {
      const atqaHex = bytesToHex(atqa);
      const sakHex = sak.toString(16).padStart(2, "0").toUpperCase();
      const uidSpaced = bytesToHex(uid, " ");
      const chip = classifyCard({
        atqa: atqaHex,
        sak: sakHex,
        ats: ats ? bytesToHex(ats) : "",
        uidHex: uidSpaced,
      });
      return {
        found: true,
        freq: "HF (13.56 MHz)",
        card_type: sak === 0x08 ? "高频门禁卡 (MIFARE Classic 1K)" : (sak === 0x00 ? "高频门禁/标签 (NTAG)" : `高频卡 (SAK=0x${sakHex})`),
        uid_hex: uidSpaced,
        uid_dec: uid.length <= 8 ? Number(BigInt("0x" + bytesToHex(uid))) : 0,
        atqa: atqaHex,
        sak: sakHex,
        chip,
        diagnostics: chip.diagnostics,
      };
    }

    function formatLfScanHit(idBytes, lfType = 100) {
      const uidSpaced = bytesToHex(idBytes, " ");
      const chip = classifyCard({ lfType, uidHex: uidSpaced });
      return {
        found: true,
        freq: "LF (125 kHz)",
        card_type: "低频 ID 卡 (EM410X)",
        uid_hex: uidSpaced,
        uid_dec: idBytes.length <= 8 ? Number(BigInt("0x" + bytesToHex(idBytes))) : 0,
        atqa: "",
        sak: "",
        chip,
        diagnostics: chip.diagnostics,
      };
    }

    async function scanOnce({ includeLf = true, lang = "zh-CN", fromProbe = false } = {}) {
      if (!transport || !transport.isConnected()) {
        return {
          found: true,
          demo_mode: true,
          freq: "HF (13.56 MHz)",
          card_type: tMsg(lang, "高频门禁卡 (演示卡样)", "HF Access Card (Demo)"),
          uid_hex: "04 A1 B2 C3 D4 E5 F6",
          uid_dec: 1308338047313398,
          atqa: "0044",
          sak: "00",
          chip: classifyCard({ atqa: "0044", sak: "00", uidHex: "04 A1 B2 C3 D4 E5 F6" }),
        };
      }
      const noCardMsg = tMsg(lang, "没有感应到卡片，请将实体卡紧贴在变色龙背面中心后再试。", "No card detected — hold the physical card flat on the back antenna and try again.");
      await ensureStaticInfoAndCaps();
      if (staticInfoCache.caps.has(CMD_ATOMIC_CARD_SCAN)) {
        const flags = 0x01 | (includeLf ? 0x02 : 0) | (fromProbe ? 0 : 0x04);
        const rAtomic = await sendCmd(CMD_ATOMIC_CARD_SCAN, new Uint8Array([flags]), includeLf ? 4000 : 2500);
        if (rAtomic.status === STATUS_DEVICE_MODE_ERROR) {
          return { found: false, busy: true };
        }
        if (rAtomic.status === STATUS_SUCCESS) {
          const parsed = parseAtomicCardScan(rAtomic.data);
          if (parsed.kind === 1) return formatHfScanHit(parsed.uid, parsed.atqa, parsed.sak, parsed.ats);
          if (parsed.kind === 2) return formatLfScanHit(parsed.id, parsed.lfType);
          return { found: false, message: noCardMsg };
        }
      }

      const rMode = await sendCmd(CMD_GET_DEVICE_MODE);
      const prevMode = rMode.status === STATUS_SUCCESS && rMode.data.length ? rMode.data[0] : 0;
      let res = { found: false, message: noCardMsg };
      try {
        if (prevMode !== 1) await sendCmd(CMD_CHANGE_MODE, new Uint8Array([1]));
        const rHf = await sendCmd(CMD_HF14A_SCAN, new Uint8Array(0), 2500);
        if (rHf.status === STATUS_HF_TAG_OK && rHf.data.length >= 4) {
          const ulen = rHf.data[0];
          const uid = rHf.data.subarray(1, 1 + ulen);
          const atqa = rHf.data.subarray(1 + ulen, 3 + ulen);
          const sak = rHf.data.length > 3 + ulen ? rHf.data[3 + ulen] : 0;
          const atsLen = rHf.data.length > 4 + ulen ? rHf.data[4 + ulen] : 0;
          const ats = atsLen && rHf.data.length >= 5 + ulen + atsLen ? rHf.data.subarray(5 + ulen, 5 + ulen + atsLen) : null;
          res = formatHfScanHit(uid, atqa, sak, ats);
        } else if (includeLf) {
          const rLf = await sendCmd(CMD_EM410X_SCAN, new Uint8Array(0), 2500);
          if (rLf.status === STATUS_LF_TAG_OK && rLf.data.length >= 5) {
            res = formatLfScanHit(rLf.data.subarray(0, 5), 100);
          }
        }
        return res;
      } finally {
        await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0])).catch(() => {});
      }
    }

    async function handleImportScan(body, lang) {
      const slot = Number(body.slot);
      const freq = String(body.freq || "");
      const uidHex = String(body.uid_hex || "");
      const atqaHex = String(body.atqa || "");
      const sakHex = String(body.sak || "");
      const nick = String(body.nick || "");
      const icon = String(body.icon || "card").slice(0, 16);
      const theme = String(body.theme || "graphite");
      const deferDecrypt = Boolean(body.defer_decrypt);
      const normUid = uidHex.replace(/\s+/g, "").toUpperCase();
      const isLf = freq.includes("LF") || freq.includes("125");
      const uidBytes = hexToBytes(normUid);
      const formattedUid = bytesToHex(uidBytes, " ");

      if (!transport || !transport.isConnected()) {
        if (isLf) {
          Object.assign(demoSlots[slot], { lf_type: 100, lf_name: TAG_NAMES[100], lf_nick: nick, lf_enabled: true, lf_uid: formattedUid });
        } else {
          Object.assign(demoSlots[slot], { hf_type: 1001, hf_name: TAG_NAMES[1001], hf_nick: nick, hf_enabled: true, hf_uid: formattedUid });
        }
        const styles = loadStyles();
        styles[String(slot)] = { icon, theme, needs_data_read: false };
        saveStyles(styles);
        return { ok: true, demo_mode: true, slot, detection_enabled: false, needs_decrypt: false };
      }

      try {
        const cleanNick = encodeSafeUtf8(nick, 32);
        let detOn = false;
        let needsDecrypt = false;
        if (!isLf) {
          const atqaBytes = atqaHex ? hexToBytes(atqaHex).subarray(0, 2) : new Uint8Array([0x04, 0x00]);
          const sakByte = sakHex ? parseInt(sakHex, 16) & 0xFF : 0x08;
          const tagType = { 0x09: 1000, 0x08: 1001, 0x01: 1001, 0x10: 1002, 0x18: 1003 }[sakByte] || 1100;
          await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0]));
          await sendCmd(CMD_SET_SLOT_TAG_TYPE, concatBytes(new Uint8Array([slot]), writeU16BE(tagType)));
          await sendCmd(CMD_SET_SLOT_DATA_DEFAULT, concatBytes(new Uint8Array([slot]), writeU16BE(tagType)));
          await sendCmd(CMD_SET_SLOT_ENABLE, new Uint8Array([slot, 2, 1]));
          await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([slot]));
          const antiColl = concatBytes(new Uint8Array([uidBytes.length]), uidBytes, atqaBytes, new Uint8Array([sakByte, 0x00]));
          await sendCmd(CMD_HF14A_SET_ANTI_COLL_DATA, antiColl);
          let writeNick = cleanNick;
          if (deferDecrypt && MF1_TYPES.has(tagType)) {
            await sendCmd(CMD_MF1_SET_DETECTION_ENABLE, new Uint8Array([1]));
            detOn = true;
            needsDecrypt = true;
            const base = nick.replace(/[~?]$/, "").trim() || `HF-${bytesToHex(uidBytes)}`;
            writeNick = concatBytes(encodeSafeUtf8(base, 31), new TextEncoder().encode("?"));
          }
          await sendCmd(CMD_SET_SLOT_TAG_NICK, concatBytes(new Uint8Array([slot, 2]), writeNick));
        } else {
          await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0]));
          await sendCmd(CMD_SET_SLOT_TAG_TYPE, concatBytes(new Uint8Array([slot]), writeU16BE(100)));
          await sendCmd(CMD_SET_SLOT_DATA_DEFAULT, concatBytes(new Uint8Array([slot]), writeU16BE(100)));
          await sendCmd(CMD_SET_SLOT_ENABLE, new Uint8Array([slot, 1, 1]));
          await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([slot]));
          await sendCmd(CMD_EM410X_SET_EMU_ID, uidBytes);
          await sendCmd(CMD_SET_SLOT_TAG_NICK, concatBytes(new Uint8Array([slot, 1]), cleanNick));
        }
        await sendCmd(CMD_SLOT_DATA_CONFIG_SAVE);

        const styles = loadStyles();
        styles[String(slot)] = { icon, theme, needs_data_read: false };
        saveStyles(styles);
        const known = loadKnownCards();
        known[`${isLf ? "LF" : "HF"}:${normUid}`] = { slot, nick, uid_hex: formattedUid, freq, updated_at: new Date().toISOString() };
        saveKnownCards(known);
        invalidateSlotUidCache();
        return { ok: true, demo_mode: false, slot, detection_enabled: detOn, needs_decrypt: needsDecrypt };
      } catch (err) {
        throw apiErr(err.message || tMsg(lang, "写入卡槽失败", "Slot write failed"));
      }
    }

    async function handleCompleteKeys(slot, body, lang) {
      if (!transport || !transport.isConnected()) {
        throw apiErr(tMsg(lang, "请先在顶部连接变色龙设备（蓝牙 BLE 或 USB）。", "Connect your Chameleon Ultra via BLE or USB first."));
      }
      if (completionState.running || autoRecoverState.running) {
        throw apiErr(tMsg(lang, "已有读卡/补全/写卡任务正在运行，请稍候", "Another card task is currently running — please wait"));
      }
      const mode = String(body.mode || "card").toLowerCase();
      const userKeys = parseUserKeys(body.known_keys, false, lang);
      const customDicText = body.custom_dic_text;
      let customDicKeys = null;
      if (customDicText) {
        const parsedDic = parseDicText(customDicText);
        customDicKeys = parsedDic.keys;
        if (!customDicKeys.length) {
          throw apiErr(tMsg(lang, "所选字典文件中未识别到合法密钥", "No valid keys found in selected dictionary file"));
        }
      }
      const dictTier = body.dict_tier;
      const useFactory = "use_factory_keys" in body ? Boolean(body.use_factory_keys) : true;

      completionState.running = true;
      completionState.slot = slot;
      completionState.mode = mode;
      completionState.started_at = Date.now() / 1000;
      setProgress(mode === "logs" ? "下载侦测记录" : "准备读卡", mode === "logs" ? "Reading detection logs" : "Preparing reader");

      let prevSlot = 0;
      let prevMode = 0;

      try {
        const rAct = await sendCmd(CMD_GET_ACTIVE_SLOT);
        prevSlot = rAct.status === STATUS_SUCCESS && rAct.data.length ? rAct.data[0] : 0;
        const rMode = await sendCmd(CMD_GET_DEVICE_MODE);
        prevMode = rMode.status === STATUS_SUCCESS && rMode.data.length ? rMode.data[0] : 0;
        const rInfo = await sendCmd(CMD_GET_SLOT_INFO);
        const hfType = rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32 ? readU16BE(rInfo.data, slot * 4) : 0;
        if (!MF1_TYPES.has(hfType)) {
          throw apiErr(tMsg(lang, "该卡槽不是 MIFARE Classic 卡", "This slot is not configured as MIFARE Classic"));
        }
        await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0]));
        await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([slot]));
        const uid = await readActiveUid();
        if (!uid) {
          throw apiErr(tMsg(lang, "卡槽没有卡号信息，请先清空后重新录卡", "Slot has no UID; clear and re-scan the card"));
        }
        const sectorsSlot = mf1SectorCount(hfType);
        const existing = await readSlotTrailers(sectorsSlot);
        const dictionary = await buildDictBytes({ userKeys, dictTier, useFactory, existing, customDicKeys, currentSlot: slot });

        if (mode === "logs") {
          const rCnt = await sendCmd(CMD_MF1_GET_DETECTION_COUNT);
          const count = rCnt.status === STATUS_SUCCESS && rCnt.data.length === 4 ? readU32BE(rCnt.data, 0) : 0;
          if (count === 0 || count === 0xFFFFFFFF) {
            throw apiErr(tMsg(lang, "设备中暂无侦测记录：请先拿变色龙去贴读卡器刷几次", "No detection records yet: tap the target reader a few times with Chameleon first"));
          }
          setProgress(`下载侦测记录（${count} 条）`, `Downloading logs (${count})`);
          const allRecs = await fetchDetectionLogs(count);
          const targetUid4 = uid.subarray(uid.length - 4);
          const records = allRecs.filter((r) => bytesEqual(r.uid, targetUid4));
          if (!records.length) {
            throw apiErr(tMsg(lang, "没有与当前卡号匹配的侦测记录", "No detection logs match this slot's UID"));
          }
          setProgress(`WASM 离线反推（${records.length} 条记录）`, `WASM mfkey32 solve (${records.length} records)`);
          const recovered = await window.ChameleonSolver.solveMfkey32Records(records, dictionary, { maxPairs: 500 });
          if (!recovered.size) {
            throw apiErr(tMsg(lang, "暂未能从现有记录反推出密钥：请再去读卡器多刷 2–3 次（同扇区至少两条握手）", "Not enough detection samples yet: tap the reader a few more times (at least twice per sector)"));
          }
          setProgress("写入卡槽", "Writing slot memory");
          await patchSlotTrailers(sectorsSlot, existing, recovered);
          setSlotNeedsDataRead(slot, true);
          const have = (pos) => {
            if (recovered.has(pos)) return true;
            const sec = pos >> 1;
            const tr = existing.get(sec);
            if (!tr) return false;
            return !isKeyBlank(pos % 2 === 0 ? tr.subarray(0, 6) : tr.subarray(10, 16));
          };
          let openCount = 0;
          for (let sec = 0; sec < sectorsSlot; sec++) {
            if (have(sec * 2) && have(sec * 2 + 1)) openCount++;
          }
          const complete = openCount === sectorsSlot;
          const nick = await finishSlot(slot, uid, complete, true);
          return {
            ok: true,
            mode: "logs",
            uid: bytesToHex(uid),
            methods: recovered.size ? ["mfkey32"] : [],
            prng_type: null,
            hardnested_detected: false,
            records: records.length,
            keys_found: recovered.size,
            sectors_total: sectorsSlot,
            sectors_open: openCount,
            complete,
            needs_data_read: true,
            nick,
            message: complete
              ? tMsg(lang, `从 ${records.length} 条侦测记录恢复 ${recovered.size} 把密钥并已写入卡位，全部扇区已打开（若门禁校验业务数据或需写入空白卡，请贴原卡 1 秒补读数据）`, `Recovered ${recovered.size} keys from ${records.length} logs — all sectors unlocked (tap original card 1s via With Physical Card if reader checks data or before cloning)`)
              : tMsg(lang, `从 ${records.length} 条侦测记录恢复 ${recovered.size} 把密钥并已写入卡位（已开 ${openCount}/${sectorsSlot} 扇区）`, `Recovered ${recovered.size} keys from ${records.length} logs (${openCount}/${sectorsSlot} sectors unlocked)`),
          };
        }

        // Card mode
        await sendCmd(CMD_CHANGE_MODE, new Uint8Array([1]));
        const rScan = await sendCmd(CMD_HF14A_SCAN, new Uint8Array(0), 3000);
        if (rScan.status !== STATUS_HF_TAG_OK || rScan.data.length < 4) {
          throw apiErr(tMsg(lang, "没有感应到实体卡：请把这张卡贴在设备背面读卡区再试", "No physical card detected: hold the matching card against the back antenna and retry"), { code: "NO_CARD" });
        }
        const culen = rScan.data[0];
        const cardUid = rScan.data.subarray(1, 1 + culen);
        const cardSak = rScan.data.length > 3 + culen ? rScan.data[3 + culen] : 0;
        if (!bytesEqual(cardUid, uid)) {
          throw apiErr(tMsg(lang, `卡与槽位不匹配：槽位是 ${bytesToHex(uid)}，卡是 ${bytesToHex(cardUid)}`, `Card mismatch: slot expects UID ${bytesToHex(uid)}, detected ${bytesToHex(cardUid)}`));
        }
        const sectors = { 0x09: 5, 0x08: 16, 0x10: 32, 0x18: 40, 0x01: 16 }[cardSak] || sectorsSlot;
        let found = new Map();
        const methods = [];
        const tStart = performance.now();
        let dictMs = 0;
        let nestedMs = 0;

        await ensureStaticInfoAndCaps();
        const caps = staticInfoCache && staticInfoCache.caps ? staticInfoCache.caps : new Set();

        if (dictionary.length) {
          const td0 = performance.now();
          setProgress(`字典比对（${dictionary.length} 把密钥 × ${sectors} 个扇区）`, `Dictionary check (${dictionary.length} keys x ${sectors} sectors)`);
          found = await checkKeysOfSectors(sectors, dictionary, lang, true);
          dictMs = Math.round(performance.now() - td0);
          if (found.size) methods.push(tMsg(lang, "字典", "dictionary"));
        }
        let prngCached = null;
        let hardnestedDetected = false;
        if (!found.size) {
          const tn0 = performance.now();
          const rPrng0 = await sendCmd(CMD_MF1_DETECT_PRNG, new Uint8Array(0), 8000);
          prngCached = rPrng0.status === STATUS_HF_TAG_OK && rPrng0.data.length ? rPrng0.data[0] : null;
          if (prngCached === 0 || prngCached === 1) {
            setProgress("WASM darkside 攻击（无已知密钥突破口）", "WASM Darkside probe (recovering first key)");
            const firstKey = await darksideWithWasm();
            if (firstKey) {
              methods.push("darkside");
              found.set(0, firstKey);
              const extra = await checkKeysOfSectors(sectors, [firstKey], lang, false);
              for (const [k, v] of extra.entries()) if (!found.has(k)) found.set(k, v);
            }
          }
          if (!found.size) {
            if (await rf08sAttackWithWasm(sectors, found, caps, lang, setProgress)) {
              methods.push("rf08s");
            }
          }
          if (!found.size && prngCached === 2) {
            hardnestedDetected = true;
          }
          nestedMs += Math.round(performance.now() - tn0);
        }
        if (found.size && found.size < sectors * 2) {
          const tn1 = performance.now();
          let prng = prngCached;
          if (prng === null) {
            const rPrng = await sendCmd(CMD_MF1_DETECT_PRNG, new Uint8Array(0), 8000);
            prng = rPrng.status === STATUS_HF_TAG_OK && rPrng.data.length ? rPrng.data[0] : null;
          }
          const kpos = Math.min(...found.keys());
          const kblock = mf1FirstBlock(kpos >> 1);
          const ktype = kpos % 2 === 0 ? PICC_AUTHENT1A : PICC_AUTHENT1B;
          const kkey = found.get(kpos);
          const missing = [];
          for (let p = 0; p < sectors * 2; p++) if (!found.has(p)) missing.push(p);
          if (prng === 0 || prng === 1) {
            prngCached = prng;
            const tool = prng === 0 ? "staticnested" : "nested";
            for (let i = 0; i < missing.length; i++) {
              const pos = missing[i];
              if (found.has(pos)) continue;
              setProgress(`WASM ${tool} 解密（第 ${i + 1}/${missing.length} 个缺口）`, `WASM ${tool} solve (${i + 1}/${missing.length})`);
              const key = await solveNestedWithWasm(kblock, ktype, kkey, mf1FirstBlock(pos >> 1), pos % 2 === 0 ? PICC_AUTHENT1A : PICC_AUTHENT1B, prng);
              if (key) {
                found.set(pos, key);
                if (!methods.includes(tool)) methods.push(tool);
                const prop = await checkKeysOfSectors(sectors, [key], lang, false);
                for (const [pk, pv] of prop.entries()) if (!found.has(pk)) found.set(pk, pv);
              }
            }
            if (prng === 0 && found.size < sectors * 2) {
              if (await rf08sAttackWithWasm(sectors, found, caps, lang, setProgress) && !methods.includes("rf08s")) {
                methods.push("rf08s");
              }
            }
          } else if (prng === 2) {
            prngCached = 2;
            hardnestedDetected = true;
          }
          nestedMs += Math.round(performance.now() - tn1);
        }

        const tr0 = performance.now();
        const canBurstRead = caps.has(CMD_MF1_READ_SECTOR_BLOCKS);
        setProgress(canBurstRead ? "扇区批量读取卡片数据" : "读取卡片数据", canBurstRead ? "Burst-reading sector blocks" : "Reading sector blocks");
        const sectorDumps = new Map();
        for (let sec = 0; sec < sectors; sec++) {
          const ka = found.get(sec * 2);
          const kb = found.get(sec * 2 + 1);
          if (!ka && !kb) continue;
          const blocksMap = await readSectorBlocksFast(sec, ka, kb, canBurstRead);
          if (blocksMap.size) sectorDumps.set(sec, blocksMap);
        }
        const readMs = Math.round(performance.now() - tr0);

        const tw0 = performance.now();
        setProgress("批量写入卡槽", "Batch-writing slot memory");
        await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0]));
        const slotWriteEntries = [];
        for (const [sec, blocksMap] of sectorDumps.entries()) {
          const tblk = mf1TrailerBlock(sec);
          for (const [blk, data] of blocksMap.entries()) {
            if (blk !== tblk) slotWriteEntries.push([blk, data]);
          }
        }
        for (let sec = 0; sec < sectors; sec++) {
          const ka = found.get(sec * 2);
          const kb = found.get(sec * 2 + 1);
          if (!sectorDumps.has(sec) && !ka && !kb) continue;
          const tblk = mf1TrailerBlock(sec);
          const arr = (existing.get(sec) || new Uint8Array([0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x07, 0x80, 0x69, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF])).slice();
          if (sectorDumps.has(sec) && sectorDumps.get(sec).has(tblk)) {
            arr.set(sectorDumps.get(sec).get(tblk).subarray(6, 10), 6);
          }
          if (ka) arr.set(ka, 0);
          if (kb) arr.set(kb, 10);
          slotWriteEntries.push([tblk, arr]);
        }
        await writeSlotBlocksBatched(slotWriteEntries);
        const slotWriteMs = Math.round(performance.now() - tw0);

        let openSectors = 0;
        let complete = true;
        for (let sec = 0; sec < sectors; sec++) {
          const n = sec < 32 ? 4 : 16;
          const fullBlocks = sectorDumps.has(sec) && sectorDumps.get(sec).size === n;
          if (found.has(sec * 2) && found.has(sec * 2 + 1)) openSectors++;
          if (!fullBlocks || !found.has(sec * 2) || !found.has(sec * 2 + 1)) complete = false;
        }
        const nick = await finishSlot(slot, uid, complete, found.size > 0);
        if (sectorDumps.size > 0) setSlotNeedsDataRead(slot, false);
        const totalMs = Math.round(performance.now() - tStart);
        const secStr = (totalMs / 1000).toFixed(2);
        const bleMtu = transport && typeof transport.getBleChunkBytes === "function" ? transport.getBleChunkBytes() : 20;
        const timings = {
          total_ms: totalMs,
          dict_ms: dictMs,
          nested_ms: nestedMs,
          read_ms: readMs,
          slot_write_ms: slotWriteMs,
          ble_mtu: bleMtu,
          fast_path: canBurstRead,
        };
        const baseMsg = complete
          ? tMsg(lang, `补全完成：${sectors}/${sectors} 个扇区全部打开`, `Complete: all ${sectors}/${sectors} sectors unlocked and synced`)
          : (hardnestedDetected
            ? tMsg(
                lang,
                `检测到 HardNested 强随机数卡（已恢复 ${found.size} 把密钥）：该算法需约 800MB 内存与多核计算，浏览器无法安全运行，请连接桌面端 Studio 自动破解，或已开启侦测模式拿去门禁刷 2–3 次后用「侦测记录解密」。`,
                `HardNested PRNG detected (recovered ${found.size} keys): requires ~800MB RAM & multi-core native CPU. Connect Desktop Studio for automatic HardNested cracking, or tap the target reader 2–3 times with Detection Mode ON and run Solve Detection Logs.`,
              )
            : (found.size
              ? tMsg(lang, `部分完成：已恢复 ${found.size} 把密钥并写入卡位，剩余扇区已开启侦测模式`, `Partial: recovered ${found.size} keys and updated slot. Detection stays ON.`)
              : tMsg(lang, "未能打开任何扇区：已开启侦测模式，请拿卡去真实读卡器多刷几次后再用「侦测记录恢复」", "No sectors unlocked yet: Detection Mode enabled.")));
        return {
          ok: true,
          mode: "card",
          uid: bytesToHex(uid),
          methods,
          keys_found: found.size,
          prng_type: prngCached,
          hardnested_detected: hardnestedDetected,
          sectors_total: sectors,
          sectors_open: openSectors,
          complete,
          nick,
          timings,
          message: `${baseMsg} · ${tMsg(lang, `耗时 ${secStr}s（读 ${readMs}ms / 写槽 ${slotWriteMs}ms）`, `Elapsed ${secStr}s (read ${readMs}ms / slot ${slotWriteMs}ms)`)}`,
        };
      } finally {
        completionState.running = false;
        setProgress("", "", "");
        invalidateSlotUidCache();
        await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0])).catch(() => {});
        await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([prevSlot])).catch(() => {});
        if (prevMode === 1) await sendCmd(CMD_CHANGE_MODE, new Uint8Array([1])).catch(() => {});
      }
    }

    async function handleProbeWritable(slot, body, lang) {
      if (!transport || !transport.isConnected()) {
        throw apiErr(tMsg(lang, "演示模式下无法写入实体空白卡：请先在顶部连接设备。", "Demo mode cannot probe physical blank cards: connect ChameleonUltra first."));
      }
      const band = String(body.band || "auto").toLowerCase();
      const rAct = await sendCmd(CMD_GET_ACTIVE_SLOT);
      const prevSlot = rAct.status === STATUS_SUCCESS && rAct.data.length ? rAct.data[0] : 0;
      const rMode = await sendCmd(CMD_GET_DEVICE_MODE);
      const prevMode = rMode.status === STATUS_SUCCESS && rMode.data.length ? rMode.data[0] : 0;
      const rInfo = await sendCmd(CMD_GET_SLOT_INFO);
      const hfType = rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32 ? readU16BE(rInfo.data, slot * 4) : 0;
      const lfType = rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32 ? readU16BE(rInfo.data, slot * 4 + 2) : 0;
      const effBand = band === "auto" ? (MF1_TYPES.has(hfType) || hfType !== 0 ? "hf" : "lf") : band;

      try {
        if (effBand === "hf") {
          if (!MF1_TYPES.has(hfType)) {
            throw apiErr(tMsg(lang, "当前卡槽的高频类型暂不支持实体卡写卡（仅支持 MIFARE Classic）", "This slot's HF type does not support blank-card cloning (MIFARE Classic only)"));
          }
          await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0]));
          await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([slot]));
          const slotUid = await readActiveUid();
          const slotUidLen = slotUid ? slotUid.length : 4;
          await sendCmd(CMD_CHANGE_MODE, new Uint8Array([1]));
          const rScan = await sendCmd(CMD_HF14A_SCAN, new Uint8Array(0), 2500);
          if (rScan.status !== STATUS_HF_TAG_OK || rScan.data.length < 5) {
            throw apiErr(tMsg(lang, "未检测到空白卡：请将空白 UID/CUID 卡贴在设备背面读卡区", "No blank card detected: hold a writable UID/CUID card on the back antenna"), { code: "NO_CARD" });
          }
          const ulen = rScan.data[0];
          const tUid = rScan.data.subarray(1, 1 + ulen);
          const sak = rScan.data.length > 3 + ulen ? rScan.data[3 + ulen] : 0;
          const isGen1a = await gen1aUnlock();
          const uidMatch = ulen === slotUidLen;
          const targetKind = isGen1a ? "gen1a" : ([0x08, 0x01, 0x09, 0x10, 0x18, 0x88].includes(sak) ? "cuid_or_s50" : "other_hf");
          const compatible = uidMatch && (targetKind === "gen1a" || targetKind === "cuid_or_s50");
          const warning = !uidMatch
            ? tMsg(lang, `卡号长度不匹配：卡槽为 ${slotUidLen} 字节，放上的卡片为 ${ulen} 字节`, `UID length mismatch: slot is ${slotUidLen}-byte, target card is ${ulen}-byte`)
            : (targetKind === "other_hf" ? tMsg(lang, `检测到非标准 M1 卡片 (SAK=0x${sak.toString(16).toUpperCase()})`, `Non-M1 SAK=0x${sak.toString(16).toUpperCase()}`) : "");
          return {
            ok: true,
            band: "hf",
            found: true,
            target_uid: bytesToHex(tUid, " "),
            target_uid_len: ulen,
            slot_uid_len: slotUidLen,
            target_kind: targetKind,
            compatible,
            warning,
            message: targetKind === "gen1a"
              ? tMsg(lang, `检测到 Gen1A 后门 UID 魔术卡（${ulen} 字节），免密可强写全卡`, `Gen1A UID magic card detected (${ulen}-byte)`)
              : (targetKind === "cuid_or_s50"
                ? tMsg(lang, `检测到标准 M1 / CUID 卡（UID ${bytesToHex(tUid, " ")}），将按 CUID 协议写入并校验第 0 块`, `M1 / CUID card detected (${bytesToHex(tUid, " ")})`)
                : warning),
          };
        }

        if (lfType !== 100 && lfType !== 200) {
          throw apiErr(tMsg(lang, "当前卡槽的低频类型暂不支持写入 T5577", "This slot's LF type does not support T5577 writing"));
        }
        await sendCmd(CMD_CHANGE_MODE, new Uint8Array([1]));
        return {
          ok: true,
          band: "lf",
          found: true,
          target_kind: "t5577",
          compatible: true,
          warning: "",
          message: tMsg(lang, "低频 T5577 写入就绪：请将 125 kHz 空白扣贴在背面下半区直接点击「开始写入并校验」", "LF T5577 ready — place blank T5577 fob on the lower back coil and start write"),
        };
      } finally {
        await sendCmd(CMD_CHANGE_MODE, new Uint8Array([prevMode === 1 ? 1 : 0])).catch(() => {});
        await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([prevSlot])).catch(() => {});
      }
    }

    async function handleWriteCard(slot, body, lang) {
      if (!transport || !transport.isConnected()) {
        throw apiErr(tMsg(lang, "请先在顶部连接变色龙设备再写空白卡。", "Connect your ChameleonUltra first before writing blank cards."));
      }
      if (completionState.running || autoRecoverState.running) {
        throw apiErr(tMsg(lang, "已有读卡/补全/写卡任务正在运行，请稍候", "Another card task is currently running — please wait"));
      }
      const band = String(body.band || "auto").toLowerCase();
      const targetMode = String(body.target_mode || "auto").toLowerCase();
      const parsedTargetKeys = parseUserKeys(body.target_keys, true, lang);
      const allowNonMagic = Boolean(body.allow_non_magic);

      completionState.running = true;
      completionState.slot = slot;
      completionState.mode = "write";
      completionState.started_at = Date.now() / 1000;
      setProgress("准备写卡", "Preparing card write");

      let prevSlot = 0;
      let prevMode = 0;

      try {
        const rAct = await sendCmd(CMD_GET_ACTIVE_SLOT);
        prevSlot = rAct.status === STATUS_SUCCESS && rAct.data.length ? rAct.data[0] : 0;
        const rMode = await sendCmd(CMD_GET_DEVICE_MODE);
        prevMode = rMode.status === STATUS_SUCCESS && rMode.data.length ? rMode.data[0] : 0;
        const rInfo = await sendCmd(CMD_GET_SLOT_INFO);
        const hfType = rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32 ? readU16BE(rInfo.data, slot * 4) : 0;
        const lfType = rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32 ? readU16BE(rInfo.data, slot * 4 + 2) : 0;
        const effBand = band === "auto" ? (MF1_TYPES.has(hfType) || hfType !== 0 ? "hf" : "lf") : band;
        await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0]));
        await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([slot]));

        if (effBand === "lf") {
          if (lfType !== 100 && lfType !== 200) {
            throw apiErr(tMsg(lang, "该卡槽未配置可写入的 EM410X / HID Prox 低频卡", "No writable EM410X or HID Prox card in this slot"));
          }
          let idBytes;
          let cmdW;
          if (lfType === 100) {
            const r = await sendCmd(CMD_EM410X_GET_EMU_ID);
            if (r.status !== STATUS_SUCCESS || r.data.length < 7) throw apiErr(tMsg(lang, "读取槽位 EM410X 卡号失败", "Failed to read EM410X ID"));
            idBytes = r.data.subarray(2, 7);
            cmdW = CMD_EM410X_WRITE_TO_T55XX;
          } else {
            const r = await sendCmd(CMD_HIDPROX_GET_EMU_ID);
            if (r.status !== STATUS_SUCCESS || r.data.length < 13) throw apiErr(tMsg(lang, "读取槽位 HID Prox 卡号失败", "Failed to read HID Prox ID"));
            idBytes = r.data.subarray(0, 13);
            cmdW = CMD_HIDPROX_WRITE_TO_T55XX;
          }
          setProgress("正在烧录 T5577 低频空白卡", "Programming T5577 blank card");
          await sendCmd(CMD_CHANGE_MODE, new Uint8Array([1]));
          const rW = await sendCmd(cmdW, concatBytes(idBytes, T55XX_NEW_KEY, ...T55XX_OLD_KEYS), 5500);
          if (rW.status !== STATUS_LF_TAG_OK && rW.status !== STATUS_SUCCESS) {
            throw apiErr(tMsg(lang, "T5577 写入失败：请将 125 kHz 空白扣贴紧背面下半区再试", "T5577 write failed: hold blank fob steady on back LF coil"), { code: "NO_CARD" });
          }
          let verified = false;
          if (lfType === 100) {
            setProgress("回读校验低频卡号", "Verifying written LF card");
            const rChk = await sendCmd(CMD_EM410X_SCAN, new Uint8Array(0), 2500);
            verified = rChk.status === STATUS_LF_TAG_OK && rChk.data.length >= 5 && bytesEqual(rChk.data.subarray(rChk.data.length - 5), idBytes);
          }
          const uidStr = bytesToHex(idBytes, " ");
          return {
            ok: true,
            band: "lf",
            write_method: "t5577",
            uid: uidStr,
            blocks_written: 1,
            blocks_total: 1,
            verified,
            warnings: [],
            message: verified
              ? tMsg(lang, `已成功写入 T5577（${uidStr}）并回读校验通过`, `Written to T5577 (${uidStr}) and verified`)
              : tMsg(lang, `已完成 T5577 烧录（${uidStr}）`, `T5577 programming complete (${uidStr})`),
          };
        }

        if (!MF1_TYPES.has(hfType)) {
          throw apiErr(tMsg(lang, "仅 MIFARE Classic 卡槽支持实体高频写卡", "Only MIFARE Classic slots support HF card writing"));
        }
        const rAc = await sendCmd(CMD_HF14A_GET_ANTI_COLL_DATA);
        if (rAc.status !== STATUS_SUCCESS || rAc.data.length < 5) throw apiErr(tMsg(lang, "读取卡槽防冲突数据失败", "Failed to read slot UID"));
        const ulen = rAc.data[0];
        const uid = rAc.data.subarray(1, 1 + ulen).slice();
        const atqa = rAc.data.length >= 3 + ulen ? rAc.data.subarray(1 + ulen, 3 + ulen).slice() : new Uint8Array([0x04, 0x00]);
        const sak = rAc.data.length >= 4 + ulen ? rAc.data[3 + ulen] : 0x08;
        const sectors = mf1SectorCount(hfType);
        const blockCount = hfType === 1000 ? 20 : (hfType === 1001 ? 64 : (hfType === 1002 ? 128 : 256));
        const blocks = [];
        for (let start = 0; start < blockCount; start += 32) {
          const cnt = Math.min(32, blockCount - start);
          const rRd = await sendCmd(CMD_MF1_READ_EMU_BLOCK_DATA, new Uint8Array([start, cnt]), 5000);
          if (rRd.status !== STATUS_SUCCESS || rRd.data.length !== cnt * 16) throw apiErr(tMsg(lang, `读取卡槽第 ${start} 块失败`, `Failed to read slot memory at block ${start}`));
          for (let i = 0; i < cnt; i++) blocks.push(rRd.data.subarray(i * 16, (i + 1) * 16).slice());
        }

        const warnings = [];
        const b0 = buildSafeMf1Block0(uid, atqa, sak, blocks[0]);
        blocks[0] = b0.block0;
        if (b0.repaired) warnings.push(tMsg(lang, "已自动修正第 0 块卡号/BCC 校验字节，防止锁卡", "Auto-repaired Block 0 UID/BCC header"));

        const repSecs = [];
        for (let sec = 0; sec < sectors; sec++) {
          const tb = mf1TrailerBlock(sec);
          const sr = sanitizeMf1TrailerForWrite(blocks[tb]);
          if (sr.repaired) {
            blocks[tb] = sr.trailer;
            repSecs.push(String(sec));
          }
        }
        if (repSecs.length) {
          warnings.push(tMsg(lang, `已将扇区 ${repSecs.slice(0, 4).join(", ")} 异常控制位修复为安全出厂值 (FF078069)`, `Sanitized invalid access bits in sector(s) ${repSecs.slice(0, 4).join(", ")}`));
        }

        setProgress("识别桌面上的空白卡", "Detecting blank writable card");
        await sendCmd(CMD_CHANGE_MODE, new Uint8Array([1]));
        const rScan = await sendCmd(CMD_HF14A_SCAN, new Uint8Array(0), 2500);
        if (rScan.status !== STATUS_HF_TAG_OK || rScan.data.length < 5) {
          throw apiErr(tMsg(lang, "未感应到空白卡：请将空白 UID/CUID 卡平贴设备背面读卡区", "No blank card detected: hold writable card on back antenna"), { code: "NO_CARD" });
        }
        if (rScan.data[0] !== uid.length) {
          throw apiErr(tMsg(lang, `卡号长度不匹配：卡槽是 ${uid.length} 字节，放上的卡片是 ${rScan.data[0]} 字节`, `UID length mismatch`));
        }

        const slotKeys = [];
        const seenSk = new Set(parsedTargetKeys.map((k) => bytesToHex(k)));
        for (let sec = 0; sec < sectors; sec++) {
          const tb = blocks[mf1TrailerBlock(sec)];
          for (const kb of [tb.subarray(0, 6), tb.subarray(10, 16)]) {
            const hex = bytesToHex(kb);
            if (!isKeyBlank(kb) && !seenSk.has(hex)) {
              seenSk.add(hex);
              slotKeys.push(kb);
            }
          }
        }

        let useGen1a = false;
        if (targetMode === "auto" || targetMode === "gen1a") {
          useGen1a = await gen1aUnlock();
          if (targetMode === "gen1a" && !useGen1a) {
            throw apiErr(tMsg(lang, "未检测到 Gen1A 后门指令响应：请改用自动 / CUID 模式", "Card did not answer Gen1A backdoor; use Auto / CUID mode"));
          }
        }

        let writeMethod = "";
        let blocksWritten = 0;
        if (useGen1a) {
          writeMethod = "gen1a";
          for (let sec = 0; sec < sectors; sec++) {
            setProgress(`Gen1A 写入扇区 ${sec + 1}/${sectors}`, `Gen1A writing sector ${sec + 1}/${sectors}`);
            const first = mf1FirstBlock(sec);
            const cnt = sec < 32 ? 4 : 16;
            for (let off = 0; off < cnt; off++) {
              const blk = first + off;
              let ok = await gen1aWriteBlock(blk, blocks[blk]);
              if (!ok && (await gen1aUnlock())) ok = await gen1aWriteBlock(blk, blocks[blk]);
              if (!ok) throw apiErr(tMsg(lang, `Gen1A 写入第 ${blk} 块失败`, `Gen1A write failed at block ${blk}`));
              blocksWritten++;
            }
          }
        } else {
          writeMethod = "cuid";
          const targetDict = parsedTargetKeys.slice();
          const seenTd = new Set(targetDict.map((k) => bytesToHex(k)));
          for (const fk of DEFAULT_FAST_KEYS) {
            if (!seenTd.has(fk)) {
              seenTd.add(fk);
              targetDict.push(hexToBytes(fk));
            }
          }
          for (const sk of slotKeys) {
            const hex = bytesToHex(sk);
            if (!seenTd.has(hex)) {
              seenTd.add(hex);
              targetDict.push(sk);
            }
          }
          await ensureStaticInfoAndCaps();
          const caps = staticInfoCache && staticInfoCache.caps ? staticInfoCache.caps : new Set();
          const canBurstWrite = caps.has(CMD_MF1_WRITE_SECTOR_BLOCKS);
          const tWriteStart = performance.now();
          let dictMs = 0;
          const td0 = performance.now();
          setProgress("验证空白卡现有扇区密钥", "Authenticating target card sectors");
          const tFound = await checkKeysOfSectors(sectors, targetDict, lang, true);
          dictMs = Math.round(performance.now() - td0);
          const s0Cands = [[PICC_AUTHENT1B, tFound.get(1)], [PICC_AUTHENT1A, tFound.get(0)]].filter((x) => Boolean(x[1]));
          if (!s0Cands.length) {
            throw apiErr(tMsg(lang, "未匹配到空白卡第 0 扇区的写入密钥，请在高级选项输入目标卡现有密钥", "Could not authenticate target Sector 0; enter target card key in Advanced"));
          }
          setProgress("正在写入第 0 块（卡号区）", "Writing Block 0 (UID)");
          let b0Ok = false;
          for (const [kt, kb] of s0Cands) {
            if (await writeOneBlock(0, kt, kb, blocks[0])) {
              b0Ok = true;
              break;
            }
          }
          if (b0Ok) {
            blocksWritten++;
          } else if (!allowNonMagic) {
            throw apiErr(tMsg(lang, "第 0 块（UID 卡号）拒绝写入：手边这张可能是普通不可改号 M1 卡，请换 CUID / UID 魔术卡", "Block 0 UID rejected: swap to a writable CUID / UID magic card"));
          } else {
            warnings.push(tMsg(lang, "第 0 块卡号未修改（普通卡保护），已跳过仅写后续扇区", "Block 0 locked (non-magic); wrote remaining sectors"));
          }
          const twPhy0 = performance.now();
          for (let sec = 0; sec < sectors; sec++) {
            setProgress(`CUID 写入扇区 ${sec + 1}/${sectors}`, `CUID writing sector ${sec + 1}/${sectors}`);
            const cands = [[PICC_AUTHENT1A, tFound.get(sec * 2)], [PICC_AUTHENT1B, tFound.get(sec * 2 + 1)]].filter((x) => Boolean(x[1]));
            if (!cands.length) continue;
            const first = mf1FirstBlock(sec);
            const cnt = sec < 32 ? 4 : 16;
            const tblk = first + cnt - 1;
            const startBlk = sec === 0 ? 1 : first;
            const batchCnt = sec === 0 ? cnt - 1 : cnt;

            if (canBurstWrite) {
              const payloadBlocks = [];
              for (let i = 0; i < batchCnt; i++) payloadBlocks.push(blocks[startBlk + i]);
              const [pKt, pKb] = cands[0];
              const rW = await sendCmd(
                CMD_MF1_WRITE_SECTOR_BLOCKS,
                concatBytes(new Uint8Array([startBlk, batchCnt, pKt]), pKb, ...payloadBlocks),
                5000,
              );
              let okMask = rW.status === STATUS_HF_TAG_OK && rW.data.length >= 2 ? readU16BE(rW.data, 0) : 0;
              const missingIdx = [];
              for (let i = 0; i < batchCnt; i++) {
                if ((okMask >> i) & 1) {
                  blocksWritten++;
                } else {
                  missingIdx.push(i);
                }
              }
              if (missingIdx.length && cands.length > 1) {
                const [sKt, sKb] = cands[1];
                let dataFail = false;
                for (const i of missingIdx) {
                  const blk = startBlk + i;
                  if (blk === tblk && dataFail) continue;
                  if (await writeOneBlock(blk, sKt, sKb, blocks[blk])) {
                    blocksWritten++;
                  } else if (blk !== tblk) {
                    dataFail = true;
                  }
                }
              }
            } else {
              const order = [];
              for (let off = 0; off < cnt - 1; off++) {
                if (first + off !== 0) order.push(first + off);
              }
              order.push(tblk);
              for (const blk of order) {
                for (const [kt, kb] of cands) {
                  if (await writeOneBlock(blk, kt, kb, blocks[blk])) {
                    blocksWritten++;
                    break;
                  }
                }
              }
            }
          }
          const writeMs = Math.round(performance.now() - twPhy0);
          const tv0 = performance.now();
          setProgress("正在回读校验卡号", "Verifying written UID");
          let verified = false;
          if (caps.has(CMD_ATOMIC_CARD_SCAN)) {
            const rAtomicChk = await sendCmd(CMD_ATOMIC_CARD_SCAN, new Uint8Array([0x05]), 2500);
            if (rAtomicChk.status === STATUS_SUCCESS) {
              const pChk = parseAtomicCardScan(rAtomicChk.data);
              verified = pChk.kind === 1 && bytesEqual(pChk.uid, uid);
            }
          } else {
            await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0]));
            await sendCmd(CMD_CHANGE_MODE, new Uint8Array([1]));
            const rChk = await sendCmd(CMD_HF14A_SCAN, new Uint8Array(0), 2500);
            verified = rChk.status === STATUS_HF_TAG_OK && rChk.data.length >= 5 && bytesEqual(rChk.data.subarray(1, 1 + rChk.data[0]), uid);
          }
          const verifyMs = Math.round(performance.now() - tv0);
          const totalWriteMs = Math.round(performance.now() - tWriteStart);
          const secW = (totalWriteMs / 1000).toFixed(2);
          const uidStr = bytesToHex(uid, " ");
          const bleMtu = transport && typeof transport.getBleChunkBytes === "function" ? transport.getBleChunkBytes() : 20;
          const timings = { total_ms: totalWriteMs, dict_ms: dictMs, write_ms: writeMs, verify_ms: verifyMs, ble_mtu: bleMtu, fast_path: canBurstWrite };
          const baseWriteMsg = verified
            ? tMsg(lang, `写卡完成：${blocksWritten}/${blockCount} 块已写入 ${writeMethod.toUpperCase()} 卡（UID ${uidStr} 回读校验通过）`, `Write complete: ${blocksWritten}/${blockCount} blocks written to ${writeMethod.toUpperCase()} (UID ${uidStr} verified)`)
            : tMsg(lang, `已写入 ${blocksWritten}/${blockCount} 块（UID ${uidStr} 回读未匹配，请复查）`, `Wrote ${blocksWritten}/${blockCount} blocks (UID ${uidStr} read-back mismatch)`);
          return {
            ok: blocksWritten > 0,
            band: "hf",
            write_method: writeMethod,
            uid: uidStr,
            blocks_written: blocksWritten,
            blocks_total: blockCount,
            verified,
            warnings,
            timings,
            message: `${baseWriteMsg} · ${tMsg(lang, `耗时 ${secW}s`, `Elapsed ${secW}s`)}`,
          };
        }
        // Gen1A path: fall through to verify
        setProgress("正在回读校验卡号", "Verifying written UID");
        await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0]));
        await sendCmd(CMD_CHANGE_MODE, new Uint8Array([1]));
        const rChk = await sendCmd(CMD_HF14A_SCAN, new Uint8Array(0), 2500);
        const verified = rChk.status === STATUS_HF_TAG_OK && rChk.data.length >= 5 && bytesEqual(rChk.data.subarray(1, 1 + rChk.data[0]), uid);
        const uidStr = bytesToHex(uid, " ");
        return {
          ok: blocksWritten > 0,
          band: "hf",
          write_method: writeMethod,
          uid: uidStr,
          blocks_written: blocksWritten,
          blocks_total: blockCount,
          verified,
          warnings,
          message: verified
            ? tMsg(lang, `写卡完成：${blocksWritten}/${blockCount} 块已写入 ${writeMethod.toUpperCase()} 卡（UID ${uidStr} 回读校验通过）`, `Write complete: ${blocksWritten}/${blockCount} blocks written to ${writeMethod.toUpperCase()} (UID ${uidStr} verified)`)
            : tMsg(lang, `已写入 ${blocksWritten}/${blockCount} 块（UID ${uidStr} 回读未匹配，请复查）`, `Wrote ${blocksWritten}/${blockCount} blocks (UID ${uidStr} read-back mismatch)`),
        };
      } finally {
        completionState.running = false;
        setProgress("", "");
        invalidateSlotUidCache();
        await sendCmd(CMD_CHANGE_MODE, new Uint8Array([prevMode === 1 ? 1 : 0])).catch(() => {});
        await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([prevSlot])).catch(() => {});
      }
    }

    async function runAutoRecover(lang, force = false) {
      if (!transport || !transport.isConnected() || completionState.running || autoRecoverState.running) {
        return { ok: true, status: "noop", records_total: 0, updated_slots: [] };
      }
      autoRecoverState.running = true;
      autoRecoverState.run_id += 1;
      autoRecoverState.phase_zh = "读取设备侦测记录…";
      autoRecoverState.phase_en = "Reading device detection logs…";
      try {
        const rCnt = await sendCmd(CMD_MF1_GET_DETECTION_COUNT);
        const count = rCnt.status === STATUS_SUCCESS && rCnt.data.length === 4 ? readU32BE(rCnt.data, 0) : 0;
        if (count === 0 || count === 0xFFFFFFFF) {
          autoRecoverState.status = "noop";
          return { ok: true, status: "noop", records_total: 0, updated_slots: [] };
        }
        const allRecords = await fetchDetectionLogs(count);
        const sig = `${count}:${allRecords.length}:${bytesToHex(allRecords[0]?.nt || new Uint8Array(0))}`;
        if (!force && sig === autoRecoverState.last_sig) {
          autoRecoverState.status = "noop";
          return { ok: true, status: "noop", records_total: allRecords.length, updated_slots: [] };
        }

        const rAct = await sendCmd(CMD_GET_ACTIVE_SLOT);
        const prevSlot = rAct.status === STATUS_SUCCESS && rAct.data.length ? rAct.data[0] : 0;
        const rInfo = await sendCmd(CMD_GET_SLOT_INFO);
        const rEn = await sendCmd(CMD_GET_ENABLED_SLOTS);
        const dictionary = await buildDictBytes({ dictTier: "fast", useFactory: true });
        const written = [];

        try {
          await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0]));
          for (let s = 0; s < 8; s++) {
            const hfType = rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32 ? readU16BE(rInfo.data, s * 4) : 0;
            const hfEn = rEn.status === STATUS_SUCCESS && rEn.data.length >= 16 ? Boolean(rEn.data[s * 2]) : true;
            if (!MF1_TYPES.has(hfType) || !hfEn) continue;
            await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([s]));
            const uid = await readActiveUid();
            if (!uid) continue;
            const uid4 = uid.subarray(uid.length - 4);
            const slotRecs = allRecords.filter((r) => bytesEqual(r.uid, uid4));
            if (!slotRecs.length) continue;

            const sectors = mf1SectorCount(hfType);
            const existing = await readSlotTrailers(sectors);
            autoRecoverState.phase_zh = `正在后台解析卡槽 ${String(s + 1).padStart(2, "0")} 的侦测记录…`;
            autoRecoverState.phase_en = `Auto-solving logs for slot ${String(s + 1).padStart(2, "0")}…`;
            const recovered = await window.ChameleonSolver.solveMfkey32Records(slotRecs, dictionary, { maxPairs: 120 });
            if (!recovered.size) continue;

            const changed = new Map();
            for (const [pos, kb] of recovered.entries()) {
              const sec = pos >> 1;
              if (sec >= sectors) continue;
              const tr = existing.get(sec);
              const cur = tr ? (pos % 2 === 0 ? tr.subarray(0, 6) : tr.subarray(10, 16)) : null;
              if (!cur || !bytesEqual(cur, kb)) changed.set(pos, kb);
            }
            if (!changed.size) continue;

            await patchSlotTrailers(sectors, existing, changed);
            setSlotNeedsDataRead(s, true);
            let openSectors = 0;
            for (let sec = 0; sec < sectors; sec++) {
              const have = (p) => recovered.has(p) || (existing.has(sec) && !isKeyBlank(p % 2 === 0 ? existing.get(sec).subarray(0, 6) : existing.get(sec).subarray(10, 16)));
              if (have(sec * 2) && have(sec * 2 + 1)) openSectors++;
            }
            const complete = openSectors === sectors;
            const nick = await finishSlot(s, uid, complete, true);
            written.push({
              slot: s,
              nick,
              uid: bytesToHex(uid),
              keys_found: changed.size,
              sectors_open: openSectors,
              sectors_total: sectors,
              complete,
              needs_data_read: true,
              records: slotRecs.length,
            });
          }
        } finally {
          await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([prevSlot])).catch(() => {});
        }

        autoRecoverState.last_sig = sig;
        autoRecoverState.updated_slots = written;
        autoRecoverState.records_total = allRecords.length;
        autoRecoverState.status = written.length ? "recovered" : "noop";
        return { ok: true, status: autoRecoverState.status, records_total: allRecords.length, updated_slots: written };
      } finally {
        autoRecoverState.running = false;
        autoRecoverState.phase_zh = "";
        autoRecoverState.phase_en = "";
        invalidateSlotUidCache();
      }
    }

    async function init() {
      const qs = typeof window !== "undefined" ? new URLSearchParams(window.location.search || "") : new URLSearchParams();
      if (qs.get("mode") === "web") {
        webMode = true;
        return { webMode };
      }
      if (qs.get("mode") === "local") {
        webMode = false;
        return { webMode };
      }
      const proto = typeof window !== "undefined" ? window.location.protocol : "http:";
      const host = typeof window !== "undefined" ? window.location.hostname : "localhost";
      const isLocalHost = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
      if (proto === "https:" && !isLocalHost) {
        webMode = true;
        return { webMode };
      }
      if (typeof fetch === "function") {
        try {
          const ctrl = typeof AbortController === "function" ? new AbortController() : null;
          const timer = ctrl ? setTimeout(() => ctrl.abort(), 900) : null;
          const res = await fetch("./api/auth/status", {
            headers: { Accept: "application/json" },
            signal: ctrl ? ctrl.signal : undefined,
          });
          if (timer) clearTimeout(timer);
          const ct = String(res.headers.get("Content-Type") || "");
          if (res.ok && ct.includes("application/json")) {
            webMode = false;
            return { webMode };
          }
        } catch (_) {}
      }
      webMode = true;
      return { webMode };
    }

    async function handleApi(path, opts = {}) {
      const urlObj = new URL(path, "http://studio.local");
      const p = urlObj.pathname;
      const method = String(opts.method || "GET").toUpperCase();
      const lang = (opts.headers && opts.headers["X-Studio-Lang"]) || "zh-CN";
      let body = {};
      if (opts.body && typeof opts.body === "string") {
        try { body = JSON.parse(opts.body); } catch (_) {}
      }

      if (p === "/api/auth/status") {
        return { enabled: false, configured: false, authenticated: true, mfa_enabled: false, static_web_mode: true };
      }
      if (p === "/api/status") return handleStatus(lang);
      if (p === "/api/slots") return handleSlots(lang);
      if (p === "/api/styles" && method === "GET") return { styles: loadStyles() };
      if (p === "/api/styles" && method === "POST") {
        const slotKey = String(Number(body.slot));
        const styles = loadStyles();
        const prev = styles[slotKey] || {};
        styles[slotKey] = {
          icon: String(body.icon || "card").slice(0, 16),
          theme: String(body.theme || "graphite"),
          needs_data_read: Boolean(prev.needs_data_read),
        };
        saveStyles(styles);
        return { ok: true, styles };
      }
      if (p === "/api/dictionaries") return loadDictionaries();
      if (p === "/api/complete-status") {
        const elapsed = completionState.running ? (Date.now() / 1000 - completionState.started_at) : 0;
        return {
          ...completionState,
          phase: tMsg(lang, completionState.phase_zh, completionState.phase_en),
          elapsed: Math.round(elapsed * 10) / 10,
        };
      }
      if (p === "/api/auto-recover/status") {
        return {
          ...autoRecoverState,
          phase: tMsg(lang, autoRecoverState.phase_zh, autoRecoverState.phase_en),
          message: tMsg(lang, autoRecoverState.message_zh, autoRecoverState.message_en),
        };
      }
      if (p === "/api/auto-recover-logs" && method === "POST") {
        return { started: true, state: await runSession(() => runAutoRecover(lang, Boolean(body.force))) };
      }
      if (p === "/api/firmware/packages") {
        return { packages: [], static_web_mode: true };
      }
      if (p === "/api/slots/active" && method === "POST") {
        const slot = Number(body.slot);
        if (!transport || !transport.isConnected()) {
          demoActiveSlot = slot;
          return { ok: true, demo_mode: true, active_slot: slot };
        }
        return runSession(async () => {
          await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0]));
          await sendCmd(CMD_SET_SLOT_ACTIVATED, new Uint8Array([slot]));
          await sendCmd(CMD_SLOT_DATA_CONFIG_SAVE);
          invalidateSlotUidCache();
          lastSlotsCache = null;
          lastSnapshotAt = 0;
          if (lastStatusCache) lastStatusCache.active_slot = slot;
          return { ok: true, demo_mode: false, active_slot: slot };
        });
      }
      if (p === "/api/slots/nick" && method === "POST") {
        const slot = Number(body.slot);
        const nick = String(body.nick || "");
        if (!transport || !transport.isConnected()) {
          if (demoSlots[slot].hf_type) demoSlots[slot].hf_nick = nick;
          if (demoSlots[slot].lf_type) demoSlots[slot].lf_nick = nick;
          return { ok: true, demo_mode: true, slot, nick };
        }
        return runSession(async () => {
          await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0]));
          const rawNick = encodeSafeUtf8(nick, 32);
          const rInfo = await sendCmd(CMD_GET_SLOT_INFO);
          const hfType = rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32 ? readU16BE(rInfo.data, slot * 4) : 0;
          const lfType = rInfo.status === STATUS_SUCCESS && rInfo.data.length >= 32 ? readU16BE(rInfo.data, slot * 4 + 2) : 0;
          if (hfType) await sendCmd(CMD_SET_SLOT_TAG_NICK, concatBytes(new Uint8Array([slot, 2]), rawNick));
          if (lfType) await sendCmd(CMD_SET_SLOT_TAG_NICK, concatBytes(new Uint8Array([slot, 1]), rawNick));
          await sendCmd(CMD_SLOT_DATA_CONFIG_SAVE);
          invalidateSlotUidCache();
          lastSlotsCache = null;
          lastSnapshotAt = 0;
          return { ok: true, demo_mode: false, slot, nick };
        });
      }
      if (p === "/api/slots/clear" && method === "POST") {
        const slot = Number(body.slot);
        setSlotNeedsDataRead(slot, false);
        if (!transport || !transport.isConnected()) {
          demoSlots[slot] = { slot, hf_type: 0, hf_name: "未配置", hf_nick: "", hf_enabled: false, hf_uid: "", lf_type: 0, lf_name: "未配置", lf_nick: "", lf_enabled: false, lf_uid: "" };
          return { ok: true, demo_mode: true, slot };
        }
        return runSession(async () => {
          await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0]));
          await sendCmd(CMD_DELETE_SLOT_SENSE_TYPE, new Uint8Array([slot, 2]));
          await sendCmd(CMD_DELETE_SLOT_SENSE_TYPE, new Uint8Array([slot, 1]));
          await sendCmd(CMD_DELETE_SLOT_TAG_NICK, new Uint8Array([slot, 2]));
          await sendCmd(CMD_DELETE_SLOT_TAG_NICK, new Uint8Array([slot, 1]));
          await sendCmd(CMD_SLOT_DATA_CONFIG_SAVE);
          invalidateSlotUidCache();
          lastSlotsCache = null;
          lastSnapshotAt = 0;
          return { ok: true, demo_mode: false, slot };
        });
      }
      if (p === "/api/slots/save" && method === "POST") {
        if (transport && transport.isConnected()) {
          await runSession(async () => {
            await sendCmd(CMD_CHANGE_MODE, new Uint8Array([0]));
            await sendCmd(CMD_SLOT_DATA_CONFIG_SAVE);
            await sendCmd(CMD_SAVE_SETTINGS);
          });
        }
        return { ok: true };
      }
      if (p === "/api/read/scan" && method === "POST") {
        if (!transport || !transport.isConnected()) {
          const demoRes = await scanOnce({ includeLf: true, lang });
          const slotRecords = localizeDemoSlots(demoSlots, lang).map((s) => ({
            slot: s.slot,
            hf_uid: s.hf_uid || "",
            lf_uid: s.lf_uid || "",
            nick: s.hf_nick || s.lf_nick || "",
            is_empty: s.hf_type === 0 && s.lf_type === 0,
          }));
          const isLf = String(demoRes.freq || "").includes("LF");
          const { duplicate, suggested_slot } = findDuplicateAndEmpty(slotRecords, isLf, demoRes.uid_hex, lang);
          return { ...demoRes, duplicate, suggested_slot };
        }
        return runSession(async () => {
          const res = await scanOnce({ includeLf: true, lang, fromProbe: false });
          if (res.found) {
            const isLf = String(res.freq || "").includes("LF") || String(res.freq || "").includes("125");
            const records = await collectDeviceSlotUids();
            const { duplicate, suggested_slot } = findDuplicateAndEmpty(records, isLf, res.uid_hex, lang);
            return { demo_mode: false, ...res, duplicate, suggested_slot };
          }
          return { demo_mode: false, ...res };
        });
      }
      if (p === "/api/read/probe" && method === "POST") {
        if (!transport || !transport.isConnected()) {
          return { demo_mode: true, busy: false, found: false };
        }
        const pr = await runSessionNowait(async () => {
          const includeLf = Boolean(body.include_lf);
          const res = await scanOnce({ includeLf, lang, fromProbe: true });
          if (res.busy) {
            return { demo_mode: false, busy: true, found: false };
          }
          if (res.found) {
            const isLf = String(res.freq || "").includes("LF") || String(res.freq || "").includes("125");
            const records = await getCachedDeviceSlotUids();
            const { duplicate, suggested_slot } = findDuplicateAndEmpty(records, isLf, res.uid_hex, lang);
            return { demo_mode: false, busy: false, ...res, duplicate, suggested_slot };
          }
          return { demo_mode: false, busy: false, ...res };
        });
        if (pr.skipped) return { demo_mode: false, busy: true, found: false };
        return pr.value;
      }
      if (p === "/api/slots/import-scan" && method === "POST") {
        if (!transport || !transport.isConnected()) return handleImportScan(body, lang);
        return runSession(async () => {
          const out = await handleImportScan(body, lang);
          lastSlotsCache = null;
          lastSnapshotAt = 0;
          return out;
        });
      }
      if (p === "/api/backup/export" && method === "POST") {
        const slots = await handleSlots();
        const payload = { exported_at: new Date().toISOString(), notice: "Zero-key sanitized snapshot (Static Web Edition)", slots };
        if (typeof document !== "undefined") {
          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `chameleon-slots-${Date.now()}.json`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
        return { ok: true, path: tMsg(lang, "已通过浏览器直接下载脱敏快照 JSON", "Downloaded sanitized snapshot JSON") };
      }
      if (p === "/api/settings/polling" && method === "GET") {
        if (!transport || !transport.isConnected()) {
          return { enabled: false, interval_ms: 1000, demo_mode: true };
        }
        return runSession(async () => {
          const r = await sendCmd(CMD_GET_POLLING_CONFIG);
          if (r.status !== STATUS_SUCCESS || r.data.length < 3) {
            throw apiErr(tMsg(lang, "当前固件不支持自动轮槽查询（需 ux4+）", "Firmware does not support auto-polling query"));
          }
          return { enabled: Boolean(r.data[0]), interval_ms: readU16BE(r.data, 1), demo_mode: false };
        });
      }
      if (p === "/api/settings/polling" && method === "POST") {
        if (!transport || !transport.isConnected()) {
          return { ok: true, enabled: Boolean(body.enabled), interval_ms: Number(body.interval_ms || 1000), demo_mode: true };
        }
        return runSession(async () => {
          const en = body.enabled ? 1 : 0;
          const ms = Math.max(300, Math.min(5000, Number(body.interval_ms || 1000)));
          const r = await sendCmd(CMD_SET_POLLING_CONFIG, concatBytes(new Uint8Array([en]), writeU16BE(ms)));
          if (r.status !== STATUS_SUCCESS) {
            throw apiErr(tMsg(lang, "保存自动轮槽配置失败", "Failed to save auto-polling config"));
          }
          return { ok: true, enabled: Boolean(en), interval_ms: ms, demo_mode: false };
        });
      }

      const dumpMatch = p.match(/^\/api\/slot\/(\d)\/dump$/);
      if (dumpMatch) {
        if (!transport || !transport.isConnected()) return handleDump(Number(dumpMatch[1]), lang);
        return runSession(() => handleDump(Number(dumpMatch[1]), lang));
      }

      const detMatch = p.match(/^\/api\/slot\/(\d)\/detection-count$/);
      if (detMatch) {
        if (!transport || !transport.isConnected()) return { ok: true, slot: Number(detMatch[1]), count: 0, demo_mode: true };
        return runSession(async () => {
          const r = await sendCmd(CMD_MF1_GET_DETECTION_COUNT);
          const cnt = r.status === STATUS_SUCCESS && r.data.length === 4 ? readU32BE(r.data, 0) : 0;
          return { ok: true, slot: Number(detMatch[1]), count: cnt === 0xFFFFFFFF ? 0 : cnt };
        });
      }

      const compMatch = p.match(/^\/api\/slot\/(\d)\/complete-keys$/);
      if (compMatch && method === "POST") {
        return runSession(async () => {
          const out = await handleCompleteKeys(Number(compMatch[1]), body, lang);
          lastSlotsCache = null;
          lastSnapshotAt = 0;
          return out;
        });
      }

      const probeWMatch = p.match(/^\/api\/slot\/(\d)\/probe-writable$/);
      if (probeWMatch && method === "POST") return runSession(() => handleProbeWritable(Number(probeWMatch[1]), body, lang));

      const writeMatch = p.match(/^\/api\/slot\/(\d)\/write-card$/);
      if (writeMatch && method === "POST") return runSession(() => handleWriteCard(Number(writeMatch[1]), body, lang));

      throw apiErr(`Unsupported endpoint in Static Web Edition: ${p}`, { status: 404 });
    }

    return {
      init,
      isWebMode: () => webMode,
      setWebMode: (flag) => { webMode = Boolean(flag); },
      getTransport: () => transport,
      handleApi,
    };
  }

  const exported = {
    CMD_IDS,
    createWebBridge,
    buildSafeMf1Block0,
    sanitizeMf1TrailerForWrite,
    decodeAccessBits,
    formatDump,
    mf1SkipMask,
    decodeLfBitstream,
    parseStudioSnapshot,
    parseAtomicCardScan,
    groupContiguousBlocks,
    reconstructRf08sNt,
  };

  if (typeof window !== "undefined") {
    window.ChameleonWebBridgeClass = exported;
    window.ChameleonWebBridge = createWebBridge();
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})();
