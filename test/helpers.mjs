/**
 * Shared test fixtures.
 *
 * Builds a synthetic 21-landmark hand in palm-relative units (y up, palm size
 * ~0.62), then normalises it the way MediaPipe does: x divided by the frame
 * aspect ratio.
 */
export function makeHand({
  curls = [1, 1, 1, 1, 1],
  angles = [0, 0, 0, 0, 0],
  thumbPinch = null,
  aspect = 1,
} = {}) {
  const pts = new Array(21);

  const wrist = { x: 0, y: 0, z: 0 };
  pts[0] = wrist;

  // Thumb: 1 CMC, 2 MCP, 3 IP, 4 TIP (classifier straightness uses 2-3-4).
  const thumbCurl = curls[0];
  const thumb = [
    { x: -0.18, y: 0.12 },
    { x: -0.34, y: 0.24 },
    { x: -0.46, y: 0.38 },
    { x: -0.52, y: 0.52 },
  ];
  thumb.forEach((p, i) => {
    const bend = i * thumbCurl * 0.5;
    pts[i + 1] = {
      x: p.x + Math.sin(bend) * 0.1 * i,
      y: p.y - Math.cos(bend) * 0.06 * i * thumbCurl,
      z: 0,
    };
  });

  const fingers = [
    { idx: [5, 6, 7, 8], base: { x: -0.3, y: 0.62 }, seg: [0.3, 0.18, 0.14] },
    { idx: [9, 10, 11, 12], base: { x: -0.1, y: 0.64 }, seg: [0.33, 0.2, 0.15] },
    { idx: [13, 14, 15, 16], base: { x: 0.1, y: 0.6 }, seg: [0.3, 0.19, 0.14] },
    { idx: [17, 18, 19, 20], base: { x: 0.3, y: 0.52 }, seg: [0.24, 0.15, 0.12] },
  ];

  fingers.forEach((f, fi) => {
    const curl = curls[fi + 1];
    const angle = angles[fi + 1] || 0;
    let a = angle;
    let p = { x: f.base.x, y: f.base.y };
    pts[f.idx[0]] = { x: p.x, y: p.y, z: 0 };
    f.seg.forEach((len, si) => {
      a += curl * 0.95;
      p = { x: p.x - Math.sin(a) * len, y: p.y + Math.cos(a) * len };
      pts[f.idx[si + 1]] = { x: p.x, y: p.y, z: 0 };
    });
  });

  if (thumbPinch !== null) {
    const target = pts[8];
    pts[4] = { x: target.x + thumbPinch, y: target.y, z: 0 };
    pts[3] = { x: pts[4].x - 0.06, y: pts[4].y - 0.06, z: 0 };
  }

  return pts.map((p) => ({ x: 0.5 + (p.x * 0.5) / aspect, y: 0.5 - p.y * 0.5, z: 0 }));
}

/** No curl: every finger extended. */
export const straight = [0, 0, 0, 0, 0];

/** Fully curled: a closed fist. */
export const curled = [1, 1, 1, 1, 1];

/**
 * A finger heart: thumb tip on index tip, other three fingers curled, index
 * half-extended so its tip sits away from the palm.
 */
export const heartCurls = [1, 0.5, 1, 1, 1];
