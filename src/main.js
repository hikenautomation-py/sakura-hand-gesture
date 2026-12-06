import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { G, GESTURE_INFO, classify, GestureStabilizer, heartCoreMargin } from './gestures.js';
import { buildFormation, breathing, heartbeat, verticalExtent } from './formations.js';
import { SakuraField } from './petals.js';
import { HandTracker, DemoHand, SkeletonOverlay } from './hand.js';
import { CameraPreview } from './preview.js';
import { UI } from './ui.js';
import { TeachPanel } from './teachpanel.js';

const params = new URLSearchParams(location.search);
// Pengguna yang meminta gerak minimal tetap dapat inti yang bernapas dan hati
// yang berdenyut (itu isi app), tapi kelopak berhenti melayang dan berputar
// sendiri. Dicek per frame supaya perubahan setting langsung terasa.
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const ORDER = [G.IDLE, G.ORBIT, G.COMET, G.HEART, G.BEAM, G.CORE, G.RING, G.VORTEX];
const CYCLE = [G.ORBIT, G.COMET, G.HEART, G.BEAM, G.RING, G.CORE, G.VORTEX];

const ui = new UI();
// Panel "ajari gestur": merekam contoh pose dan menggantikan tebakan classifier
// saat gestur yang mirip (genggam vs love) sering tertukar.
const teach = new TeachPanel({ onToast: (msg) => ui.showToast(msg) });
const canvas = document.getElementById('scene');
const video = document.getElementById('cam');

const clean = params.get('nogui') === '1' || params.get('clean') === '1';
if (clean) document.body.classList.add('clean');

let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: true,
    powerPreference: 'high-performance',
  });
} catch (err) {
  ui.setIntroNote('WebGL tidak tersedia di browser ini. Coba Chrome/Edge/Firefox terbaru.', true);
  throw err;
}

renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 80);
camera.position.set(0, 0.05, 6.6);
camera.lookAt(0, 0, 0);

scene.add(new THREE.HemisphereLight(0xffe6f2, 0x1c0a20, 1.45));

const key = new THREE.DirectionalLight(0xfff0f6, 1.9);
key.position.set(3.2, 4.4, 6.2);
scene.add(key);

const rim = new THREE.DirectionalLight(0xff7db8, 1.1);
rim.position.set(-4, -2.5, -3.5);
scene.add(rim);

const core = new THREE.PointLight(0xff5fa8, 22, 16, 2);
core.position.set(0, 0, 2.4);
scene.add(core);

const mobile = window.matchMedia('(max-width: 760px)').matches;
const countParam = parseInt(params.get('n') || '', 10);
const COUNT = Number.isFinite(countParam) ? Math.max(200, Math.min(9000, countParam)) : mobile ? 1500 : 2800;

const field = new SakuraField(scene, { count: COUNT });
field.snap = false;

const skeleton = new SkeletonOverlay(scene);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.62,
  0.9,
  0.52
);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const tracker = new HandTracker(video);
const demo = new DemoHand();
const stabilizer = new GestureStabilizer();
const camOverlay = document.getElementById('camOverlay');
const cameraPreview = camOverlay ? new CameraPreview(video, camOverlay) : null;
const pauseBtn = document.getElementById('pauseBtn');
const pauseText = document.getElementById('pauseText');

// Debug hook: dipakai untuk verifikasi otomatis (browser/devtools).
window.__sakura = {
  ui,
  field,
  skeleton,
  tracker,
  demo,
  stabilizer,
  cameraPreview,
  teach,
  camera,
  composer,
  get gesture() {
    return gesture;
  },
  get paused() {
    return paused;
  },
};

let mode = 'demo';
let forced = null;
let gesture = G.IDLE;
let gestureScore = 0;
let autoCycle = params.get('cycle') !== '0';
let showPreview = params.get('preview') !== '0';
let showSkeleton = params.get('skel') === '1';
let flash = 0;
let lastBeat = 0;
let cameraBusy = false;
let cycleIndex = 0;
let lastCycle = 0;
let lastGesture = null;
let statusTimer = 0;
let fpsTimer = 0;
let fpsFrames = 0;
let lastTime = 0;
let animTime = 0;
let paused = false;
let detectAccum = 0;
let ambigLevel = 0;
let ambigAt = 0;

ui.buildDock(selectGesture, clearOverride, () => teach.toggle());
ui.setGesture(G.IDLE, 0);
ui.setActive(G.IDLE, false);
ui.setIntroNote(
  window.isSecureContext
    ? 'Video diproses sepenuhnya di perangkatmu. Tidak ada yang diunggah.'
    : 'Kamera butuh http://localhost atau https. Jalankan lewat server lokal untuk mengaktifkannya.'
);

if (params.get('demo') === '1' || params.get('g')) ui.hideIntro();

const startKey = params.get('g');
const startForced = startKey && (GESTURE_INFO[startKey] ? startKey : ORDER.find((id) => GESTURE_INFO[id].key === startKey));
if (startForced && GESTURE_INFO[startForced]) {
  forced = startForced;
  gesture = startForced;
  lastGesture = startForced;
  ui.setGesture(startForced, 1);
  ui.setActive(startForced, true);
}

function selectGesture(id) {
  forced = id;
  // lastGesture sengaja TIDAK dikosongkan: loop memakai perbandingannya untuk
  // melepas "boom" saat formasi berganti dari inti (genggam -> jari dibuka).
  applyGesture(id, 1);
  ui.showToast(`${GESTURE_INFO[id].name} · manual, tekan A untuk otomatis`);
}

function clearOverride() {
  forced = null;
  lastCycle = performance.now();
  ui.showToast(mode === 'real' ? 'Mode otomatis: ikuti gerak tanganmu' : 'Mode otomatis: demo berganti sendiri');
}

function applyGesture(id, score) {
  if (gesture !== id) flash = 1;
  gesture = id;
  gestureScore = score;
  ui.setGesture(id, score);
  ui.setActive(id, !!forced);
  field.setFormation(id);
}

function cameraMessage(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Izin kamera ditolak. Buka lewat ikon kamera di address bar, izinkan, lalu coba lagi.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'Tidak ada kamera yang bisa dipakai. Mode demo tetap jalan tanpa kamera.';
  }
  if (name === 'NotReadableError') {
    return 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi itu lalu coba lagi.';
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return 'Browser ini tidak mendukung akses kamera. Jalankan lewat http://localhost atau https.';
  }
  return `Kamera gagal dinyalakan: ${err?.message || err}. Pastikan halaman dibuka lewat http://localhost, bukan file://.`;
}

async function enableCamera() {
  if (cameraBusy || mode === 'real') return;
  cameraBusy = true;
  ui.setCameraLoading(true, 'Menyalakan…');
  ui.setIntroNote('Menyiapkan kamera dan model hand tracking…');
  ui.setStatus('Menyalakan kamera…', 'warn');

  try {
    await tracker.start((msg) => {
      ui.setIntroNote(msg);
      ui.setStatus(msg, 'warn');
    });
    mode = 'real';
    forced = null;
    lastGesture = null;
    stabilizer.force(G.IDLE, performance.now());
    ui.hideIntro();
    ui.setIntroNote('Video diproses sepenuhnya di perangkatmu. Tidak ada yang diunggah.');
    ui.setCameraLoading(false);
    ui.showPreview(showPreview);
    ui.setStatus('Kamera siap · angkat tanganmu', 'ok');
    ui.showToast('Angkat tanganmu ke kamera');
  } catch (err) {
    console.error(err);
    const msg = cameraMessage(err);
    ui.setIntroNote(msg, true);
    ui.setStatus('Kamera tidak aktif', 'err');
    ui.showToast('Kamera gagal dinyalakan. Mode demo tetap jalan');
    tracker.stop();
    ui.setCameraLoading(false);
    ui.setCameraLabel('Coba Lagi');
  } finally {
    cameraBusy = false;
  }
}

function enterDemo() {
  if (mode === 'demo') return;
  mode = 'demo';
  forced = null;
  // Lepas device-nya, bukan cuma di-pause: kalau cuma track.enabled=false,
  // tab yang ditinggal di mode demo tetap mengunci kamera untuk app lain.
  tracker.releaseDevice();
  stabilizer.force(G.IDLE, performance.now());
  ui.showPreview(false);
  ui.setStatus('Mode demo · kamera dilepas', '');
  ui.showToast('Mode demo: kamera dimatikan, tekan D untuk menyalakan lagi');
}

async function resumeCamera() {
  ui.setIntroNote('Menyalakan kamera…');
  ui.setStatus('Menyalakan kamera…', 'warn');
  try {
    await tracker.acquire((msg) => {
      ui.setIntroNote(msg);
      ui.setStatus(msg, 'warn');
    });
    mode = 'real';
    forced = null;
    lastGesture = null;
    stabilizer.force(G.IDLE, performance.now());
    ui.hideIntro();
    ui.showPreview(showPreview);
    ui.setStatus('Kamera aktif', 'ok');
  } catch (err) {
    console.error(err);
    ui.setIntroNote(cameraMessage(err), true);
    ui.setStatus('Kamera tidak aktif', 'err');
    ui.showToast('Kamera gagal dinyalakan. Mode demo tetap jalan');
    tracker.releaseDevice();
  }
}

async function toggleMode() {
  if (mode === 'real') enterDemo();
  else if (tracker.live) {
    mode = 'real';
    forced = null;
    tracker.setPaused(false);
    ui.hideIntro();
    ui.showPreview(showPreview);
    ui.setStatus('Kamera aktif', 'ok');
  } else if (tracker.started && !cameraBusy) {
    cameraBusy = true;
    try {
      await resumeCamera();
    } finally {
      cameraBusy = false;
    }
  } else if (!cameraBusy) {
    await enableCamera();
  }
}

function bindKeys() {
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // Panel "ajari gestur" sedang terbuka: kuncinya milik panel.
    if (teach.open) return;
    const k = e.key.toLowerCase();

    // Escape menutup kartu pembuka, sama seperti tombol demo.
    if (k === 'escape' && ui.introVisible()) {
      ui.hideIntro();
      return;
    }

    if (k >= '0' && k <= '7') {
      const id = ORDER[Number(k)];
      if (id) selectGesture(id);
      return;
    }
    if (k === 'a' || k === 'escape') {
      clearOverride();
      return;
    }
    if (k === 'd') {
      toggleMode();
      return;
    }
    if (k === 'h') {
      showSkeleton = !showSkeleton;
      ui.showToast(`Kerangka tangan ${showSkeleton ? 'aktif' : 'mati'}`);
      return;
    }
    if (k === 'c') {
      showPreview = !showPreview;
      ui.showPreview(showPreview && mode === 'real');
      ui.showToast(`Pratinjau kamera ${showPreview ? 'aktif' : 'mati'}`);
      return;
    }
    if (k === 'p') setPaused(!paused);
  });
}

// Gerak ambien tidak berhenti sendiri, jadi sediakan jeda eksplisit (tombol
// dan tombol P). Fase animasi dibekukan, bukan di-reset.
function setPaused(next) {
  paused = next;
  if (pauseBtn) {
    pauseBtn.setAttribute('aria-pressed', String(paused));
    pauseText.textContent = paused ? 'Lanjut' : 'Jeda';
  }
  ui.showToast(paused ? 'Animasi dijeda' : 'Animasi jalan lagi');
}

function onDetect(now, dt) {
  return tracker.update(now, camera, dt, (lm, aspect) => {
    const res = classify(lm, aspect);
    teach.observe(res);
    const id = forced || stabilizer.update(res.id, now);
    if (id !== gesture || Math.abs(res.score - gestureScore) > 0.12) {
      applyGesture(id, res.score);
    }
    // Live "your hand is on the love ⇄ genggam line" hint (see heartCoreMargin).
    ambigLevel = heartCoreMargin(res.metrics);
    ambigAt = now;
  });
}

function halfExtents() {
  const h = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
  return { h, w: h * camera.aspect };
}

/**
 * Jepit setiap target ke bingkai sesudah formasinya dihitung.
 *
 * Ring, pusaran, berkas, dan comet memperkirakan radiusnya dari ruang yang
 * tersedia, tetapi di ponsel portrait sisa beberapa kelopak tetap lewat tepi
 * kiri maupun kanan. Batas di sini ikut kedalaman: kelopak yang lebih dekat ke
 * kamera tampil lebih lebar, jadi ruangnya menyusut sebanding supaya yang
 * terjepit tidak terlihat menempel garis bingkai.
 *
 * @param {Float32Array} targets posisi x,y,z per kelopak
 * @param {number} count jumlah kelopak
 * @param {{w:number,h:number}} e setengah lebar dan tinggi pandang
 */
function clampToFrame(targets, count, e) {
  const camZ = camera.position.z;
  for (let i = 0; i < count * 3; i += 3) {
    const near = THREE.MathUtils.clamp((camZ - targets[i + 2]) / camZ, 0.6, 1);
    const lx = (e.w - 0.14) * near;
    const ly = (e.h - 0.14) * near;
    targets[i] = THREE.MathUtils.clamp(targets[i], -lx, lx);
    targets[i + 1] = THREE.MathUtils.clamp(targets[i + 1], -ly, ly);
  }
}

function animate(now) {
  requestAnimationFrame(animate);

  if (!lastTime) lastTime = now;
  const dt = Math.min(0.05, Math.max(0.0005, (now - lastTime) / 1000));
  lastTime = now;
  // Waktu animasi diakumulasi terpisah dari jam dinding: saat dijeda, seluruh
  // gerak (napas, denyut, drift, putaran Saturnus) berhenti di fase yang sama.
  if (!paused) animTime += dt;
  const time = animTime;
  // Langkah simulasi nol saat dijeda: posisi kelopak, sorot, dan kilau ikut
  // membeku, bukan hanya fase kosinusnya.
  const step = paused ? 0 : dt;

  let source = demo;
  if (mode === 'real') {
    source = tracker;
    if (!paused) {
      detectAccum += dt;
      if (detectAccum >= 1 / 32) {
        onDetect(now, detectAccum);
        detectAccum = 0;
      }
      gesture = forced || stabilizer.decay(now);
      ui.setAmbiguity(now - ambigAt < 350 ? ambigLevel : 0);
    }
  } else {
    demo.update(now, step);
    ui.setAmbiguity(0);
    if (!paused && !forced && autoCycle && now - lastCycle > 6400) {
      lastCycle = now;
      cycleIndex = (cycleIndex + 1) % CYCLE.length;
      applyGesture(CYCLE[cycleIndex], 1);
    }
  }

  skeleton.update(source, showSkeleton);

  // 2D skeleton drawn straight onto the detected hand in the camera preview.
  if (cameraPreview) {
    if (mode === 'real' && showPreview) cameraPreview.draw(tracker.previewLM, tracker.aspect);
    else cameraPreview.clear();
  }

  const e = halfExtents();
  // Margin tepi harus ikut mengecil di layar sempit: offset dunia 2.6 unit lebih
  // besar dari setengah lebar pandang ponsel (375 px), sehingga jepitan lama
  // justru mengunci tangan di luar bingkai dan inti sakura terpotong.
  const mx = Math.min(2.6, e.w * 0.55);
  const px = THREE.MathUtils.clamp(source.palm.x, -e.w + mx, e.w - mx);
  // Digeser naik sedikit supaya tidak menempel di tepi bawah, lalu dijepit
  // memakai jangkauan vertikal formasi itu sendiri: hati, ring, dan pusaran
  // hampir setinggi layar sehingga harus tetap di tengah, sedangkan formasi
  // kecil bebas mengikuti tangan. Tanpa ini ujung formasi besar terpotong.
  const my = Math.min(1.7, e.h * 0.55);
  const pyRaw =
    THREE.MathUtils.clamp(source.palm.y, -e.h + my, e.h - Math.min(1.6, e.h * 0.5)) +
    e.h * 0.12;
  const room = THREE.MathUtils.clamp(e.h - verticalExtent(gesture) - 0.28, 0, 1.3);
  const py = THREE.MathUtils.clamp(pyRaw, -room, room);

  // Genggam = napas: satu gelombang kosinus halus yang membesar lalu mengecil.
  // Denyut "lub-dub" pindah ke gestur hati, jadi tiap gestur punya satu ritme.
  const breath = gesture === G.CORE ? breathing(time, 4.6) : 0;
  const beat = gesture === G.HEART ? heartbeat(time, 54) : 0;

  // Urutan yang diminta: genggam -> inti bernapas -> jari dibuka -> "boom"
  // menyebar. Ledakannya dilepas tepat saat formasi berganti dari inti.
  // Denyut hanya milik gestur hati. Di gestur lain nilainya 0, kalau tidak
  // seluruh layar tetap berdenyut dan sebaran terbaca menggumpal di tengah.
  const glowBeat = beat;

  if (lastGesture && gesture !== lastGesture) {
    const bursting = lastGesture === G.CORE && (gesture === G.ORBIT || gesture === G.HEART);
    field.boom(px, py, bursting ? 1 : 0.5);
    if (bursting) flash = 1;
  } else if (glowBeat > 0.55 && lastBeat <= 0.55) {
    flash = Math.max(flash, 0.28); // setiap "lub" ikut menyalakan bloom, secukupnya
  }
  lastBeat = beat;
  lastGesture = gesture;

  const ctx = {
    count: field.count,
    time,
    palm: { x: px, y: py, z: source.palm.z, scale: 1 },
    indexTip: { x: source.indexTip.x, y: source.indexTip.y, z: source.indexTip.z },
    tipDir: { x: source.tipDir.x, y: source.tipDir.y, z: source.tipDir.z },
    trail: source.trail,
    roll: source.roll,
    bounds: e,
    camZ: camera.position.z,
    beat: glowBeat,
    breath,
    // Halo mengikuti pusat formasi: telapak, kecuali saat standby (Saturnus).
    glowAt: gesture === G.IDLE ? { x: 0, y: e.h * 0.1 * 0.6 } : { x: px * 0.6, y: py * 0.6 },
    // Sebaran (jari terbuka) sengaja melewati tepi layar supaya ledakannya
    // terasa lepas. Hanya formasi ini yang bebas dari jepitan bingkai.
    noClamp: gesture === G.ORBIT,
    coreFocus: gesture === G.CORE || gesture === G.HEART ? 1 : 0,
    calm: reduceMotion.matches ? 0 : 1,
  };

  buildFormation(gesture, field.targets, ctx);
  // Jari terbuka = ledakan keluar layar; semua formasi lain tetap dijepit.
  if (gesture !== G.ORBIT) clampToFrame(field.targets, field.count, e);
  field.update(step, time, ctx, camera);

  core.position.x += (px * 0.7 - core.position.x) * Math.min(1, step * 2.4);
  core.position.y += (py * 0.7 - core.position.y) * Math.min(1, step * 2.4);

  flash = Math.max(0, flash - step * 1.9);
  // Saat inti mengembang, kelopak memenuhi cakram lebih tebal sehingga bloom
  // menumpuk dan inti tampak putih menyilaukan. Karena itu kekuatan bloom
  // diturunkan dan ambangnya dinaikkan mengikuti napas: hanya kelopak paling
  // terang yang masih berpendar.
  bloom.strength = 0.56 + flash * 0.5 + glowBeat * 0.2 - 0.2 * breath;
  bloom.threshold = 0.58 + 0.12 * breath;

  // Cahaya di telapak ikut ritme gesturnya: bernapas saat genggam, berdenyut
  // saat hati. Di gestur lain diredupkan supaya sebaran tidak punya "inti"
  // palsu di tengah layar.
  core.intensity =
    gesture === G.CORE ? 18 - 9 * breath : gesture === G.HEART ? 8 + 9 * beat : 3;

  if (mode === 'real' && tracker.started) {
    statusTimer += dt;
    if (statusTimer > 0.7) {
      statusTimer = 0;
      ui.setStatus(
        tracker.hasHand ? 'Kamera aktif · tangan terdeteksi' : 'Kamera aktif · cari tangan',
        tracker.hasHand ? 'ok' : 'warn'
      );
    }
  }

  fpsFrames++;
  fpsTimer += dt;
  if (fpsTimer >= 0.5) {
    ui.setFps(Math.round(fpsFrames / fpsTimer));
    fpsFrames = 0;
    fpsTimer = 0;
  }

  composer.render(dt);
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h);
  composer.setSize(w, h);
}
window.addEventListener('resize', resize);
resize();

ui.onCamera(() => enableCamera());
ui.onDemo(() => {
  ui.hideIntro();
  enterDemo();
});
bindKeys();

// Tombol jeda untuk mouse, sentuh, dan keyboard (fokus lalu Enter).
if (pauseBtn) pauseBtn.addEventListener('click', () => setPaused(!paused));

if (mode === 'demo' && !forced) {
  lastCycle = performance.now();
  applyGesture(CYCLE[0], 1);
}

if (mode === 'demo') {
  ui.setStatus(forced ? 'Demo · gestur dikunci' : 'Mode demo · kamera dilepas', forced ? 'warn' : '');
}

if (mode === 'real') tracker.setPaused(false);

// Jangan tinggalkan kamera terkunci: lepas device saat tab ditutup, di-reload,
// atau di-navigate. Tanpa ini, tab yang ditinggal terbuka bisa bikin app lain
// gagal menyalakan kamera dengan NotReadableError.
const releaseOnExit = () => tracker.stop();
window.addEventListener('pagehide', releaseOnExit);
window.addEventListener('beforeunload', releaseOnExit);

requestAnimationFrame(animate);
