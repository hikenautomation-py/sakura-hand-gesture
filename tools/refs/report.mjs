import { readFileSync } from 'node:fs';
import { classify, T } from '../../src/gestures.js';
const data = JSON.parse(readFileSync(new URL('./landmarks.json', import.meta.url), 'utf8'));
for (const e of data) {
  const lm = e.landmarks.map(({ x, y, z }) => ({ x, y, z }));
  const aspect = e.width / e.height;
  const r = classify(lm, aspect);
  const m = r.metrics;
  console.log(e.src, '->', r.id, 'score', r.score.toFixed(2));
  console.log('  ext', m.ext.map(Number).join(''), 'straight', m.straight.map(v => v.toFixed(2)).join(' '));
  console.log('  pinch', m.pinch.toFixed(3), 'indexReach', m.indexReach.toFixed(2), 'thumbReach', m.thumbReach.toFixed(2), 'thumbOut', m.thumbOut.toFixed(2), 'thumbIndexGap', m.thumbIndexGap.toFixed(2), 'twoFingerGap', m.twoFingerGap.toFixed(2));
  console.log('  crossOver', m.crossOver.toFixed(3), 'indexPalmAngle', m.indexPalmAngle.toFixed(1));
}
console.log('thresholds', T);
