import { G, GESTURE_INFO, setGestureModel, getGestureModel } from './gestures.js';
import { GestureTeach, metricsToVector, TEACHABLE } from './teach.js';

const STORE_KEY = 'sakura-gesture-teach-v1';

/** Panel butuh minimal dua label yang diajari sebelum boleh ikut memutuskan. */
const MIN_LABELS = 2;

/** Label yang paling sering tertukar, urutan ini yang paling awal ditampilkan. */
const FOCUS = [G.CORE, G.HEART, G.ORBIT];

/**
 * Panel "ajari gestur" (fine-tuning).
 *
 * Klasifikasi aturan di `gestures.js` sering keliru pada pose yang mirip
 * (genggam vs love). Panel ini merekam contoh nyata dari kamera, menyimpannya
 * di localStorage, lalu menyerahkan modelnya ke `classify()` lewat
 * `setGestureModel()` supaya pose terdekat menang.
 */
export class TeachPanel {
  /**
   * @param {object} [opts]
   * @param {(msg: string, kind?: string) => void} [opts.onToast]
   * @param {(model: object|null) => void} [opts.onModel] dipanggil setiap model berubah
   */
  constructor({ onToast = () => {}, onModel = null } = {}) {
    this.onToast = onToast;
    this.onModel = onModel;
    this.teach = new GestureTeach();
    this.target = FOCUS[0];
    this.open = false;
    this.last = null;

    this.el = null;
    this.listEl = null;
    this.statusEl = null;
    this.targetEl = null;
    this.keysBound = null;

    this.load();
    this.publish();
    this.mount();
    this.bindKeys();
  }

  /** Hitung ulang model yang dipakai classify(). */
  publish() {
    const ids = this.teach.taught();
    const model = ids.length >= MIN_LABELS ? this.teach : null;
    setGestureModel(model);
    if (this.onModel) this.onModel(model);
    return model;
  }

  get active() {
    return getGestureModel() === this.teach;
  }

  /** Jumlah contoh per label, untuk debug/verifikasi. */
  counts() {
    return this.teach.counts();
  }

  get total() {
    return this.teach.total;
  }

  mount() {
    if (this.el) return this.el;

    const box = document.createElement('div');
    box.className = 'teach';
    box.setAttribute('aria-hidden', 'true');

    const head = document.createElement('div');
    head.className = 'teach-head';

    const title = document.createElement('div');
    title.className = 'teach-title';
    title.innerHTML = '<span class="teach-dot"></span>Ajari Gestur';

    const close = document.createElement('button');
    close.className = 'teach-x';
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Tutup panel');
    close.addEventListener('click', () => this.hide());

    head.append(title, close);

    const hint = document.createElement('p');
    hint.className = 'teach-hint';
    hint.textContent =
      'Bentuk pose di depan kamera, tekan Simpan untuk mencatatnya. Ajari minimal dua gestur agar koreksi menggantikan tebakan.';

    const target = document.createElement('div');
    target.className = 'teach-target';

    const list = document.createElement('div');
    list.className = 'teach-list';

    const status = document.createElement('div');
    status.className = 'teach-status';

    const actions = document.createElement('div');
    actions.className = 'teach-actions';

    const save = document.createElement('button');
    save.className = 'teach-btn teach-btn--primary';
    save.type = 'button';
    save.textContent = 'Simpan Contoh';
    save.addEventListener('click', () => this.record());

    const dropTarget = document.createElement('button');
    dropTarget.className = 'teach-btn';
    dropTarget.type = 'button';
    dropTarget.textContent = 'Reset Pilihan';
    dropTarget.addEventListener('click', () => this.resetTarget());

    const dropAll = document.createElement('button');
    dropAll.className = 'teach-btn teach-btn--danger';
    dropAll.type = 'button';
    dropAll.textContent = 'Hapus Semua';
    dropAll.addEventListener('click', () => this.resetAll());

    actions.append(save, dropTarget, dropAll);

    const keys = document.createElement('p');
    keys.className = 'teach-keys';
    keys.innerHTML =
      'Kunci: <b>1–8</b> pilih label · <b>Enter</b> simpan · <b>T</b> buka/tutup panel';

    box.append(head, hint, target, list, status, actions, keys);
    document.body.append(box);

    this.el = box;
    this.listEl = list;
    this.statusEl = status;
    this.targetEl = target;

    this.renderList();
    this.renderStatus();
    return box;
  }

  bindKeys() {
    if (this.keysBound) return;
    this.keysBound = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const k = e.key.toLowerCase();
      if (k === 't') {
        e.preventDefault();
        this.toggle();
        return;
      }
      if (!this.open) return;

      if (k >= '1' && k <= '9') {
        const id = TEACHABLE[Number(k) - 1];
        if (id) {
          this.setTarget(id);
          e.preventDefault();
        }
        return;
      }
      if (e.key === 'Enter') {
        this.record();
        e.preventDefault();
        return;
      }
      if (k === 'x') {
        this.resetTarget();
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', this.keysBound);
  }

  setTarget(id) {
    if (!TEACHABLE.includes(id)) return;
    this.target = id;
    this.renderList();
    this.renderStatus();
  }

  /** Catat contoh dari frame terakhir (metrics pose yang sedang dilihat kamera). */
  record() {
    const last = this.last;
    const id = this.target;

    if (!last || !last.metrics) {
      this.toast('Belum ada tangan terbaca. Angkat tanganmu ke kamera', 'warn');
      return false;
    }
    if (!metricsToVector(last.metrics)) {
      this.toast('Pose belum lengkap, coba tahan sebentar', 'warn');
      return false;
    }

    this.teach.teach(id, last.metrics);
    this.save();
    this.publish();
    this.renderList();
    this.renderStatus();

    const name = GESTURE_INFO[id] ? GESTURE_INFO[id].name : id;
    const n = this.teach.count(id);
    this.toast(`${name} · contoh ke-${n} tersimpan`);

    const more = [];
    if (this.teach.count(G.CORE) < 3) more.push(GESTURE_INFO[G.CORE].name);
    if (this.teach.count(G.HEART) < 3) more.push(GESTURE_INFO[G.HEART].name);
    if (this.teach.count(G.ORBIT) < 3) more.push(GESTURE_INFO[G.ORBIT].name);
    if (more.length) this.toast(`Tambah contoh untuk: ${more.join(', ')}`, 'warn');

    return true;
  }

  /** Dipanggil main.js tiap frame deteksi: simpan pose terakhir + hint. */
  observe(result) {
    if (!result) return;
    this.last = { id: result.id, metrics: result.metrics };
    if (this.open) this.renderStatus();
  }

  resetTarget() {
    const id = this.target;
    this.teach.reset(id);
    this.save();
    this.publish();
    this.renderList();
    this.renderStatus();
    this.toast(`Contoh ${GESTURE_INFO[id] ? GESTURE_INFO[id].name : id} dihapus`, 'warn');
  }

  resetAll() {
    this.teach.reset();
    this.save();
    this.publish();
    this.renderList();
    this.renderStatus();
    this.toast('Semua contoh dihapus. Klasifikasi kembali ke aturan bawaan', 'warn');
  }

  load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      this.teach = GestureTeach.fromJSON(JSON.parse(raw));
    } catch (err) {
      console.warn('teach: gagal memuat contoh tersimpan', err);
    }
  }

  save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.teach.toJSON()));
    } catch (err) {
      console.warn('teach: gagal menyimpan contoh', err);
    }
  }

  show() {
    this.open = true;
    this.el.classList.add('on');
    this.el.setAttribute('aria-hidden', 'false');
    this.renderList();
    this.renderStatus();
  }

  hide() {
    this.open = false;
    this.el.classList.remove('on');
    this.el.setAttribute('aria-hidden', 'true');
  }

  toggle() {
    if (this.open) this.hide();
    else {
      this.show();
      this.toast('Panel ajari gestur dibuka');
    }
  }

  renderList() {
    if (!this.listEl) return;
    this.listEl.textContent = '';

    const shown = [];
    for (const id of FOCUS) if (TEACHABLE.includes(id)) shown.push(id);
    for (const id of TEACHABLE) if (!shown.includes(id)) shown.push(id);

    shown.forEach((id, i) => {
      const info = GESTURE_INFO[id] || { name: id, key: '' };
      const n = this.teach.count(id);
      const ready = n >= this.teach.minSamples;

      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'teach-row';
      if (id === this.target) row.classList.add('on');
      if (ready) row.classList.add('ready');

      const name = document.createElement('span');
      name.className = 'teach-name';
      name.textContent = `${i + 1}. ${info.name}`;

      const dots = document.createElement('span');
      dots.className = 'teach-dots';
      const filled = Math.min(4, n);
      for (let d = 0; d < 4; d++) {
        const dot = document.createElement('i');
        if (d < filled) dot.className = 'on';
        dots.append(dot);
      }

      const num = document.createElement('span');
      num.className = 'teach-n';
      num.textContent = String(n);

      row.append(name, dots, num);
      row.addEventListener('click', () => this.setTarget(id));
      this.listEl.append(row);
    });
  }

  renderStatus() {
    if (!this.targetEl || !this.statusEl) return;

    const info = GESTURE_INFO[this.target] || { name: this.target };
    const n = this.teach.count(this.target);
    this.targetEl.innerHTML = `Label aktif: <b>${info.name}</b> · ${n} contoh`;

    const ids = this.teach.taught();
    const lines = [];

    if (ids.length < MIN_LABELS) {
      lines.push(
        `<span class="warn">Butuh ${MIN_LABELS - ids.length} gestur lagi</span> sebelum koreksi aktif.`,
      );
    } else {
      lines.push('<span class="ok">Koreksi aktif</span>. Pose terdekat menggantikan tebakan.');
    }

    const seen = this.last && this.last.metrics ? this.last.metrics : null;
    if (seen) {
      const best = this.teach.nearest(seen);
      if (best) {
        const bname = GESTURE_INFO[best.id] ? GESTURE_INFO[best.id].name : best.id;
        const conf = Math.max(0, Math.min(1, 1 - best.distance / this.teach.maxDistance));
        const pct = Math.round(conf * 100);
        lines.push(`Pose sekarang paling dekat ke <b>${bname}</b> (${pct}%).`);
      } else {
        lines.push('Pose sekarang belum mirip contoh mana pun.');
      }
    } else {
      lines.push('Belum ada pose terbaca dari kamera.');
    }

    this.statusEl.innerHTML = lines.join('<br>');
  }

  toast(msg, kind = '') {
    this.onToast(msg, kind);
  }

  dispose() {
    if (this.keysBound) {
      window.removeEventListener('keydown', this.keysBound);
      this.keysBound = null;
    }
    if (this.el) this.el.remove();
    this.el = null;
  }
}
