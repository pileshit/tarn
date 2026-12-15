(function () {
  "use strict";

  // Pure-JS offline ISO/IEC 18004 QR Code encoder (Byte mode, Versions 1..10, EC Level M with V10-L fallback).
  // Zero external dependencies, zero network calls.

  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function initGalois() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) {
      GF_EXP[i] = GF_EXP[i - 255];
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecLen) {
    const gen = rsGenerator(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      for (let j = 0; j < ecLen - 1; j++) {
        rem[j] = rem[j + 1];
      }
      rem[ecLen - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecLen; j++) {
          rem[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return rem;
  }

  // [version, ecLevel ('M'|'L'), ecFormatBits, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data]
  // Exact ISO/IEC 18004 Table 9 parameters verified against total codewords.
  const SPECS = [
    { v: 1, ec: "M", ecBits: 0b00, ecLen: 10, g1: 1, d1: 16, g2: 0, d2: 0 },
    { v: 2, ec: "M", ecBits: 0b00, ecLen: 16, g1: 1, d1: 28, g2: 0, d2: 0 },
    { v: 3, ec: "M", ecBits: 0b00, ecLen: 26, g1: 1, d1: 44, g2: 0, d2: 0 },
    { v: 4, ec: "M", ecBits: 0b00, ecLen: 18, g1: 2, d1: 32, g2: 0, d2: 0 },
    { v: 5, ec: "M", ecBits: 0b00, ecLen: 24, g1: 2, d1: 43, g2: 0, d2: 0 },
    { v: 6, ec: "M", ecBits: 0b00, ecLen: 16, g1: 4, d1: 27, g2: 0, d2: 0 },
    { v: 7, ec: "M", ecBits: 0b00, ecLen: 18, g1: 4, d1: 31, g2: 0, d2: 0 },
    { v: 8, ec: "M", ecBits: 0b00, ecLen: 22, g1: 2, d1: 38, g2: 2, d2: 39 },
    { v: 9, ec: "M", ecBits: 0b00, ecLen: 22, g1: 3, d1: 36, g2: 2, d2: 37 },
    { v: 10, ec: "M", ecBits: 0b00, ecLen: 26, g1: 4, d1: 43, g2: 1, d2: 44 },
    { v: 10, ec: "L", ecBits: 0b01, ecLen: 18, g1: 2, d1: 68, g2: 2, d2: 69 },
  ];

  const ALIGNMENT = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
    7: [6, 22, 38],
    8: [6, 24, 42],
    9: [6, 26, 46],
    10: [6, 28, 50],
  };

  function utf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return Array.from(new TextEncoder().encode(str));
    }
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) {
        out.push(c);
      } else if (c < 0x800) {
        out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else {
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return out;
  }

  function pickSpec(byteLen) {
    for (const s of SPECS) {
      const totalData = s.g1 * s.d1 + s.g2 * s.d2;
      const countBits = s.v <= 9 ? 8 : 16;
      const neededBits = 4 + countBits + byteLen * 8;
      if (neededBits <= totalData * 8) return s;
    }
    throw new Error("QR payload exceeds Version 10 capacity");
  }

  function buildCodewords(bytes, spec) {
    const totalData = spec.g1 * spec.d1 + spec.g2 * spec.d2;
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    // Byte mode indicator (0100)
    pushBits(0b0100, 4);
    pushBits(bytes.length, spec.v <= 9 ? 8 : 16);
    for (const b of bytes) pushBits(b, 8);

    // Terminator (up to 4 zero bits)
    const maxBits = totalData * 8;
    const termLen = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < termLen; i++) bits.push(0);

    // Pad to byte boundary
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      data.push(b);
    }

    // Pad codewords 0xEC, 0x11 alternating
    const pads = [0xec, 0x11];
    let p = 0;
    while (data.length < totalData) {
      data.push(pads[p & 1]);
      p++;
    }

    // Split into RS blocks
    const blocks = [];
    const ecs = [];
    let offset = 0;
    for (let i = 0; i < spec.g1; i++) {
      const blk = data.slice(offset, offset + spec.d1);
      offset += spec.d1;
      blocks.push(blk);
      ecs.push(rsRemainder(blk, spec.ecLen));
    }
    for (let i = 0; i < spec.g2; i++) {
      const blk = data.slice(offset, offset + spec.d2);
      offset += spec.d2;
      blocks.push(blk);
      ecs.push(rsRemainder(blk, spec.ecLen));
    }

    // Interleave data codewords, then EC codewords
    const out = [];
    const maxDataLen = Math.max(spec.d1, spec.d2);
    for (let i = 0; i < maxDataLen; i++) {
      for (let b = 0; b < blocks.length; b++) {
        if (i < blocks[b].length) out.push(blocks[b][i]);
      }
    }
    for (let i = 0; i < spec.ecLen; i++) {
      for (let b = 0; b < ecs.length; b++) {
        out.push(ecs[b][i]);
      }
    }
    return out;
  }

  function formatInfoBits(ecBits, mask) {
    const data = (ecBits << 3) | mask;
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) {
      if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
    }
    return (((data << 10) | rem) ^ 0x5412) & 0x7fff;
  }

  function versionInfoBits(version) {
    let rem = version << 12;
    for (let i = 17; i >= 12; i--) {
      if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
    }
    return (version << 12) | rem;
  }

  function maskFn(mask, r, c) {
    switch (mask) {
      case 0: return ((r + c) & 1) === 0;
      case 1: return (r & 1) === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (((r >> 1) + Math.floor(c / 3)) & 1) === 0;
      case 5: return ((r * c) & 1) + ((r * c) % 3) === 0;
      case 6: return ((((r * c) & 1) + ((r * c) % 3)) & 1) === 0;
      case 7: return ((((r + c) & 1) + ((r * c) % 3)) & 1) === 0;
      default: return false;
    }
  }

  function createBaseMatrix(spec) {
    const size = spec.v * 4 + 17;
    const mat = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    const setFunc = (r, c, dark) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      mat[r][c] = dark ? 1 : 0;
      isFunc[r][c] = 1;
    };

    // Finder patterns + separators
    const drawFinder = (top, left) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = top + dr;
          const c = left + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
          const dark = dist !== 2 && dist !== 4;
          setFunc(r, c, dark);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFunc(6, i, (i & 1) === 0);
      setFunc(i, 6, (i & 1) === 0);
    }

    // Alignment patterns (skip only the 3 finder corners, NOT the timing lines)
    const centers = ALIGNMENT[spec.v] || [];
    const lastIdx = centers.length - 1;
    for (let ri = 0; ri < centers.length; ri++) {
      for (let ci = 0; ci < centers.length; ci++) {
        if ((ri === 0 && ci === 0) || (ri === 0 && ci === lastIdx) || (ri === lastIdx && ci === 0)) {
          continue;
        }
        const r = centers[ri];
        const c = centers[ci];
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dist = Math.max(Math.abs(dr), Math.abs(dc));
            setFunc(r + dr, c + dc, dist !== 1);
          }
        }
      }
    }

    // Reserve format info strips + dark module
    for (let i = 0; i <= 8; i++) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
    for (let i = 0; i < 8; i++) {
      setFunc(8, size - 1 - i, false);
      setFunc(size - 1 - i, 8, false);
    }
    setFunc(size - 8, 8, true); // Dark module

    // Version info for V7..V10
    if (spec.v >= 7) {
      const vBits = versionInfoBits(spec.v);
      for (let i = 0; i < 18; i++) {
        const dark = ((vBits >>> i) & 1) === 1;
        const a = Math.floor(i / 3);
        const b = size - 11 + (i % 3);
        setFunc(a, b, dark);
        setFunc(b, a, dark);
      }
    }

    return { size, mat, isFunc };
  }

  function applyFormatInfo(mat, size, ecBits, mask) {
    const bits = formatInfoBits(ecBits, mask);
    // Bit 14 = MSB, bit 0 = LSB
    const b = (i) => (bits >>> i) & 1;

    // Around top-left finder
    for (let i = 0; i <= 5; i++) mat[8][i] = b(14 - i);
    mat[8][7] = b(8);
    mat[8][8] = b(7);
    mat[7][8] = b(6);
    for (let i = 0; i <= 5; i++) mat[5 - i][8] = b(5 - i);

    // Bottom-left and top-right
    for (let i = 0; i < 7; i++) mat[size - 1 - i][8] = b(14 - i);
    for (let i = 0; i < 8; i++) mat[8][size - 8 + i] = b(7 - i);
  }

  function placeData(base, codewords) {
    const { size, mat, isFunc } = base;
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;

    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5; // Skip vertical timing column
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = right - dx;
          if (isFunc[r][c]) continue;
          let bit = 0;
          if (bitIdx < totalBits) {
            bit = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          mat[r][c] = bit;
        }
      }
      upward = !upward;
    }
  }

  function evaluatePenalty(mat, size) {
    let score = 0;

    // Rule 1: runs of >=5 same-colored modules in rows and columns
    const runPenalty = (get) => {
      for (let i = 0; i < size; i++) {
        let prev = get(i, 0);
        let run = 1;
        for (let j = 1; j < size; j++) {
          const cur = get(i, j);
          if (cur === prev) {
            run++;
          } else {
            if (run >= 5) score += 3 + (run - 5);
            prev = cur;
            run = 1;
          }
        }
        if (run >= 5) score += 3 + (run - 5);
      }
    };
    runPenalty((r, c) => mat[r][c]);
    runPenalty((c, r) => mat[r][c]);

    // Rule 2: 2x2 blocks of same color
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = mat[r][c];
        if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) {
          score += 3;
        }
      }
    }

    // Rule 3: finder-like 1:1:3:1:1 with 4 light modules on either side
    const checkFinder = (arr) => {
      for (let i = 0; i <= arr.length - 11; i++) {
        const p1 =
          arr[i] === 1 && arr[i + 1] === 0 && arr[i + 2] === 1 && arr[i + 3] === 1 &&
          arr[i + 4] === 1 && arr[i + 5] === 0 && arr[i + 6] === 1 &&
          arr[i + 7] === 0 && arr[i + 8] === 0 && arr[i + 9] === 0 && arr[i + 10] === 0;
        const p2 =
          arr[i] === 0 && arr[i + 1] === 0 && arr[i + 2] === 0 && arr[i + 3] === 0 &&
          arr[i + 4] === 1 && arr[i + 5] === 0 && arr[i + 6] === 1 && arr[i + 7] === 1 &&
          arr[i + 8] === 1 && arr[i + 9] === 0 && arr[i + 10] === 1;
        if (p1 || p2) score += 40;
      }
    };
    for (let r = 0; r < size; r++) checkFinder(mat[r]);
    const col = new Uint8Array(size);
    for (let c = 0; c < size; c++) {
      for (let r = 0; r < size; r++) col[r] = mat[r][c];
      checkFinder(col);
    }

    // Rule 4: dark/light balance
    let dark = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) dark += mat[r][c];
    }
    const pct = (dark * 100) / (size * size);
    const k = Math.floor(Math.abs(pct - 50) / 5);
    score += k * 10;

    return score;
  }

  function encode(text) {
    const bytes = utf8Bytes(String(text || ""));
    const spec = pickSpec(bytes.length);
    const codewords = buildCodewords(bytes, spec);
    const base = createBaseMatrix(spec);
    placeData(base, codewords);

    let bestMask = 0;
    let bestScore = Infinity;
    let bestMat = null;

    for (let m = 0; m < 8; m++) {
      const candidate = base.mat.map((row) => new Uint8Array(row));
      for (let r = 0; r < base.size; r++) {
        for (let c = 0; c < base.size; c++) {
          if (!base.isFunc[r][c] && maskFn(m, r, c)) {
            candidate[r][c] ^= 1;
          }
        }
      }
      applyFormatInfo(candidate, base.size, spec.ecBits, m);
      const score = evaluatePenalty(candidate, base.size);
      if (score < bestScore) {
        bestScore = score;
        bestMask = m;
        bestMat = candidate;
      }
    }

    return {
      version: spec.v,
      ecLevel: spec.ec,
      mask: bestMask,
      size: base.size,
      modules: bestMat,
    };
  }

  function toSvg(text, opts = {}) {
    const qr = encode(text);
    const quiet = typeof opts.margin === "number" ? opts.margin : 4;
    const fg = opts.fg || "#161614";
    const bg = opts.bg || "#ffffff";
    const viewSize = qr.size + quiet * 2;
    const label = opts.ariaLabel || "QR Code";

    const paths = [];
    for (let r = 0; r < qr.size; r++) {
      const row = qr.modules[r];
      let c = 0;
      while (c < qr.size) {
        if (!row[c]) {
          c++;
          continue;
        }
        const start = c;
        while (c < qr.size && row[c]) c++;
        const len = c - start;
        paths.push(`M${start + quiet},${r + quiet}h${len}v1h-${len}z`);
      }
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges" role="img" aria-label="${label.replace(/"/g, "&quot;")}" class="qr-svg"><rect width="${viewSize}" height="${viewSize}" fill="${bg}"/><path d="${paths.join("")}" fill="${fg}"/></svg>`;
  }

  window.ChameleonQR = {
    encode,
    toSvg,
  };
})();
