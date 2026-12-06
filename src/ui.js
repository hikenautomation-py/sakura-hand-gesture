import { G, GESTURE_INFO } from './gestures.js';

/**
 * Gesture glyphs as inline SVG icons (stroke = currentColor), so the dock,
 * the gesture card and the intro list all stay crisp and themeable.
 */
const svg = (body) =>
  `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const ICONS = {
  // 待機 : open hand, waiting for one to enter the frame.
  [G.IDLE]: svg(`
    <path d="M8.3 20.4v-7.9a1.6 1.6 0 0 1 3.2 0v2.8" />
    <path d="M11.5 15.3V7.3a1.6 1.6 0 0 1 3.2 0v8" />
    <path d="M14.7 15.3V9.3a1.6 1.6 0 0 1 3.2 0v6.6c0 3-2.1 5.4-5.1 5.4h-1.2a4 4 0 0 1-3.2-1.6l-2.8-3.8a1.55 1.55 0 0 1 2.5-1.8l1.3 1.5" />`),
  // 花冠 : ring of petals.
  [G.ORBIT]: svg(`
    <circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none" />
    <circle cx="12" cy="6.3" r="2.5" />
    <circle cx="17.4" cy="10.2" r="2.5" />
    <circle cx="15.3" cy="16.7" r="2.5" />
    <circle cx="8.7" cy="16.7" r="2.5" />
    <circle cx="6.6" cy="10.2" r="2.5" />`),
  // 花吹雪 : comet with a three-strand tail.
  [G.COMET]: svg(`
    <circle cx="16.7" cy="12" r="3.2" fill="currentColor" stroke="none" />
    <path d="M12.4 9.3 4 5.2M11.8 12H3M12.4 14.7 4 18.8" />`),
  // 恋心 : heart.
  [G.HEART]: svg(`
    <path d="M12 19.6c-1.2 0-7-4.1-7-8.5a3.9 3.9 0 0 1 7-2.3 3.9 3.9 0 0 1 7 2.3c0 4.4-5.8 8.5-7 8.5Z" />`),
  // 光条 : beam / star burst.
  [G.BEAM]: svg(`
    <path d="M12 3.4v4M12 16.6v4M3.4 12h4M16.6 12h4M5.9 5.9l2.3 2.3M15.8 15.8l2.3 2.3M18.1 5.9l-2.3 2.3M8.2 15.8l-2.3 2.3" />
    <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />`),
  // 花芯 : solid core inside a dashed halo.
  [G.CORE]: svg(`
    <circle cx="12" cy="12" r="2.9" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="7" stroke-dasharray="2.2 3.4" />`),
  // 輪 : ring.
  [G.RING]: svg(`
    <circle cx="12" cy="12" r="8" />
    <circle cx="12" cy="12" r="4.4" stroke-opacity=".55" />`),
  // 渦 : spiral.
  [G.VORTEX]: svg(`
    <path d="M12 12a1.7 1.7 0 0 1 0 3.4 3.4 3.4 0 0 1 0-6.8 5.1 5.1 0 0 1 0 10.2 6.8 6.8 0 0 1 0-13.6" />`),
  // 自 : auto: closed loop with arrowheads.
  auto: svg(`
    <path d="M20 12a8 8 0 0 1-13.7 5.6M4 12a8 8 0 0 1 13.7-5.6" />
    <path d="M17.9 3.1v3.6h-3.6M6.1 20.9v-3.6h3.6" />`),
  // 調 : fine-tuning: two sliders.
  teach: svg(`
    <path d="M4 8.5h8M16.5 8.5h3.5M4 15.5h3.5M12 15.5h8" />
    <circle cx="14.2" cy="8.5" r="2.1" />
    <circle cx="9.8" cy="15.5" r="2.1" />`),
};

const ORDER = [G.IDLE, G.ORBIT, G.COMET, G.HEART, G.BEAM, G.CORE, G.RING, G.VORTEX];

const HINTS = {
  [G.COMET]: 'dua jari rapat',
  [G.HEART]: 'telunjuk menyilang ibu jari',
  [G.ORBIT]: 'telapak terbuka',
  [G.BEAM]: 'telunjuk menunjuk',
  [G.RING]: 'gestur OK',
  [G.VORTEX]: 'dua jari terbuka',
};

export class UI {
  constructor() {
    this.status = document.getElementById('status');
    this.statusText = document.getElementById('statusText');
    this.preview = document.getElementById('preview');
    this.fps = document.getElementById('fps');
    this.gIcon = document.getElementById('gIcon');
    this.gName = document.getElementById('gName');
    this.gDesc = document.getElementById('gDesc');
    this.gMeter = document.getElementById('gMeter');
    this.dock = document.getElementById('dock');
    this.intro = document.getElementById('intro');
    this.introNote = document.getElementById('introNote');
    this.btnCam = document.getElementById('btnCam');
    this.btnDemo = document.getElementById('btnDemo');
    this.toast = document.getElementById('toast');
    this.gestureList = document.getElementById('gestureList');

    // Disisipkan setelah meter: ruangnya sudah dicadangkan CSS, jadi munculnya
    // tidak menggeser kartu gestur.
    this.gHint = document.createElement('p');
    this.gHint.className = 'g-hint';
    this.gHint.textContent = 'Pose di batas love ⇄ genggam. Tekan T untuk mengajari tanganmu';
    const meterBar = this.gMeter?.closest('.meter') || this.gMeter;
    meterBar?.after(this.gHint);

    this.buttons = new Map();
    this.ambig = null;
    this.autoButton = null;
    this.toastTimer = 0;
    this.lastGesture = null;

    this.buildGestureList();
    // Dialog pembuka sudah tampil di markup, jadi sisa halaman dimatikan
    // sejak awal, bukan setelah user mulai menekan Tab.
    if (this.introVisible()) this.setIntroModal(true);
  }

  buildGestureList() {
    const picks = [G.COMET, G.HEART, G.ORBIT, G.BEAM, G.RING, G.VORTEX];
    for (const id of picks) {
      const info = GESTURE_INFO[id];
      const row = document.createElement('div');
      row.innerHTML = `
        <span>${ICONS[id]}</span>
        <div><b>${info.name}</b><i>${HINTS[id]}</i></div>`;
      this.gestureList.append(row);
    }
  }

  buildDock(onSelect, onAuto, onTeach) {
    for (const id of ORDER) {
      const info = GESTURE_INFO[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.gesture = id;
      btn.dataset.label = info.name;
      btn.innerHTML = ICONS[id];
      btn.setAttribute('aria-label', `${info.name}, tekan ${info.key}`);
      // Delapan tombol ini satu grup pilihan: pembaca layar butuh tahu mana
      // yang sedang aktif, bukan cuma warna pink di layar.
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => onSelect(id));
      this.dock.append(btn);
      this.buttons.set(id, btn);
    }

    const sep = document.createElement('div');
    sep.className = 'dock-sep';
    this.dock.append(sep);

    const auto = document.createElement('button');
    auto.type = 'button';
    auto.dataset.label = 'Otomatis · A';
    auto.innerHTML = ICONS.auto;
    auto.setAttribute('aria-label', 'Kembali ke deteksi otomatis');
    auto.setAttribute('aria-pressed', 'true');
    auto.addEventListener('click', onAuto);
    this.dock.append(auto);
    this.autoButton = auto;

    if (onTeach) {
      const sep = document.createElement('div');
      sep.className = 'dock-sep';
      this.dock.append(sep);

      const teachBtn = document.createElement('button');
      teachBtn.type = 'button';
      teachBtn.className = 'dock-teach';
      teachBtn.dataset.label = 'Ajari Gestur · T';
      teachBtn.innerHTML = ICONS.teach;
      teachBtn.setAttribute('aria-label', 'Buka panel ajari gestur (fine-tuning), tekan T');
      teachBtn.setAttribute('aria-haspopup', 'dialog');
      teachBtn.addEventListener('click', onTeach);
      this.dock.append(teachBtn);
      this.teachButton = teachBtn;
    }
  }

  onCamera(fn) {
    this.btnCam.addEventListener('click', fn);
  }

  onDemo(fn) {
    this.btnDemo.addEventListener('click', fn);
  }

  setStatus(text, state = '') {
    this.statusText.textContent = text;
    this.status.className = `pill ${state}`.trim();
  }

  setCameraLoading(loading, label) {
    this.btnCam.disabled = loading;
    this.btnCam.querySelector('span').textContent = loading ? label || 'Menyalakan…' : 'Nyalakan Kamera';
  }

  /** Ganti label tombol kamera tanpa mengubah status loading (mis. "Coba Lagi"). */
  setCameraLabel(text) {
    this.btnCam.querySelector('span').textContent = text;
  }

  setIntroNote(text, isError = false) {
    this.introNote.textContent = text;
    this.introNote.style.color = isError ? '#ff9aab' : '';
  }

  /**
   * `aria-modal="true"` baru jujur kalau sisa halaman memang tidak bisa
   * disentuh. `inert` mematikan Tab, klik, dan pembaca layar sekaligus, jadi
   * tidak ada tombol di belakang dialog yang bisa dicapai tanpa terlihat.
   */
  setIntroModal(on) {
    for (const el of document.querySelectorAll('.brand, .top-right, #main, #scene')) {
      if (on) el.setAttribute('inert', '');
      else el.removeAttribute('inert');
    }
  }

  hideIntro() {
    this.intro.classList.add('hidden');
    this.setIntroModal(false);
    // Tanpa ini fokus tertinggal di tombol dialog yang sudah tersembunyi.
    const target =
      this.dock.querySelector('button[aria-pressed="true"]') || this.dock.querySelector('button');
    target?.focus();
  }

  showIntro() {
    this.intro.classList.remove('hidden');
    this.setIntroModal(true);
    this.btnCam.focus();
  }

  introVisible() {
    return !this.intro.classList.contains('hidden');
  }

  showPreview(on) {
    this.preview.classList.toggle('on', !!on);
  }

  /**
   * Nudge kalau pose tangan tepat di garis pemisah love ⇄ genggam: di situ
   * aturan saja tidak cukup, user perlu mengajari model (panel T).
  * Aman dipanggil tiap frame, DOM hanya disentuh saat status berubah.
   */
  setAmbiguity(v = 0) {
    const on = v > 0.25;
    if (on === this.ambig) return;
    this.ambig = on;
    this.gHint?.classList.toggle('on', on);
    this.teachButton?.classList.toggle('nudge', on);
  }

  setGesture(id, score = 0) {
    if (!GESTURE_INFO[id]) return;
    if (id !== this.lastGesture) {
      this.lastGesture = id;
      const info = GESTURE_INFO[id];
      this.gIcon.innerHTML = ICONS[id];
      this.gName.textContent = info.name;
      this.gDesc.textContent = info.desc;
    }
    this.setMeter(score);
  }

  setMeter(score) {
    const pct = Math.round(Math.max(0.06, Math.min(1, score)) * 100);
    this.gMeter.style.width = `${pct}%`;
  }

  setActive(id, forced) {
    for (const [gid, btn] of this.buttons) {
      btn.classList.toggle('active', gid === id && !forced);
      // Sorotan visual boleh mengikuti gestur yang sedang terbaca, tapi
      // `aria-pressed` hanya untuk pilihan yang benar-benar dikunci user.
      btn.setAttribute('aria-pressed', forced && gid === id ? 'true' : 'false');
    }
    this.autoButton.classList.toggle('active', !forced);
    this.autoButton.setAttribute('aria-pressed', forced ? 'false' : 'true');
  }

  setFps(value) {
    this.fps.textContent = `${value} fps`;
  }

  showToast(text, ms = 2600) {
    clearTimeout(this.toastTimer);
    this.toast.textContent = text;
    this.toast.classList.add('show');
    this.toastTimer = setTimeout(() => this.toast.classList.remove('show'), ms);
  }
}
