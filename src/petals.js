import * as THREE from 'three';

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
/**
 * Tarik nilai ke dalam -lim..lim tanpa sudut tajam.
 *
 * Dipakai untuk kelopak yang lewat tepi: nilainya ditarik bertahap mulai 88%
 * batas, jadi tidak ada dinding rata yang terlihat di pinggir layar.
 */
function softLimit(v, lim) {
  const knee = 0.88 * lim;
  const a = Math.abs(v);
  if (a <= knee) return v;
  const span = lim - knee;
  return Math.sign(v) * (knee + span * Math.tanh((a - knee) / span));
}

/** Deterministic per-petal random. */
function rand(i, salt = 0) {
  const x = Math.sin(i * 127.1 + salt * 311.7 + 0.25) * 43758.5453123;
  return x - Math.floor(x);
}

function petalGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(0.42, 0.04, 0.46, 0.4);
  s.quadraticCurveTo(0.49, 0.7, 0.27, 0.85);
  s.quadraticCurveTo(0.13, 0.93, 0, 0.74);
  s.quadraticCurveTo(-0.13, 0.93, -0.27, 0.85);
  s.quadraticCurveTo(-0.49, 0.7, -0.46, 0.4);
  s.quadraticCurveTo(-0.42, 0.04, 0, 0);

  const geo = new THREE.ShapeGeometry(s, 6);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // Cup the petal and curl the tip back a little.
    pos.setZ(i, x * x * 0.9 - 0.1 * y * y * y);
  }
  geo.computeVertexNormals();
  return geo;
}

function radialTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.08)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const PALETTE = [
  [1.0, 0.97, 0.98],
  [1.0, 0.9, 0.945],
  [1.0, 0.82, 0.9],
  [1.0, 0.72, 0.84],
  [1.0, 0.6, 0.78],
  [1.0, 0.48, 0.71],
  [0.95, 0.32, 0.6],
];

export class SakuraField {
  constructor(scene, { count = 2600 } = {}) {
    this.count = count;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.targets = new Float32Array(count * 3);
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);

    this.size = new Float32Array(count);
    this.phase = new Float32Array(count);
    this.spin = new Float32Array(count);
    this.tumble = new Float32Array(count);
    this.stiff = new Float32Array(count);
    this.damp = new Float32Array(count);
    this.tilt = new Float32Array(count);
    this.facing = new Float32Array(count);

    const geo = petalGeometry();
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.0,
      side: THREE.DoubleSide,
      emissive: new THREE.Color(0xff6fae),
      emissiveIntensity: 0.24,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;

    const color = new THREE.Color();
    for (let i = 0; i < count; i++) {
      this.size[i] = 0.085 + rand(i, 10) * 0.075;
      this.phase[i] = rand(i, 11) * TAU;
      this.spin[i] = (rand(i, 12) - 0.5) * 1.6;
      this.tumble[i] = (rand(i, 13) - 0.5) * 0.8;
      this.stiff[i] = 7.5 + rand(i, 14) * 6;
      this.damp[i] = 3.0 + rand(i, 15) * 1.6;
      this.tilt[i] = (rand(i, 16) - 0.5) * 1.1;
      this.facing[i] = rand(i, 17);

      const c = PALETTE[Math.floor(rand(i, 18) * PALETTE.length)];
      color.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
      this.mesh.setColorAt(i, color);

      // Start scattered so the first formation "blooms" into place.
      const a = rand(i, 19) * TAU;
      const r = 1.2 + rand(i, 20) * 3.5;
      this.pos[i * 3] = Math.cos(a) * r;
      this.pos[i * 3 + 1] = (rand(i, 21) - 0.5) * 4;
      this.pos[i * 3 + 2] = Math.sin(a) * r * 0.5;
    }
    this.mesh.instanceColor.needsUpdate = true;
    this.group.add(this.mesh);

    this.dummy = new THREE.Object3D();
    this.qAlign = new THREE.Quaternion();
    this.qSpin = new THREE.Quaternion();
    this.qBillboard = new THREE.Quaternion();
    this.qTilt = new THREE.Quaternion();
    this.euler = new THREE.Euler();
    this.dir = new THREE.Vector3();
    this.camQ = new THREE.Quaternion();
    this.time = 0;

    this.buildAmbience(scene);

    this.formation = null;
    this.snap = true;
  }

  buildAmbience(scene) {
    const tex = radialTexture();

    // Slow drifting dust / bokeh.
    const dustCount = 700;
    const dustGeo = new THREE.BufferGeometry();
    const arr = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 18;
      arr[i * 3 + 1] = (Math.random() - 0.5) * 11;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 9 - 2;
    }
    dustGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const dustMat = new THREE.PointsMaterial({
      map: tex,
      color: 0xffc8de,
      size: 0.075,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dust = new THREE.Points(dustGeo, dustMat);
    this.dust.frustumCulled = false;
    scene.add(this.dust);

    // Soft pink glow behind the swarm.
    const glowMat = new THREE.SpriteMaterial({
      map: tex,
      color: 0xff5fa8,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.glow = new THREE.Sprite(glowMat);
    this.glow.scale.set(7, 7, 1);
    this.glow.position.set(0, 0, -2.2);
    scene.add(this.glow);
  }

  /** Current formation id, used for orientation choices. */
  setFormation(id) {
    this.formation = id;
  }

  /**
   * One-shot blast: flings every petal outward from a world point (the hand),
   * so switching formation reads as a "boom" instead of a soft morph. The
   * spring physics in update() then pulls the swarm back into its new target.
   *
   * @param {number} x world x of the blast origin
   * @param {number} y world y of the blast origin
   * @param {number} [power] 0..1, bigger = faster and wider
   */
  boom(x, y, power = 1) {
    const p = Math.min(1, Math.max(0, power));
    const speed = 6 + 8 * p;

    for (let i = 0; i < this.count; i++) {
      const i3 = i * 3;
      let dx = this.pos[i3] - x;
      let dy = this.pos[i3 + 1] - y;
      const len = Math.hypot(dx, dy);

      if (len < 1e-4) {
        // Dead centre of the core: give the petal its own seeded direction.
        const a0 = rand(i, 41) * TAU;
        dx = Math.cos(a0);
        dy = Math.sin(a0);
      } else {
        dx /= len;
        dy /= len;
      }

      // Fan the blast so it opens like a burst, not a clean radius.
      const fan = (rand(i, 42) - 0.5) * (0.7 + 1.3 * p);
      const ca = Math.cos(fan);
      const sa = Math.sin(fan);
      const k = speed * (0.5 + 0.9 * rand(i, 43));

      this.vel[i3] += (dx * ca - dy * sa) * k;
      this.vel[i3 + 1] += (dx * sa + dy * ca) * k;
      this.vel[i3 + 2] += (rand(i, 44) - 0.5) * speed * 0.6;
    }
  }

  update(dt, time, ctx, camera) {
    this.time = time;
    const n = this.count;
    const { pos, vel, targets } = this;
    const t = time;
    // Dua ritme, satu per gestur: denyut "lub-dub" milik hati, napas halus
    // milik genggam. main.js mengirim 0 untuk yang tidak aktif.
    const beat = (ctx && ctx.beat) || 0;
    const breath = (ctx && ctx.breath) || 0;
    // 1 saat inti digenggam, 0 saat tidak. Tanpa ini glow di telapak tetap
    // menyala besar dan membuat "sakura menyebar" terbaca seperti gumpalan.
    const cf = ctx && typeof ctx.coreFocus === 'number' ? ctx.coreFocus : 1;
    // 0 saat pengguna memilih gerak minimal (`prefers-reduced-motion`): kelopak
    // berhenti melayang dan berputar sendiri, tapi formasinya tetap mengikuti
    // tangan dan tetap bernapas/berdenyut karena ritme itu yang jadi isi app.
    const calm = ctx && typeof ctx.calm === 'number' ? ctx.calm : 1;
    const bounds = ctx && ctx.bounds;
    // Sebaran (jari terbuka) boleh keluar layar: jangan ditarik lagi oleh
    // batas lunak di bawah, kalau tidak ledakannya kembali tertahan kotak.
    const noClamp = !!(ctx && ctx.noClamp);
    const camZ = (ctx && ctx.camZ) || 6.6;

    this.camQ.copy(camera.quaternion);
    const motionAlign = this.formation === 'comet' || this.formation === 'beam';

    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      const tx = targets[i3];
      const ty = targets[i3 + 1];
      const tz = targets[i3 + 2];

      let vx = vel[i3];
      let vy = vel[i3 + 1];
      let vz = vel[i3 + 2];
      let px = pos[i3];
      let py = pos[i3 + 1];
      let pz = pos[i3 + 2];

      if (this.snap) {
        px = tx;
        py = ty;
        pz = tz;
        vx = vy = vz = 0;
      } else {
        const k = this.stiff[i];
        const d = this.damp[i];

        // Spring toward target.
        vx += (tx - px) * k * dt;
        vy += (ty - py) * k * dt;
        vz += (tz - pz) * k * dt;

        // Gentle curl drift so the swarm never looks rigid.
        const ph = this.phase[i];
        const drift = 0.35 * calm;
        vx += Math.sin(py * 1.1 + t * 0.7 + ph) * drift * dt;
        vy += Math.sin(pz * 1.3 + t * 0.6 + ph * 1.3) * drift * dt;
        vz += Math.cos(px * 1.2 + t * 0.5 + ph) * drift * dt;

        const dampF = Math.exp(-d * dt);
        vx *= dampF;
        vy *= dampF;
        vz *= dampF;

        const sp = Math.hypot(vx, vy, vz);
        if (sp > 14) {
          const s = 14 / sp;
          vx *= s;
          vy *= s;
          vz *= s;
        }

        px += vx * dt;
        py += vy * dt;
        pz += vz * dt;
      }

      if (bounds && !noClamp) {
        // Target sudah dijepit di main.js, tetapi pusaran dan comet memindahkan
        // target tiap frame sehingga pegas sempat tertinggal di luar bingkai.
        const near = Math.min(1, Math.max(0.6, (camZ - pz) / camZ));
        px = softLimit(px, (bounds.w - 0.1) * near);
        py = softLimit(py, (bounds.h - 0.1) * near);
      }

      pos[i3] = px;
      pos[i3 + 1] = py;
      pos[i3 + 2] = pz;
      vel[i3] = vx;
      vel[i3 + 1] = vy;
      vel[i3 + 2] = vz;

      // Orientation.
      const speed = Math.hypot(vx, vy, vz);
      const wobble = Math.sin(t * 1.4 + this.phase[i]) * 0.45 * calm;
      const angle = this.phase[i] + t * this.spin[i] * calm;

      if (motionAlign && speed > 0.22) {
        this.dir.set(vx, vy, vz).normalize();
        this.qAlign.setFromUnitVectors(UP, this.dir);
        this.qSpin.setFromAxisAngle(UP, angle + wobble);
        this.qBillboard.copy(this.qAlign).multiply(this.qSpin);
      } else {
        // Billboard with a small 3D tilt so petals stay visible and read as 3D.
        this.euler.set(
          Math.sin(t * 0.9 + this.phase[i]) * this.tilt[i],
          Math.cos(t * 0.7 + this.phase[i] * 1.4) * this.tilt[i] * 0.8,
          angle
        );
        this.qTilt.setFromEuler(this.euler);
        this.qBillboard.copy(this.camQ).multiply(this.qTilt);
        if (this.facing[i] < 0.18) {
          // A few petals flip to their back for depth.
          this.qSpin.setFromAxisAngle(UP, Math.PI);
          this.qBillboard.multiply(this.qSpin);
        }
      }

      const s =
        this.size[i] *
        (1 +
          0.18 * Math.sin(t * 2 + this.phase[i]) +
          Math.min(0.35, speed * 0.035) +
          0.16 * beat -
          0.04 * breath);
      this.dummy.position.set(px, py, pz);
      this.dummy.quaternion.copy(this.qBillboard);
      this.dummy.scale.set(s, s, s);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    this.snap = false;

    // Ambience follows the swarm loosely.
    if (ctx && ctx.palm) {
      // Halo lembut di pusat formasi. Saat standby (idle) pusatnya adalah
   // Saturnus di tengah halaman, bukan telapak, jadi main.js mengirim
      // glowAt; kalau tidak ada, telapak seperti sebelumnya.
      const ga = (ctx && ctx.glowAt) || { x: ctx.palm.x * 0.6, y: ctx.palm.y * 0.6 };
      this.glow.position.x += (ga.x - this.glow.position.x) * Math.min(1, dt * 2);
      this.glow.position.y += (ga.y - this.glow.position.y) * Math.min(1, dt * 2);
      // Halo ikut membesar saat mengembang, tapi lihat opacity di bawah:
      // pertumbuhan itu tidak boleh ikut menambah kecerahan.
      const pulse = 1 + 0.05 * Math.sin(t * 2.2) + 0.32 * beat + 0.12 * breath;
      const gs = 7 * pulse * (0.42 + 0.58 * cf);
      this.glow.scale.set(gs, gs, 1);
    }
    this.dust.rotation.y += dt * 0.012;
    this.dust.rotation.x = Math.sin(t * 0.05) * 0.05;
    this.glow.material.opacity =
      0.05 +
      0.09 * cf +
      0.04 * Math.sin(t * 1.7) +
      0.17 * beat -
      0.03 * cf * breath;
    // Ritme di material: kelopak menyala mengikuti denyut (hati) atau napas
    // (genggam), jadi keduanya terbaca dari seberang ruangan.
    this.mesh.material.emissiveIntensity = 0.24 + 0.36 * beat - 0.06 * breath;
  }
}
