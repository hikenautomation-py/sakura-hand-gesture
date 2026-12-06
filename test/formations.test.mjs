import test from 'node:test';
import assert from 'node:assert/strict';
import { G } from '../src/gestures.js';
import { buildFormation, breathing, heartbeat, verticalExtent } from '../src/formations.js';

const IDS = [G.IDLE, G.ORBIT, G.COMET, G.HEART, G.BEAM, G.CORE, G.RING, G.VORTEX];
const COUNT = 600;

function ctx(overrides = {}) {
  return {
    count: COUNT,
    time: 3.5,
    palm: { x: 0.2, y: -0.1, z: 0, scale: 1 },
    indexTip: { x: 0.8, y: 0.7, z: 0 },
    tipDir: { x: 0.2, y: 0.95, z: 0 },
    trail: [
      { x: 0.8, y: 0.7, z: 0, t: 0 },
      { x: 0.6, y: 0.5, z: 0, t: 16 },
      { x: 0.4, y: 0.3, z: 0, t: 33 },
    ],
    roll: 0.1,
    ...overrides,
  };
}

function bbox(out) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < out.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      const v = out[i + a];
      if (v < min[a]) min[a] = v;
      if (v > max[a]) max[a] = v;
    }
  }
  return { min, max, size: max.map((v, i) => v - min[i]) };
}

for (const id of IDS) {
  test(`formation ${id} writes finite targets inside the scene`, () => {
    const out = new Float32Array(COUNT * 3);
    buildFormation(id, out, ctx());
    assert.equal(out.length, COUNT * 3);
    for (let i = 0; i < out.length; i++) {
      assert.ok(Number.isFinite(out[i]), `${id}: non-finite at ${i}`);
      assert.ok(Math.abs(out[i]) < 40, `${id}: runaway value ${out[i]} at ${i}`);
    }
    const b = bbox(out);
    assert.ok(b.size[0] > 0.05 && b.size[1] > 0.05, `${id}: degenerate cloud`);
  });
}

test('heart formation is tall, wide and roughly centred on the palm', () => {
  const out = new Float32Array(COUNT * 3);
  buildFormation(G.HEART, out, ctx());
  const b = bbox(out);
  assert.ok(b.size[0] > 1.2, `heart too narrow: ${b.size[0]}`);
  assert.ok(b.size[1] > 1.2, `heart too short: ${b.size[1]}`);
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  assert.ok(Math.abs(cx - 0.2) < 0.45, `heart off-centre x: ${cx}`);
  assert.ok(Math.abs(cy - (-0.1)) < 0.45, `heart off-centre y: ${cy}`);
});

test('comet formation sits on the finger trail', () => {
  const out = new Float32Array(COUNT * 3);
  buildFormation(G.COMET, out, ctx());
  let near = 0;
  for (let i = 0; i < COUNT; i++) {
    if (Math.hypot(out[i * 3] - 0.8, out[i * 3 + 1] - 0.7) < 1.6) near++;
  }
  assert.ok(near > COUNT * 0.8, `only ${near}/${COUNT} petals near the trail`);
});

test('beam extends along the pointing direction', () => {
  const out = new Float32Array(COUNT * 3);
  buildFormation(G.BEAM, out, ctx());
  const b = bbox(out);
  assert.ok(b.size[1] > b.size[0], 'beam should be longer than it is wide');
});

test('empty trail still yields a usable comet puff', () => {
  const out = new Float32Array(COUNT * 3);
  buildFormation(G.COMET, out, ctx({ trail: [] }));
  const b = bbox(out);
  assert.ok(b.size[0] > 0.2 && b.size[1] > 0.2);
});

test('formations are deterministic for a given time and ctx', () => {
  const a = new Float32Array(COUNT * 3);
  const b = new Float32Array(COUNT * 3);
  buildFormation(G.VORTEX, a, ctx());
  buildFormation(G.VORTEX, b, ctx());
  assert.deepEqual(Array.from(a), Array.from(b));
});

test('heartbeat is a double thump that rests between beats', () => {
  const bpm = 54;
  const period = 60 / bpm;
  const at = (u) => heartbeat(u * period, bpm);

  for (let i = 0; i <= 200; i++) {
    const v = heartbeat((i / 200) * period * 3, bpm);
    assert.ok(v >= 0 && v <= 1, `out of range: ${v}`);
  }

  // Two thumps per period, the second one softer, and a real rest in between.
  assert.ok(at(0.05) > 0.9, `first thump too weak: ${at(0.05)}`);
  assert.ok(at(0.26) > 0.5, `second thump too weak: ${at(0.26)}`);
  assert.ok(at(0.05) > at(0.26), 'first thump should be the stronger one');
  assert.ok(at(0.75) < 0.05, `no rest between beats: ${at(0.75)}`);

  // Periodic: one period later the envelope repeats.
  assert.ok(Math.abs(at(0.05) - heartbeat(0.05 * period + period, bpm)) < 1e-9);
});

test('breathing is a smooth, symmetric swell between 0 and 1', () => {
  assert.ok(breathing(0) < 0.001, `breathing should start empty: ${breathing(0)}`);
  assert.ok(breathing(2.3) > 0.999, `breathing should peak mid-period: ${breathing(2.3)}`);
  assert.ok(Math.abs(breathing(1.15) - 0.5) < 0.01, 'half-way should be half-grown');
  assert.ok(Math.abs(breathing(1.15) - breathing(3.45)) < 1e-9, 'swell and fall must be symmetric');
  for (let i = 0; i <= 200; i++) {
    const v = breathing((i / 200) * 9.2);
    assert.ok(v >= 0 && v <= 1, `out of range: ${v}`);
  }
  // Periodic with the default 4.6 s clock, and never a snap at the wrap.
  assert.ok(Math.abs(breathing(0.7) - breathing(0.7 + 4.6)) < 1e-9);
  assert.ok(Math.abs(breathing(-0.05) - breathing(4.55)) < 1e-9, 'negative time must wrap cleanly');
});

test('the fists core swells on the breath and contracts between breaths', () => {
  const quiet = new Float32Array(COUNT * 3);
  const full = new Float32Array(COUNT * 3);
  buildFormation(G.CORE, quiet, ctx({ breath: 0 }));
  buildFormation(G.CORE, full, ctx({ breath: 1 }));

  const spread = (out) => {
    let sum = 0;
    for (let i = 0; i < COUNT; i++) {
      sum += Math.hypot(out[i * 3] - 0.2, out[i * 3 + 1] + 0.1);
    }
    return sum / COUNT;
  };

  // Napas harus hidup di geometri: kelopak di sekeliling inti benar-benar
  // bergerak keluar-masuk, bukan cuma material yang berubah terang.
  assert.ok(spread(full) > spread(quiet) * 1.6, `core barely breathes: ${spread(quiet)} -> ${spread(full)}`);
});

test('the core falls back to its own breath clock when ctx carries none', () => {
  const out = new Float32Array(COUNT * 3);
  buildFormation(G.CORE, out, ctx({ time: 1.2 }));
  for (let i = 0; i < out.length; i++) assert.ok(Number.isFinite(out[i]));
});

test('the heart beats: geometry pulses with the thump, not between beats', () => {
  const quiet = new Float32Array(COUNT * 3);
  const thump = new Float32Array(COUNT * 3);
  buildFormation(G.HEART, quiet, ctx({ beat: 0 }));
  buildFormation(G.HEART, thump, ctx({ beat: 1 }));

  const spread = (out) => {
    let sum = 0;
    for (let i = 0; i < COUNT; i++) {
      sum += Math.hypot(out[i * 3] - 0.2, out[i * 3 + 1] + 0.1);
    }
    return sum / COUNT;
  };

  assert.ok(spread(thump) > spread(quiet) * 1.1, `heart barely beats: ${spread(quiet)} -> ${spread(thump)}`);
});

test('standby idle is a Saturn: a wide tilted ring around a centred planet', () => {
  const b = { w: 3.6, h: 2.2 };
  const out = new Float32Array(COUNT * 3);
  buildFormation(G.IDLE, out, ctx({ bounds: b }));
  const box = bbox(out);

  // Cincin harus mendominasi lebar, dan sabuknya lebih lebar daripada tinggi.
  assert.ok(box.size[0] > box.size[1] * 1.6, `ring too round: ${box.size[0]} x ${box.size[1]}`);
  // Standby di tengah halaman: telapak tidak boleh menyeret planetnya.
  const cx = (box.min[0] + box.max[0]) / 2;
  assert.ok(Math.abs(cx) < 0.2, `idle not centred: ${cx}`);
  // Sisakan margin bawah supaya tepi depan cincin tidak terasa terpotong.
  assert.ok(box.min[1] > -b.h * 0.82, `idle reaches the bottom edge: ${box.min[1]}`);
  assert.ok(box.max[1] < b.h * 0.82, `idle reaches the top edge: ${box.max[1]}`);
});

test('opening the hand spreads the petals across the whole frame', () => {
  const b = { w: 3.6, h: 2.2 };
  const out = new Float32Array(COUNT * 3);
  buildFormation(G.ORBIT, out, ctx({ bounds: b }));
  const box = bbox(out);
  // Sebaran harus terasa memenuhi bingkai, tetapi tidak boleh melewatinya:
  // dulu orbit sengaja lebih lebar dari layar dan ujungnya terlihat terpotong.
  assert.ok(box.size[0] > b.w * 1.2, `spread too narrow: ${box.size[0]}`);
  assert.ok(box.size[0] <= b.w * 1.8 + 0.01, `spread spills out: ${box.size[0]}`);
  assert.ok(box.size[1] > b.h * 1.2, `spread too short: ${box.size[1]}`);
});

test('every formation stays inside a narrow portrait frame', () => {
  // Ponsel 375x812: setengah lebar bingkai hanya ~1.17 unit, jadi formasi
  // berskala dunia harus mengecil sendiri alih-alih melebar keluar layar.
  const b = { w: 1.17, h: 2.53 };
  for (const id of IDS) {
    const out = new Float32Array(COUNT * 3);
    buildFormation(id, out, ctx({ bounds: b }));
    const box = bbox(out);
    const widest = Math.max(Math.abs(box.min[0]), Math.abs(box.max[0]));
    assert.ok(widest <= b.w * 0.9 + 1e-6, `${id}: widest ${widest.toFixed(2)} overflows ${b.w}`);
  }
});

test('every formation reports a vertical extent that fits the frame', () => {
  // Layar setinggi ~5.07 unit di kamera default (fov 42, z 6.6); setengah
  // tingginya 2.53. Tidak ada formasi yang boleh lebih tinggi dari itu, kalau
  // tidak ujungnya terpotong meski telapak ada di tengah.
  const HALF_H = 2.53;
  for (const id of IDS) {
    const extent = verticalExtent(id);
    assert.ok(Number.isFinite(extent) && extent >= 0, `${id}: extent ${extent}`);
    assert.ok(extent <= HALF_H, `${id}: extent ${extent} taller than the frame`);
  }
  // Formasi raksasa harus dipaksa mendekati tengah, formasi kecil bebas.
  assert.ok(verticalExtent(G.HEART) >= 1.95, 'heart extent must be measured large');
  assert.ok(verticalExtent(G.HEART) > verticalExtent(G.CORE));
});

test('tall formations stay inside the frame when the palm sits at the edge', () => {
  // Tiru jepitan main.js: room = halfH - extent - 0.28, telapak di tepi atas.
  const HALF_H = 2.53;
  const PALM_Y = 1.23; // batas atas setelah clamp lama + offset
  for (const id of [G.HEART, G.RING, G.VORTEX, G.CORE]) {
    const extent = verticalExtent(id);
    const room = Math.max(0, Math.min(1.3, HALF_H - extent - 0.28));
    const py = Math.max(-room, Math.min(room, PALM_Y));
    assert.ok(py + extent <= HALF_H, `${id}: top ${(py + extent).toFixed(2)} clipped`);
    assert.ok(py - extent >= -HALF_H, `${id}: bottom ${(py - extent).toFixed(2)} clipped`);
  }
});
