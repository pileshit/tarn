import * as THREE from "./vendor/three.module.min.js";

// Authentic Chameleon Ultra physical proportion (1 unit = 10 mm)
// Real fob w/ matte charcoal mid-frame bezel: ~25.2 x 41.4 x 8.0 mm (PCB 24.3 x 40.5 mm, R=5.8 mm)
const UNIT_W = 2.52;
const UNIT_H = 4.14;
const UNIT_R = 0.62;
const SHELL_DEPTH = 0.80;
const CHASSIS_BEVEL_T = 0.06;
const CHASSIS_BEVEL_S = 0.045;

const PCB_W = 2.43;
const PCB_H = 4.05;
const PCB_R = 0.58;

// Chassis spans [-SHELL_DEPTH/2 .. +SHELL_DEPTH/2] = [-0.40 .. +0.40]
const FRONT_Z = SHELL_DEPTH / 2 + 0.006; // +0.406
const BACK_Z = -(SHELL_DEPTH / 2 + 0.006); // -0.406

// Gerber corner mounts & screws: (+/-7.50, +/-15.73 mm)
const SCREW_X = 0.75;
const SCREW_Y = 1.573;

// 8 RGB SMD LEDs: y=+10.54 mm, evenly spaced across [-8.4 .. +8.4 mm]
const LED_X0 = -0.84;
const LED_DX = 0.24;
const LED_Y = 1.054;

// Backplate A/B brass pill buttons (A = local +X = screen-left when flipped; B = local -X = screen-right)
const BTN_PILL_CX = 0.48;
const BTN_DOME_X = 0.69;
const BTN_Y = 0.86;

const HERO_FRONT_X = -0.14;
const HERO_FRONT_Y = 0.22;
const HERO_BACK_X = -0.14;
const HERO_BACK_Y = Math.PI - 0.22;

const GOLD_BRIGHT = "#ebcb72";
const GOLD_BASE = "#dfba5b";
const SILK_WHITE = "#eceae3";
const SILK_DIM = "rgba(236, 234, 227, 0.58)";

const SLOT_COLORS = {
  dual: 0xff453a,
  hf: 0x30d158,
  lf: 0x409cff,
  empty: 0xeaf0f6,
};

function makeRoundedRectShape(w, h, r) {
  const hw = w / 2;
  const hh = h / 2;
  const cr = Math.min(r, hw, hh);
  const s = new THREE.Shape();
  s.moveTo(-hw + cr, -hh);
  s.lineTo(hw - cr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  s.lineTo(hw, hh - cr);
  s.quadraticCurveTo(hw, hh, hw - cr, hh);
  s.lineTo(-hw + cr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  s.lineTo(-hw, -hh + cr);
  s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  return s;
}

function makeRoundedOutlineGeometry(w, h, r, thickness) {
  const outer = makeRoundedRectShape(w, h, r);
  const iw = Math.max(0.05, w - thickness * 2);
  const ih = Math.max(0.05, h - thickness * 2);
  const ir = Math.max(0.02, r - thickness);
  const hw = iw / 2;
  const hh = ih / 2;
  const cr = Math.min(ir, hw, hh);
  const hole = new THREE.Path();
  hole.moveTo(-hw + cr, -hh);
  hole.lineTo(hw - cr, -hh);
  hole.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  hole.lineTo(hw, hh - cr);
  hole.quadraticCurveTo(hw, hh, hw - cr, hh);
  hole.lineTo(-hw + cr, hh);
  hole.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  hole.lineTo(-hw, -hh + cr);
  hole.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  outer.holes.push(hole);
  return new THREE.ShapeGeometry(outer, 24);
}

function makeNormalizedRoundedPlaneGeometry(w, h, r) {
  const shape = makeRoundedRectShape(w, h, r);
  const geo = new THREE.ShapeGeometry(shape, 24);
  const pos = geo.attributes.position;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = (pos.getX(i) + w / 2) / w;
    uvs[i * 2 + 1] = (pos.getY(i) + h / 2) / h;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  return geo;
}

// Smooth concentric rounded-rectangle dome geometry for curved acrylic front cover
function makeDomedRoundedCoverGeometry(w, h, r, baseZ, domeHeight, rings = 10, segs = 72) {
  const hw = w / 2;
  const hh = h / 2;
  const cr = Math.min(r, hw, hh);
  const ix = hw - cr;
  const iy = hh - cr;

  // Sample perimeter points uniformly by angle from center projected onto rounded rect
  const perim = [];
  for (let i = 0; i < segs; i++) {
    const theta = (i / segs) * Math.PI * 2;
    const dx = Math.cos(theta);
    const dy = Math.sin(theta);

    // Intersect ray (t*dx, t*dy) with rounded rectangle boundary
    const tx = dx !== 0 ? hw / Math.abs(dx) : Infinity;
    const ty = dy !== 0 ? hh / Math.abs(dy) : Infinity;
    let t = Math.min(tx, ty);
    let px = t * dx;
    let py = t * dy;

    if (Math.abs(px) > ix && Math.abs(py) > iy) {
      const cx = Math.sign(px) * ix;
      const cy = Math.sign(py) * iy;
      // Solve |t*d - c|^2 = cr^2
      const b = dx * cx + dy * cy;
      const c2 = cx * cx + cy * cy - cr * cr;
      const disc = Math.max(0, b * b - c2);
      t = b + Math.sqrt(disc);
      px = t * dx;
      py = t * dy;
    }
    perim.push([px, py]);
  }

  const positions = [0, 0, baseZ + domeHeight];
  const uvs = [0.5, 0.5];
  const indices = [];

  for (let ring = 1; ring <= rings; ring++) {
    const f = ring / rings;
    // Smooth pillow dome + subtle edge bevel shoulder near f=1
    const zCurve = Math.pow(Math.max(0, 1 - Math.pow(f, 2.2)), 0.78);
    const z = baseZ + domeHeight * zCurve;
    for (let i = 0; i < segs; i++) {
      const px = perim[i][0] * f;
      const py = perim[i][1] * f;
      positions.push(px, py, z);
      uvs.push((px + hw) / w, (py + hh) / h);
    }
  }

  // Center fan
  for (let i = 0; i < segs; i++) {
    const next = (i + 1) % segs;
    indices.push(0, 1 + i, 1 + next);
  }
  // Concentric quad strips
  for (let ring = 1; ring < rings; ring++) {
    const r0 = 1 + (ring - 1) * segs;
    const r1 = 1 + ring * segs;
    for (let i = 0; i < segs; i++) {
      const next = (i + 1) % segs;
      indices.push(r0 + i, r1 + i, r1 + next);
      indices.push(r0 + i, r1 + next, r0 + next);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function worldToCanvas(wx, wy, w, h, cw, ch) {
  return [((wx + w / 2) / w) * cw, ((h / 2 - wy) / h) * ch];
}

function createPairedSurface(cw, ch, drawFn) {
  const mk = (fill) => {
    const c = document.createElement("canvas");
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext("2d");
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, cw, ch);
    return { c, ctx };
  };
  const col = mk("#0c0e12"); // Deep matte obsidian solder mask
  const met = mk("#141414"); // Non-metallic matte solder mask base
  const rgh = mk("#9a9a9a"); // Velvety matte solder mask roughness

  drawFn(col.ctx, met.ctx, rgh.ctx, cw, ch);

  const toTex = (canvas, isColor) => {
    const tex = new THREE.CanvasTexture(canvas);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };
  return {
    map: toTex(col.c, true),
    metalnessMap: toTex(met.c, false),
    roughnessMap: toTex(rgh.c, false),
  };
}

function strokeAll(col, met, rgh, styles, drawPath) {
  for (const [ctx, st] of [
    [col, styles.col],
    [met, styles.met],
    [rgh, styles.rgh],
  ]) {
    if (!st) continue;
    ctx.strokeStyle = st.color;
    if (st.width !== undefined) ctx.lineWidth = st.width;
    if (st.cap) ctx.lineCap = st.cap;
    if (st.join) ctx.lineJoin = st.join;
    ctx.beginPath();
    drawPath(ctx);
    ctx.stroke();
  }
}

function fillAll(col, met, rgh, colors, drawPath) {
  for (const [ctx, clr] of [
    [col, colors.col],
    [met, colors.met],
    [rgh, colors.rgh],
  ]) {
    if (!clr) continue;
    ctx.fillStyle = clr;
    ctx.beginPath();
    drawPath(ctx);
    ctx.fill();
  }
}

function buildStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x282724);

  const addPanel = (color, intensity, pos, rot, scale) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(intensity),
        side: THREE.DoubleSide,
      })
    );
    m.position.set(...pos);
    m.rotation.set(...rot);
    m.scale.set(...scale);
    envScene.add(m);
  };

  addPanel(0xfffaf2, 2.9, [0, 8, 2.5], [Math.PI / 2, 0, 0], [14, 10, 1]);
  addPanel(0xffffff, 2.6, [-7, 4.5, 7], [0.4, 0.72, 0], [9, 6, 1]);
  addPanel(0xdbeafe, 2.3, [8, 2.5, -5], [0, -Math.PI * 0.65, 0], [7, 8, 1]);
  addPanel(0xf1f3f6, 1.45, [0, -7, 0], [-Math.PI / 2, 0, 0], [18, 18, 1]);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  envScene.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) obj.material.dispose();
  });
  return rt;
}

function makeContactShadowTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d");

  ctx.save();
  ctx.translate(256, 256);
  ctx.scale(1.0, 0.56);

  // Soft outer ambient penumbra fading cleanly to 0 well inside all 4 canvas edges
  const outer = ctx.createRadialGradient(0, 0, 18, 0, 0, 220);
  outer.addColorStop(0, "rgba(20, 19, 17, 0.24)");
  outer.addColorStop(0.45, "rgba(20, 19, 17, 0.11)");
  outer.addColorStop(0.76, "rgba(20, 19, 17, 0.03)");
  outer.addColorStop(1, "rgba(20, 19, 17, 0)");
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.arc(0, 0, 224, 0, Math.PI * 2);
  ctx.fill();

  // Tighter grounded contact shadow core directly beneath the bottom bevel
  const core = ctx.createRadialGradient(0, 0, 4, 0, 0, 118);
  core.addColorStop(0, "rgba(20, 19, 17, 0.28)");
  core.addColorStop(0.55, "rgba(20, 19, 17, 0.10)");
  core.addColorStop(1, "rgba(20, 19, 17, 0)");
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(0, 0, 122, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGlowSpriteTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,0.95)");
  g.addColorStop(0.22, "rgba(255,255,255,0.52)");
  g.addColorStop(0.52, "rgba(255,255,255,0.12)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeChipTopTexture(title, sub) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#131519";
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 240, 240);
  // Pin-1 laser index dot
  ctx.fillStyle = "rgba(235, 232, 224, 0.44)";
  ctx.beginPath();
  ctx.arc(34, 34, 8, 0, Math.PI * 2);
  ctx.fill();

  if (title) {
    ctx.fillStyle = "rgba(235, 232, 224, 0.46)";
    ctx.font = "700 22px ui-monospace, 'SF Mono', Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(title, 128, sub ? 112 : 128);
  }
  if (sub) {
    ctx.fillStyle = "rgba(235, 232, 224, 0.28)";
    ctx.font = "600 17px ui-monospace, 'SF Mono', Menlo, monospace";
    ctx.fillText(sub, 128, 146);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Geometric vector digits matching the crisp white PCB silkscreen 1..8
function drawSilkDigit(ctx, digit, cx, cy, h) {
  const w = h * 0.56;
  const l = cx - w / 2;
  const r = cx + w / 2;
  const t = cy - h / 2;
  const b = cy + h / 2;
  const m = cy;
  ctx.lineWidth = Math.max(3, h * 0.135);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  switch (digit) {
    case 1:
      ctx.moveTo(cx - w * 0.22, t + h * 0.20);
      ctx.lineTo(cx, t);
      ctx.lineTo(cx, b);
      ctx.moveTo(l + w * 0.14, b);
      ctx.lineTo(r - w * 0.14, b);
      break;
    case 2:
      ctx.moveTo(l, t + h * 0.20);
      ctx.quadraticCurveTo(cx, t - h * 0.08, r, t + h * 0.22);
      ctx.quadraticCurveTo(r, m - h * 0.02, l, b);
      ctx.lineTo(r, b);
      break;
    case 3:
      ctx.moveTo(l + 2, t + h * 0.14);
      ctx.quadraticCurveTo(r + 2, t - h * 0.06, cx + 2, m);
      ctx.quadraticCurveTo(r + 4, b + h * 0.06, l + 2, b - h * 0.14);
      ctx.moveTo(cx - w * 0.12, m);
      ctx.lineTo(cx + 2, m);
      break;
    case 4:
      ctx.moveTo(r - w * 0.18, b);
      ctx.lineTo(r - w * 0.18, t);
      ctx.lineTo(l, m + h * 0.12);
      ctx.lineTo(r, m + h * 0.12);
      break;
    case 5:
      ctx.moveTo(r - 2, t);
      ctx.lineTo(l + 2, t);
      ctx.lineTo(l + 2, m - h * 0.04);
      ctx.lineTo(cx + w * 0.15, m - h * 0.04);
      ctx.quadraticCurveTo(r + 4, m + h * 0.06, r - 2, b - h * 0.16);
      ctx.quadraticCurveTo(cx, b + h * 0.06, l, b - h * 0.12);
      break;
    case 6:
      ctx.moveTo(r - w * 0.12, t + h * 0.08);
      ctx.quadraticCurveTo(l - 4, m - h * 0.15, l, b - h * 0.24);
      ctx.quadraticCurveTo(cx, b + h * 0.08, r, b - h * 0.24);
      ctx.quadraticCurveTo(r, m - h * 0.04, l, m + h * 0.06);
      break;
    case 7:
      ctx.moveTo(l, t + h * 0.16);
      ctx.lineTo(l, t);
      ctx.lineTo(r, t);
      ctx.lineTo(cx - w * 0.12, b);
      break;
    case 8:
      ctx.ellipse(cx, t + h * 0.24, w * 0.44, h * 0.23, 0, 0, Math.PI * 2);
      ctx.moveTo(cx + w * 0.48, b - h * 0.26);
      ctx.ellipse(cx, b - h * 0.25, w * 0.48, h * 0.25, 0, 0, Math.PI * 2);
      break;
  }
  ctx.stroke();
}

function buildFrontPcbTextures(variant = "ultra") {
  const isLite = variant === "lite";
  const CW = 1440;
  const CH = Math.round(1440 * (PCB_H / PCB_W)); // 2400 exact

  return createPairedSurface(CW, CH, (col, met, rgh) => {
    const pt = (wx, wy) => worldToCanvas(wx, wy, PCB_W, PCB_H, CW, CH);

    // 1. 2-Turn ENIG Gold Spiral HF Antenna Loops with Bottom-Center \/ Crossover
    const drawAntennaLoop = (inset, lw, hasNotch) => {
      const r = Math.round((PCB_R / PCB_W) * CW) - inset * 0.72;
      const x0 = inset;
      const y0 = inset;
      const x1 = CW - inset;
      const y1 = CH - inset;
      const midX = CW / 2;
      const notchW = 54;

      strokeAll(
        col,
        met,
        rgh,
        {
          col: { color: GOLD_BASE, width: lw, cap: "round", join: "round" },
          met: { color: "#ededed", width: lw, cap: "round", join: "round" },
          rgh: { color: "#363636", width: lw, cap: "round", join: "round" },
        },
        (c) => {
          c.moveTo(x0 + r, y0);
          c.lineTo(x1 - r, y0);
          c.quadraticCurveTo(x1, y0, x1, y0 + r);
          c.lineTo(x1, y1 - r);
          c.quadraticCurveTo(x1, y1, x1 - r, y1);
          if (hasNotch) {
            c.lineTo(midX + notchW, y1);
            c.lineTo(midX + 14, y1 - 28);
            c.moveTo(midX - 14, y1 - 28);
            c.lineTo(midX - notchW, y1);
          }
          c.lineTo(x0 + r, y1);
          c.quadraticCurveTo(x0, y1, x0, y1 - r);
          c.lineTo(x0, y0 + r);
          c.quadraticCurveTo(x0, y0, x0 + r, y0);
        }
      );
    };
    drawAntennaLoop(24, 14, true);
    drawAntennaLoop(52, 10, false);

    // 2. Symmetrical Rounded-Corner ENIG Gold Right-Triangle Pours framing main diamond
    const drawGoldTriangle = (tipX, tipY, dirX, dirY) => {
      const [x, y] = pt(tipX, tipY);
      const legX = dirX * 164;
      const legY = dirY * 164;
      strokeAll(
        col,
        met,
        rgh,
        {
          col: { color: GOLD_BRIGHT, width: 28, join: "round", cap: "round" },
          met: { color: "#ededed", width: 28, join: "round", cap: "round" },
          rgh: { color: "#323232", width: 28, join: "round", cap: "round" },
        },
        (c) => {
          c.moveTo(x, y);
          c.lineTo(x + legX, y);
          c.lineTo(x, y + legY);
          c.closePath();
        }
      );
    };
    // Upper pair: 90° corners at top-left / top-right below digits 1..8; legs go inward & DOWN (+canvasY)
    drawGoldTriangle(-0.92, 0.70, 1, 1);
    drawGoldTriangle(0.92, 0.70, -1, 1);
    // Lower pair: 90° corners at bottom-left / bottom-right symmetric about nRF52840 (y=+0.28); legs go inward & UP (-canvasY)
    drawGoldTriangle(-0.92, -0.14, 1, -1);
    drawGoldTriangle(0.92, -0.14, -1, -1);

    // 3. Fine Diagonal 45-deg Copper/Gold Traces & Micro-Via Array
    const [d1x, d1y] = pt(0, 0.28);
    strokeAll(
      col,
      met,
      rgh,
      {
        col: { color: "rgba(223, 186, 91, 0.38)", width: 3.2 },
        met: { color: "#b8b8b8", width: 3.2 },
        rgh: { color: "#4c4c4c", width: 3.2 },
      },
      (c) => {
        for (let i = -7; i <= 7; i++) {
          const off = i * 26;
          // Fan traces toward upper 8-LED bar
          c.moveTo(d1x + off * 0.72, d1y - 220);
          c.lineTo(d1x + off * 1.18, d1y - 405);
          // 45-deg diagonal solder lead fanouts around main nRF52840 diamond
          const d = 240 + Math.abs(i) * 4;
          c.moveTo(d1x - 170 + i * 17, d1y - 170 - i * 17);
          c.lineTo(d1x - d + i * 17, d1y - d - i * 17);
          c.moveTo(d1x + 170 + i * 17, d1y - 170 + i * 17);
          c.lineTo(d1x + d + i * 17, d1y - d + i * 17);
        }
        if (isLite) {
          // Lite: clean direct differential NFC1/NFC2 traces down to bottom matching cap bank & antenna
          for (const sx of [-1, 1]) {
            c.moveTo(d1x + sx * 24, d1y + 230);
            c.lineTo(d1x + sx * 24, CH - 380);
            c.lineTo(d1x + sx * 18, CH - 90);
          }
        }
      }
    );

    // Metallic silver QFN pin pads around Main Diamond (0, 0.26) & (Ultra-only) Secondary Diamond (0, -0.49)
    const drawDiamondPads = (cx, cy, halfSide, count, padLen) => {
      for (const [ctx, clr] of [
        [col, "#dedcd4"],
        [met, "#eaeaea"],
        [rgh, "#363636"],
      ]) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = clr;
        const step = (halfSide * 1.72) / (count - 1);
        const start = -halfSide * 0.86;
        for (let i = 0; i < count; i++) {
          const p = start + i * step;
          ctx.fillRect(p - 4.5, -halfSide - padLen, 9, padLen * 1.45);
          ctx.fillRect(p - 4.5, halfSide - padLen * 0.45, 9, padLen * 1.45);
          ctx.fillRect(-halfSide - padLen, p - 4.5, padLen * 1.45, 9);
          ctx.fillRect(halfSide - padLen * 0.45, p - 4.5, padLen * 1.45, 9);
        }
        ctx.restore();
      }
    };
    drawDiamondPads(d1x, d1y, 208, 17, 16);

    if (!isLite) {
      const [d2x, d2y] = pt(0, -0.56);
      drawDiamondPads(d2x, d2y, 108, 9, 12);
    } else {
      // Lite simplified center: clean ENIG test-pad array & silkscreen label
      col.fillStyle = SILK_DIM;
      col.font = "600 22px ui-monospace, 'SF Mono', Menlo, monospace";
      col.textAlign = "center";
      col.textBaseline = "middle";
      const [lx, ly] = pt(0, -0.46);
      col.fillText("NFC1 / NFC2", lx, ly);
      for (let i = -2; i <= 2; i++) {
        fillAll(col, met, rgh, { col: GOLD_BASE, met: "#ededed", rgh: "#383838" }, (c) => {
          c.arc(lx + i * 42, ly + 48, 11, 0, Math.PI * 2);
        });
      }
    }

    // 4. Gold Pad Strip on Lower Right Edge
    const [stripX, stripY] = pt(0.90, -1.10);
    fillAll(
      col,
      met,
      rgh,
      { col: GOLD_BRIGHT, met: "#ededed", rgh: "#323232" },
      (c) => {
        c.roundRect(stripX - 12, stripY - 124, 24, 248, 9);
      }
    );

    // 5. White Silkscreen: Top CHG header, LED numbers 1..8, D1..D8, Bottom RF & (( . ))
    col.strokeStyle = SILK_WHITE;
    col.fillStyle = SILK_WHITE;

    const [chgX, chgY] = pt(0, SCREW_Y + 0.14);
    col.font = "700 34px ui-monospace, 'SF Mono', Menlo, monospace";
    col.textAlign = "center";
    col.textBaseline = "middle";
    col.fillText("CHG", chgX, chgY);

    col.strokeStyle = SILK_DIM;
    col.lineWidth = 3.2;
    for (const sx of [-1, 1]) {
      const [bx, by] = pt(sx * 0.34, SCREW_Y + 0.04);
      col.strokeRect(bx - 19, by - 38, 38, 76);
      const [bx2, by2] = pt(sx * 0.44, SCREW_Y - 0.24);
      col.strokeRect(bx2 - 19, by2 - 38, 38, 76);
    }

    // Silkscreen "1 2 3 4 5 6 7 8" geometric digits + micro D1..D8 markers
    col.strokeStyle = SILK_WHITE;
    for (let i = 0; i < 8; i++) {
      const [lx, ly] = pt(LED_X0 + i * LED_DX, LED_Y - 0.22);
      drawSilkDigit(col, i + 1, lx, ly, 62);

      const [dx, dy] = pt(LED_X0 + i * LED_DX, LED_Y + 0.17);
      col.fillStyle = SILK_DIM;
      col.font = "600 17px ui-monospace, 'SF Mono', Menlo, monospace";
      col.fillText(`D${i + 1}`, dx, dy);
    }

    // Bottom "RF" label & 3 nested wireless arcs (( . ))
    const [rfX, rfY] = pt(0, -1.62);
    col.fillStyle = SILK_WHITE;
    col.font = "700 32px ui-monospace, 'SF Mono', Menlo, monospace";
    col.fillText("RF", rfX, rfY - 88);

    col.strokeStyle = SILK_WHITE;
    col.lineWidth = 4.8;
    col.lineCap = "round";
    for (const rad of [50, 74, 98]) {
      col.beginPath();
      col.arc(rfX - 30, rfY, rad, Math.PI * 0.68, Math.PI * 1.32);
      col.stroke();
      col.beginPath();
      col.arc(rfX + 30, rfY, rad, -Math.PI * 0.32, Math.PI * 0.32);
      col.stroke();
    }

    // Metallic silver SMD land pads in lower bus (dense reader bank on Ultra, minimal matching pads on Lite)
    for (const [ctx, clr] of [
      [col, "rgba(220, 218, 210, 0.48)"],
      [met, "#dcdcdc"],
      [rgh, "#404040"],
    ]) {
      ctx.fillStyle = clr;
      const [, busY] = pt(0, -1.08);
      if (!isLite) {
        for (let row = -1; row <= 1; row++) {
          for (let i = -5; i <= 5; i++) {
            const px = d1x + i * 48;
            const py = busY + row * 52;
            ctx.fillRect(px - 13, py - 8, 26, 16);
          }
        }
      } else {
        for (let i = -2; i <= 2; i++) {
          const px = d1x + i * 64;
          ctx.fillRect(px - 13, busY - 8, 26, 16);
        }
      }
    }

    // Lite corner clean plated gold ring pads (instead of Ultra's heavy LF standoffs)
    if (isLite) {
      for (const sx of [-SCREW_X, SCREW_X]) {
        for (const sy of [-SCREW_Y, SCREW_Y]) {
          const [cx, cy] = pt(sx, sy);
          strokeAll(
            col,
            met,
            rgh,
            {
              col: { color: GOLD_BASE, width: 14 },
              met: { color: "#ededed", width: 14 },
              rgh: { color: "#363636", width: 14 },
            },
            (c) => c.arc(cx, cy, 42, 0, Math.PI * 2)
          );
          fillAll(col, met, rgh, { col: "#090a0c", met: "#121212", rgh: "#a8a8a8" }, (c) => {
            c.arc(cx, cy, 34, 0, Math.PI * 2);
          });
        }
      }
    }
  });
}

// Authentic Crested-Helmet Chameleon Medallion + Radar Ticks + Ultra/Lite Wordmark
function drawAuthenticMedallion(col, met, rgh, cx, cy, scale, variant = "ultra") {
  const subtitle = variant === "lite" ? "Lite" : "Ultra";

  const drawIn = (ctx, isColor, isMet) => {
    const gold = isColor ? GOLD_BRIGHT : isMet ? "#efefef" : "#323232";
    const dark = isColor ? "#0c0e12" : isMet ? "#141414" : "#9a9a9a";

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // 1. Fine 52-tick outer radar dial ring
    ctx.strokeStyle = gold;
    ctx.lineWidth = 2.6;
    for (let i = 0; i < 52; i++) {
      const ang = (i / 52) * Math.PI * 2;
      const r0 = 152;
      const r1 = i % 13 === 0 ? 168 : 162;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * r0, Math.sin(ang) * r0);
      ctx.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
      ctx.stroke();
    }

    // 2. Thick segmented framing arcs
    ctx.lineWidth = 10;
    ctx.lineCap = "butt";
    for (const [a0, a1] of [
      [Math.PI * 0.56, Math.PI * 1.44],
      [-Math.PI * 0.44, -Math.PI * 0.06],
      [Math.PI * 0.06, Math.PI * 0.44],
    ]) {
      ctx.beginPath();
      ctx.arc(0, 0, 148, a0, a1);
      ctx.stroke();
    }

    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 134, 0, Math.PI * 2);
    ctx.stroke();

    // Horizontal side tick bars
    ctx.fillStyle = gold;
    ctx.fillRect(-170, -5, 28, 10);
    ctx.fillRect(142, -5, 28, 10);

    // 3. Crested Angular Helmet Chameleon Silhouette
    ctx.save();
    ctx.translate(2, -16);

    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.moveTo(8, -74);
    ctx.bezierCurveTo(-52, -74, -84, -18, -70, 26);
    ctx.bezierCurveTo(-56, 66, 2, 72, 22, 46);
    ctx.bezierCurveTo(32, 34, 24, 16, 8, 14);
    ctx.bezierCurveTo(-4, 12, -16, 22, -14, 34);
    ctx.bezierCurveTo(-12, 42, 0, 44, 6, 36);
    ctx.bezierCurveTo(-10, 40, -32, 28, -32, 2);
    ctx.bezierCurveTo(-32, -22, -10, -34, 12, -30);
    ctx.lineTo(14, -74);
    ctx.closePath();
    ctx.fill();

    // Fine dorsal crest serration dots along upper-left spine
    ctx.fillStyle = dark;
    for (let i = 0; i < 9; i++) {
      const t = 0.25 + i * 0.14;
      const rx = -6 - Math.cos(t) * 60;
      const ry = -12 - Math.sin(t) * 58;
      ctx.beginPath();
      ctx.arc(rx, ry, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Geometric Angular Helmet Head
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.moveTo(20, -78);
    ctx.lineTo(68, -50);
    ctx.lineTo(64, -16);
    ctx.lineTo(24, -18);
    ctx.lineTo(18, -48);
    ctx.closePath();
    ctx.fill();

    // Small grasping two-toed foreclaw under neck
    ctx.strokeStyle = gold;
    ctx.lineWidth = 6.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(14, -12);
    ctx.lineTo(26, 6);
    ctx.lineTo(42, 2);
    ctx.moveTo(26, 6);
    ctx.lineTo(34, 15);
    ctx.stroke();

    // Iconic Circular Crosshair Eye inside Helmet Head
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.arc(46, -44, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = gold;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(46, -44, 11.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(35, -44);
    ctx.lineTo(57, -44);
    ctx.moveTo(46, -55);
    ctx.lineTo(46, -33);
    ctx.stroke();
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.arc(46, -44, 3.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // 4. Stacked Gold Wordmark: "Chameleon" / "Ultra" or "Lite"
    ctx.fillStyle = gold;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "700 26px -apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";
    ctx.fillText("Chameleon", 0, 72);
    ctx.font = "600 22px -apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";
    ctx.fillText(subtitle, 0, 100);

    ctx.restore();
  };

  drawIn(col, true, false);
  drawIn(met, false, true);
  drawIn(rgh, false, false);
}

function buildBackPlateTextures(variant = "ultra") {
  const CW = 1440;
  const CH = Math.round(1440 * (PCB_H / PCB_W)); // 2400

  return createPairedSurface(CW, CH, (col, met, rgh) => {
    const pt = (wx, wy) => worldToCanvas(wx, wy, PCB_W, PCB_H, CW, CH);

    const drawGoldTrace = (lw, drawPath) =>
      strokeAll(
        col,
        met,
        rgh,
        {
          col: { color: GOLD_BASE, width: lw, cap: "round", join: "round" },
          met: { color: "#ededed", width: lw, cap: "round", join: "round" },
          rgh: { color: "#363636", width: lw, cap: "round", join: "round" },
        },
        drawPath
      );

    const fillGold = (drawPath) =>
      fillAll(col, met, rgh, { col: GOLD_BRIGHT, met: "#efefef", rgh: "#323232" }, drawPath);

    const outerR = Math.round((PCB_R / PCB_W) * CW) - 18;
    const innerR = outerR - 22;

    // 1. Chamfered Double Gold Perimeter Frame + Top/Bottom Notch Bridges
    drawGoldTrace(11, (c) => {
      c.roundRect(24, 24, CW - 48, CH - 48, outerR);
    });
    drawGoldTrace(4.5, (c) => {
      c.roundRect(50, 50, CW - 100, CH - 100, innerR);
    });

    // Top Bridge with Opposing >> << Chevrons & Dotted Bus
    const [topX, topY] = pt(0, SCREW_Y + 0.14);
    drawGoldTrace(5.5, (c) => {
      for (const sx of [-1, 1]) {
        for (let k = 0; k < 2; k++) {
          const cx = topX + sx * (20 + k * 26);
          c.moveTo(cx - sx * 11, topY - 15);
          c.lineTo(cx + sx * 11, topY);
          c.lineTo(cx - sx * 11, topY + 15);
        }
      }
    });
    const [dotX, dotY] = pt(0, SCREW_Y - 0.18);
    fillGold((c) => {
      for (let i = -9; i <= 9; i++) {
        c.rect(dotX + i * 22 - 5.5, dotY - 5.5, 11, 11);
      }
    });

    // 2. Stepped Cybernetic Side Traces + 5-Bar Diagonal/Horizontal Hash Marks
    for (const sx of [-1, 1]) {
      drawGoldTrace(6.5, (c) => {
        const [x1, y1] = pt(sx * 0.96, 0.56);
        const [x2, y2] = pt(sx * 0.78, 0.30);
        const [x3, y3] = pt(sx * 0.78, -0.82);
        const [x4, y4] = pt(sx * 0.96, -1.08);
        c.moveTo(x1, y1);
        c.lineTo(x2, y2);
        c.lineTo(x3, y3);
        c.lineTo(x4, y4);
      });
      drawGoldTrace(4.5, (c) => {
        const [ax, ay] = pt(sx * 0.92, 0.18);
        const [bx, by] = pt(sx * 1.06, 0.02);
        const [cx, cy] = pt(sx * 1.06, -0.66);
        const [dx, dy] = pt(sx * 0.92, -0.82);
        c.moveTo(ax, ay);
        c.lineTo(bx, by);
        c.lineTo(cx, cy);
        c.lineTo(dx, dy);
      });
    }

    // Signature 5-bar gold hash arrays
    fillGold((c) => {
      const [rx, ry] = pt(0.96, -0.22);
      for (let i = 0; i < 5; i++) {
        c.rect(rx - 15, ry - 52 + i * 24, 30, 11);
      }
      const [lx, ly] = pt(-0.96, -0.64);
      for (let i = 0; i < 5; i++) {
        c.rect(lx - 15, ly - 52 + i * 24, 30, 11);
      }
    });

    // 3. Double-Ringed Gold Button Pills for A (left when flipped) and B (right when flipped)
    const drawDoubleRingPill = (pillCxWorld, domeXWorld, letterChar, letterXWorld) => {
      const [px, py] = pt(pillCxWorld, BTN_Y);
      const [dx, dy] = pt(domeXWorld, BTN_Y);
      const [lx] = pt(letterXWorld, BTN_Y);
      const pw = 436;
      const ph = 198;

      fillGold((c) => {
        c.roundRect(px - pw / 2, py - ph / 2, pw, ph, ph / 2);
      });

      drawGoldTrace(4.5, (c) => {
        c.arc(dx, dy, 114, 0, Math.PI * 2);
        c.moveTo(dx + 132, dy);
        c.arc(dx, dy, 132, 0, Math.PI * 2);
      });

      fillAll(col, met, rgh, { col: "#0c0e12", met: "#141414", rgh: "#9a9a9a" }, (c) => {
        c.arc(dx, dy, 78, 0, Math.PI * 2);
      });

      for (const [ctx, clr] of [
        [col, "#0c0e12"],
        [met, "#141414"],
        [rgh, "#9a9a9a"],
      ]) {
        ctx.fillStyle = clr;
        ctx.font = "800 90px -apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(letterChar, lx, py + 4);
      }
    };

    drawDoubleRingPill(-BTN_PILL_CX, -BTN_DOME_X, "A", -0.29);
    drawDoubleRingPill(BTN_PILL_CX, BTN_DOME_X, "B", 0.29);

    // 4. Corner Double Gold Screw Collar Rings
    for (const sx of [-SCREW_X, SCREW_X]) {
      for (const sy of [-SCREW_Y, SCREW_Y]) {
        const [cx, cy] = pt(sx, sy);
        drawGoldTrace(5.5, (c) => {
          c.arc(cx, cy, 86, 0, Math.PI * 2);
          c.moveTo(cx + 104, cy);
          c.arc(cx, cy, 104, 0, Math.PI * 2);
        });
      }
    }

    // 5. Iconic Authentic Chameleon Ultra / Lite Medallion
    const [embX, embY] = pt(0, -0.30);
    drawAuthenticMedallion(col, met, rgh, embX, embY, 2.95, variant);

    // 6. Bottom 6-Chevron Spine + Chamfered Gold Edge Teeth
    const [botX, botY] = pt(0, -1.32);
    drawGoldTrace(6.5, (c) => {
      for (let i = 0; i < 6; i++) {
        const cy = botY + i * 28;
        c.moveTo(botX - 22, cy - 11);
        c.lineTo(botX, cy + 11);
        c.lineTo(botX + 22, cy - 11);
      }
    });
    fillGold((c) => {
      for (let i = -4; i <= 4; i++) {
        c.rect(botX + i * 26 - 7.5, CH - 52, 15, 22);
      }
    });
  });
}

function getSlotLedColor(slot) {
  if (!slot || (slot.hf_type === 0 && slot.lf_type === 0)) return SLOT_COLORS.empty;
  const hasHf = slot.hf_type !== 0 && slot.hf_enabled;
  const hasLf = slot.lf_type !== 0 && slot.lf_enabled;
  if (hasHf && hasLf) return SLOT_COLORS.dual;
  if (hasHf) return SLOT_COLORS.hf;
  if (hasLf) return SLOT_COLORS.lf;
  return SLOT_COLORS.empty;
}

function isSlotFilled(slot) {
  return Boolean(slot && (slot.hf_type !== 0 || slot.lf_type !== 0));
}

function closestTargetAngle(current, target) {
  const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + diff;
}

function initModule() {
  let mounted = false;
  let ready = false;
  let containerEl = null;
  let callbacks = {};
  let renderer = null;
  let scene = null;
  let camera = null;
  let envRT = null;
  let unitPivot = null;
  let shadowPlane = null;

  let frontPcbMat = null;
  let backPlateMat = null;
  let ultraOnlyGroup = null;
  let liteOnlyGroup = null;
  const textureCache = {
    front: {},
    back: {},
  };

  let usbcLedMat = null;
  let rfStatusLedMat = null;
  let activeLedLight = null;
  let activeGlowSprite = null;
  let goldSolidMat = null;
  let rfWaveFront = null;
  let rfWaveBack = null;

  const ledNodes = [];
  const btnNodes = {};
  const interactiveMeshes = [];

  const anchorLocal = new THREE.Vector3();
  const anchorWorld = new THREE.Vector3();
  const anchorNdc = new THREE.Vector3();
  const anchorNormLocal = new THREE.Vector3();
  const anchorNormWorld = new THREE.Vector3();
  const anchorViewDir = new THREE.Vector3();
  let lastCalloutVisible = false;

  let rotX = HERO_FRONT_X;
  let rotY = HERO_FRONT_Y;
  let targetRotX = HERO_FRONT_X;
  let targetRotY = HERO_FRONT_Y;
  let posX = 0;
  let targetPosX = 0;
  let posY = 0;
  let targetPosY = 0;
  let camZ = 9.6;
  let targetCamZ = 9.6;
  let guideLayout = false;
  let canvasW = 540;
  let canvasH = 460;
  let parallaxX = 0;
  let parallaxY = 0;
  let isBack = false;
  let antennaPulse = 0;

  let currentVariant = "ultra";
  let previewVariant = null;
  let focusedPart = null;

  let dragging = false;
  let pointerDown = false;
  let dragDistance = 0;
  let lastX = 0;
  let lastY = 0;
  let hoveredHit = null;

  let rafId = 0;
  let lastTime = 0;
  let resizeObserver = null;
  let currentSlots = [];
  let currentActive = 0;
  let currentSelected = 0;
  let currentConnected = false;

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const prefersReduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

  function getEffectiveVariant() {
    return previewVariant || currentVariant;
  }

  function applyVariant(variant) {
    const v = variant === "lite" ? "lite" : "ultra";
    if (ultraOnlyGroup) ultraOnlyGroup.visible = v === "ultra";
    if (liteOnlyGroup) liteOnlyGroup.visible = v === "lite";

    if (frontPcbMat) {
      if (!textureCache.front[v]) textureCache.front[v] = buildFrontPcbTextures(v);
      const fm = textureCache.front[v];
      if (frontPcbMat.map !== fm.map) {
        frontPcbMat.map = fm.map;
        frontPcbMat.metalnessMap = fm.metalnessMap;
        frontPcbMat.roughnessMap = fm.roughnessMap;
        frontPcbMat.needsUpdate = true;
      }
    }
    if (backPlateMat) {
      if (!textureCache.back[v]) textureCache.back[v] = buildBackPlateTextures(v);
      const bm = textureCache.back[v];
      if (backPlateMat.map !== bm.map) {
        backPlateMat.map = bm.map;
        backPlateMat.metalnessMap = bm.metalnessMap;
        backPlateMat.roughnessMap = bm.roughnessMap;
        backPlateMat.needsUpdate = true;
      }
    }
  }

  function notifyPose() {
    const refX = isBack ? HERO_BACK_X : HERO_FRONT_X;
    const refY = isBack ? HERO_BACK_Y : HERO_FRONT_Y;
    const dy = Math.abs(Math.atan2(Math.sin(targetRotY - refY), Math.cos(targetRotY - refY)));
    const custom = Math.abs(targetRotX - refX) > 0.08 || dy > 0.08 || Math.abs(targetPosY) > 0.04;
    callbacks.onPoseChange?.({ isBack, isCustom: custom });
  }

  function getPartAnchor(part) {
    if (part === "btnA") {
      anchorLocal.set(BTN_DOME_X, BTN_Y, BACK_Z - 0.048);
      anchorNormLocal.set(0, 0, -1);
      return true;
    }
    if (part === "btnB") {
      anchorLocal.set(-BTN_DOME_X, BTN_Y, BACK_Z - 0.048);
      anchorNormLocal.set(0, 0, -1);
      return true;
    }
    if (part === "led") {
      const idx = Math.max(0, Math.min(7, Number(currentActive) || 0));
      anchorLocal.set(LED_X0 + idx * LED_DX, LED_Y, FRONT_Z + 0.036);
      anchorNormLocal.set(0, 0, 1);
      return true;
    }
    if (part === "rf") {
      anchorLocal.set(0, -1.52, FRONT_Z + 0.036);
      anchorNormLocal.set(0, 0, 1);
      return true;
    }
    if (part === "usbc") {
      anchorLocal.set(0, -UNIT_H / 2 - 0.015, 0);
      anchorNormLocal.set(0, -1, 0);
      return true;
    }
    return false;
  }

  function emitCallout() {
    if (guideLayout && focusedPart && unitPivot && camera && getPartAnchor(focusedPart)) {
      unitPivot.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      anchorWorld.copy(anchorLocal).applyMatrix4(unitPivot.matrixWorld);
      anchorNdc.copy(anchorWorld).project(camera);
      anchorNormWorld.copy(anchorNormLocal).transformDirection(unitPivot.matrixWorld);
      const facing = anchorNormWorld.dot(anchorViewDir.copy(camera.position).sub(anchorWorld).normalize());
      const settling = Math.abs(targetRotY - rotY) > 0.25 || Math.abs(targetRotX - rotX) > 0.20;
      lastCalloutVisible = true;
      callbacks.onCalloutUpdate?.({
        visible: true,
        part: focusedPart,
        ndcX: anchorNdc.x,
        ndcY: anchorNdc.y,
        facing,
        settling,
      });
    } else if (lastCalloutVisible) {
      lastCalloutVisible = false;
      callbacks.onCalloutUpdate?.({ visible: false });
    }
  }

  function syncGuideFraming(snap = false) {
    const baseCamZ = canvasW < 420 ? 10.6 : 9.6;
    if (guideLayout && camera) {
      const cardEl = document.getElementById("hw-guide-card");
      const cardRectW = cardEl && !cardEl.hidden ? cardEl.getBoundingClientRect().width : 0;
      const cardPx = cardRectW > 0 ? cardRectW : Math.min(268, Math.max(214, canvasW * 0.45));
      const freeLeftPx = Math.max(140, canvasW - cardPx - 14);
      const gCamZ = Math.min(14.8, Math.max(canvasW < 540 ? 11.4 : 11.0, 11.0 * (255 / Math.min(255, freeLeftPx))));
      const halfW = gCamZ * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
      const maxShift = Math.max(0, halfW - 1.46);
      const offsetFrac = Math.max(0, (canvasW - freeLeftPx) / Math.max(1, canvasW));
      targetCamZ = gCamZ;
      targetPosX = -Math.min(offsetFrac * halfW, maxShift);
    } else {
      targetCamZ = baseCamZ;
      targetPosX = 0;
    }
    if (snap) {
      posX = targetPosX;
      camZ = targetCamZ;
      if (camera) camera.position.z = camZ;
      if (unitPivot) unitPivot.position.x = posX;
      if (shadowPlane) shadowPlane.position.x = posX + 0.04;
    }
  }

  function requestRender() {
    if (!ready || rafId) return;
    lastTime = performance.now();
    rafId = window.requestAnimationFrame(tick);
  }

  function tick(now) {
    rafId = 0;
    if (!ready || !renderer || !scene || !camera) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    const desiredX = targetRotX + (dragging ? 0 : parallaxX);
    const desiredY = targetRotY + (dragging ? 0 : parallaxY);
    const smooth = prefersReduced() ? 1 : 1 - Math.exp(-11 * dt);

    rotX += (desiredX - rotX) * smooth;
    rotY += (desiredY - rotY) * smooth;
    posX += (targetPosX - posX) * smooth;
    posY += (targetPosY - posY) * smooth;
    camZ += (targetCamZ - camZ) * smooth;
    if (unitPivot) {
      unitPivot.rotation.set(rotX, rotY, 0);
      unitPivot.position.set(posX, posY, 0);
    }
    camera.position.z = camZ;
    if (shadowPlane) {
      shadowPlane.position.x = posX + 0.04;
      if (shadowPlane.material) {
        shadowPlane.material.opacity = 0.78 * Math.max(0.25, 1 - Math.abs(posY) * 0.65);
      }
    }

    let stillMoving =
      Math.abs(desiredX - rotX) > 0.0005 ||
      Math.abs(desiredY - rotY) > 0.0005 ||
      Math.abs(targetPosX - posX) > 0.0005 ||
      Math.abs(targetPosY - posY) > 0.0005 ||
      Math.abs(targetCamZ - camZ) > 0.0005;

    for (const key of ["prev", "next"]) {
      const node = btnNodes[key];
      if (!node) continue;
      if (node.pressVal > 0.001) {
        node.pressVal = Math.max(0, node.pressVal - dt * 4.2);
        const offset = Math.sin(Math.min(1, node.pressVal) * Math.PI) * 0.022;
        node.group.position.z = node.baseZ + offset;
        stillMoving = true;
      } else {
        node.pressVal = 0;
        node.group.position.z = node.baseZ;
      }
    }

    if (antennaPulse > 0.001) {
      antennaPulse = Math.max(0, antennaPulse - dt * 1.15);
      const p = 1 - antennaPulse;
      const waveScale = 0.65 + p * 1.05;
      const waveAlpha = Math.sin(p * Math.PI) * 0.78;
      if (goldSolidMat) {
        goldSolidMat.emissive.setHex(0xff4d00);
        goldSolidMat.emissiveIntensity = Math.sin(p * Math.PI) * 0.75;
      }
      if (rfStatusLedMat) {
        rfStatusLedMat.color.setHex(0xff5a1f);
        rfStatusLedMat.emissive.setHex(0xff4d00);
        rfStatusLedMat.emissiveIntensity = Math.sin(p * Math.PI) * 1.4;
      }
      for (const ring of [rfWaveFront, rfWaveBack]) {
        if (!ring) continue;
        ring.visible = waveAlpha > 0.02;
        ring.scale.set(waveScale, waveScale, 1);
        ring.material.opacity = waveAlpha;
      }
      stillMoving = true;
    } else {
      if (goldSolidMat && goldSolidMat.emissiveIntensity > 0) goldSolidMat.emissiveIntensity = 0;
      if (rfStatusLedMat && rfStatusLedMat.emissiveIntensity > 0) {
        rfStatusLedMat.color.setHex(0x3b3d42);
        rfStatusLedMat.emissive.setHex(0x000000);
        rfStatusLedMat.emissiveIntensity = 0;
      }
      if (rfWaveFront) rfWaveFront.visible = false;
      if (rfWaveBack) rfWaveBack.visible = false;
    }

    renderer.render(scene, camera);
    emitCallout();
    if (stillMoving || dragging) rafId = window.requestAnimationFrame(tick);
  }

  function buildHardwareScene() {
    scene = new THREE.Scene();

    camera = new THREE.PerspectiveCamera(30, 1, 1.0, 35);
    camera.position.set(0, 0.04, 9.6);

    envRT = buildStudioEnvironment(renderer);
    scene.environment = envRT.texture;

    const hemi = new THREE.HemisphereLight(0xfffdf8, 0xd8d4ca, 0.90);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.50);
    keyLight.position.set(-3.2, 4.8, 5.4);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 1.12);
    rimLight.position.set(4.5, 2.5, -4.8);
    scene.add(rimLight);

    const backFillLight = new THREE.DirectionalLight(0xfffaf2, 1.0);
    backFillLight.position.set(-3.0, -1.8, -5.2);
    scene.add(backFillLight);

    shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 3.0),
      new THREE.MeshBasicMaterial({
        map: makeContactShadowTexture(),
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );
    shadowPlane.position.set(0.04, -2.26, -0.20);
    shadowPlane.rotation.x = -Math.PI / 2 + 0.10;
    scene.add(shadowPlane);

    unitPivot = new THREE.Group();
    scene.add(unitPivot);

    // 1. Chunky Matte Charcoal Anodized Mid-Frame (2.52 x 4.14 x 0.80, R=0.62)
    const innerW = UNIT_W - CHASSIS_BEVEL_S * 2; // 2.43 = PCB_W
    const innerH = UNIT_H - CHASSIS_BEVEL_S * 2; // 4.05 = PCB_H
    const innerR = UNIT_R - CHASSIS_BEVEL_S; // 0.575 ~= PCB_R
    const chassisGeo = new THREE.ExtrudeGeometry(makeRoundedRectShape(innerW, innerH, innerR), {
      depth: SHELL_DEPTH - CHASSIS_BEVEL_T * 2, // 0.68 -> exact total 0.80 with bevels
      bevelEnabled: true,
      bevelThickness: CHASSIS_BEVEL_T,
      bevelSize: CHASSIS_BEVEL_S,
      bevelSegments: 6,
      curveSegments: 26,
    });
    chassisGeo.center();
    const charcoalMat = new THREE.MeshStandardMaterial({
      color: 0x1b1d22,
      roughness: 0.56,
      metalness: 0.16,
      envMapIntensity: 1.18,
    });
    unitPivot.add(new THREE.Mesh(chassisGeo, charcoalMat));

    // Subtle dark bezel rim framing the front PCB & acrylic cover
    const frontRimShape = makeRoundedRectShape(PCB_W + 0.03, PCB_H + 0.03, PCB_R + 0.008);
    const frontRimHole = makeRoundedRectShape(PCB_W - 0.04, PCB_H - 0.04, PCB_R - 0.02);
    frontRimShape.holes.push(new THREE.Path(frontRimHole.getPoints(40)));
    const frontRimGeo = new THREE.ExtrudeGeometry(frontRimShape, {
      depth: 0.068,
      bevelEnabled: false,
      curveSegments: 24,
    });
    const frontRimMesh = new THREE.Mesh(frontRimGeo, charcoalMat);
    frontRimMesh.position.z = FRONT_Z;
    unitPivot.add(frontRimMesh);

    goldSolidMat = new THREE.MeshStandardMaterial({
      color: 0xeec148,
      metalness: 0.93,
      roughness: 0.20,
      emissive: 0x000000,
      emissiveIntensity: 0,
      envMapIntensity: 1.55,
    });
    const silverMat = new THREE.MeshStandardMaterial({
      color: 0xd4d2ca,
      metalness: 0.94,
      roughness: 0.19,
      envMapIntensity: 1.5,
    });

    // 2. Front Face (+Z): Paired PBR ENIG Black-and-Gold PCB + Ultra/Lite Component Layers
    const pcbGeo = makeNormalizedRoundedPlaneGeometry(PCB_W, PCB_H, PCB_R);
    textureCache.front.ultra = buildFrontPcbTextures("ultra");
    frontPcbMat = new THREE.MeshStandardMaterial({
      map: textureCache.front.ultra.map,
      metalnessMap: textureCache.front.ultra.metalnessMap,
      roughnessMap: textureCache.front.ultra.roughnessMap,
      metalness: 1.0,
      roughness: 1.0,
      envMapIntensity: 1.42,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const frontPcbMesh = new THREE.Mesh(pcbGeo, frontPcbMat);
    frontPcbMesh.position.z = FRONT_Z;
    unitPivot.add(frontPcbMesh);

    ultraOnlyGroup = new THREE.Group();
    liteOnlyGroup = new THREE.Group();
    liteOnlyGroup.visible = false;
    unitPivot.add(ultraOnlyGroup);
    unitPivot.add(liteOnlyGroup);

    const qfnMat = new THREE.MeshStandardMaterial({
      map: makeChipTopTexture("nRF52840", "QIAA"),
      roughness: 0.38,
      metalness: 0.14,
      envMapIntensity: 1.05,
    });
    const afeMat = new THREE.MeshStandardMaterial({
      map: makeChipTopTexture("Ci522", "AFE"),
      roughness: 0.40,
      metalness: 0.14,
    });
    const tinyIcMat = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.44, metalness: 0.14 });
    const solderFilletMat = new THREE.MeshStandardMaterial({ color: 0xd9d7cf, roughness: 0.22, metalness: 0.92 });

    // Main 45-deg nRF52840 Diamond IC (0, +0.28) — common to Ultra & Lite
    const mainIcGroup = new THREE.Group();
    mainIcGroup.position.set(0, 0.28, FRONT_Z);
    mainIcGroup.rotation.z = Math.PI / 4;
    const mainFillet = new THREE.Mesh(new THREE.BoxGeometry(0.73, 0.73, 0.010), solderFilletMat);
    mainFillet.position.z = 0.005;
    mainIcGroup.add(mainFillet);
    const mainIc = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.68, 0.036), qfnMat);
    mainIc.position.z = 0.028;
    mainIcGroup.add(mainIc);
    unitPivot.add(mainIcGroup);

    // X1 32 MHz Silver Quartz Crystal (left of main diamond) — common
    const x1Crystal = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.145, 0.036), silverMat);
    x1Crystal.position.set(-0.36, -0.20, FRONT_Z + 0.018);
    x1Crystal.rotation.z = -Math.PI / 4;
    unitPivot.add(x1Crystal);

    // X2 32.768 kHz micro crystal (upper-right of nRF52840) — common
    const x2Crystal = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, 0.028), silverMat);
    x2Crystal.position.set(0.42, 0.58, FRONT_Z + 0.014);
    x2Crystal.rotation.z = Math.PI / 4;
    unitPivot.add(x2Crystal);

    // Ultra-Only: Secondary 45-deg Ci522 Reader AFE IC (0, -0.56)
    const subIcGroup = new THREE.Group();
    subIcGroup.position.set(0, -0.56, FRONT_Z);
    subIcGroup.rotation.z = Math.PI / 4;
    const subFillet = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.39, 0.008), solderFilletMat);
    subFillet.position.z = 0.004;
    subIcGroup.add(subFillet);
    const subIc = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 0.028), afeMat);
    subIc.position.z = 0.022;
    subIcGroup.add(subIc);
    ultraOnlyGroup.add(subIcGroup);

    // Ultra-Only: X3 27.12 MHz Quartz Crystal (right of Ci522)
    const x3Crystal = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.145, 0.036), silverMat);
    x3Crystal.position.set(0.36, -0.20, FRONT_Z + 0.018);
    x3Crystal.rotation.z = Math.PI / 4;
    ultraOnlyGroup.add(x3Crystal);

    // Ultra-Only: Flanking small square QFN ICs (RS2257XC6 & GS358-FR)
    for (const sx of [-0.60, 0.60]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.21, 0.032), tinyIcMat);
      m.position.set(sx, -0.52, FRONT_Z + 0.016);
      ultraOnlyGroup.add(m);
    }

    // Helper for authentic 2-terminal SMD parts (ceramic body + bright metallic solder end caps)
    const smdTanMat = new THREE.MeshStandardMaterial({ color: 0xb68b58, roughness: 0.44, metalness: 0.10 });
    const smdDarkMat = new THREE.MeshStandardMaterial({ color: 0x1d1f23, roughness: 0.48, metalness: 0.14 });
    const redBodyMat = new THREE.MeshStandardMaterial({ color: 0xca3128, roughness: 0.34, metalness: 0.12 });
    const whiteEndMat = new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.26, metalness: 0.40 });

    const addSmdPart = (parent, x, y, len, wid, h, rot, bodyMat) => {
      const grp = new THREE.Group();
      grp.position.set(x, y, FRONT_Z + h / 2);
      grp.rotation.z = rot;
      grp.add(new THREE.Mesh(new THREE.BoxGeometry(len * 0.64, wid, h), bodyMat));
      for (const ex of [-1, 1]) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(len * 0.19, wid * 1.03, h * 0.98), silverMat);
        cap.position.x = ex * len * 0.425;
        grp.add(cap);
      }
      parent.add(grp);
    };

    // Ultra-Only: Iconic Lower-Left Red-Core SMD Inductor (L2 10 uH at -0.78, -1.08)
    const redGrp = new THREE.Group();
    redGrp.position.set(-0.78, -1.08, FRONT_Z + 0.025);
    redGrp.add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.17, 0.050), redBodyMat));
    for (const ey of [-0.11, 0.11]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.062, 0.048), whiteEndMat);
      cap.position.y = ey;
      redGrp.add(cap);
    }
    ultraOnlyGroup.add(redGrp);

    // Top CHG header SMD parts flanking top corners — common
    for (const sx of [-1, 1]) {
      addSmdPart(unitPivot, sx * 0.34, SCREW_Y + 0.04, 0.12, 0.055, 0.032, Math.PI / 2, smdDarkMat);
      addSmdPart(unitPivot, sx * 0.44, SCREW_Y - 0.24, 0.12, 0.055, 0.032, Math.PI / 2, smdTanMat);
    }
    addSmdPart(unitPivot, 0, SCREW_Y - 0.04, 0.10, 0.05, 0.026, 0, smdTanMat);

    // 45-deg Diagonal SMD halo tucked cleanly between nRF52840 pads and gold triangle hypotenuses
    for (const [hx, hy, rot, mat] of [
      [-0.60, 0.45, Math.PI / 4, smdTanMat],
      [-0.50, 0.55, Math.PI / 4, smdTanMat],
      [-0.60, 0.08, -Math.PI / 4, smdDarkMat],
      [-0.50, -0.02, -Math.PI / 4, smdDarkMat],
      [0.56, 0.49, -Math.PI / 4, smdTanMat],
      [0.64, 0.41, -Math.PI / 4, smdTanMat],
      [0.50, -0.02, Math.PI / 4, smdDarkMat],
      [0.60, 0.08, Math.PI / 4, smdDarkMat],
    ]) {
      addSmdPart(unitPivot, hx, hy, 0.09, 0.045, 0.026, rot, mat);
    }

    // Lower SMD dense capacitor / matching bank (Ultra) vs minimal NFC matching (Lite)
    for (let i = -4; i <= 4; i++) {
      addSmdPart(ultraOnlyGroup, i * 0.135, -0.96, 0.085, 0.045, 0.026, 0, i % 2 === 0 ? smdTanMat : smdDarkMat);
      addSmdPart(ultraOnlyGroup, i * 0.135, -1.16, 0.085, 0.045, 0.026, Math.PI / 2, i % 3 === 0 ? smdDarkMat : smdTanMat);
    }
    for (let i = -2; i <= 2; i++) {
      addSmdPart(liteOnlyGroup, i * 0.16, -1.08, 0.085, 0.045, 0.026, 0, i % 2 === 0 ? smdTanMat : smdDarkMat);
    }

    // Ultra-Only: 4 Machined-Gold Corner Standoff Inserts on Front PCB (J1-J4)
    const goldMountGeo = new THREE.CylinderGeometry(0.155, 0.155, 0.014, 24);
    goldMountGeo.rotateX(Math.PI / 2);
    const boreMat = new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.72 });
    const boreGeo = new THREE.CylinderGeometry(0.072, 0.072, 0.004, 18);
    boreGeo.rotateX(Math.PI / 2);
    for (const sx of [-SCREW_X, SCREW_X]) {
      for (const sy of [-SCREW_Y, SCREW_Y]) {
        const ring = new THREE.Mesh(goldMountGeo, goldSolidMat);
        ring.position.set(sx, sy, FRONT_Z + 0.007);
        ultraOnlyGroup.add(ring);

        const bore = new THREE.Mesh(boreGeo, boreMat);
        bore.position.set(sx, sy, FRONT_Z + 0.0145);
        ultraOnlyGroup.add(bore);
      }
    }

    // 8 Interactive 3D SMD RGB LEDs above "1 2 3 4 5 6 7 8"
    // Optical calibration: recessed dark bezel + crisp beveled lens + compact ~0.23 bloom sprite
    // so active LED #3 shines jewel-like and NEVER washes out LEDs #2 and #4.
    const smdBaseGeo = new THREE.BoxGeometry(0.106, 0.070, 0.014);
    const smdBaseMat = new THREE.MeshStandardMaterial({ color: 0xcecbc3, roughness: 0.36, metalness: 0.10 });
    const bezelCupGeo = new THREE.BoxGeometry(0.088, 0.056, 0.006);
    const bezelCupMat = new THREE.MeshStandardMaterial({ color: 0x1e2026, roughness: 0.65, metalness: 0.08 });
    const lensGeo = new THREE.SphereGeometry(0.028, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
    lensGeo.rotateX(Math.PI / 2);
    const haloGeo = new THREE.RingGeometry(0.066, 0.084, 28);
    const hitSphereGeo = new THREE.SphereGeometry(0.115, 12, 10);
    const hitInvMat = new THREE.MeshBasicMaterial({ visible: false });

    for (let i = 0; i < 8; i++) {
      const lx = LED_X0 + i * LED_DX;
      const lz = FRONT_Z + 0.020;

      const base = new THREE.Mesh(smdBaseGeo, smdBaseMat);
      base.position.set(lx, LED_Y, FRONT_Z + 0.007);
      unitPivot.add(base);

      const cup = new THREE.Mesh(bezelCupGeo, bezelCupMat);
      cup.position.set(lx, LED_Y, FRONT_Z + 0.017);
      unitPivot.add(cup);

      const lensMat = new THREE.MeshStandardMaterial({
        color: 0x262930,
        roughness: 0.14,
        metalness: 0.06,
        emissive: 0x000000,
        emissiveIntensity: 0,
      });
      const lens = new THREE.Mesh(lensGeo, lensMat);
      lens.position.set(lx, LED_Y, lz);
      unitPivot.add(lens);

      const haloMat = new THREE.MeshBasicMaterial({
        color: 0xff4d00,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
      });
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.position.set(lx, LED_Y, FRONT_Z + 0.021);
      unitPivot.add(halo);

      const hitMesh = new THREE.Mesh(hitSphereGeo, hitInvMat);
      hitMesh.position.set(lx, LED_Y, FRONT_Z + 0.075);
      hitMesh.userData = { hitType: "slot", slot: i };
      unitPivot.add(hitMesh);
      interactiveMeshes.push(hitMesh);

      ledNodes.push({ hitMesh, lensMat, haloMat, idx: i, x: lx, y: LED_Y, z: lz });
    }

    // Top CHG Status Micro-LED (LED10) & Bottom RF Status Micro-LED (LED9)
    usbcLedMat = new THREE.MeshStandardMaterial({
      color: 0x3b3d42,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.24,
    });
    const chgLed = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.055, 0.026), usbcLedMat);
    chgLed.position.set(0, SCREW_Y + 0.02, FRONT_Z + 0.013);
    unitPivot.add(chgLed);

    rfStatusLedMat = new THREE.MeshStandardMaterial({
      color: 0x3b3d42,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.24,
    });
    const rfLed = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.060, 0.028), rfStatusLedMat);
    rfLed.position.set(0, -1.62, FRONT_Z + 0.014);
    unitPivot.add(rfLed);

    // Tight, non-bleeding local illumination for active SMD LED
    activeLedLight = new THREE.PointLight(0xffffff, 0, 0.52, 2.0);
    activeLedLight.position.set(LED_X0, LED_Y, FRONT_Z + 0.09);
    unitPivot.add(activeLedLight);

    activeGlowSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: makeGlowSpriteTexture(),
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    activeGlowSprite.scale.set(0.23, 0.23, 1);
    activeGlowSprite.position.set(LED_X0, LED_Y, FRONT_Z + 0.048);
    unitPivot.add(activeGlowSprite);

    // Curved / Domed Crystal-Clear Acrylic Front Cover + Crisp Rim Highlight
    const coverGeo = makeDomedRoundedCoverGeometry(
      PCB_W - 0.02,
      PCB_H - 0.02,
      PCB_R - 0.01,
      FRONT_Z + 0.068,
      0.042,
      10,
      72
    );
    const glassCover = new THREE.Mesh(
      coverGeo,
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.035,
        metalness: 0.0,
        ior: 1.49,
        reflectivity: 0.96,
        clearcoat: 1.0,
        clearcoatRoughness: 0.025,
        transparent: true,
        opacity: 0.13,
        depthWrite: false,
        envMapIntensity: 2.35,
      })
    );
    glassCover.renderOrder = 4;
    unitPivot.add(glassCover);

    // Crisp rim specular highlight along acrylic edge
    const coverRimGeo = makeRoundedOutlineGeometry(PCB_W - 0.02, PCB_H - 0.02, PCB_R - 0.01, 0.018);
    const coverRim = new THREE.Mesh(
      coverRimGeo,
      new THREE.MeshStandardMaterial({
        color: 0xe6ecf4,
        roughness: 0.10,
        metalness: 0.25,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        envMapIntensity: 2.2,
      })
    );
    coverRim.position.z = FRONT_Z + 0.070;
    coverRim.renderOrder = 5;
    unitPivot.add(coverRim);

    // 3. Back Face (-Z): Paired PBR Metallic Gold Chameleon Art + Hex Screws + Brass A/B Domes
    textureCache.back.ultra = buildBackPlateTextures("ultra");
    backPlateMat = new THREE.MeshStandardMaterial({
      map: textureCache.back.ultra.map,
      metalnessMap: textureCache.back.ultra.metalnessMap,
      roughnessMap: textureCache.back.ultra.roughnessMap,
      metalness: 1.0,
      roughness: 1.0,
      envMapIntensity: 1.5,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const backPlateMesh = new THREE.Mesh(pcbGeo, backPlateMat);
    backPlateMesh.rotation.y = Math.PI;
    backPlateMesh.position.z = BACK_Z;
    unitPivot.add(backPlateMesh);

    // 4 Machined Stainless Hex-Socket Screws on Back Corners
    const screwCapGeo = new THREE.CylinderGeometry(0.112, 0.112, 0.024, 24);
    screwCapGeo.rotateX(Math.PI / 2);
    const hexHoleGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.004, 6);
    hexHoleGeo.rotateX(Math.PI / 2);
    const hexMat = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.72 });

    for (const sx of [-SCREW_X, SCREW_X]) {
      for (const sy of [-SCREW_Y, SCREW_Y]) {
        const cap = new THREE.Mesh(screwCapGeo, silverMat);
        cap.position.set(sx, sy, BACK_Z - 0.012);
        unitPivot.add(cap);

        const hex = new THREE.Mesh(hexHoleGeo, hexMat);
        hex.position.set(sx, sy, BACK_Z - 0.025);
        unitPivot.add(hex);
      }
    }

    // 2 Interactive 3D Tactile Brass Dome Buttons (prev = Button A at +BTN_DOME_X, next = Button B at -BTN_DOME_X)
    const buildBackBrassButton = (key, bx) => {
      const grp = new THREE.Group();
      const baseZ = BACK_Z - 0.022;
      grp.position.set(bx, BTN_Y, baseZ);

      const cyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.106, 0.114, 0.040, 24).rotateX(Math.PI / 2),
        goldSolidMat
      );
      grp.add(cyl);

      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.102, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.45).rotateX(-Math.PI / 2),
        goldSolidMat
      );
      dome.scale.z = 0.55;
      dome.position.z = -0.014;
      grp.add(dome);

      const hit = new THREE.Mesh(new THREE.SphereGeometry(0.20, 12, 10), hitInvMat);
      hit.position.z = -0.04;
      hit.userData = { hitType: "btn", id: key };
      grp.add(hit);
      interactiveMeshes.push(hit);

      unitPivot.add(grp);
      btnNodes[key] = { group: grp, baseZ, pressVal: 0 };
    };

    buildBackBrassButton("prev", BTN_DOME_X);
    buildBackBrassButton("next", -BTN_DOME_X);

    // 4. Recessed Bottom-Edge USB-C Port (stainless capsule bezel + inner tongue + pins) & Dual Lanyard Holes
    const usbcGroup = new THREE.Group();
    usbcGroup.position.set(0, -UNIT_H / 2, 0);

    // Dark recessed cavity inside USB-C port (layered cleanly outside -UNIT_H/2 chassis face)
    const usbcCav = new THREE.Mesh(
      new THREE.ShapeGeometry(makeRoundedRectShape(0.67, 0.185, 0.09), 18).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: 0x060709,
        roughness: 0.92,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    usbcCav.position.y = -0.003;
    usbcGroup.add(usbcCav);

    // Internal USB-C contact tongue + gold contact pins
    const tongue = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.006, 0.040),
      new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.55 })
    );
    tongue.position.y = -0.007;
    usbcGroup.add(tongue);
    for (let i = -3; i <= 3; i++) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.007, 0.046), goldSolidMat);
      pin.position.set(i * 0.062, -0.0075, 0);
      usbcGroup.add(pin);
    }

    // Capsule-shaped stainless outer shield lip framing the recessed cavity
    const usbcRimShape = makeRoundedRectShape(0.76, 0.27, 0.13);
    const usbcRimHole = makeRoundedRectShape(0.66, 0.18, 0.088);
    usbcRimShape.holes.push(new THREE.Path(usbcRimHole.getPoints(32)));
    const usbcRimGeo = new THREE.ExtrudeGeometry(usbcRimShape, {
      depth: 0.012,
      bevelEnabled: false,
      curveSegments: 18,
    });
    usbcRimGeo.rotateX(Math.PI / 2);
    const usbcRim = new THREE.Mesh(usbcRimGeo, silverMat);
    usbcRim.position.y = -0.003;
    usbcGroup.add(usbcRim);

    // Dual recessed lanyard cord holes flanking the USB-C port on flat bottom edge (|x| <= 0.64)
    const lanyardHoleMat = new THREE.MeshStandardMaterial({ color: 0x060709, roughness: 0.94 });
    const lanyardCollarMat = new THREE.MeshStandardMaterial({ color: 0x2b2e35, roughness: 0.50, metalness: 0.22 });
    for (const lx of [-0.52, 0.52]) {
      const collar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.003, 0.12), lanyardCollarMat);
      collar.position.set(lx, -0.004, 0);
      usbcGroup.add(collar);

      const hole = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.003, 0.08), lanyardHoleMat);
      hole.position.set(lx, -0.007, 0);
      usbcGroup.add(hole);
    }
    unitPivot.add(usbcGroup);

    // 5. RF Pulse Rings for Antenna Detection
    const makeWaveRing = (zPos, flipY) => {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.62, 0.70, 48),
        new THREE.MeshBasicMaterial({
          color: 0xff4d00,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      m.position.set(0, 0, zPos);
      if (flipY) m.rotation.y = Math.PI;
      m.visible = false;
      unitPivot.add(m);
      return m;
    };
    rfWaveFront = makeWaveRing(FRONT_Z + 0.08, false);
    rfWaveBack = makeWaveRing(BACK_Z - 0.08, true);

    // 6. Guide-mode interactive hit targets for RF coil & USB-C port
    const rfHit = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.56, 0.12), hitInvMat);
    rfHit.position.set(0, -1.52, FRONT_Z + 0.04);
    rfHit.userData = { hitType: "part", part: "rf" };
    unitPivot.add(rfHit);
    interactiveMeshes.push(rfHit);

    const usbcHit = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.22, 0.38), hitInvMat);
    usbcHit.position.set(0, -UNIT_H / 2 - 0.04, 0);
    usbcHit.userData = { hitType: "part", part: "usbc" };
    unitPivot.add(usbcHit);
    interactiveMeshes.push(usbcHit);

    unitPivot.rotation.set(rotX, rotY, 0);
  }

  function resizeCanvas() {
    if (!ready || !containerEl || !renderer || !camera) return;
    const rect = containerEl.getBoundingClientRect();
    const w = Math.max(120, Math.round(rect.width));
    const h = Math.max(120, Math.round(rect.height));
    canvasW = w;
    canvasH = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    syncGuideFraming(!guideLayout && Math.abs(posX) < 0.01 && Math.abs(camZ - targetCamZ) < 0.05);
    requestRender();
  }

  function hitTest(clientX, clientY) {
    if (!renderer || !camera || !interactiveMeshes.length) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(interactiveMeshes, false);
    const hit = hits.find((h) => guideLayout || h.object.userData?.hitType !== "part");
    return hit ? hit.object.userData : null;
  }

  function bindPointerEvents(canvas) {
    const tipEl = () => document.getElementById("hw-3d-tip");
    const updateTip = (hit) => {
      const el = tipEl();
      if (!el) return;
      if (!hit) {
        el.hidden = true;
        el.textContent = "";
        return;
      }
      const text = callbacks.getTip ? callbacks.getTip(hit) : "";
      if (text) {
        el.textContent = text;
        el.hidden = false;
      } else {
        el.hidden = true;
      }
    };

    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      pointerDown = true;
      dragging = false;
      dragDistance = 0;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture?.(e.pointerId);
    });

    canvas.addEventListener("pointermove", (e) => {
      const rect = canvas.getBoundingClientRect();
      if (pointerDown) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        dragDistance += Math.hypot(dx, dy);
        lastX = e.clientX;
        lastY = e.clientY;
        if (dragDistance >= 5) {
          dragging = true;
          containerEl?.classList.add("is-dragging");
          targetRotY += dx * 0.0105;
          targetRotX = Math.max(-1.25, Math.min(1.25, targetRotX + dy * 0.0095));
          isBack = Math.cos(targetRotY) < 0;
          notifyPose();
          updateTip(null);
          requestRender();
        }
        return;
      }

      if (!prefersReduced() && rect.width && rect.height) {
        const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
        parallaxY = nx * 0.07;
        parallaxX = ny * 0.05;
        requestRender();
      }

      const hit = hitTest(e.clientX, e.clientY);
      const changed = JSON.stringify(hit) !== JSON.stringify(hoveredHit);
      hoveredHit = hit;
      canvas.style.cursor = hit ? "pointer" : "grab";
      if (changed) updateTip(hit);
    });

    const endPointer = (e) => {
      if (!pointerDown) return;
      const wasClick = !dragging && dragDistance < 5;
      pointerDown = false;
      dragging = false;
      containerEl?.classList.remove("is-dragging");
      canvas.releasePointerCapture?.(e.pointerId);

      if (wasClick) {
        const hit = hitTest(e.clientX, e.clientY);
        if (hit?.hitType === "slot") {
          callbacks.onSelectSlot?.(hit.slot);
        } else if (hit?.hitType === "btn") {
          pulseButton(hit.id);
          if (hit.id === "prev") callbacks.onPrev?.();
          else if (hit.id === "next") callbacks.onNext?.();
        } else if (hit?.hitType === "part") {
          callbacks.onInspectPart?.(hit.part);
        }
      }
      requestRender();
    };

    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);

    canvas.addEventListener("pointerleave", () => {
      parallaxX = 0;
      parallaxY = 0;
      hoveredHit = null;
      canvas.style.cursor = "grab";
      updateTip(null);
      requestRender();
    });

    canvas.addEventListener("dblclick", () => {
      resetView();
    });
  }

  function mount(el, cbs = {}) {
    callbacks = cbs || {};
    if (mounted) return ready;
    mounted = true;
    containerEl = el;

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.24;
    } catch (_) {
      ready = false;
      return false;
    }

    containerEl.innerHTML = "";
    containerEl.classList.add("is-3d");
    renderer.domElement.setAttribute("aria-label", callbacks.ariaLabel || "Chameleon Ultra 3D Hardware");
    containerEl.appendChild(renderer.domElement);

    buildHardwareScene();
    bindPointerEvents(renderer.domElement);

    ready = true;
    resizeCanvas();

    let resizeRaf = 0;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
        resizeRaf = window.requestAnimationFrame(() => {
          resizeRaf = 0;
          resizeCanvas();
        });
      });
      resizeObserver.observe(containerEl);
    } else {
      window.addEventListener("resize", resizeCanvas);
    }

    notifyPose();
    return true;
  }

  function updateState({ slots = [], activeSlot = 0, selectedSlot = 0, connected = false, variant } = {}) {
    currentSlots = slots;
    currentActive = activeSlot;
    currentSelected = selectedSlot;
    currentConnected = Boolean(connected);
    if (variant === "lite" || variant === "ultra") {
      currentVariant = variant;
    }
    if (!ready) return;

    applyVariant(getEffectiveVariant());

    if (usbcLedMat) {
      if (currentConnected) {
        usbcLedMat.color.setHex(0x22c55e);
        usbcLedMat.emissive.setHex(0x22c55e);
        usbcLedMat.emissiveIntensity = 1.35;
      } else {
        usbcLedMat.color.setHex(0x3b3d42);
        usbcLedMat.emissive.setHex(0x000000);
        usbcLedMat.emissiveIntensity = 0;
      }
    }

    let activeNode = null;
    let activeHex = SLOT_COLORS.empty;
    let activeIsEmpty = true;

    for (let i = 0; i < ledNodes.length; i++) {
      const node = ledNodes[i];
      const slot = currentSlots[i];
      const filled = isSlotFilled(slot);
      const isAct = i === currentActive;
      const isSel = i === currentSelected;
      const hex = getSlotLedColor(slot);

      if (isAct) {
        activeNode = node;
        activeHex = hex;
        activeIsEmpty = !filled;
        node.lensMat.color.setHex(hex);
        node.lensMat.emissive.setHex(hex);
        node.lensMat.emissiveIntensity = filled ? 1.45 : 1.15;
      } else if (filled) {
        node.lensMat.color.setHex(0x4b4f58);
        node.lensMat.emissive.setHex(hex);
        node.lensMat.emissiveIntensity = 0.11;
      } else {
        node.lensMat.color.setHex(0x24272e);
        node.lensMat.emissive.setHex(0x000000);
        node.lensMat.emissiveIntensity = 0;
      }

      node.haloMat.opacity = isSel && !isAct ? 0.88 : 0;
    }

    if (activeNode && activeLedLight && activeGlowSprite) {
      activeLedLight.color.setHex(activeHex);
      activeLedLight.intensity = activeIsEmpty ? 0.28 : 0.40;
      activeLedLight.position.set(activeNode.x, activeNode.y, activeNode.z + 0.085);
      activeGlowSprite.material.color.setHex(activeHex);
      activeGlowSprite.material.opacity = activeIsEmpty ? 0.42 : 0.54;
      activeGlowSprite.position.set(activeNode.x, activeNode.y, activeNode.z + 0.044);
    }

    requestRender();
  }

  function setVariantPreview(variant) {
    if (variant === "lite" || variant === "ultra") {
      previewVariant = variant;
    } else {
      previewVariant = null;
    }
    if (!ready) return;
    applyVariant(getEffectiveVariant());
    requestRender();
  }

  function setGuideLayout(open) {
    guideLayout = Boolean(open);
    if (!ready) return;
    syncGuideFraming(false);
    requestRender();
  }

  function focusPart(part) {
    const valid = part === "led" || part === "btnA" || part === "btnB" || part === "rf" || part === "usbc";
    if (!valid) {
      focusedPart = null;
      targetPosY = 0;
      notifyPose();
      requestRender();
      return;
    }

    focusedPart = part;
    if (part === "led") {
      isBack = false;
      targetRotX = 0.20;
      targetRotY = closestTargetAngle(targetRotY, 0.14);
      targetPosY = 0;
    } else if (part === "btnA") {
      isBack = true;
      targetRotX = 0.06;
      targetRotY = closestTargetAngle(targetRotY, Math.PI - 0.14);
      targetPosY = 0;
    } else if (part === "btnB") {
      isBack = true;
      targetRotX = 0.06;
      targetRotY = closestTargetAngle(targetRotY, Math.PI + 0.14);
      targetPosY = 0;
    } else if (part === "rf") {
      isBack = false;
      targetRotX = -0.22;
      targetRotY = closestTargetAngle(targetRotY, 0.16);
      targetPosY = 0.12;
      antennaPulse = Math.max(antennaPulse, 0.65);
    } else if (part === "usbc") {
      isBack = false;
      targetRotX = -0.92;
      targetRotY = closestTargetAngle(targetRotY, 0.16);
      targetPosY = 0.24;
    }

    notifyPose();
    requestRender();
  }

  function pulseButton(which) {
    const key =
      which === "prev" || which === "btnA" || which === "A" || which === "a"
        ? "prev"
        : which === "next" || which === "btnB" || which === "B" || which === "b"
          ? "next"
          : null;
    const node = key ? btnNodes[key] : null;
    if (!ready || !node) return;
    node.pressVal = 1.0;
    requestRender();
  }

  function flashAntenna() {
    if (!ready) return;
    antennaPulse = 1.0;
    requestRender();
  }

  function setBackView(back) {
    isBack = Boolean(back);
    targetRotX = isBack ? HERO_BACK_X : HERO_FRONT_X;
    targetRotY = closestTargetAngle(targetRotY, isBack ? HERO_BACK_Y : HERO_FRONT_Y);
    targetPosY = 0;
    notifyPose();
    requestRender();
  }

  function flip() {
    setBackView(!isBack);
  }

  function resetView() {
    setBackView(false);
  }

  window.ChameleonHW3D = {
    mount,
    isReady: () => ready,
    updateState,
    setVariantPreview,
    setGuideLayout,
    focusPart,
    pulseButton,
    flashAntenna,
    flip,
    setBackView,
    resetView,
    getDebugInfo: () => {
      const rect = renderer?.domElement?.getBoundingClientRect();
      return {
        ready,
        isBack,
        guideLayout,
        rotX: Number(rotX.toFixed(3)),
        rotY: Number(rotY.toFixed(3)),
        posX: Number(posX.toFixed(3)),
        posY: Number(posY.toFixed(3)),
        camZ: Number(camZ.toFixed(3)),
        width: rect ? Math.round(rect.width) : 0,
        height: rect ? Math.round(rect.height) : 0,
        variant: getEffectiveVariant(),
        previewVariant,
        focusedPart,
      };
    },
  };

  window.dispatchEvent(new CustomEvent("chameleon:hw3d-ready"));
}

initModule();
