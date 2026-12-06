/**
 * Skeleton overlay for the camera preview.
 *
 * MediaPipe hands back landmarks normalized to the *whole* video frame. The
 * <video> is displayed with object-fit: cover inside a fixed 4:3 box, so the
 * overlay has to repeat that crop (and the CSS mirror) before drawing, or the
 * lines drift away from the hand as soon as the aspect ratios differ.
 */

const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

// Fingertips get a bigger dot so the pose reads at a glance.
const TIPS = new Set([4, 8, 12, 16, 20]);

export class CameraPreview {
  constructor(video, canvas) {
    this.video = video;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 0;
    this.h = 0;
    this.dpr = 0;
    this.resize();
  }

  /** Match the backing store to the CSS box; cheap no-op when nothing moved. */
  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
  }

  clear() {
    if (!this.w || !this.h) return;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * @param {Array<{x:number,y:number}>} lm normalized landmarks (21)
   * @param {number} aspect video width / height
   */
  draw(lm, aspect) {
    // Track layout changes even when no hand is in frame, so a later hand is
    // drawn at the right scale instead of inheriting a stale backing store.
    this.resize();
    if (!lm || lm.length < 21) {
      this.clear();
      return;
    }
    const { ctx, w, h, dpr } = this;
    if (w < 2 || h < 2) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // object-fit: cover, in "video units" where height = 1.
    const vw = aspect && aspect > 0 ? aspect : 16 / 9;
    const scale = Math.max(w / vw, h);
    const ox = (w - vw * scale) / 2;
    const oy = (h - scale) / 2;
    const px = (i) => ox + lm[i].x * vw * scale;
    const py = (i) => oy + lm[i].y * scale;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Bones: warm pink gradient plus a soft bloom, matching the petal palette.
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, 'rgba(255, 214, 235, 0.95)');
    grad.addColorStop(1, 'rgba(255, 104, 172, 0.9)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(1.6, Math.min(3.4, w * 0.009));
    ctx.shadowColor = 'rgba(255, 95, 168, 0.85)';
    ctx.shadowBlur = Math.max(6, w * 0.026);

    ctx.beginPath();
    for (const [a, b] of BONES) {
      ctx.moveTo(px(a), py(a));
      ctx.lineTo(px(b), py(b));
    }
    ctx.stroke();

    // Joints.
    ctx.shadowBlur = Math.max(4, w * 0.016);
    for (let i = 0; i < 21; i++) {
      const tip = TIPS.has(i);
      ctx.beginPath();
      ctx.arc(px(i), py(i), Math.max(1.7, w * (tip ? 0.011 : 0.0062)), 0, Math.PI * 2);
      ctx.fillStyle = tip ? '#ffe9f4' : '#ffb2d5';
      ctx.fill();
    }

    ctx.shadowBlur = 0;
  }
}
