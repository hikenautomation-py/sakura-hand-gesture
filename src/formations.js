/**
 * Petal formations. Pure math (no three.js) so they can be unit tested.
 *
 * Every formation writes `count` world-space positions into `out`
 * (Float32Array of count*3), interpolated/flown by the spring system in
 * petals.js. Keeping this stateless per frame makes gesture switches free.
 */

import { G } from './gestures.js';

const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5)); // 2.399963...

/** Deterministic per-petal pseudo random in [0,1). */
function rand(i, salt = 0) {
  const x = Math.sin(i * 127.1 + salt * 311.7 + 0.5) * 43758.5453123;
  return x - Math.floor(x);
}

function heartPoint(t) {
  const s = Math.sin(t);
  return {
    x: (16 * s * s * s) / 16,
    y: (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16,
  };
}

function normalize(v) {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function rotZ(p, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c, z: p.z };
}

function set(out, i, x, y, z) {
  out[i * 3] = x;
  out[i * 3 + 1] = y;
  out[i * 3 + 2] = z;
}

/**
 * @param {string} id gesture id
 * @param {Float32Array} out length count*3
 * @param {object} ctx { count, time, palm:{x,y,z,scale}, indexTip:{x,y,z}, tipDir, trail, roll }
 */
/**
 * Double-thump ("lub-dub") heartbeat envelope in [0,1].
 *
 * A plain sine reads as a soft wobble, not as a heart. This is a short strong
 * thump, a slightly softer second one, then a quiet rest, the shape that makes
 * a fist (genggam) feel like it is pulsing in your hand.
 *
 * @param {number} time seconds
 * @param {number} [bpm] beats per minute
 * @returns {number} 0..1
 */
export function heartbeat(time, bpm = 54) {
  const period = 60 / Math.max(1, bpm);
  const u = (((time % period) + period) % period) / period;
  const thump = (center, width) => Math.exp(-(((u - center) / width) ** 2));
  return Math.min(1, thump(0.05, 0.055) + 0.6 * thump(0.26, 0.07));
}

/**
 * One slow in-out swell used by the genggam core: 0 at the trough, 1 at the
 * peak, symmetric and smooth (cosine, so there is no visible snap when it
 * turns around). ~13 breaths a minute at the default period.
 *
 * @param {number} time seconds
 * @param {number} [period] seconds for a full breath
 * @returns {number} 0..1
 */
export function breathing(time, period = 4.6) {
  const p = Math.max(0.6, period);
  const u = (((time % p) + p) % p) / p;
  return 0.5 - 0.5 * Math.cos(u * TAU);
}

/**
 * Setengah jangkauan vertikal tiap formasi (satuan dunia, saat bentuknya
 * paling besar). Dipakai main.js untuk menjepit posisi telapak: formasi yang
 * jangkauannya hampir setinggi layar (hati, ring, pusaran) harus tetap di
 * tengah, kalau tidak ujungnya terpotong tepi atas/bawah.
 */
const VERTICAL_EXTENT = {
  [G.HEART]: 2.0,
  [G.RING]: 1.9,
  [G.VORTEX]: 1.8,
  [G.CORE]: 1.85,
  [G.COMET]: 0.9,
  // Orbit mengatur offset vertikalnya sendiri, beam sengaja menembus tepi
  // atas seperti pancaran cahaya, idle dipusatkan oleh idle().
  [G.ORBIT]: 0,
  [G.BEAM]: 0,
  [G.IDLE]: 0,
};

/** Setengah tinggi formasi dalam satuan dunia; default untuk id tak dikenal. */
export function verticalExtent(id) {
  return VERTICAL_EXTENT[id] ?? 1.6;
}

export function buildFormation(id, out, ctx) {
  const { count, time } = ctx;
  const palm = ctx.palm || { x: 0, y: 0, z: 0, scale: 1 };
  const scale = palm.scale || 1;
  const roll = ctx.roll || 0;
  const tip = ctx.indexTip || palm;

  switch (id) {
    case G.HEART:
      heart(out, ctx, palm, scale, roll);
      break;
    case G.COMET:
      comet(out, ctx, tip, time);
      break;
    case G.BEAM:
      beam(out, ctx, tip, time);
      break;
    case G.CORE:
      core(out, ctx, palm, time);
      break;
    case G.ORBIT:
      orbit(out, ctx, palm, scale, roll, time);
      break;
    case G.RING:
      ring(out, ctx, palm, time);
      break;
    case G.VORTEX:
      vortex(out, ctx, palm, roll, time);
      break;
    case G.IDLE:
    default:
      idle(out, ctx, palm, time);
      break;
  }

  // Sebaran (jari terbuka) dibiarkan melewati tepi layar, jadi jangan
  // diperkecil lagi di sini; formasi lain tetap diskalakan agar utuh.
  if (!ctx.noClamp) fitInside(out, count, ctx);
  return out;
}

/**
 * Formasi digambar dalam satuan dunia dengan ukuran yang enak di layar lebar,
 * jadi di ponsel portrait (bingkai jauh lebih sempit) bentuk seperti hati atau
 * cincin bisa melebar keluar layar. Skala seragam sekitar titik nol menjaga
 * bentuk tetap utuh: kalau kelopak terlebar melewati bingkai, semuanya
 * diperkecil dengan faktor yang sama.
 */
function fitInside(out, count, ctx) {
  const limit = (ctx.bounds && ctx.bounds.w ? ctx.bounds.w : 3.6) * 0.9;
  let maxX = 0;
  for (let i = 0; i < count; i++) {
    const ax = Math.abs(out[i * 3]);
    if (ax > maxX) maxX = ax;
  }
  if (maxX <= limit || maxX === 0) return;
  const k = limit / maxX;
  for (let i = 0; i < count; i++) {
    out[i * 3] *= k;
    out[i * 3 + 1] *= k;
  }
}

function heart(out, ctx, palm, scale, roll) {
  const { count, time } = ctx;
  // Denyut "lub-dub" sekarang milik gestur hati (dulu di genggam). main.js
  // menghitung ctx.beat per frame supaya geometri, cahaya, dan bloom serempak.
  const beat = ctx.beat == null ? heartbeat(time) : ctx.beat;
  const pulse = 1 + 0.05 * Math.sin(time * 3.1) + 0.16 * beat;
  const tilt = Math.sin(time * 0.9) * 0.06;
  const S = 2.05 * scale * pulse;

  for (let i = 0; i < count; i++) {
    const t = rand(i, 1) * TAU;
    const b = heartPoint(t);
    // Bias toward the outline so the silhouette reads clearly, with a softer fill.
    const r = 0.45 + 0.55 * Math.pow(rand(i, 2), 0.28);
    const jitter = 0.04 + 0.05 * rand(i, 3);
    let x = b.x * r * S + (rand(i, 4) - 0.5) * jitter;
    let y = b.y * r * S + (rand(i, 5) - 0.5) * jitter;
    const thickness = 0.45 * (1 - r * 0.55);
    const z = (rand(i, 6) - 0.5) * thickness + Math.sin(time * 2 + i) * 0.02;

    const p = rotZ({ x, y, z }, roll * 0.45 + tilt);
    set(out, i, palm.x + p.x, palm.y + 0.05 + p.y, palm.z + p.z);
  }
}

function comet(out, ctx, tip, time) {
  const { count, trail } = ctx;
  const pts = trail && trail.length ? trail : null;

  if (!pts || pts.length < 2) {
    // Not enough movement yet: a breathing puff around the fingertip.
    for (let i = 0; i < count; i++) {
      const a = i * GOLDEN + time * 2.2;
      const rr = 0.08 + 0.35 * Math.pow(rand(i, 1), 0.6) * (0.8 + 0.2 * Math.sin(time * 3 + i));
      set(
        out,
        i,
        tip.x + Math.cos(a) * rr,
        tip.y + Math.sin(a) * rr,
        tip.z + Math.sin(a * 1.7 + time) * rr * 0.5
      );
    }
    return;
  }

  const n = pts.length;
  for (let i = 0; i < count; i++) {
    const u = i / Math.max(1, count - 1);
    const t = Math.pow(u, 1.25); // 0 = kepala (baru), 1 = ujung ekor (lama)
    const s = (1 - t) * (n - 1);
    const i0 = Math.min(n - 1, Math.floor(s));
    const i1 = Math.min(n - 1, i0 + 1);
    const f = s - i0;
    const a = pts[i0];
    const b = pts[i1];

    const px = a.x + (b.x - a.x) * f;
    const py = a.y + (b.y - a.y) * f;
    const pz = a.z + (b.z - a.z) * f;

    // Sparkle cloud widest at the head, tapering into the tail.
    const head = Math.pow(1 - t, 1.7);
    const r = 0.008 + 0.26 * head * (0.5 + 0.5 * rand(i, 1));
    const ang = i * GOLDEN * 3.1 + time * (2.4 + 2.5 * (1 - t));
    const wob = 0.35 + 0.65 * head;
    const ox = Math.cos(ang) * r * wob;
    const oy = Math.sin(ang) * r * wob;
    const oz = Math.sin(ang * 1.7 + 1.3) * r * 0.55;

    set(out, i, px + ox, py + oy + Math.sin(time * 2 + i * 0.7) * 0.02, pz + oz);
  }
}

function beam(out, ctx, tip, time) {
  const { count } = ctx;
  const dir = normalize(ctx.tipDir || { x: 0, y: 1, z: 0 });
  const upRef = Math.abs(dir.y) > 0.95 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  const right = normalize(cross(dir, upRef));
  const up = normalize(cross(right, dir));

  // Jaga berkas tetap di dalam bingkai. Tanpa ini, jari yang menunjuk ke atas
  // melempar hampir semua kelopak keluar layar dan berkasnya cuma tampak
  // sebagai gumpalan terpotong di tepi atas.
  const b = ctx.bounds || { w: 16, h: 9 };
  const camZ = ctx.camZ || 6.6;
  const halfH = Math.tan((42 * Math.PI) / 360) * camZ;
  const halfW = halfH * (b.w / Math.max(1, b.h));
  const limX = halfW * 0.84;
  const limY = halfH * 0.88;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const axisRoom = (d, o, lim) => (Math.abs(d) < 1e-4 ? Infinity : (d > 0 ? (lim - o) / d : (-lim - o) / d));
  const room = (ox, oy, oz) =>
    Math.max(0.4, Math.min(axisRoom(dir.x, ox, limX), axisRoom(dir.y, oy, limY), axisRoom(dir.z, oz, 2.6)));

  let ox = clamp(tip.x, -limX, limX);
  let oy = clamp(tip.y, -limY, limY);
  let oz = clamp(tip.z, -2.6, 2.6);
  // Kalau ruang di depan ujung jari pendek (mis. jari menunjuk ke langit-langit),
  // tarik titik awalnya ke belakang supaya berkas tetap punya panjang yang utuh.
  const want = 3.4;
  const short = want - room(ox, oy, oz);
  if (short > 0) {
    const back = Math.min(short, 2.4);
    ox = clamp(ox - dir.x * back, -limX, limX);
    oy = clamp(oy - dir.y * back, -limY, limY);
    oz = clamp(oz - dir.z * back, -2.6, 2.6);
  }
  const len = Math.min(want, room(ox, oy, oz) * 0.96);

  for (let i = 0; i < count; i++) {
    const t = Math.pow(rand(i, 1), 0.55); // more petals near the finger
    const dist = 0.08 + t * len;
    const spread = 0.05 + 0.42 * Math.pow(t, 0.85);
    // Slight helix that widens with distance.
    const ang = i * GOLDEN + time * 3.4 - t * 4.6;
    const r = spread * (0.55 + 0.65 * rand(i, 2));
    const px = ox + dir.x * dist + right.x * Math.cos(ang) * r + up.x * Math.sin(ang) * r;
    const py = oy + dir.y * dist + right.y * Math.cos(ang) * r + up.y * Math.sin(ang) * r;
    const pz = oz + dir.z * dist + right.z * Math.cos(ang) * r + up.z * Math.sin(ang) * r;
    set(out, i, px, py + Math.sin(time * 2 + i) * 0.02, pz);
  }
}

function core(out, ctx, palm, time) {
  const { count } = ctx;
  // Genggam = napas, bukan denyut: kelopak di sekeliling inti mengembang lalu
  // mengempis dalam satu gelombang kosinus yang halus. ctx.breath (0..1)
  // dihitung main.js per frame; hitung sendiri bila fungsi ini dipakai lepas.
  const breath = ctx.breath == null ? breathing(time) : ctx.breath;
  // 0.50 saat kempis -> 1.00 saat mengembang penuh. Amplitudo besar tapi mulus
  // adalah yang membuat genggam terasa bernapas, bukan berdenyut.
  const R = 0.5 + 0.5 * breath;
  const rot = time * 0.5;
  const shimmer = 0.02 + 0.05 * breath;
  const haloR = 1.02 + 0.32 * breath;

  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count;
    const y = 1 - 2 * u;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = i * GOLDEN + rot;
    const shell = 0.88 + 0.2 * rand(i, 1) + shimmer * Math.sin(time * 6 + i);
    // 12% debu halo mengorbit tepat di luar inti dan ikut mengembang.
    const halo = rand(i, 4) < 0.12;
    const rr = halo ? haloR + rand(i, 5) * 0.4 : R * shell;
    const x = Math.cos(theta) * radius * rr;
    const z = Math.sin(theta) * radius * rr;
    const yy = y * rr + (halo ? Math.sin(time * 2 + i) * 0.08 : 0);
    set(out, i, palm.x + x, palm.y + yy, palm.z + z);
  }
}

function orbit(out, ctx, palm, scale, roll, time) {
  const { count } = ctx;
  // "Sakura menyebar": ledakan kelopak dari inti. Sebaran ini sengaja melewati
  // tepi layar supaya terasa lepas (ctx.noClamp -> tidak dijepit bingkai), dan
  // bentuknya radial murni, bukan isi persegi: sisi lurus plus jepitan bingkai
  // itulah yang sebelumnya membuat sebaran terbaca seperti kotak.
  const b = ctx.bounds || { w: 3.6, h: 2.2 };
  // bounds diukur pada bidang asal; kelopak duduk di z < 0 (lebih dekat kamera),
  // jadi bidang pandang di kedalaman itu justru lebih sempit -> radius dikoreksi
  // turun, bukan naik, supaya ledakannya tidak melebar tanpa kendali.
  const depth = Math.max(0.78, 1 - 0.9 / Math.max(1.5, ctx.camZ || 6));
  const grow = 0.94 + 0.06 * (scale || 1);
  // Radius mengikuti bingkai (1.35 x half extent): keempat tepi jelas terlewati
  // dan sudut layar tetap kosong, persis sebaran ledakan. Faktor yang sama untuk
  // x dan y supaya di layar tegak tidak jadi gepeng dan tidak menghambur terlalu
  // jauh sampai setengah kelopak terbuang di luar pandangan.
  const RX = (b.w || 2.4) * 1.35 * grow * depth;
  const RY = (b.h || 2.2) * 1.35 * grow * depth;

  for (let i = 0; i < count; i++) {
    // Sudut disebar dengan golden angle (tidak pernah bergaris), radius diakar
    // supaya kerapatan merata per luas, lalu ujungnya ditarik ke tepi supaya
    // intinya lapang dan yang paling jauh terasa meledak keluar layar.
    const a = i * GOLDEN * 1.6 + (rand(i, 61) - 0.5) * 0.9;
    const u = Math.sqrt(0.04 + 0.96 * rand(i, 67));
    const r = u * (0.45 + 0.55 * u);
    const x = Math.cos(a) * RX * r;
    const y = Math.sin(a) * RY * r;
    const rr = Math.hypot(x / RX, y / RY);
    const z = (rand(i, 1) - 0.5) * 1.6 - 0.5 * rr;
    const p = rotZ({ x, y, z }, roll * 0.12);
    // Sedikit di atas pusat telapak: tangan yang rendah tetap punya ruang
    // ledakan ke bawah tanpa mendorong seluruh sebaran turun.
    set(out, i, palm.x * 0.18 + p.x, palm.y * 0.1 + p.y + (b.h || 2.2) * 0.02, p.z);
  }
}

function ring(out, ctx, palm, time) {
  const { count } = ctx;
  const R = 1.02;
  const tube = 0.2;

  for (let i = 0; i < count; i++) {
    if (i % 7 === 0) {
      // Sparkles orbiting outside the halo.
      const a = i * GOLDEN + time * 1.4;
      const rr = 1.45 + rand(i, 1) * 0.45;
      set(
        out,
        i,
        palm.x + Math.cos(a) * rr,
        palm.y + Math.sin(a) * rr * 0.85,
        palm.z + Math.sin(a * 2) * 0.25
      );
      continue;
    }
    const u = (i / count) * TAU + time * 0.25;
    const v = i * GOLDEN * 1.7 + time * 0.8;
    const rTube = tube * (0.35 + 0.65 * rand(i, 2));
    const x = (R + Math.cos(v) * rTube) * Math.cos(u);
    const y = (R + Math.cos(v) * rTube) * Math.sin(u);
    const z = Math.sin(v) * rTube * 1.6 + Math.sin(u * 3 + time) * 0.03;
    const p = rotZ({ x, y, z }, Math.sin(time * 0.7) * 0.1);
    set(out, i, palm.x + p.x, palm.y + p.y, palm.z + p.z);
  }
}

function vortex(out, ctx, palm, roll, time) {
  const { count } = ctx;
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const y = (t - 0.5) * 3.5;
    const radius = 0.16 + 1.0 * (1 - t) * (0.55 + 0.45 * rand(i, 1));
    const a = t * 20 + time * 2.6 + (i % 2 ? Math.PI : 0);
    const x = Math.cos(a) * radius;
    const z = Math.sin(a) * radius * 0.55;
    const p = rotZ({ x, y: y + Math.sin(time + i * 0.2) * 0.04, z }, roll * 0.2);
    set(out, i, palm.x + p.x, palm.y + p.y, palm.z + p.z);
  }
}

/**
 * Idle = planet Saturnus yang standby di tengah halaman.
 *
 * Saat menunggu tangan tidak ada telapak untuk diikuti, jadi formasi ini
 * sengaja mengabaikan `palm`: 62% kelopak membentuk piringan cincin yang miring
 * (dengan celah Cassini), sisanya bola planet yang berputar pelan. Skalanya
 * mengikuti sisi pendek bingkai supaya utuh di layar lebar maupun tegak.
 */
function idle(out, ctx, palm, time) {
  const { count } = ctx;
  const b = ctx.bounds || { w: 3.6, h: 2.2 };
  // Diameter cincin dibatasi porsi lebar layar: 50% di layar lebar, 78% di
  // ponsel portrait supaya Saturnus tidak mengecil jadi gumpalan di tengah.
  const ringFill = b.w >= b.h * 1.15 ? 0.5 : 0.78;
  const fit = Math.max(0.3, Math.min(1.05, (ringFill * b.w) / 2.1, b.h / 2.6));
  const tilt = 0.52; // ~30°, cukup miring untuk terbaca sebagai piringan
  // Rotasi planet dan cincin berhenti saat pengguna memilih gerak minimal;
  // bentuk Saturnusnya sendiri tetap utuh.
  const calm = typeof ctx.calm === 'number' ? ctx.calm : 1;
  const spin = time * 0.1 * calm;
  const planetR = 1.0 * fit;
  const ringIn = 1.34 * fit;
  const gapIn = 1.54 * fit; // celah Cassini
  const gapOut = 1.66 * fit;
  const ringOut = 2.1 * fit;
  // Sedikit di atas titik tengah: tepi depan cincin turun, dan bagian bawah
  // layar tidak boleh terasa terpotong.
  const cy = b.h * 0.1;

  for (let i = 0; i < count; i++) {
    let x;
    let y;
    let z;

    if (rand(i, 71) < 0.62) {
      // Cincin: dua pita radius dengan celah di antaranya, kepadatan merata
      // per luas (sqrt), bukan menumpuk di tepi dalam.
      const outerBand = rand(i, 73) < 0.58;
      const r0 = outerBand ? gapOut : ringIn;
      const r1 = outerBand ? ringOut : gapIn;
      const r = Math.sqrt(r0 * r0 + rand(i, 72) * (r1 * r1 - r0 * r0));
      const a = rand(i, 74) * TAU + spin * (1.7 - 0.6 * (r / ringOut));
      const lz = Math.sin(a) * r;
      const thin = (rand(i, 75) - 0.5) * 0.05 * fit;
      x = Math.cos(a) * r;
      y = -lz * Math.sin(tilt) + thin;
      z = lz * Math.cos(tilt);
    } else {
      // Bola planet: cangkang tebal supaya tengahnya terisi, tepi lebih padat.
      const v = rand(i, 76) * 2 - 1;
      const phi = rand(i, 77) * TAU + spin * 2.1;
      const shell = 0.72 + 0.28 * Math.sqrt(rand(i, 78));
      const rad = Math.sqrt(Math.max(0, 1 - v * v)) * planetR * shell;
      x = Math.cos(phi) * rad;
      y = v * planetR * shell;
      z = Math.sin(phi) * rad;
    }

    set(out, i, x, cy + y + Math.sin(time * 0.6 + i * 0.31) * 0.015, z);
  }
}

/** Screen-space heart test helper, also used by the UI preview. */
export function heartSample(t) {
  return heartPoint(t);
}
