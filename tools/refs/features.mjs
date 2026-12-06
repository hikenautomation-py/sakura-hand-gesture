import { readFileSync } from 'node:fs';
const data = JSON.parse(readFileSync(new URL('./landmarks.json', import.meta.url), 'utf8'));

function vec(a, b, aspect) { return { x: (b.x - a.x) * aspect, y: b.y - a.y, z: (b.z - a.z) * aspect }; }
function len(v) { return Math.hypot(v.x, v.y, v.z); }
function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function cross2(a, b) { return a.x * b.y - a.y * b.x; }
function angle(a, b) { return (Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (len(a) * len(b))))) * 180 / Math.PI); }
function perp(p, a, b, aspect) {
  const d = vec(a, b, aspect), r = vec(a, p, aspect);
  const ux = d.x / len(d), uy = d.y / len(d);
  return Math.abs(cross2({ x: ux, y: uy }, r));
}
function pointSeg(p, a, b, aspect) {
  const ab = vec(a, b, aspect), ap = vec(a, p, aspect);
  const t = Math.max(0, Math.min(1, dot(ap, ab) / (dot(ab, ab) || 1)));
  return len({ x: ap.x - ab.x * t, y: ap.y - ab.y * t, z: ap.z - ab.z * t });
}

for (const e of data) {
  const lm = e.landmarks, aspect = e.width / e.height;
  const palm = (len(vec(lm[5], lm[17], aspect)) + len(vec(lm[0], lm[9], aspect))) / 2;
  const P = (v) => (v / palm).toFixed(2);
  const thumb = vec(lm[2], lm[4], aspect);
  const index = vec(lm[5], lm[8], aspect);
  const wristToIndexMcp = vec(lm[0], lm[5], aspect);
  const sideIndexTip = cross2(thumb, vec(lm[2], lm[8], aspect));
  const sideIndexMcp = cross2(thumb, vec(lm[2], lm[5], aspect));
  const sideThumbTip = cross2(index, vec(lm[5], lm[4], aspect));
  const sideThumbCmc = cross2(index, vec(lm[5], lm[1], aspect));
  console.log('==', e.src, 'palm', palm.toFixed(3));
  console.log(' angle thumb->index', angle(thumb, index).toFixed(1));
  console.log(' angle index bend (wristMCP vs MCPTIP)', angle(wristToIndexMcp, index).toFixed(1));
  console.log(' perp indexTIP to thumb axis (palm)', P(perp(lm[8], lm[2], lm[4], aspect)));
  console.log(' perp thumbTIP to index axis (palm)', P(perp(lm[4], lm[5], lm[8], aspect)));
  console.log(' dist thumbTIP to index chain', P(pointSeg(lm[4], lm[5], lm[8], aspect)));
  console.log(' side flip thumb axis', Math.sign(sideIndexMcp), Math.sign(sideIndexTip));
  console.log(' side flip index axis', Math.sign(sideThumbCmc), Math.sign(sideThumbTip));
  console.log(' tip dists: t4-i8', P(len(vec(lm[4], lm[8], aspect))), 't4-i7', P(len(vec(lm[4], lm[7], aspect))), 't4-i6', P(len(vec(lm[4], lm[6], aspect))));
  console.log(' index tip beyond thumb tip along thumb axis', P(dot(vec(lm[4], lm[8], aspect), { x: thumb.x / len(thumb), y: thumb.y / len(thumb), z: thumb.z / len(thumb) })));
  console.log(' thumb tip above wrist (palm)', P(lm[0].y - lm[4].y));
}
