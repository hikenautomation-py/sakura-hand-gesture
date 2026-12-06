import * as THREE from 'three';
import { FilesetResolver, HandLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';

const TAU = Math.PI * 2;
const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

/**
 * Common shape returned by both the real tracker and the demo hand.
 * All vectors are in world space on the z=0 plane (plus landmark depth).
 */
class HandSource {
  constructor() {
    this.palm = new THREE.Vector3();
    this.palmTarget = new THREE.Vector3();
    this.indexTip = new THREE.Vector3();
    this.indexTipTarget = new THREE.Vector3();
    this.indexPip = new THREE.Vector3();
    this.tipDir = new THREE.Vector3(0, 1, 0);
    this.landmarks = Array.from({ length: 21 }, () => new THREE.Vector3());
    this.rawLandmarks = Array.from({ length: 21 }, () => new THREE.Vector3());
    this.hasHand = false;
    this.roll = 0;
    this.visibility = 0;
    this.trail = [];
    this.aspect = 16 / 9;
  }

  pushTrail(nowMs, x, y, z) {
    const last = this.trail[this.trail.length - 1];
    if (last) {
      const dx = x - last.x;
      const dy = y - last.y;
      const dz = z - last.z;
      if (dx * dx + dy * dy + dz * dz < 0.00006) return;
    }
    this.trail.push({ x, y, z, t: nowMs });
    if (this.trail.length > 160) this.trail.shift();
  }

  pruneTrail(nowMs, maxAge = 1500) {
    while (this.trail.length && nowMs - this.trail[0].t > maxAge) this.trail.shift();
  }
}

/** Smooth, mirrored world-space mapping of MediaPipe landmarks. */
export class HandTracker extends HandSource {
  constructor(video) {
    super();
    this.video = video;
    this.landmarker = null;
    this.lastTimestamp = -1;
    this.started = false;
    this.paused = false;
    this.smoothing = 0.55;
    this.lastSeen = 0;
    this.tmp = new THREE.Vector3();
    /** Raw normalized landmarks (video space) for the 2D skeleton overlay. */
    this.previewLM = null;
  }

  /**
   * Kamera kadang masih "sibuk" beberapa ratus ms setelah aplikasi/tab lain
   * melepasnya. Permintaan pertama pakai resolusi ideal; kalau gagal karena
   * perangkat tidak terbaca, coba sekali lagi dengan permintaan lebih sederhana.
   */
  async openStream(onProgress = () => {}) {
    const requests = [
      {
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 60 },
        },
      },
      { audio: false, video: { width: { ideal: 960 }, height: { ideal: 540 } } },
    ];

    for (let i = 0; i < requests.length; i++) {
      try {
        return await navigator.mediaDevices.getUserMedia(requests[i]);
      } catch (err) {
        const busy =
          err?.name === 'NotReadableError' ||
          err?.name === 'AbortError' ||
          err?.name === 'TrackStartError';
        if (!busy || i === requests.length - 1) throw err;
        onProgress('Kamera masih dipakai proses lain, mencoba lagi…');
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
    }

    throw new Error('Kamera tidak bisa dibuka');
  }

  /** Buka kamera dan pasang ke elemen video (tanpa memuat model). */
  async acquire(onProgress = () => {}) {
    onProgress('Meminta akses kamera…');
    const stream = await this.openStream(onProgress);
    this.video.srcObject = stream;
    await this.video.play();
    this.aspect = this.video.videoWidth / this.video.videoHeight || 16 / 9;
    return stream;
  }

  /** Kamera asli sedang live? (track belum di-stop) */
  get live() {
    const stream = this.video.srcObject;
    return !!stream && stream.getTracks().some((t) => t.readyState === 'live');
  }

  async start(onProgress = () => {}) {
    await this.acquire(onProgress);

    onProgress('Memuat model hand tracking…');
    const fileset = await FilesetResolver.forVisionTasks('./vendor/mediapipe/wasm');

    const options = {
      baseOptions: {
        modelAssetPath: './models/hand_landmarker.task',
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    };

    try {
      this.landmarker = await HandLandmarker.createFromOptions(fileset, options);
    } catch (err) {
      console.warn('GPU delegate failed, falling back to CPU.', err);
      options.baseOptions.delegate = 'CPU';
      this.landmarker = await HandLandmarker.createFromOptions(fileset, options);
    }

    onProgress('Siap');
    this.started = true;
    return this;
  }

  /** Lepas kamera (LED mati) tapi model tetap termuat, dipakai saat masuk mode demo. */
  releaseDevice() {
    const stream = this.video.srcObject;
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      this.video.srcObject = null;
    }
    this.paused = false;
    this.hasHand = false;
    this.visibility = 0;
    this.previewLM = null;
    this.landmarks.forEach((v) => v.set(0, 0, 0));
  }

  stop() {
    this.releaseDevice();
    this.landmarker?.close?.();
    this.landmarker = null;
    this.started = false;
  }

  /**
   * Cheaply suspend the camera (LED off) without tearing down the model, so
   * switching back to tracking does not reload the 8 MB task file.
   */
  setPaused(paused) {
    this.paused = !!paused;
    const stream = this.video.srcObject;
    if (!stream) return;
    for (const track of stream.getTracks()) track.enabled = !this.paused;
    if (this.paused) {
      this.hasHand = false;
      this.visibility = 0;
      this.video.pause();
    } else {
      this.video.play().catch(() => {});
    }
  }

  /** World-space intersection of an NDC ray with the z=0 plane. */
  unproject(lm, camera, out) {
    const x = 1 - 2 * lm.x; // mirror the selfie view
    const y = 1 - 2 * lm.y;
    this.tmp.set(x, y, 0.5).unproject(camera);
    const dir = this.tmp.sub(camera.position).normalize();
    const t = -camera.position.z / dir.z;
    out.copy(camera.position).addScaledVector(dir, t);
    return out;
  }

  update(nowMs, camera, dt, onResult = () => {}) {
    if (!this.started || this.paused || !this.landmarker || this.video.readyState < 2) return false;

    let result;
    try {
      const ts = Math.max(nowMs, this.lastTimestamp + 1);
      this.lastTimestamp = ts;
      result = this.landmarker.detectForVideo(this.video, ts);
    } catch (err) {
      console.warn('detectForVideo failed', err);
      return false;
    }

    const lm = result?.landmarks?.[0];
    if (!lm) {
      if (this.hasHand && nowMs - this.lastSeen > 450) {
        this.hasHand = false;
        this.visibility = 0;
        this.previewLM = null;
      }
      return false;
    }

    this.visibility = Math.min(1, this.visibility + dt * 6);
    this.hasHand = true;
    this.lastSeen = nowMs;
    this.previewLM = lm;
    this.aspect = this.video.videoWidth / this.video.videoHeight || this.aspect;

    for (let i = 0; i < 21; i++) {
      this.unproject(lm[i], camera, this.rawLandmarks[i]);
    }

    // Adaptive smoothing: fast movement stays responsive, still hands are calm.
    const alpha = clamp01(this.smoothing * (1 - Math.exp(-dt * 24)) * 4);
    for (let i = 0; i < 21; i++) {
      const target = this.rawLandmarks[i];
      const cur = this.landmarks[i];
      if (this.visibility < 0.2) cur.copy(target);
      else cur.lerp(target, Math.min(0.95, alpha + cur.distanceTo(target) * 1.5));
    }

    const l = this.landmarks;
    this.palm.copy(l[0]).add(l[5]).add(l[9]).add(l[13]).add(l[17]).multiplyScalar(0.2);
    this.indexTip.copy(l[8]);
    this.indexPip.copy(l[6]);
    this.tipDir.copy(l[8]).sub(l[6]).normalize();

    const dx = l[17].x - l[5].x;
    const dy = l[17].y - l[5].y;
    const targetRoll = Math.atan2(dy, dx);
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 8);

    this.pushTrail(nowMs, this.indexTip.x, this.indexTip.y, this.indexTip.z);
    this.pruneTrail(nowMs);

    onResult(lm, this.aspect);
    return true;
  }
}

/**
 * Camera-free hand used for demos, screenshots and when no webcam exists.
 * Moves along a slow lissajous path with a circling fingertip.
 */
export class DemoHand extends HandSource {
  constructor() {
    super();
    this.hasHand = true;
    this.visibility = 1;
    this.t = 0;
  }

  update(nowMs, dt) {
    this.t += dt;
    const t = this.t;

    const px = 1.0 * Math.sin(t * 0.38);
    const py = 0.25 + 0.45 * Math.sin(t * 0.61 + 1.1);
    this.palm.set(px, py, 0);

    const ix = px + 0.95 * Math.sin(t * 1.35);
    const iy = py + 0.72 + 0.4 * Math.sin(t * 1.9 + 0.4);
    const iz = 0.15 * Math.sin(t * 0.9);
    this.indexTip.set(ix, iy, iz);

    this.indexPip.set(ix - this.tipDir.x * 0.1, iy - 0.12, iz);
    this.tipDir.copy(this.indexTip).sub(this.indexPip).normalize();

    this.roll = 0.25 * Math.sin(t * 0.5);

    // Cheap skeletal hand so the overlay still has something to draw.
    const dir = new THREE.Vector3().copy(this.indexTip).sub(this.palm).normalize();
    const side = new THREE.Vector3(-dir.y, dir.x, 0).normalize();
    this.landmarks[0].copy(this.palm);
    for (let f = 0; f < 5; f++) {
      const base = 1 + f * 4;
      const spread = (f - 2) * 0.11;
      const tipF = this.palm
        .clone()
        .addScaledVector(dir, 0.42)
        .addScaledVector(side, spread);
      for (let j = 0; j < 4; j++) {
        const q = j / 3;
        this.landmarks[base + j].lerpVectors(this.palm, tipF, 0.25 + q * 0.75);
      }
    }
    this.landmarks[8].copy(this.indexTip);

    this.hasHand = true;
    this.visibility = 1;
    this.pushTrail(nowMs, this.indexTip.x, this.indexTip.y, this.indexTip.z);
    this.pruneTrail(nowMs);
    return true;
  }
}

/** Glowing 21-point wireframe of the tracked hand. */
export class SkeletonOverlay {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);

    const geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(21 * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));

    const lineIndices = [];
    for (const [a, b] of CONNECTIONS) lineIndices.push(a, b);
    geo.setIndex(lineIndices);

    this.lineMat = new THREE.LineBasicMaterial({
      color: 0xffb9d6,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.lines = new THREE.LineSegments(geo, this.lineMat);
    this.lines.frustumCulled = false;
    this.group.add(this.lines);

    const pointGeo = new THREE.BufferGeometry();
    pointGeo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.pointMat = new THREE.PointsMaterial({
      color: 0xff8ec2,
      size: 0.035,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(pointGeo, this.pointMat);
    this.points.frustumCulled = false;
    this.group.add(this.points);
  }

  update(hand, visible) {
    const show = visible && hand.hasHand;
    this.group.visible = show;
    if (!show) return;

    for (let i = 0; i < 21; i++) {
      const p = hand.landmarks[i];
      this.positions[i * 3] = p.x;
      this.positions[i * 3 + 1] = p.y;
      this.positions[i * 3 + 2] = p.z - 0.02;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.position.needsUpdate = true;
    const pulse = 0.26 + 0.12 * Math.sin(performance.now() * 0.003);
    this.lineMat.opacity = pulse;
  }
}
