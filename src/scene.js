/*
 * 優月の家相鑑定 — 方位盤の3Dシーン
 *
 * ひとつの世界(漆の方位盤・間取りの模型・気の流れ)を、ページ内の「舞台」要素
 * ([data-stage])の位置に合わせて描く。舞台は3つ:
 *   hero    … 図面が立ち上がり、方位が定まる
 *   nayami  … 気が乱れ、方位盤が定まらない
 *   contact … 気が整い、鬼門の線が通る
 * 文字はすべて実DOM。ここでは絵だけを描く。
 */
import {
  ACESFilmicToneMapping, AdditiveBlending, BackSide, BoxGeometry, BufferAttribute,
  BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DirectionalLight,
  DoubleSide, Group, InstancedMesh, LatheGeometry, LinearSRGBColorSpace, MathUtils, Matrix4,
  Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PerspectiveCamera,
  PlaneGeometry, PMREMGenerator, PointLight, Points, Quaternion, Scene, ShaderMaterial,
  SphereGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three';

/* ───────── 色と質感のトークン(CSSの :root と同じパレット) ───────── */
const HEX = { enjiDeep: 0x470b1d, enji: 0x7c1734, kinari: 0xf8f2e6, kin: 0xcda85f };

// シェーダーへは sRGB の値をそのまま渡す(出力もそのまま書く)。CSSの色と完全に一致させるため。
const raw = (hex) => new Color().setHex(hex, LinearSRGBColorSpace);

const FONT = '"Shippori Mincho B1", "Shippori Mincho", "Hiragino Mincho ProN", "Yu Mincho", serif';
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

/* ───────── 品質ティア ───────── */
const TIERS = {
  high: { dpr: 2, particles: 14000, art: 2048 },
  mid: { dpr: 1.5, particles: 7000, art: 1024 },
  low: { dpr: 1, particles: 3200, art: 1024 },
};

function detectTier() {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const mem = navigator.deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;
  // 確認用: ?gl=high|mid|low で品質を固定できる
  const forced = new URLSearchParams(location.search).get('gl');
  if (TIERS[forced]) return forced;
  if (coarse || mem <= 4 || cores <= 4) return 'mid';
  return 'high';
}

/* ───────── 小道具 ───────── */
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const easeInOutCubic = (t) => { t = clamp01(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const lerp = (a, b, t) => a + (b - a) * t;

function makeCanvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

/* 600単位の図面座標(SVGの viewBox と同じ)で描くための2Dコンテキスト */
function artContext(size) {
  const c = makeCanvas(size);
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  g.scale(size / 600, size / 600);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  return { c, g };
}

function texture(canvas, renderer) {
  const t = new CanvasTexture(canvas);
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}

/* ───────── 図柄(金と象牙の象嵌)。アルファマップとして使うので白黒で描く ───────── */
function drawTicks(size) {
  const { c, g } = artContext(size);
  g.translate(300, 300);
  g.strokeStyle = '#fff';
  for (let i = 0; i < 72; i++) {
    const major = i % 3 === 0;
    g.save();
    g.rotate((i * 5) * DEG);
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
  const { c, g } = artContext(size);
  g.strokeStyle = '#fff';
  g.fillStyle = '#fff';
  g.lineWidth = 0.9;
  g.beginPath();
  g.arc(300, 300, 265.5, 0, TAU);
  g.stroke();
  g.font = `700 17px ${FONT}`;
  [['北東', 459, 141], ['南東', 459, 459], ['南西', 141, 459], ['北西', 141, 141]]
    .forEach(([t, x, y]) => g.fillText(t, x, y));
  return c;
}

const PLAN_DETAIL = [
  'M207 185V300M253 185V300M160 242H207M253 242H300',
  'M300 284H278A22 22 0 0 1 300 262',
  'M255 300V322A22 22 0 0 0 277 300',
  'M342 300V322A22 22 0 0 1 320 300',
  'M398 300V322A22 22 0 0 0 420 300',
  'M380 272H402A22 22 0 0 0 380 250',
  'M235 336H253A18 18 0 0 0 235 318',
  'M235 398H253A18 18 0 0 0 235 380',
  'M280 410H400M280 420H400M155 212V272M165 212V272M196 180H264M196 190H264M435 328V392M445 328V392',
  'M356 388H430V404H356Z',
];

function drawIvoryInlay(size) {
  const { c, g } = artContext(size);
  g.fillStyle = '#fff';
  g.font = `800 27px ${FONT}`;
  [['北', 300, 75], ['東', 525, 300], ['南', 300, 525], ['西', 75, 300]]
    .forEach(([t, x, y]) => g.fillText(t, x, y));
  g.strokeStyle = 'rgba(255,255,255,.62)';
  g.lineWidth = 1;
  PLAN_DETAIL.forEach((d) => g.stroke(new Path2D(d)));
  g.beginPath();
  g.arc(318, 368, 14, 0, TAU);
  g.stroke();
  return c;
}

function drawLabel(text) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 92px ${FONT}`;
  g.fillText(text.split('').join('\u200a'), 256, 84);
  return c;
}

/* 細い横縞。回転体のUVでは同心のヘアライン(粗さのムラ)になる */
function drawBrushed() {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 256;
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let y = 0; y < 256; y++) {
    g.fillStyle = `rgb(0,${150 + Math.floor(rnd() * 105)},0)`;
    g.fillRect(0, y, 8, 1);
  }
  return c;
}

function drawGlow(size) {
  const c = makeCanvas(size);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.22, 'rgba(255,255,255,.42)');
  grad.addColorStop(0.55, 'rgba(255,255,255,.09)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/* ───────── 環境光(主光源)。暗い室内に、暖色の面光源を数枚 ───────── */
function makeEnvironment(renderer) {
  const env = new Scene();
  const box = new BoxGeometry(1, 1, 1);
  const panel = (sx, sy, sz, x, y, z, r, g, b, side = DoubleSide) => {
    const m = new Mesh(box, new MeshBasicMaterial({ color: new Color().setRGB(r, g, b), side }));
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    env.add(m);
  };
  panel(44, 26, 44, 0, 6, 0, 0.05, 0.014, 0.022, BackSide); // 部屋(深い臙脂)
  panel(15, 0.2, 6.5, 0, 12, -5.2, 5.4, 4.7, 3.7);           // 北寄りの大きな面光源(真上には置かない: 漆が白く濁る)
  panel(11, 2.4, 0.2, 2, 3.4, -19, 9.5, 7.4, 4.4);         // 北からの輪郭光(金)
  panel(0.2, 7, 13, -18, 4.5, 0, 1.5, 1.2, 1.3);           // 西の淡い補助光
  panel(0.2, 3, 9, 19, 2.2, 6, 2.6, 0.8, 0.9);             // 東の低い赤
  panel(9, 1.6, 0.2, -4, 1.4, 19, 0.9, 0.7, 0.6);          // 手前の弱い返し
  const pmrem = new PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.03).texture;
  pmrem.dispose();
  box.dispose();
  env.traverse((o) => { if (o.material) o.material.dispose(); });
  return tex;
}

/* 面取りした輪(帯)。回転体で作る */
function bandGeometry(rIn, rOut, h, bevel = 0.007, seg = 192) {
  return new LatheGeometry([
    new Vector2(rOut, 0), new Vector2(rOut, h - bevel), new Vector2(rOut - bevel, h),
    new Vector2(rIn + bevel, h), new Vector2(rIn, h - bevel), new Vector2(rIn, 0),
  ], seg);
}

/* ───────── 間取りの壁(図面座標) ───────── */
const WALLS_OUTER = [
  [160, 185, 380, 185], [380, 185, 380, 225], [380, 225, 440, 225],
  [440, 225, 440, 415], [440, 415, 160, 415], [160, 415, 160, 185],
];
const WALLS_INNER = [
  [300, 185, 300, 262], [300, 284, 300, 300],
  [160, 300, 255, 300], [277, 300, 320, 300], [342, 300, 398, 300], [420, 300, 440, 300],
  [380, 225, 380, 250], [380, 272, 380, 300],
  [235, 300, 235, 318], [235, 336, 235, 380], [235, 398, 235, 415],
  [160, 358, 235, 358],
];

function buildHouse(material) {
  const geo = new BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  const all = [...WALLS_OUTER.map((w) => [w, 0.062]), ...WALLS_INNER.map((w) => [w, 0.034])];
  const mesh = new InstancedMesh(geo, material, all.length);
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  all.forEach(([[x1, y1, x2, y2], t], i) => {
    const ax = (x1 - 300) / 100, az = (y1 - 300) / 100;
    const bx = (x2 - 300) / 100, bz = (y2 - 300) / 100;
    const len = Math.hypot(bx - ax, bz - az);
    q.setFromAxisAngle(up, -Math.atan2(bz - az, bx - ax));
    m.compose(new Vector3((ax + bx) / 2, 0, (az + bz) / 2), q, new Vector3(len + t, 1, t));
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

/* ───────── シェーダー ───────── */
const GROUND_VERT = /* glsl */`
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

// 青海波を手続きで描く。手前の波が奥の波を隠す重なり順まで再現する。
const GROUND_FRAG = /* glsl */`
  precision highp float;
  varying vec3 vWorld;
  uniform vec3 uBg;
  uniform vec3 uPool;
  uniform vec3 uGold;
  uniform float uCalm;

  float seigaiha(vec2 p) {
    float j0 = floor(p.y * 2.0);
    float d = 9.0;
    for (int i = 2; i >= -2; i--) {
      float j = j0 + float(i);
      float off = mod(j, 2.0);
      float cx = floor((p.x - off) * 0.5 + 0.5) * 2.0 + off;
      float dd = distance(p, vec2(cx, j * 0.5));
      if (dd < 1.0) { d = dd; break; }
    }
    float f = d * 4.0;
    float g = abs(f - floor(f + 0.5));
    float aa = fwidth(f) * 1.4 + 0.012;
    return (1.0 - smoothstep(0.0, aa, g)) * step(0.5, f) * step(d, 1.02);
  }

  void main() {
    float r = length(vWorld.xz);
    vec3 col = mix(uPool, uBg, smoothstep(1.8, 9.5, r));
    // 盤が地に落とす影(接地感)
    float shade = smoothstep(2.8, 3.7, length(vWorld.xz - vec2(0.08, 0.1)));
    col *= mix(0.46, 1.0, shade);
    // 青海波は盤のまわりにだけ灯り、文字の背後では静まる
    float fade = mix(0.16, 1.0, smoothstep(8.6, 2.9, r));
    float aaFade = 1.0 - smoothstep(0.03, 0.085, fwidth(vWorld.x) + fwidth(vWorld.z));
    float line = seigaiha(vWorld.xz / 0.62) * fade * aaFade;
    col += uGold * line * mix(0.055, 0.115, uCalm);
    gl_FragColor = vec4(col, 1.0);
  }`;

const PARTICLE_VERT = /* glsl */`
  uniform float uTime;
  uniform float uOrder;
  uniform float uScale;
  attribute vec4 aSeed;
  varying float vAlpha;
  varying float vTone;
  const float TAU = 6.28318530718;

  void main() {
    float chaos = 1.0 - uOrder;

    // 整った状態: 方位盤を巡る同心の筋(砂紋のように)
    float lanes = 16.0;
    float lane = floor(aSeed.x * lanes) / (lanes - 1.0);
    float rLane = mix(2.98, 4.75, lane) + (aSeed.z - 0.5) * 0.035;
    // 乱れた状態: 半径も高さもばらばら
    float rFree = mix(0.5, 5.2, aSeed.x);
    float r = mix(rFree, rLane, uOrder);

    float dir = mix(mix(-1.6, 2.2, aSeed.w), 1.0, uOrder);
    float speed = 0.34 / (0.6 + r) * dir;
    float ang = aSeed.y * TAU + uTime * speed;

    vec3 p = vec3(cos(ang) * r, 0.0, sin(ang) * r);
    p.y = 0.05 + aSeed.z * 0.05 + sin(ang * 2.0 + aSeed.w * TAU) * 0.02;

    // 乱れ: 周期の違う正弦を重ねた渦
    vec3 q = p * 0.85 + aSeed.xyz * 11.0;
    float t = uTime * 0.42;
    vec3 n = vec3(
      sin(q.y * 1.7 + t) + sin(q.z * 2.3 - t * 1.3),
      sin(q.z * 1.9 + t * 0.8) + sin(q.x * 2.1 + t),
      sin(q.x * 1.5 - t) + sin(q.y * 2.7 + t * 1.1));
    p += n * mix(0.012, 0.42, chaos);
    p.y = abs(p.y) + chaos * aSeed.z * aSeed.z * 2.1;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    float size = mix(0.6, 1.55, aSeed.w * aSeed.z);
    gl_PointSize = uScale * size / -mv.z;

    float twinkle = 0.62 + 0.38 * sin(uTime * (0.7 + aSeed.x) + aSeed.y * 40.0);
    vAlpha = twinkle * smoothstep(0.35, 0.9, r);
    vTone = aSeed.z;
  }`;

const PARTICLE_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uGold;
  uniform vec3 uIvory;
  uniform float uAlpha;
  varying float vAlpha;
  varying float vTone;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d);
    a *= a;
    vec3 col = mix(uGold, uIvory, vTone * vTone);
    gl_FragColor = vec4(col * a * vAlpha * uAlpha, 1.0);
  }`;

/* ═════════════════════════════════════════════════════════ */

export default async function init() {
  const root = document.documentElement;
  const stages = [...document.querySelectorAll('[data-stage]')];
  if (!stages.length) return false;

  const canvas = document.createElement('canvas');
  canvas.className = 'gl';
  canvas.setAttribute('aria-hidden', 'true');

  let tierName = detectTier();
  let tier = TIERS[tierName];
  const tierLocked = /[?&]gl=/.test(location.search);

  // 先に自前で確かめる(three.js に任せると、使えない端末でコンソールにエラーが並ぶ)
  const attrs = { antialias: true, alpha: false, powerPreference: 'high-performance' };
  const context = canvas.getContext('webgl2', attrs);
  if (!context) return false;
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, context, ...attrs });
  } catch (e) {
    return false;
  }
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.dpr));

  // 図柄に使う書体を待つ(待ちすぎない)
  let fontsReady = false;
  const fontsLoaded = Promise.all([
    document.fonts.load(`800 32px ${FONT}`, '北東南西'),
    document.fonts.load(`700 32px ${FONT}`, '北東南西鬼門裏'),
  ]).then(() => { fontsReady = true; }, () => { /* 代替書体で描く */ });
  const fontsInTime = await Promise.race([
    fontsLoaded.then(() => true),
    new Promise((r) => setTimeout(() => r(false), 1800)),
  ]);

  /* ───────── シーン ───────── */
  const scene = new Scene();
  scene.background = new Color(HEX.enjiDeep);
  const envMap = makeEnvironment(renderer);
  scene.environment = envMap;

  const camera = new PerspectiveCamera(30, 1, 1, 300);

  const key = new DirectionalLight(0xfff0dc, 2.1);
  key.position.set(-4.5, 6, -3.5);
  scene.add(key);
  // 手前側の面が沈まないための弱い補助光
  const fill = new DirectionalLight(0xfff1e2, 1.3);
  fill.position.set(4.5, 3.2, 6);
  scene.add(fill);

  const world = new Group();
  scene.add(world);

  /* 質感トークン。envMap を素材にも渡す: scene.environment だけだと envMapIntensity が効かない */
  const brushed = texture(drawBrushed(), renderer);
  const MAT = {
    // 磨いた金
    gold: new MeshStandardMaterial({ envMap, color: 0xd8b267, metalness: 1, roughness: 0.46, roughnessMap: brushed, envMapIntensity: 1.25 }),
    // 赤銅(回る目盛り環)
    bronze: new MeshStandardMaterial({ envMap, color: 0x5b2a22, metalness: 1, roughness: 0.6, roughnessMap: brushed, envMapIntensity: 1.1 }),
    // 臙脂の漆
    lacquer: new MeshPhysicalMaterial({ envMap, color: 0x2c0812, metalness: 0, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.16, envMapIntensity: 0.26 }),
    // 生成りの模型(艶消し)
    model: new MeshStandardMaterial({ envMap, color: 0xf3eadb, metalness: 0, roughness: 0.86, envMapIntensity: 1.0 }),
  };
  const inlay = (map, base) => new MeshStandardMaterial({ ...base, envMap, alphaMap: map, transparent: true, depthWrite: false });
  const GOLD_INLAY = { color: 0xe0bd74, metalness: 1, roughness: 0.34, envMapIntensity: 1.5 };
  const IVORY_INLAY = { color: 0xf5ecdc, metalness: 0, roughness: 0.5, emissive: 0xf5ecdc, emissiveIntensity: 0.42 };

  /* 方位盤 */
  const luopan = new Group();
  world.add(luopan);

  const disc = new Mesh(new CylinderGeometry(2.86, 2.86, 0.09, 192, 1), MAT.lacquer);
  disc.position.y = -0.045;
  luopan.add(disc);
  luopan.add(new Mesh(bandGeometry(2.675, 2.775, 0.042, 0.01), MAT.gold));
  luopan.add(new Mesh(bandGeometry(2.018, 2.062, 0.024, 0.006), MAT.gold));
  const rim = new Mesh(bandGeometry(2.822, 2.868, 0.014, 0.005), MAT.gold);
  luopan.add(rim);

  const flat = new PlaneGeometry(6, 6);
  flat.rotateX(-Math.PI / 2);

  const goldArt = new Mesh(flat, inlay(texture(drawGoldInlay(tier.art), renderer), GOLD_INLAY));
  goldArt.position.y = 0.003;
  goldArt.renderOrder = 2;
  luopan.add(goldArt);

  const ivoryArt = new Mesh(flat, inlay(texture(drawIvoryInlay(tier.art), renderer), IVORY_INLAY));
  ivoryArt.position.y = 0.004;
  ivoryArt.renderOrder = 3;
  luopan.add(ivoryArt);

  // 回る目盛り環(赤銅の台+金の目盛り)
  const bezel = new Group();
  bezel.add(new Mesh(bandGeometry(2.432, 2.612, 0.013, 0.004), MAT.bronze));
  const ticks = new Mesh(flat, inlay(texture(drawTicks(tier.art), renderer), GOLD_INLAY));
  ticks.position.y = 0.0145;
  ticks.renderOrder = 4;
  bezel.add(ticks);
  luopan.add(bezel);

  // 北の印
  const north = new Mesh(new ConeGeometry(0.05, 0.13, 3), MAT.gold);
  north.rotation.set(-Math.PI / 2, 0, 0);
  north.scale.set(1, 1, 0.3);
  north.position.set(0, 0.05, -2.725);
  luopan.add(north);

  /* 間取りの模型 */
  const house = new Group();
  const walls = buildHouse(MAT.model);
  house.add(walls);
  world.add(house);

  // 家の中心を示す針
  const pin = new Group();
  const needle = new Mesh(new CylinderGeometry(0.007, 0.007, 1, 12), MAT.gold);
  needle.position.y = 0.5;
  pin.add(needle);
  const bead = new Mesh(new SphereGeometry(0.03, 24, 16), new MeshBasicMaterial({ color: new Color().setRGB(3.2, 2.7, 1.9) }));
  bead.position.y = 1;
  pin.add(bead);
  world.add(pin);

  const glowTex = texture(drawGlow(256), renderer);
  const beadGlow = new Mesh(new PlaneGeometry(0.62, 0.62), new MeshBasicMaterial({
    map: glowTex, color: new Color().setRGB(1.0, 0.78, 0.46), transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false,
  }));
  world.add(beadGlow);

  // 家の中の灯り
  const lamp = new PointLight(0xffc88a, 0, 3.4, 2);
  lamp.position.set(0.3, 0.3, 0.35);
  world.add(lamp);

  /* 鬼門の線(北東—南西) */
  const kimon = new Group();
  kimon.rotation.y = 45 * DEG;
  const lineMat = new MeshBasicMaterial({ color: new Color().setRGB(2.6, 2.4, 2.0) });
  const lineMain = new Mesh(new BoxGeometry(4.0, 0.004, 0.02), lineMat);
  lineMain.position.y = 0.011;
  kimon.add(lineMain);
  const stubGeo = new BoxGeometry(0.2, 0.004, 0.02);
  [2.92, -2.92].forEach((x) => { const s = new Mesh(stubGeo, lineMat); s.position.set(x, -0.086, 0); kimon.add(s); });
  const lineGlow = new Mesh(new PlaneGeometry(4.3, 0.42), new MeshBasicMaterial({
    map: glowTex, color: new Color().setRGB(1.0, 0.86, 0.6), transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false, toneMapped: false,
  }));
  lineGlow.rotation.x = -Math.PI / 2;
  lineGlow.position.y = 0.013;
  lineGlow.renderOrder = 5;
  kimon.add(lineGlow);
  world.add(kimon);

  const labelMat = (text) => new MeshBasicMaterial({
    color: HEX.kinari, alphaMap: texture(drawLabel(text), renderer), transparent: true, depthWrite: false, toneMapped: false, opacity: 0,
  });
  const labelGeo = new PlaneGeometry(0.86, 0.27);
  labelGeo.rotateX(-Math.PI / 2);
  const labelNE = new Mesh(labelGeo, labelMat('鬼門'));
  labelNE.position.set(2.34, -0.085, -2.34);
  const labelSW = new Mesh(labelGeo, labelMat('裏鬼門'));
  labelSW.position.set(-2.34, -0.085, 2.34);
  world.add(labelNE, labelSW);

  // 書体が間に合わなかったときは、届いてから文字の図柄だけ描き直す
  if (!fontsInTime) {
    fontsLoaded.then(() => {
      if (!fontsReady || lost) return;
      [[goldArt, drawGoldInlay(tier.art)], [ivoryArt, drawIvoryInlay(tier.art)], [labelNE, drawLabel('鬼門')], [labelSW, drawLabel('裏鬼門')]]
        .forEach(([mesh, image]) => { const t = mesh.material.alphaMap; t.image = image; t.needsUpdate = true; });
      wake();
    });
  }

  /* 地(青海波) */
  const groundMat = new ShaderMaterial({
    vertexShader: GROUND_VERT,
    fragmentShader: GROUND_FRAG,
    uniforms: {
      uBg: { value: raw(HEX.enjiDeep) },
      uPool: { value: raw(0x66132c) },
      uGold: { value: raw(HEX.kin) },
      uCalm: { value: 1 },
    },
  });
  const ground = new Mesh(new PlaneGeometry(120, 120), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.092;
  world.add(ground);

  /* 気の流れ(粒子) */
  const MAX = TIERS.high.particles;
  const seeds = new Float32Array(MAX * 4);
  let s = 20261217;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < seeds.length; i++) seeds[i] = rnd();
  const pGeo = new BufferGeometry();
  pGeo.setAttribute('position', new BufferAttribute(new Float32Array(MAX * 3), 3));
  pGeo.setAttribute('aSeed', new BufferAttribute(seeds, 4));
  pGeo.setDrawRange(0, tier.particles);
  const pMat = new ShaderMaterial({
    vertexShader: PARTICLE_VERT,
    fragmentShader: PARTICLE_FRAG,
    uniforms: {
      uTime: { value: 0 }, uOrder: { value: 0.7 }, uScale: { value: 1 }, uAlpha: { value: 0 },
      uGold: { value: raw(0xe3bf78) }, uIvory: { value: raw(0xfff3dc) },
    },
    transparent: true, blending: AdditiveBlending, depthWrite: false,
  });
  const particles = new Points(pGeo, pMat);
  particles.frustumCulled = false;
  world.add(particles);

  /* ───────── 舞台と台本 ───────── */
  // 舞台そのものではなく、舞台を含む「窓」の章を見張る。舞台が画面の外へ出ても、
  // 章が見えているあいだは3Dの地が見えているので、描き続ける必要がある。
  const scenes = stages.map((el) => ({ stage: el, section: el.closest('.win') || el }));
  const visible = new Set();
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      const sc = scenes.find((x) => x.section === e.target);
      if (e.isIntersecting) visible.add(sc); else visible.delete(sc);
    });
    wake();
  }, { rootMargin: '12% 0px 12% 0px' });
  scenes.forEach((sc) => io.observe(sc.section));

  // 舞台ごとの状態。u は舞台の中心が画面中央にあるとき0、上へ抜けると正。
  const SCRIPT = {
    hero(u) {
      const k = clamp01(u * 1.5);
      return { phi: 50 + k * 22, theta: -16 - k * 44, zoom: 1.0 - k * 0.08, order: 0.74, kimon: 1, wobble: 0, lamp: 1, calm: 1 };
    },
    nayami(u) {
      return { phi: 63 - u * 5, theta: 26 - u * 52, zoom: narrow ? 0.96 : 1.16, order: 0.04, kimon: 0, wobble: 1, lamp: 0.3, calm: 0 };
    },
    contact(u, tail) {
      // ページの終わりでは必ず整う(背の高い画面では舞台が画面中央まで来ない)
      const settle = Math.max(smooth(-0.55, -0.02, u), smooth(0, 1, tail));
      return { phi: 53 - settle * 4, theta: 22 - settle * 16 - u * 14, zoom: 1.0, order: settle, kimon: smooth(0.5, 1, settle), wobble: 1 - settle, lamp: lerp(0.3, 1, settle), calm: settle };
    },
  };

  let narrow = false;   // 幅の狭い画面では盤を舞台からはみ出させない
  const cur = { phi: 0.6, theta: 0, zoom: 1, order: 0.74, kimon: 0, wobble: 0, lamp: 0, calm: 1, bezel: -58 * DEG };
  const anchor = { x: 0, y: 0, r: 100 };
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  let active = null;
  let introAt = -1;       // 開幕の開始時刻(秒)。hero が最初に舞台になったときに始まる
  let introDone = false;

  const onPointer = (e) => {
    if (e.pointerType === 'touch') return;
    pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
    wake();
  };
  window.addEventListener('pointermove', onPointer, { passive: true });

  function pickStage(H) {
    let best = null;
    let bestArea = 0;
    visible.forEach((sc) => {
      const r = sc.section.getBoundingClientRect();
      const h = Math.min(r.bottom, H * 1.12) - Math.max(r.top, -H * 0.12);
      if (h > bestArea) { bestArea = h; best = sc; }
    });
    return best && { el: best.stage, r: best.stage.getBoundingClientRect() };
  }

  let W = 0;
  let H = 0;
  let PR = 0;
  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const pr = Math.min(window.devicePixelRatio || 1, tier.dpr);   // 拡大や画面の移動、品質の変更でも変わる
    if (!w || !h || (w === W && h === H && pr === PR)) return;
    W = w;
    H = h;
    PR = pr;
    renderer.setPixelRatio(pr);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    narrow = W < 700;
    pMat.uniforms.uScale.value = H * renderer.getPixelRatio() * 0.021;
  }

  /* ───────── 描画ループ ───────── */
  const camPos = new Vector3();
  const camUp = new Vector3();
  const Y = new Vector3(0, 1, 0);
  let raf = 0;
  let last = 0;
  let time = 0;
  let frames = 0;
  let slow = 0;
  let crawl = 0;
  let running = false;
  let lost = false;

  function setTier(name) {
    tierName = name;
    tier = TIERS[name];
    pGeo.setDrawRange(0, tier.particles);   // 画素密度は resize() が拾う
    slow = 0;
    crawl = 0;
  }

  // 3Dをやめて静止画の構図に戻す(描画コンテキストの消失、または重すぎる端末)
  function teardown() {
    if (lost) return;
    lost = true;
    running = false;
    if (raf) cancelAnimationFrame(raf);
    io.disconnect();
    document.removeEventListener('visibilitychange', wake);
    window.removeEventListener('scroll', wake);
    window.removeEventListener('resize', wake);
    window.removeEventListener('pointermove', onPointer);
    root.classList.add('gl-off');                // 静止画の入場アニメーションはやり直さない
    root.classList.remove('gl-on', 'gl-try');    // 静止画と入れ替える(CSSで交差フェード)
    setTimeout(() => {
      canvas.remove();
      try {
        renderer.dispose();
        if (!context.isContextLost()) renderer.forceContextLoss();   // GPUのメモリを返す
      } catch (e) { /* すでに失われている */ }
    }, 1200);
  }

  function wake() {
    if (running || lost || document.hidden) return;
    running = true;
    last = 0;
    raf = requestAnimationFrame(frame);
  }

  function frame(now) {
    raf = 0;
    if (lost || document.hidden) { running = false; return; }
    const stage = pickStage(window.innerHeight);
    if (!stage) { running = false; return; }   // 舞台が画面にないあいだは描かない

    const raw = last ? (now - last) / 1000 : 1 / 60;
    const dt = Math.min(0.05, raw);
    last = now;
    time += dt;
    resize();

    const name = stage.el.dataset.stage;
    const rect = stage.r;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const u = (H / 2 - cy) / H;
    const de = document.documentElement;
    const tail = clamp01(1 - (de.scrollHeight - window.scrollY - window.innerHeight) / (H * 0.3));
    const target = SCRIPT[name](u, tail);

    const changed = active !== name;
    active = name;
    anchor.x = cx;
    anchor.y = cy;
    anchor.r = Math.min(rect.width, rect.height) * (272 / 600);

    if (name === 'hero' && introAt < 0) introAt = time;
    const it = introAt < 0 ? 99 : time - introAt;

    // 追従(減衰)。舞台が切り替わった瞬間だけは即座に合わせる。
    const follow = (key, lambda) => {
      cur[key] = changed ? target[key] : MathUtils.damp(cur[key], target[key], lambda, dt);
    };
    follow('phi', 4.2);
    follow('theta', 4.2);
    follow('zoom', 4.2);
    follow('order', 2.4);
    follow('kimon', 2.2);
    follow('wobble', 2.0);
    follow('lamp', 2.0);
    follow('calm', 2.0);

    pointer.x = MathUtils.damp(pointer.x, pointer.tx, 3.2, dt);
    pointer.y = MathUtils.damp(pointer.y, pointer.ty, 3.2, dt);

    // 開幕: 図面(真上)から立ち上がる
    let phi = cur.phi;
    let theta = cur.theta;
    let rise = 1;
    let pAlpha = 1;
    let kimonGate = 1;
    let bezelRest = 0;
    if (!introDone) {
      const lift = easeInOutCubic((it - 0.35) / 2.5);
      phi = lerp(1.2, cur.phi, lift);
      theta = cur.theta * lift;   // 静止画と同じ「北が上」から回り込む
      rise = easeOutCubic((it - 0.7) / 1.7);
      pAlpha = smooth(0.9, 2.8, it);
      kimonGate = smooth(2.3, 3.3, it);
      // 目盛り環が振れて北に定まる(減衰振動)
      const tt = Math.max(0, it - 0.15);
      bezelRest = -58 * DEG * Math.exp(-2.1 * tt) * Math.cos(4.2 * tt);
      if (it > 4.2) introDone = true;
    }

    // 方位盤の迷い(悩みの場面)。周期の違う揺れを重ねる
    const wob = cur.wobble * (Math.sin(time * 0.83) * 13 + Math.sin(time * 1.71 + 1.3) * 7 + Math.sin(time * 0.37) * 5) * DEG;
    cur.bezel = MathUtils.damp(cur.bezel, bezelRest + wob, introDone ? 3.0 : 30, dt);
    bezel.rotation.y = cur.bezel;

    // 呼吸(ごく小さな揺らぎ)
    const breath = Math.sin(time * 0.42) * 0.6 + Math.sin(time * 0.17 + 2.0) * 0.4;

    // カメラ
    const ph = (phi + pointer.y * -2.6 + breath * 0.35) * DEG;
    const th = (theta + pointer.x * 5.5 + breath * 0.9) * DEG;
    const pxPerUnit = anchor.r / 2.72;
    const dist = (H / (2 * Math.tan((camera.fov * DEG) / 2) * pxPerUnit)) / cur.zoom;
    camPos.set(0, Math.cos(ph) * dist, Math.sin(ph) * dist).applyAxisAngle(Y, th);
    camUp.set(0, Math.sin(ph), -Math.cos(ph)).applyAxisAngle(Y, th);
    camera.position.copy(camPos);
    camera.up.copy(camUp);
    camera.lookAt(0, 0.12 * rise, 0);
    camera.setViewOffset(W, H, W / 2 - anchor.x, H / 2 - anchor.y, W, H);

    // 模型・針・灯り
    house.scale.y = Math.max(0.004, rise * 0.46);
    pin.scale.y = Math.max(0.004, rise * 0.92);
    beadGlow.position.set(0, pin.scale.y, 0);
    beadGlow.quaternion.copy(camera.quaternion);
    beadGlow.material.opacity = rise * 0.9;
    lamp.intensity = cur.lamp * rise * 0.55;

    // 鬼門の線
    const k = cur.kimon * kimonGate;
    kimon.visible = k > 0.002;
    kimon.scale.x = Math.max(0.001, k);
    lineGlow.material.opacity = 0.5 * k * (0.82 + 0.18 * Math.sin(time * 1.1));
    labelNE.material.opacity = labelSW.material.opacity = smooth(0.6, 1, k) * 0.95;
    // ラベルは常に読める向きへ(カメラの方位に合わせて寝かせたまま回す)
    labelNE.rotation.y = labelSW.rotation.y = th;

    // 粒子と地
    pMat.uniforms.uTime.value = time;
    pMat.uniforms.uOrder.value = cur.order;
    pMat.uniforms.uAlpha.value = pAlpha * 0.9;
    groundMat.uniforms.uCalm.value = cur.calm;

    renderer.render(scene, camera);

    if (frames === 0) root.classList.add('gl-on');   // 1枚目が描けてから静止画と入れ替える
    frames++;

    // 実測で重ければ品質を1段落とす。最低品質でも紙芝居(毎秒15コマ未満)のままなら、
    // 3Dをやめて静止画に戻す。
    if (!tierLocked && frames > 10) {
      if (frames > 40 && frames < 400 && tierName !== 'low') {
        if (raw > 1 / 26) slow++;
        if (slow > 70) { setTier(tierName === 'high' ? 'mid' : 'low'); frames = 41; }
      }
      crawl = raw > 0.066 ? crawl + 1 : Math.max(0, crawl - 2);
      if (crawl > 24) {
        if (tierName === 'low') { teardown(); return; }
        setTier('low');
      }
    }

    raf = requestAnimationFrame(frame);
  }

  /* ───────── 後始末と例外 ───────── */
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('scroll', wake, { passive: true });
  window.addEventListener('resize', wake, { passive: true });

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    teardown();
  });

  document.body.prepend(canvas);
  resize();
  renderer.compile(scene, camera);
  wake();
  return true;
}
