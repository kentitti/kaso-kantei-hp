/*
 * 優月の家相鑑定 — 奥へ進む家
 *
 * 玄関の格子戸を開け、襖を一枚ずつ開けて奥の間へ進む。部屋は一直線に並び、
 * 襖の月は奥へ進むほど満ち、最後の間で満月の位置に方位盤が現れる。
 * 文字はすべて実DOM(ページ側)。ここでは家と光だけを描く。
 *
 * 位置 p は連続値で、整数が「その部屋に立っている」状態。p が k から k+1 へ進むあいだに
 * k 番目の戸が開き、カメラが敷居をまたぐ。
 */
import {
  ACESFilmicToneMapping, AdditiveBlending, BackSide, BoxGeometry, BufferAttribute,
  BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, FogExp2, Group,
  InstancedMesh, LatheGeometry, LinearSRGBColorSpace, MathUtils, Matrix4, Mesh,
  MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PerspectiveCamera,
  PlaneGeometry, PMREMGenerator, PointLight, Points, Quaternion, RepeatWrapping, Scene,
  ShaderMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from 'three';

const FONT = '"Shippori Mincho B1", "Shippori Mincho", "Hiragino Mincho ProN", "Yu Mincho", serif';
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

/* 家の寸法(メートル) */
const L = 5.0;        // 一部屋の奥行き
const W = 2.7;        // 部屋の幅(一間半)
const HGT = 2.4;      // 天井高
const DW = 1.72;      // 戸口の幅(襖二枚)
const DH = 1.82;      // 戸口の高さ
const EYE = 1.38;     // 目の高さ
const BACK = 1.15;    // 部屋に入って立つ位置(手前の敷居からの距離)
const SEC_PER_ROOM = 1.65;

const TIERS = {
  high: { dpr: 2, particles: 1500, art: 1024 },
  mid: { dpr: 1.5, particles: 900, art: 512 },
  low: { dpr: 1, particles: 450, art: 512 },
};

function detectTier() {
  const forced = new URLSearchParams(location.search).get('gl');   // 確認用: ?gl=high|mid|low
  if (TIERS[forced]) return forced;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const mem = navigator.deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;
  return (coarse || mem <= 4 || cores <= 4) ? 'mid' : 'high';
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeInOut = (t) => { t = clamp01(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const lerp = (a, b, t) => a + (b - a) * t;
const raw = (hex) => new Color().setHex(hex, LinearSRGBColorSpace);

/* 乱数(毎回同じ絵になるよう種を固定) */
function rng(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

function canvas2d(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

/* ───────── 絵柄(すべて手続きで描く。画像ファイルは使わない) ───────── */

// 畳一枚(0.9m × 1.8m)。い草の目と、臙脂がかった黒の縁
function drawTatami() {
  const [c, g] = canvas2d(256, 512);
  const r = rng(11);
  g.fillStyle = '#b3a06d';
  g.fillRect(0, 0, 256, 512);
  for (let x = 0; x < 256; x += 1) {
    const v = r();
    g.fillStyle = `rgba(${v > 0.5 ? '255,244,200' : '60,48,20'},${0.04 + r() * 0.09})`;
    g.fillRect(x, 0, 1, 512);
  }
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(70,56,24,${0.03 + r() * 0.05})`;
    g.fillRect(0, r() * 512, 256, 1 + r() * 2);
  }
  g.fillStyle = '#1c0a10';
  g.fillRect(0, 0, 9, 512);
  g.fillRect(247, 0, 9, 512);
  g.fillStyle = 'rgba(205,168,95,.35)';
  for (let y = 4; y < 512; y += 16) { g.fillRect(3, y, 3, 3); g.fillRect(250, y, 3, 3); }
  return c;
}

// 石畳(玄関先)
function drawStone() {
  const [c, g] = canvas2d(512, 512);
  const r = rng(5);
  g.fillStyle = '#15100f';
  g.fillRect(0, 0, 512, 512);
  const rows = [0, 118, 250, 372, 512];
  for (let j = 0; j < 4; j++) {
    let x = -r() * 80;
    while (x < 512) {
      const w = 90 + r() * 110;
      const t = 30 + r() * 18;
      g.fillStyle = `rgb(${t + 8},${t + 2},${t})`;
      g.fillRect(x + 3, rows[j] + 3, w - 6, rows[j + 1] - rows[j] - 6);
      x += w;
    }
  }
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(${r() > 0.5 ? '255,235,215' : '0,0,0'},${r() * 0.07})`;
    g.fillRect(r() * 512, r() * 512, 1 + r() * 2, 1 + r() * 2);
  }
  return c;
}

// 塗り壁のむら
function drawPlaster() {
  const [c, g] = canvas2d(256, 256);
  const r = rng(23);
  g.fillStyle = '#e9e2e0';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '40,10,16'},${r() * 0.1})`;
    g.fillRect(r() * 256, r() * 256, 1 + r() * 3, 1 + r() * 2);
  }
  return c;
}

function hanabishi(g, cx, cy, size, color) {
  const petal = new Path2D('M12 1.5c2.6 3.4 2.6 6.5 0 9.2-2.6-2.7-2.6-5.8 0-9.2z');
  g.save();
  g.translate(cx, cy);
  g.scale(size / 24, size / 24);
  g.fillStyle = color;
  for (let i = 0; i < 4; i++) {
    g.save();
    g.rotate(i * Math.PI / 2);
    g.translate(-12, -12);
    g.fill(petal);
    g.restore();
  }
  g.beginPath();
  g.arc(0, 0, 1.2, 0, TAU);
  g.fill();
  g.restore();
}

// 玄関の格子戸(二枚ぶん)。内の灯りで和紙が光る
function drawLattice(S) {
  const [c, g] = canvas2d(S, S);
  const grad = g.createRadialGradient(S * 0.5, S * 0.62, S * 0.05, S * 0.5, S * 0.6, S * 0.75);
  grad.addColorStop(0, '#ffe2a6');
  grad.addColorStop(0.5, '#e9b56c');
  grad.addColorStop(1, '#8a4a26');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  g.fillStyle = '#140b08';
  const bars = 22;
  for (let half = 0; half < 2; half++) {
    const x0 = half * S / 2;
    for (let i = 0; i <= bars / 2; i++) {
      const x = x0 + (i / (bars / 2)) * (S / 2);
      g.fillRect(x - S * 0.006, 0, S * 0.012, S);
    }
    g.fillRect(x0, 0, S * 0.03, S);
    g.fillRect(x0 + S / 2 - S * 0.03, 0, S * 0.03, S);
  }
  g.fillRect(0, 0, S, S * 0.035);
  g.fillRect(0, S * 0.3, S, S * 0.018);
  g.fillRect(0, S * 0.74, S, S * 0.018);
  g.fillRect(0, S * 0.8, S, S * 0.2);   // 腰板
  g.fillStyle = 'rgba(205,168,95,.16)';
  g.fillRect(0, S * 0.8, S, S * 0.006);
  return c;
}

// 暖簾(臙脂に金の花菱)
function drawNoren() {
  const [c, g] = canvas2d(1024, 256);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#5c1026');
  grad.addColorStop(1, '#7c1734');
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < 3; i++) hanabishi(g, 1024 * (i + 0.5) / 3, 138, 120, '#d9b56c');
  g.fillStyle = '#12070a';
  g.fillRect(0, 0, 1024, 14);
  return c;
}

// 金箔の襖(二枚ぶん)と月。phase は月の満ち具合(0=新月, 1=満月)
function drawFusuma(S, phase, seed) {
  const [c, g] = canvas2d(S, S);
  const [e, h] = canvas2d(S / 2, S / 2);      // 月だけが淡く光るための発光マップ
  const r = rng(seed);
  const n = 8;
  const q = S / n;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const t = r();
      g.fillStyle = `hsl(${40 + t * 5}, ${46 + t * 14}%, ${41 + t * 10}%)`;
      g.fillRect(i * q, j * q, q, q);
      g.fillStyle = `rgba(60,36,8,${0.1 + r() * 0.1})`;
      g.fillRect(i * q, j * q, q, 1.5);
      g.fillRect(i * q, j * q, 1.5, q);
    }
  }
  for (let i = 0; i < S * 5; i++) {
    g.fillStyle = `rgba(${r() > 0.5 ? '255,236,170' : '70,40,10'},${r() * 0.07})`;
    g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
  }
  // 裾の霞と青海波
  const mist = g.createLinearGradient(0, S * 0.62, 0, S);
  mist.addColorStop(0, 'rgba(71,11,29,0)');
  mist.addColorStop(0.55, 'rgba(71,11,29,.78)');
  mist.addColorStop(1, 'rgba(48,6,18,.96)');
  g.fillStyle = mist;
  g.fillRect(0, S * 0.62, S, S * 0.38);
  g.save();
  g.beginPath();
  g.rect(0, S * 0.8, S, S * 0.2);
  g.clip();
  g.strokeStyle = 'rgba(224,189,116,.5)';
  g.lineWidth = Math.max(1, S / 700);
  const wr = S / 14;
  for (let row = 0; row < 7; row++) {
    const y = S * 0.8 + row * wr * 0.5 + wr;
    for (let x = (row % 2 ? 0 : wr); x < S + wr; x += wr * 2) {
      for (let k = 1; k <= 3; k++) { g.beginPath(); g.arc(x, y, wr * k / 3, Math.PI, TAU); g.stroke(); }
    }
  }
  g.restore();
  // 月
  const cx = S * 0.5;
  const cy = S * 0.33;
  const R = S * 0.168;
  const moonPath = (ctx, k) => {
    const rx = R * k * Math.abs(Math.cos(Math.PI * phase));
    ctx.beginPath();
    ctx.arc(cx * k, cy * k, R * k, -Math.PI / 2, Math.PI / 2);
    ctx.ellipse(cx * k, cy * k, Math.max(0.01, rx), R * k, 0, Math.PI / 2, -Math.PI / 2, phase < 0.5);
    ctx.closePath();
  };
  g.fillStyle = 'rgba(52,26,10,.34)';
  g.beginPath();
  g.arc(cx, cy, R, 0, TAU);
  g.fill();
  const lit = g.createRadialGradient(cx + R * 0.25, cy - R * 0.2, R * 0.1, cx, cy, R * 1.05);
  lit.addColorStop(0, '#fffaf0');
  lit.addColorStop(1, '#e9dcc0');
  g.fillStyle = lit;
  moonPath(g, 1);
  g.fill();
  h.fillStyle = '#000';
  h.fillRect(0, 0, S / 2, S / 2);
  h.fillStyle = '#fff';
  moonPath(h, 0.5);
  h.fill();
  // 縁(黒漆)と引手
  g.strokeStyle = '#0e0707';
  g.lineWidth = S * 0.018;
  g.strokeRect(S * 0.009, S * 0.009, S * 0.482, S * 0.982);
  g.strokeRect(S * 0.509, S * 0.009, S * 0.482, S * 0.982);
  [0.455, 0.545].forEach((x) => {
    g.fillStyle = '#0e0707';
    g.beginPath();
    g.arc(S * x, S * 0.56, S * 0.016, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(224,189,116,.8)';
    g.lineWidth = S * 0.003;
    g.stroke();
  });
  return [c, e];
}

// 行灯
function drawAndon() {
  const [c, g] = canvas2d(128, 256);
  const grad = g.createRadialGradient(64, 150, 6, 64, 140, 150);
  grad.addColorStop(0, '#fff3cf');
  grad.addColorStop(0.45, '#f4c98a');
  grad.addColorStop(1, '#b06a34');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 256);
  g.fillStyle = '#120a08';
  g.fillRect(0, 0, 128, 10);
  g.fillRect(0, 246, 128, 10);
  g.fillRect(0, 0, 8, 256);
  g.fillRect(120, 0, 8, 256);
  g.fillRect(0, 84, 128, 4);
  g.fillRect(0, 168, 128, 4);
  return c;
}

/* 方位盤の象嵌(600単位の図面座標) */
function art(size) {
  const [c, g] = canvas2d(size, size);
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  g.scale(size / 600, size / 600);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  return [c, g];
}

function drawTicks(size) {
  const [c, g] = art(size);
  g.translate(300, 300);
  g.strokeStyle = '#fff';
  for (let i = 0; i < 72; i++) {
    const major = i % 3 === 0;
    g.save();
    g.rotate(i * 5 * DEG);
    g.globalAlpha = major ? 1 : 0.72;
    g.lineWidth = major ? 3 : 1.6;
    g.beginPath();
    g.moveTo(0, major ? -244.5 : -252.5);
    g.lineTo(0, -259.5);
    g.stroke();
    g.restore();
  }
  return c;
}

function drawGoldInlay(size) {
  const [c, g] = art(size);
  g.strokeStyle = '#fff';
  g.fillStyle = '#fff';
  g.lineWidth = 0.9;
  g.beginPath();
  g.arc(300, 300, 265.5, 0, TAU);
  g.stroke();
  g.font = `700 17px ${FONT}`;
  [['北東', 459, 141], ['南東', 459, 459], ['南西', 141, 459], ['北西', 141, 141]].forEach(([t, x, y]) => g.fillText(t, x, y));
  return c;
}

const PLAN_WALLS = 'M160 185H380V225H440V415H160Z';
const PLAN_INNER = 'M300 185V262M300 284V300M160 300H255M277 300H320M342 300H398M420 300H440M380 225V250M380 272V300M235 300V318M235 336V380M235 398V415M160 358H235';
const PLAN_DETAIL = 'M207 185V300M253 185V300M160 242H207M253 242H300M300 284H278A22 22 0 0 1 300 262M255 300V322A22 22 0 0 0 277 300M342 300V322A22 22 0 0 1 320 300M398 300V322A22 22 0 0 0 420 300M380 272H402A22 22 0 0 0 380 250M235 336H253A18 18 0 0 0 235 318M235 398H253A18 18 0 0 0 235 380M356 388H430V404H356Z';

function drawIvoryInlay(size) {
  const [c, g] = art(size);
  g.fillStyle = '#fff';
  g.font = `800 27px ${FONT}`;
  [['北', 300, 75], ['東', 525, 300], ['南', 300, 525], ['西', 75, 300]].forEach(([t, x, y]) => g.fillText(t, x, y));
  g.strokeStyle = '#fff';
  g.lineJoin = 'miter';
  g.lineWidth = 4.5;
  g.stroke(new Path2D(PLAN_WALLS));
  g.lineWidth = 2.4;
  g.stroke(new Path2D(PLAN_INNER));
  g.strokeStyle = 'rgba(255,255,255,.6)';
  g.lineWidth = 1;
  g.stroke(new Path2D(PLAN_DETAIL));
  return c;
}

function drawGlow(size) {
  const [c, g] = canvas2d(size, size);
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,.4)');
  grad.addColorStop(0.6, 'rgba(255,255,255,.08)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/* 環境光(金や漆に映り込む、暖色の面光源) */
function makeEnvironment(renderer) {
  const env = new Scene();
  const box = new BoxGeometry(1, 1, 1);
  const panel = (sx, sy, sz, x, y, z, r, g, b, side = DoubleSide) => {
    const m = new Mesh(box, new MeshBasicMaterial({ color: new Color().setRGB(r, g, b), side }));
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    env.add(m);
  };
  panel(44, 26, 44, 0, 6, 0, 0.035, 0.012, 0.016, BackSide);   // 暗い室内
  panel(14, 0.2, 7, 0, 12, 6, 3.0, 2.4, 1.7);                  // 背後上方の灯り
  panel(0.2, 6, 10, -18, 3, 2, 2.2, 1.5, 0.9);                 // 左の行灯の色
  panel(0.2, 6, 10, 18, 3, 2, 1.7, 0.7, 0.6);                  // 右の低い赤
  panel(10, 3, 0.2, 0, 2, 19, 2.4, 1.9, 1.3);                  // 手前(背中側)からの返し
  const pmrem = new PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.04).texture;
  pmrem.dispose();
  box.dispose();
  env.traverse((o) => { if (o.material) o.material.dispose(); });
  return tex;
}

function bandGeometry(rIn, rOut, h, bevel = 0.007, seg = 160) {
  return new LatheGeometry([
    new Vector2(rOut, 0), new Vector2(rOut, h - bevel), new Vector2(rOut - bevel, h),
    new Vector2(rIn + bevel, h), new Vector2(rIn, h - bevel), new Vector2(rIn, 0),
  ], seg);
}

const DUST_VERT = /* glsl */`
  uniform float uTime;
  uniform float uCamZ;
  uniform float uScale;
  attribute vec4 aSeed;
  varying float vAlpha;
  varying float vTone;
  void main() {
    float span = 14.0;
    // 気は奥へ流れる
    float z = uCamZ + 1.0 - mod(aSeed.z * span + uTime * (0.05 + aSeed.w * 0.13), span);
    vec3 p = vec3((aSeed.x - 0.5) * 2.5, 0.12 + aSeed.y * 2.1, z);
    p.x += sin(uTime * 0.31 + aSeed.w * 40.0) * 0.12;
    p.y += sin(uTime * 0.23 + aSeed.x * 30.0) * 0.1;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uScale * mix(0.5, 1.5, aSeed.w) / -mv.z;
    float d = -mv.z;
    float twinkle = 0.55 + 0.45 * sin(uTime * (0.6 + aSeed.x) + aSeed.y * 40.0);
    vAlpha = twinkle * smoothstep(0.35, 1.5, d) * smoothstep(13.0, 6.0, d);
    vTone = aSeed.y;
  }`;

const DUST_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uGold;
  uniform vec3 uIvory;
  varying float vAlpha;
  varying float vTone;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(mix(uGold, uIvory, vTone * vTone) * a * a * vAlpha * 0.8, 1.0);
  }`;

/* ═════════════════════════════════════════════════════════ */

export default async function init({ start = 0, count = 8, onLost = () => {} } = {}) {
  const root = document.documentElement;
  const N = count;
  const canvas = document.createElement('canvas');
  canvas.className = 'gl';
  canvas.setAttribute('aria-hidden', 'true');

  let tierName = detectTier();
  let tier = TIERS[tierName];
  const tierLocked = /[?&]gl=/.test(location.search);

  const attrs = { antialias: true, alpha: false, powerPreference: 'high-performance' };
  const context = canvas.getContext('webgl2', attrs);
  if (!context) return null;
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, context, ...attrs });
  } catch (e) {
    return null;
  }
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  await Promise.race([
    Promise.all([
      document.fonts.load(`800 32px ${FONT}`, '北東南西'),
      document.fonts.load(`700 32px ${FONT}`, '北東南西'),
    ]).catch(() => {}),
    new Promise((r) => setTimeout(r, 1500)),
  ]);

  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const tex = (cv, { color = false, repeat = null } = {}) => {
    const t = new CanvasTexture(cv);
    t.anisotropy = aniso;
    if (color) t.colorSpace = SRGBColorSpace;
    if (repeat) { t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
    return t;
  };

  /* ───────── シーン ───────── */
  const NIGHT = 0x14040a;
  const scene = new Scene();
  scene.background = new Color(NIGHT);
  scene.fog = new FogExp2(NIGHT, 0.05);
  const envMap = makeEnvironment(renderer);
  scene.environment = envMap;

  const camera = new PerspectiveCamera(60, 1, 0.08, 80);

  const zDoor = (k) => -(k + 1) * L;           // k番目の戸(部屋 k と k+1 のあいだ)
  // 部屋 i で立つ位置。最後の間だけは、壁の方位盤へ歩み寄る
  const zRest = (i) => -i * L - BACK - 1.25 * smooth(N - 2, N - 1, i);
  const zEnd = -N * L;                          // 奥の間の床の間
  const zIn = zDoor(0);                         // 家の中の始まり

  /* 質感 */
  const MAT = {
    wood: new MeshStandardMaterial({ envMap, color: 0x24150f, metalness: 0, roughness: 0.5, envMapIntensity: 0.9 }),
    wall: new MeshStandardMaterial({ envMap, color: 0x8c2633, metalness: 0, roughness: 0.94, envMapIntensity: 0.5, map: tex(drawPlaster(), { color: true, repeat: [2, 2] }) }),
    gold: new MeshStandardMaterial({ envMap, color: 0xd8b267, metalness: 1, roughness: 0.42, envMapIntensity: 1.3 }),
    bronze: new MeshStandardMaterial({ envMap, color: 0x5b2a22, metalness: 1, roughness: 0.6, envMapIntensity: 1.1 }),
    lacquer: new MeshPhysicalMaterial({ envMap, color: 0x2c0812, metalness: 0, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.16, envMapIntensity: 0.3 }),
  };

  /* 箱で組むもの(柱・鴨居・壁)は、質感ごとに1回の描画にまとめる */
  const boxes = { wood: [], wall: [] };
  const box = (kind, sx, sy, sz, x, y, z) => boxes[kind].push([sx, sy, sz, x, y, z]);

  // 床・天井・壁
  const plane = (w, h, mat, x, y, z, rx, ry = 0) => {
    const m = new Mesh(new PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    scene.add(m);
    return m;
  };
  const lenIn = zIn - zEnd;
  const zMid = (zIn + zEnd) / 2;
  const tatami = new MeshStandardMaterial({ envMap, map: tex(drawTatami(), { color: true, repeat: [W / 0.9, lenIn / 1.8] }), metalness: 0, roughness: 0.74, envMapIntensity: 0.55 });
  plane(W, lenIn, tatami, 0, 0, zMid, -Math.PI / 2);
  const ceilMat = MAT.wood.clone();
  ceilMat.color.setHex(0x1a0f0b);
  plane(W, lenIn, ceilMat, 0, HGT, zMid, Math.PI / 2);
  const wallL = MAT.wall.clone();
  wallL.map = tex(drawPlaster(), { color: true, repeat: [lenIn / 1.4, HGT / 1.4] });
  plane(lenIn, HGT, wallL, -W / 2, HGT / 2, zMid, 0, Math.PI / 2);
  plane(lenIn, HGT, wallL, W / 2, HGT / 2, zMid, 0, -Math.PI / 2);

  // 長押・畳寄せ・竿縁
  [-1, 1].forEach((s) => {
    box('wood', 0.05, 0.1, lenIn, s * (W / 2 - 0.025), DH + 0.05, zMid);
    box('wood', 0.03, 0.05, lenIn, s * (W / 2 - 0.015), 0.025, zMid);
  });
  for (let z = zIn - 0.45; z > zEnd; z -= 0.45) box('wood', W, 0.035, 0.03, 0, HGT - 0.018, z);

  // 部屋ごとの柱と、戸口のある壁
  for (let k = 0; k < N - 1; k++) {
    const z = zDoor(k);
    const interior = k > 0;
    if (interior) {
      const stub = (W - DW) / 2;
      [-1, 1].forEach((s) => {
        box('wall', stub, DH, 0.08, s * (DW / 2 + stub / 2), DH / 2, z);
        box('wood', 0.1, HGT, 0.12, s * (DW / 2 + 0.05), HGT / 2, z);
        box('wood', 0.1, HGT, 0.1, s * (W / 2 - 0.05), HGT / 2, z - L / 2);     // 中柱
      });
      box('wall', W, HGT - DH, 0.08, 0, DH + (HGT - DH) / 2, z);
      box('wood', W, 0.09, 0.13, 0, DH + 0.045, z);                             // 鴨居
      box('wood', DW, 0.014, 0.12, 0, 0.007, z);                                // 敷居
    }
  }
  [-1, 1].forEach((s) => box('wood', 0.1, HGT, 0.1, s * (W / 2 - 0.05), HGT / 2, zDoor(N - 2) - L / 2));

  // 玄関(家の正面)
  {
    const z = zIn;
    const FW = 14;
    const FH = 4.2;
    const side = (FW - DW) / 2;
    [-1, 1].forEach((s) => {
      box('wood', side, FH, 0.14, s * (DW / 2 + side / 2), FH / 2, z);
      box('wood', 0.13, DH + 0.1, 0.2, s * (DW / 2 + 0.065), (DH + 0.1) / 2, z + 0.04);
      for (let i = 1; i < 12; i++) box('wood', 0.035, FH, 0.03, s * (DW / 2 + 0.13 + i * 0.52), FH / 2, z + 0.08);   // 押縁
    });
    box('wood', DW, FH - DH, 0.14, 0, DH + (FH - DH) / 2, z);
    box('wood', DW + 0.5, 0.12, 0.22, 0, DH + 0.06, z + 0.04);
    box('wood', FW, 0.1, 1.7, 0, 2.62, z + 0.78);            // 庇
    box('wood', FW, 0.16, 0.08, 0, 2.52, z + 1.6);
    box('wood', DW + 0.36, 0.05, 0.5, 0, 0.025, z + 0.2);    // 沓脱ぎ
    const stone = new MeshStandardMaterial({ envMap, map: tex(drawStone(), { color: true, repeat: [7, 7] }), metalness: 0, roughness: 0.36, envMapIntensity: 0.5 });
    plane(22, 16, stone, 0, 0, z + 8, -Math.PI / 2);
  }

  // 奥の間の床の間(突き当たり)
  {
    box('wall', W, HGT, 0.08, 0, HGT / 2, zEnd);
    box('wood', W, 0.12, 0.5, 0, 0.06, zEnd + 0.25);         // 床框
    box('wood', W, 0.09, 0.12, 0, DH + 0.25, zEnd + 0.07);   // 落とし掛け
  }

  const unit = new BoxGeometry(1, 1, 1);
  const m4 = new Matrix4();
  const q0 = new Quaternion();
  Object.entries(boxes).forEach(([kind, list]) => {
    const mesh = new InstancedMesh(unit, MAT[kind], list.length);
    list.forEach(([sx, sy, sz, x, y, z], i) => {
      m4.compose(new Vector3(x, y, z), q0, new Vector3(sx, sy, sz));
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  });

  /* 戸(左右二枚の引き戸) */
  const half = (uv0) => {
    const geo = new PlaneGeometry(DW / 2, DH);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv0 + uv.getX(i) * 0.5);
    return geo;
  };
  const geoL = half(0);
  const geoR = half(0.5);
  const doors = [];
  for (let k = 0; k < N - 1; k++) {
    let mat;
    if (k === 0) {
      mat = new MeshBasicMaterial({ map: tex(drawLattice(tier.art), { color: true }), color: new Color().setRGB(1.5, 1.28, 1.05), side: DoubleSide });
    } else {
      const [cv, glow] = drawFusuma(tier.art, k / (N - 1), 40 + k);
      mat = new MeshStandardMaterial({
        envMap, map: tex(cv, { color: true }), metalness: 0.82, roughness: 0.44, envMapIntensity: 1.15,
        emissive: 0xfff0d2, emissiveMap: tex(glow), emissiveIntensity: 0.62, side: DoubleSide,
      });
    }
    const l = new Mesh(geoL, mat);
    const r = new Mesh(geoR, mat);
    const z = zDoor(k) - (k === 0 ? 0.11 : 0.075);
    l.position.set(-DW / 4, DH / 2, z);
    r.position.set(DW / 4, DH / 2, z);
    scene.add(l, r);
    doors.push({ l, r });
  }

  // 暖簾
  const noren = new Mesh(new PlaneGeometry(DW, 0.36), new MeshStandardMaterial({ envMap, map: tex(drawNoren(), { color: true }), roughness: 0.9, metalness: 0, side: DoubleSide, envMapIntensity: 0.6, transparent: true }));
  noren.position.set(0, DH - 0.18, zIn + 0.17);
  scene.add(noren);

  /* 行灯と灯り */
  const andonMat = new MeshBasicMaterial({ map: tex(drawAndon(), { color: true }), color: new Color().setRGB(1.7, 1.45, 1.1) });
  const andonGeo = new BoxGeometry(0.26, 0.46, 0.26);
  const lanternAt = (i) => {
    if (i === 0) return new Vector3(-1.32, 0.33, zIn + 0.62);
    if (i === N - 1) return new Vector3(-0.98, 0.35, zEnd + 0.72);
    return new Vector3((i % 2 ? -1 : 1) * 0.98, 0.33, -i * L - 3.5);
  };
  const lanterns = [];
  for (let i = 0; i < N; i++) {
    const m = new Mesh(andonGeo, andonMat);
    m.position.copy(lanternAt(i));
    scene.add(m);
    lanterns.push(m.position);
    const base = new Mesh(new BoxGeometry(0.3, 0.1, 0.3), MAT.wood);
    base.position.set(m.position.x, 0.05, m.position.z);
    scene.add(base);
  }
  {
    const m = new Mesh(andonGeo, andonMat);       // 奥の間はもう一灯
    m.position.set(0.98, 0.35, zEnd + 0.72);
    scene.add(m);
    const base = new Mesh(new BoxGeometry(0.3, 0.1, 0.3), MAT.wood);
    base.position.set(0.98, 0.05, zEnd + 0.72);
    scene.add(base);
  }
  const lights = [0, 1, 2].map(() => {
    const p = new PointLight(0xffc890, 0, 7.5, 2);
    scene.add(p);
    return p;
  });
  // 玄関の内から漏れる灯り(格子戸の向こう)
  const porch = new PointLight(0xffb870, 5.5, 8, 2);
  porch.position.set(0, 1.1, zIn + 0.9);
  scene.add(porch);
  // 方位盤を照らす灯り
  const altar = new PointLight(0xffe2b8, 3.2, 5, 2);
  altar.position.set(0, 1.9, zEnd + 1.5);
  scene.add(altar);

  /* 方位盤(奥の間の壁に、満月の位置で掛かる) */
  const luopan = new Group();
  const inlay = (map, base) => new MeshStandardMaterial({ ...base, envMap, alphaMap: map, transparent: true, depthWrite: false });
  const GOLD_INLAY = { color: 0xe0bd74, metalness: 1, roughness: 0.34, envMapIntensity: 1.5 };
  const IVORY_INLAY = { color: 0xf5ecdc, metalness: 0, roughness: 0.5, emissive: 0xf5ecdc, emissiveIntensity: 0.5 };
  const disc = new Mesh(new CylinderGeometry(2.86, 2.86, 0.09, 128, 1), MAT.lacquer);
  disc.position.y = -0.045;
  luopan.add(disc);
  luopan.add(new Mesh(bandGeometry(2.675, 2.775, 0.042, 0.01), MAT.gold));
  luopan.add(new Mesh(bandGeometry(2.018, 2.062, 0.024, 0.006), MAT.gold));
  luopan.add(new Mesh(bandGeometry(2.822, 2.868, 0.014, 0.005), MAT.gold));
  const flat = new PlaneGeometry(6, 6);
  flat.rotateX(-Math.PI / 2);
  const goldArt = new Mesh(flat, inlay(tex(drawGoldInlay(tier.art)), GOLD_INLAY));
  goldArt.position.y = 0.003;
  goldArt.renderOrder = 2;
  const ivoryArt = new Mesh(flat, inlay(tex(drawIvoryInlay(tier.art)), IVORY_INLAY));
  ivoryArt.position.y = 0.004;
  ivoryArt.renderOrder = 3;
  luopan.add(goldArt, ivoryArt);
  const bezel = new Group();
  bezel.add(new Mesh(bandGeometry(2.432, 2.612, 0.013, 0.004), MAT.bronze));
  const ticks = new Mesh(flat, inlay(tex(drawTicks(tier.art)), GOLD_INLAY));
  ticks.position.y = 0.0145;
  ticks.renderOrder = 4;
  bezel.add(ticks);
  luopan.add(bezel);
  // 鬼門の線(北東—南西)
  const kimon = new Mesh(new BoxGeometry(5.3, 0.006, 0.026), new MeshBasicMaterial({ color: new Color().setRGB(2.4, 2.2, 1.8) }));
  kimon.rotation.y = 45 * DEG;
  kimon.position.y = 0.02;
  luopan.add(kimon);
  luopan.rotation.x = Math.PI / 2;               // 盤面をこちらへ向ける(北が上)
  luopan.scale.setScalar(0.62 / 2.86);
  luopan.position.set(0, 1.4, zEnd + 0.1);
  scene.add(luopan);
  const halo = new Mesh(new PlaneGeometry(3.4, 3.4), new MeshBasicMaterial({
    map: tex(drawGlow(256)), color: new Color().setRGB(0.9, 0.62, 0.34), transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false, toneMapped: false,
  }));
  halo.position.set(0, 1.4, zEnd + 0.06);
  scene.add(halo);

  /* 気の流れ(金の塵) */
  const MAXP = TIERS.high.particles;
  const seeds = new Float32Array(MAXP * 4);
  const rs = rng(20261217);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rs();
  const pGeo = new BufferGeometry();
  pGeo.setAttribute('position', new BufferAttribute(new Float32Array(MAXP * 3), 3));
  pGeo.setAttribute('aSeed', new BufferAttribute(seeds, 4));
  pGeo.setDrawRange(0, tier.particles);
  const pMat = new ShaderMaterial({
    vertexShader: DUST_VERT, fragmentShader: DUST_FRAG,
    uniforms: { uTime: { value: 0 }, uCamZ: { value: 0 }, uScale: { value: 1 }, uGold: { value: raw(0xe3bf78) }, uIvory: { value: raw(0xfff3dc) } },
    transparent: true, blending: AdditiveBlending, depthWrite: false,
  });
  const dust = new Points(pGeo, pMat);
  dust.frustumCulled = false;
  scene.add(dust);

  /* ───────── 進行 ───────── */
  let p = start;                 // いまの位置
  let target = start;
  let rate = 1 / SEC_PER_ROOM;   // p が1秒に進む量
  let arrive = null;             // 到着を待っている呼び出し
  let nearing = null;            // 「もうすぐ着く」を待っている呼び出し
  function settle() {
    if (nearing) { nearing(); nearing = null; }
    if (arrive) { arrive(); arrive = null; }
  }
  let intro = start === 0 ? 1 : 0;   // 最初だけ、少し引いた位置から歩み寄る
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  let paused = false;

  const onPointer = (e) => {
    if (e.pointerType === 'touch') return;
    pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
  };
  window.addEventListener('pointermove', onPointer, { passive: true });

  let VW = 0;
  let VH = 0;
  let PR = 0;
  let upBase = 0;
  let upLast = 0;
  let upNow = -1;
  let rightOff = 0;
  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const pr = Math.min(window.devicePixelRatio || 1, tier.dpr);
    if (!w || !h || (w === VW && h === VH && pr === PR)) return;
    VW = w;
    VH = h;
    PR = pr;
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    const aspect = w / h;
    camera.aspect = aspect;
    // 縦長の画面ほど広角にして、左右の壁まで入れる
    camera.fov = lerp(74, 46, smooth(0.6, 1.5, aspect));
    // 縦長: 消失点を上へ寄せて、下に文字の場所を空ける。横長: 右へ寄せて、左に文字を置く。
    // 背の低い画面(スマホのブラウザ)ほど、さらに上へ。
    const portrait = 1 - smooth(0.7, 1.2, aspect);
    upBase = portrait * lerp(0.3, 0.25, smooth(600, 760, h));
    // 最後の間: 壁の方位盤の輪が、上の帯に隠れない高さまで戻す
    const focal = (h / 2) / Math.tan(MathUtils.degToRad(camera.fov / 2));
    const ring = (0.64 / (L - BACK - 1.35)) * focal;
    upLast = Math.min(upBase, Math.max(0, 0.5 - (ring + 72) / h));
    rightOff = lerp(0, 0.17, smooth(0.95, 1.5, aspect));
    upNow = -1;                       // 次の一枚で掛け直す
    pMat.uniforms.uScale.value = h * pr * 0.0052;
  }

  let raf = 0;
  let last = 0;
  let time = 0;
  let frames = 0;
  let slow = 0;
  let crawl = 0;
  let lost = false;
  let running = false;

  function setTier(name) {
    tierName = name;
    tier = TIERS[name];
    pGeo.setDrawRange(0, tier.particles);
    slow = 0;
    crawl = 0;
  }

  function teardown() {
    if (lost) return;
    lost = true;
    running = false;
    if (raf) cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', wake);
    window.removeEventListener('resize', wake);
    window.removeEventListener('pointermove', onPointer);
    root.classList.remove('gl-on', 'gl-try');
    settle();
    onLost();
    setTimeout(() => {
      canvas.remove();
      try {
        renderer.dispose();
        if (!context.isContextLost()) renderer.forceContextLoss();
      } catch (e) { /* すでに失われている */ }
    }, 1200);
  }

  function wake() {
    if (running || lost || paused || document.hidden) return;
    running = true;
    last = 0;
    lastRender = 0;
    sinceRender = 0;
    raf = requestAnimationFrame(tick);
  }

  // 描画の途中で何か起きたら、止まった絵を残さず、静かな背景へ戻す
  function tick(now) {
    try { frame(now); } catch (e) { teardown(); }
  }

  let skip = false;
  let lastRender = 0;
  let sinceRender = 0;
  // 実測で重ければ品質を落とし、それでも紙芝居なら3Dをやめる(やめたら true)
  function measure(dt) {
    if (tierLocked || frames <= 10) return false;
    if (frames > 40 && frames < 400 && tierName !== 'low') {
      if (dt > 1 / 26) slow++;
      if (slow > 70) { setTier(tierName === 'high' ? 'mid' : 'low'); frames = 41; }
    }
    crawl = dt > 0.066 ? crawl + 1 : Math.max(0, crawl - 2);
    if (crawl > 24) {
      if (tierName === 'low') { teardown(); return true; }
      setTier('low');
    }
    return false;
  }
  function frame(now) {
    raf = 0;
    if (lost || paused || document.hidden) { running = false; return; }
    sinceRender++;
    // 立ち止まっている間は一枚おきに描く(電池と発熱のため)。歩く間は毎回描く
    if (p === target && intro < 0.003 && frames > 60 && (skip = !skip)) { raf = requestAnimationFrame(tick); return; }
    // 続けて描いた二枚の間隔で、端末の力を測る(一枚おきに休んでいる間は測らない)
    if (lastRender && sinceRender === 1 && measure((now - lastRender) / 1000)) return;
    lastRender = now;
    sinceRender = 0;
    const rawDt = last ? (now - last) / 1000 : 1 / 60;
    const dt = Math.min(0.05, rawDt);
    last = now;
    time += dt;
    resize();

    // 進む
    if (p !== target) {
      const step = rate * dt;
      p = Math.abs(target - p) <= step ? target : p + Math.sign(target - p) * step;
      if (nearing && Math.abs(target - p) <= 0.26) { nearing(); nearing = null; }   // もうすぐ着く(文字を出し始める合図)
      if (p === target) settle();
    }
    intro = MathUtils.damp(intro, 0, 1.5, dt);

    const i = Math.min(N - 2, Math.floor(p));
    const f = p - i;
    const moving = p !== target ? 1 : 0;

    // 戸
    doors.forEach((d, k) => {
      const g = clamp01(p - k);
      const open = smooth(0.03, 0.4, g) * (1 - smooth(0.86, 1, g));
      const dx = open * (DW / 2) * 0.985;
      d.l.position.x = -DW / 4 - dx;
      d.r.position.x = DW / 4 + dx;
    });

    // 灯り(いまいる部屋と、その前後)
    const c = Math.round(p);
    const flick = 1 + Math.sin(time * 7.3) * 0.025 + Math.sin(time * 12.9 + 1.7) * 0.018;
    lights.forEach((light, n) => {
      const room = c - 1 + n;
      if (room < 0 || room > N - 1) { light.intensity = 0; return; }
      const lp = lanterns[room];
      light.position.set(lp.x * 0.86, 0.72, lp.z);
      light.intensity = (room === 0 ? 2.2 : 4.6) * flick;
    });
    porch.intensity = 5.5 * flick;

    // 方位盤(奥の間が近づくと目盛りが定まる)
    const near = smooth(N - 2.4, N - 1, p);
    bezel.rotation.y = (1 - near) * -70 * DEG + Math.sin(time * 0.5) * 0.6 * DEG;
    kimon.scale.x = Math.max(0.001, smooth(N - 1.5, N - 1, p));
    halo.material.opacity = 0.34 + 0.2 * near + Math.sin(time * 0.9) * 0.03;

    // 暖簾のゆらぎ
    noren.rotation.x = Math.sin(time * 0.8) * 0.035 + smooth(0.45, 0.7, p) * (1 - smooth(0.7, 0.95, p)) * 0.5;

    // カメラ
    pointer.x = MathUtils.damp(pointer.x, pointer.tx, 3, dt);
    pointer.y = MathUtils.damp(pointer.y, pointer.ty, 3, dt);
    const z = lerp(zRest(i), zRest(i + 1), easeInOut(f)) + intro * 3.2;
    const bob = moving * Math.sin(f * Math.PI * 5) * 0.011;
    const breath = Math.sin(time * 0.45) * 0.006;
    camera.position.set(pointer.x * 0.07, EYE + bob + breath - pointer.y * 0.03, z);
    camera.lookAt(pointer.x * 0.35, EYE - 0.02 - pointer.y * 0.12, z - 6);
    const up = lerp(upBase, upLast, smooth(N - 2, N - 1, p));
    if (Math.abs(up - upNow) > 0.0005) {
      upNow = up;
      camera.setViewOffset(VW, VH, -rightOff * VW, up * VH, VW, VH);
      camera.updateProjectionMatrix();
    }
    noren.material.opacity = smooth(0.25, 1.5, Math.abs(z - noren.position.z));   // くぐる瞬間は透かす

    pMat.uniforms.uTime.value = time;
    pMat.uniforms.uCamZ.value = z;

    renderer.render(scene, camera);
    if (frames === 0) root.classList.add('gl-on');
    frames++;

    raf = requestAnimationFrame(tick);
  }

  document.addEventListener('visibilitychange', wake);
  window.addEventListener('resize', wake, { passive: true });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); teardown(); });

  document.body.prepend(canvas);
  resize();
  renderer.compile(scene, camera);
  wake();

  /* ───────── ページ側から使う操作 ───────── */
  return {
    get alive() { return !lost; },
    // 隣の部屋へ歩く。戻り値の duration(ミリ秒)後に着く
    walk(to) {
      if (lost) return { duration: 0, near: Promise.resolve(), done: Promise.resolve() };
      settle();
      const dist = Math.abs(to - p);
      rate = 1 / SEC_PER_ROOM;
      target = to;
      wake();
      return {
        duration: dist * SEC_PER_ROOM * 1000,
        near: new Promise((r) => { nearing = r; }),
        done: new Promise((r) => { arrive = r; }),
      };
    },
    // 離れた部屋へは、暗転のあいだに移る(呼ぶ側が画面を暗くしてから呼ぶ)
    jump(to) {
      if (lost) return { duration: 0, done: Promise.resolve() };
      settle();
      intro = 0;
      p = to > 0 ? to - 0.2 : 0;
      if (to === 0) intro = 0.35;
      rate = 0.2 / 0.9;
      target = to;
      wake();
      return { duration: 900, done: new Promise((r) => { arrive = r; if (p === target) { r(); arrive = null; } }) };
    },
    pause(v) { paused = v; if (!v) wake(); },
  };
}
