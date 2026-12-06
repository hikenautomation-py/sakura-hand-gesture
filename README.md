# 桜 Sakura Gesture

Kumpulan kelopak sakura 3D di Three.js yang dibentuk oleh gestur tangan, dilacak
langsung di browser dengan MediaPipe HandLandmarker. Semua aset (Three.js r187,
MediaPipe WASM, model `hand_landmarker.task`, font) ada di dalam repo: jalan
tanpa CDN dan tanpa internet.

- Menunggu tangan: kelopak standby membentuk **planet Saturnus** yang berputar.
- Mengepal: inti sakura **bernapas**, mengembang lalu mengecil dengan periode
  tetap, tidak berdenyut.
- Gestur hati: kelopak berbentuk hati dan **berdenyut** (dua ketukan, 54 BPM).
- Dari mengepal lalu membuka semua jari: kelopak meledak dan menyebar ke
  seluruh layar.
- Semua formasi dijaga di dalam bingkai, termasuk di ponsel portrait, sehingga
  tidak ada bagian bawah yang terpotong.
- Tombol **Jeda** (atau `P`) membekukan seluruh gerak kelopak, berguna untuk
  memotret satu bingkai formasi.

## Menjalankan

```bash
npm install        # hanya kalau node_modules belum ada
npm start          # server statis di http://localhost:5173
```

Buka `http://localhost:5173`, klik **Nyalakan Kamera**, izinkan akses kamera.
Butuh HTTPS atau `localhost`. Itu aturan browser (`getUserMedia` hanya hidup di
secure context), bukan pengaturan proyek. Untuk membuka dari HP atau lewat
internet, lihat [docs/hosting-vercel.md](docs/hosting-vercel.md) (paling cepat:
import repo ke Vercel) atau [docs/hosting-vps.md](docs/hosting-vps.md) kalau mau
server sendiri.

Tanpa kamera: **Lihat Demo** menjalankan gestur otomatis.

## Gestur

| # | Gestur tangan | Formasi | Nama | Ikon dock |
|---|---|---|---|---|
| 0 | tidak ada tangan | planet Saturnus: cincin miring + bola berputar | 待機 Menunggu Tangan | telapak terbuka |
| 1 | lima jari terbuka | kelopak menyebar memenuhi bingkai | 満開 Sakura Menyebar | lingkaran kelopak |
| 2 | telunjuk + jari tengah rapat | komet, ekor mengikuti gerak jari | 花吹雪 Komet Sakura | komet berekor |
| 3 | ibu jari + telunjuk menyilang (ujung telunjuk melewati ujung ibu jari) | hati yang berdenyut | 恋心 Hati Kecil | hati |
| 4 | telunjuk menunjuk | berkas cahaya memanjang | 光条 Berkas Cahaya | sinar |
| 5 | tangan mengepal | inti padat yang bernapas | 花芯 Inti Kelopak | inti + halo |
| 6 | gestur OK | cincin mengembang | 輪 Cincin Cahaya | cincin ganda |
| 7 | telunjuk + jari tengah terbuka | pusaran | 渦 Pusaran | spiral |

Transisi antar-formasi memakai spring per kelopak (posisi + rotasi), jadi
perpindahan gestur terasa seperti kawanan yang mengalir, bukan potongan keras.
Rincian ritme dan angka tuning ada di
[docs/gestur-dan-animasi.md](docs/gestur-dan-animasi.md).

## Kontrol

| Tombol | Fungsi |
|---|---|
| `0`–`7` | kunci formasi secara manual |
| `A` / `Escape` | lepas kunci, kembali otomatis |
| `D` | mode demo, kamera dilepas (tekan lagi untuk menyalakan ulang) |
| `H` | tampilkan kerangka 21 titik tangan |
| `C` | tampilkan / sembunyikan pratinjau kamera |
| `T` | buka panel "ajari gestur" |
| `P` | jeda / lanjut, sama dengan tombol **Jeda** di pojok kanan atas |
| `Escape` | tutup kartu pembuka |

Hotkey dibaca dari keyboard halaman, jadi klik area halaman dulu sebelum menekan
tombol. Selama panel `T` terbuka, tombol angka milik panel.

Pratinjau kamera di pojok kanan atas berukuran `clamp(232px, 27vw, 364px)` dengan
rasio 4:3 dan cermin (mirror). Selama tangan terdeteksi, 21 titik landmark
digambar langsung di atas tangan di dalam pratinjau: garis tulang jari merah
muda dengan titik lebih besar di ujung jari.

Parameter URL: `?demo=1` demo, `?g=3` mulai dari gestur tertentu (id atau nomor),
`?n=1200` jumlah kelopak (200 sampai 9000), `?nogui=1` sembunyikan UI,
`?cycle=0` matikan siklus otomatis, `?skel=1` kerangka aktif sejak awal,
`?preview=0` matikan pratinjau.

Jumlah kelopak default: 2800 di desktop, 1500 di layar sempit (≤760 px). Semua
kelopak digambar sebagai satu `InstancedMesh`, jadi biayanya satu draw call.

## Struktur

```
index.html            markup + import map
styles.css            tema, panel kaca, latar, media query
server.mjs            server statis tanpa dependensi
src/main.js           renderer, bloom, loop, pemilihan gestur
src/hand.js           HandTracker (MediaPipe), DemoHand, SkeletonOverlay
src/preview.js        overlay 2D: garis 21 landmark di atas video
src/gestures.js       klasifikasi gestur murni (tanpa DOM) + stabilizer
src/formations.js     generator posisi tiap formasi (murni) + ritme napas/denyut
src/petals.js         InstancedMesh kelopak + tekstur glow + spring
src/ui.js             panel status, kartu gestur, dock, toast, intro
src/teach.js          penyimpanan contoh pose hasil "ajari gestur"
src/teachpanel.js     UI panel ajari gestur
test/*.test.mjs       unit test klasifikasi, formasi, kelopak, teaching
tools/measure-frames.py  pengukur denyut dari rekaman frame
vendor/               three.js, MediaPipe WASM + bundle, font woff2
models/               hand_landmarker.task (7.8 MB)
docs/                 arsitektur, gestur & animasi, hosting
vercel.json           konfigurasi deploy statis di Vercel (tanpa build)
```

Klasifikasi gestur dan formasi sengaja bebas DOM/Three supaya bisa diuji di Node.

## Test

```bash
npm test
```

53 test: tiap gestur pada landmark sintetis (termasuk aspek 16:9), tiap formasi
menghasilkan koordinat finite di dalam skena, sebaran tidak melewati bingkai,
determinisme formasi, ritme napas/denyut, dan perilaku panel ajari gestur.

## Catatan teknis

- `@mediapipe/tasks-vision` dijalankan dengan `runningMode: "VIDEO"` dan
  `detectForVideo(video, performance.now())`; model dimuat sekali lalu dipakai
  ulang saat kamera dinyalakan kembali.
- **Kamera selalu dilepas, tidak sekadar di-pause.** Pindah ke mode demo (tombol
  atau `D`) memanggil `releaseDevice()`: semua track di-`stop()` dan
  `video.srcObject` dikosongkan, tapi model hand tracking tetap di memori. Tab
  yang ditutup, di-reload, atau di-navigate juga melepas kamera lewat
  `pagehide`/`beforeunload`. Dengan begitu app lain (Zoom, Kamera Windows, tab
  lain) tidak gagal dengan `NotReadableError: Device in use`.
- **Nyalakan kamera gagal?** `openStream()` mencoba dua tingkat resolusi
  (1280×720 lalu 960×540) dengan jeda 800 ms khusus untuk error "perangkat
  sibuk" (`NotReadableError`/`AbortError`/`TrackStartError`). Kalau tetap gagal,
  status jadi "Kamera tidak aktif", pesan menyebut aplikasi lain yang menahan
  kamera, dan tombol kamera berubah jadi **Coba Lagi** tanpa perlu reload.
- **Landmark digambar di pratinjau, bukan di scene 3D.** `SkeletonOverlay` hanya
  bisa menggambar di ruang dunia Three.js, sedangkan pratinjau kamera adalah
  `<video>` + `<canvas>` 2D. `CameraPreview` (src/preview.js) menerima landmark
  mentah (`tracker.previewLM`, koordinat ternormalisasi ke frame video) lalu
  mengulang `object-fit: cover` dan mirror milik `<video>`, jadi garis tetap
  menempel di tangan walau rasio video (16:9) berbeda dari kotak pratinjau (4:3).
  Canvas memakai `mix-blend-mode: screen` supaya garisnya menyala tanpa menutupi
  gambar tangan.
- **Saat menguji overlay dengan foto statis, kirim rasio yang benar.** `draw(lm,
  aspect)` harus menerima `videoWidth/videoHeight` sumbernya. Kalau aspek salah
  (mis. default 16:9 untuk foto 4:3), cover-crop menggeser seluruh skeleton
  puluhan sampai ratusan piksel; hasil uji tampak "garis meleset" padahal kodenya
  benar.
- **`prefers-reduced-motion` dihormati dua lapis.** CSS mematikan animasi dan
  transisi; Three.js memakai `calm = 0` (`src/main.js` → `ctx.calm`) sehingga
  kelopak berhenti melayang, berhenti berputar sendiri, dan Saturnus berhenti
  berotasi. Napas inti dan denyut hati tetap jalan karena itu isi app, bukan
  hiasan.
- `vendor/three/three.module.js` r187 meng-import `./three.core.js`, keduanya
  harus ada.
- Kelopak adalah `InstancedMesh` dari `ShapeGeometry` lima lekuk, bukan points,
  supaya bentuk bunganya terbaca saat kamera dekat.
- Mode demo memakai `DemoHand` yang menghasilkan landmark sintetis, sehingga
  seluruh alur gestur ke formasi bisa dicoba tanpa webcam.
- Font di-vendor: `vendor/fonts/fonts.css` berisi 34 `@font-face` dengan 17
  berkas `.woff2` (Cormorant Garamond, Inter, Noto Serif JP) dan `font-display:
  swap`. Halaman tidak memanggil `fonts.googleapis.com` sama sekali.

## Dokumentasi lain

- [docs/arsitektur.md](docs/arsitektur.md): alur data dari kamera ke kelopak,
  batas modul, dan cara menguji tanpa browser.
- [docs/gestur-dan-animasi.md](docs/gestur-dan-animasi.md): aturan klasifikasi,
  ritme napas dan denyut, transisi, ajari gestur, angka tuning.
- [docs/hosting-vercel.md](docs/hosting-vercel.md): deploy dari repo GitHub ke
  Vercel tanpa build, header MIME yang dipakai, batas paket Hobby.
- [docs/hosting-vps.md](docs/hosting-vps.md): syarat hosting (HTTPS wajib untuk
  kamera), ukuran transfer, resep Caddy dan Nginx, pemeriksaan setelah deploy.

## Lisensi

MIT, lihat [LICENSE](LICENSE).
