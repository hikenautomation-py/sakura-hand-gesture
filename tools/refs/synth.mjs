import { makeHand, heartCurls, curled, straight } from '../../test/helpers.mjs';
const cases = {
  heart: { curls: heartCurls, thumbPinch: 0.03 },
  fist: { curls: curled, thumbPinch: 0.03 },
  thumbs: { curls: [1, 1, 1, 1, 1], thumbPinch: null },
  point: { curls: [1, 0, 1, 1, 1] },
  open: { curls: straight },
};
const v = (a, b, s) => ({ x: (b.x - a.x) * s, y: b.y - a.y, z: (b.z - a.z) * s });
const len = (p) => Math.hypot(p.x, p.y, p.z);
const unit = (p) => { const l = len(p) || 1; return { x: p.x / l, y: p.y / l, z: p.z / l }; };
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
for (const [name, opt] of Object.entries(cases)) {
  const lm = makeHand(opt), s = 1;
  const palm = (len(v(lm[5], lm[17], s)) + len(v(lm[0], lm[9], s))) / 2;
  const crossOver = dot(v(lm[4], lm[8], s), unit(v(lm[2], lm[4], s))) / palm;
  const a1 = unit(v(lm[0], lm[5], s)), a2 = unit(v(lm[5], lm[8], s));
  const ang = Math.acos(Math.max(-1, Math.min(1, dot(a1, a2)))) * 180 / Math.PI;
  console.log(name, 'crossOver', crossOver.toFixed(3), 'indexPalmAngle', ang.toFixed(1), 'pinch', (len(v(lm[4], lm[8], s)) / palm).toFixed(3));
}
