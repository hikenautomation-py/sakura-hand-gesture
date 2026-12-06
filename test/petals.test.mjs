import test from 'node:test';
import assert from 'node:assert/strict';

// petals.js builds a glow sprite from a 2d canvas at construction time, so a
// minimal canvas stub is enough to exercise the physics headlessly.
const grad = { addColorStop() {} };
globalThis.document = {
  createElement: () => ({
    width: 0,
    height: 0,
    getContext: () => ({ createRadialGradient: () => grad, fillRect() {}, fillStyle: null }),
  }),
};

const THREE = await import('three');
const { SakuraField } = await import('../src/petals.js');

function field(count = 8) {
  const f = new SakuraField(new THREE.Scene(), { count });
  return f;
}

const place = (f, i, x, y) => {
  f.pos[i * 3] = x;
  f.pos[i * 3 + 1] = y;
  f.pos[i * 3 + 2] = 0;
};

test('boom throws every petal away from the blast origin', () => {
  const f = field(4);
  place(f, 0, 2, 0);
  place(f, 1, -2, 0);
  place(f, 2, 0, 2);
  place(f, 3, 0, -2);

  f.boom(0, 0, 1);

  assert.ok(f.vel[0] > 0, `petal on +x should be pushed +x, got ${f.vel[0]}`);
  assert.ok(f.vel[3] < 0, `petal on -x should be pushed -x, got ${f.vel[3]}`);
  assert.ok(f.vel[7] > 0, `petal on +y should be pushed +y, got ${f.vel[7]}`);
  assert.ok(f.vel[10] < 0, `petal on -y should be pushed -y, got ${f.vel[10]}`);
  // Depth only gets a small jitter, so the burst still reads in the screen plane.
  for (const i of [0, 1]) {
    const speed = Math.hypot(f.vel[i * 3], f.vel[i * 3 + 1]);
    assert.ok(Number.isFinite(f.vel[i * 3 + 2]));
    assert.ok(Math.abs(f.vel[i * 3 + 2]) < speed * 0.35, 'depth jitter should stay minor');
  }
});

test('a stronger boom is faster, and the petals fan out instead of moving as one', () => {
  const soft = field(1);
  const hard = field(1);
  place(soft, 0, 2, 0);
  place(hard, 0, 2, 0);

  soft.boom(0, 0, 0);
  hard.boom(0, 0, 1);

  const speed = (f) => Math.hypot(f.vel[0], f.vel[1]);
  assert.ok(speed(hard) > speed(soft), `${speed(soft)} -> ${speed(hard)}`);
  assert.ok(speed(soft) > 0, 'even a power-0 boom should nudge the swarm');
});

test('petals sitting exactly on the blast origin still get a finite direction', () => {
  const f = field(6);
  for (let i = 0; i < 6; i++) place(f, i, 1, 1);

  f.boom(1, 1, 1);

  const angles = new Set();
  for (let i = 0; i < 6; i++) {
    const vx = f.vel[i * 3];
    const vy = f.vel[i * 3 + 1];
    assert.ok(Number.isFinite(vx) && Number.isFinite(vy), `non-finite velocity at ${i}`);
    assert.ok(Math.hypot(vx, vy) > 0, `petal ${i} was left behind`);
    angles.add(Math.round(Math.atan2(vy, vx) * 4));
  }
  assert.ok(angles.size > 1, 'overlapping petals should not all fly the same way');
});

test('boom is repeatable for a given layout', () => {
  const a = field(4);
  const b = field(4);
  for (const f of [a, b]) {
    for (let i = 0; i < 4; i++) place(f, i, i + 1, 1);
    f.boom(0, 0, 0.7);
  }
  assert.deepEqual(Array.from(a.vel), Array.from(b.vel));
});
