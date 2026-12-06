# Arsitektur

## Lapisan

| Lapisan | Berkas | Tanggung jawab |
|---|---|---|
| Sumber pose | `src/hand.js` | `HandTracker` (MediaPipe HandLandmarker di `VIDEO`), `DemoHand` (landmark sintetis), `SkeletonOverlay` |
| Klasifikasi | `src/gestures.js` | `classify()` dan `refine()`: landmark ternormalisasi jadi satu id gestur. Murni, tanpa DOM |
| Stabilisasi | `src/gestures.js` | `GestureStabilizer`: histeresis + hitungan frame supaya gestur tidak berkedip |
| Ritme | `src/formations.js` | `breathing()` dan `heartbeat()`: fungsi waktu murni, 0..1 |
| Geometri | `src/formations.js` | `buildFormation()` menulis posisi dunia semua kelopak ke `Float32Array` |
| Gerak | `src/petals.js` | Spring per kelopak, `boom()`, glow, `InstancedMesh` |
| Render | `src/main.js` | Kamera, bloom, loop `requestAnimationFrame`, pemilihan formasi |
| UI | `src/ui.js`, `src/teachpanel.js`, `src/preview.js` | Status, kartu gestur, dock, intro, panel ajari, garis landmark |

Aturan pemisahan: `gestures.js` dan `formations.js` tidak boleh `import` Three.js
maupun menyentuh `document`. Itu yang membuat 53 unit test bisa jalan di Node
tanpa browser dan tanpa webcam.

## Alur satu frame

1. `HandTracker.detect(video)` mengembalikan 21 landmark ternormalisasi
   (`x`, `y` di 0..1 relatif frame video, `z` relatif kedalaman pergelangan).
   Kalau tidak ada tangan, `detect()` mengembalikan `null` dan `main.js` memakai
   gestur `IDLE`.
2. `classify(lm)` menghitung fitur (jarak ujung jari ke pergelangan, sudut
   lipatan, jarak ibu jari ke telunjuk) lalu memilih id gestur.
3. `GestureStabilizer.push(id)` menahan id baru sampai muncul beberapa frame
   berturut-turut, sehingga satu frame noise tidak mengganti formasi.
4. `main.js` menghitung `palm` (posisi telapak di ruang dunia), `indexTip`,
   `roll` (kemiringan telapak), `bounds` (setengah lebar dan tinggi pandangan di
   `z = 0`), `breath`, `beat`, dan `coreFocus`.
5. `buildFormation(gesture, field.targets, ctx)` mengisi target posisi.
6. `field.update(dt, time, ctx, camera)` menggerakkan tiap kelopak menuju target
   dengan spring, menjepit posisi hasil gerak ke dalam bingkai (`softLimit()`),
   menambahkan rotasi dan glow, lalu menulis matriks instance.
7. `main.js` memperbarui intensitas bloom, posisi `core` (sumber cahaya di
   telapak), status UI, dan FPS.

`ctx` adalah satu-satunya jalur data dari `main.js` ke formasi. Kalau nanti ada
fitur baru yang butuh angka dari luar (mis. kecepatan tangan), tambahkan di sini,
bukan dengan membaca state global dari dalam `formations.js`.

Waktu yang dipakai formasi bukan `now` mentah, melainkan `animTime` yang hanya
bertambah saat tidak dijeda, dan langkah simulasi `step` bernilai nol saat jeda.
Dengan begitu tombol **Jeda** (`P`) membekukan seluruh gerak tanpa mengubah fase
napas atau denyut ketika animasi dilanjutkan.

## Klasifikasi gestur

Fitur yang dipakai, semuanya invarian terhadap skala dan posisi di layar:

- rasio jarak tiap ujung jari ke pergelangan dibanding panjang telapak,
- jarak ibu jari ke ujung telunjuk (untuk gestur hati dan gestur OK),
- sudut antar segmen jari (untuk memisahkan telunjuk menunjuk dari dua jari rapat),
- kemiringan garis telapak (dipakai formasi `roll`).

Semua ambang ada di satu objek `T` di `src/gestures.js`, jadi penyetelan cukup di
satu tempat. Gestur yang mirip (hati vs mengepal) tidak diselesaikan dengan
menggeser ambang, tetapi lewat `heartCoreMargin()` yang mengukur selisih skor
kedua kandidat; kalau selisihnya tipis, UI menampilkan saran untuk membuka panel
ajari gestur (lihat `ui.setAmbiguity()`).

`GestureTeach` (`src/teach.js`) menyimpan contoh fitur per gestur di
`localStorage` dengan kunci `sakura-gesture-teach-v1` dan menambahkan jarak ke
contoh sebagai komponen skor. Panel `teachpanel.js` hanya mengurus UI dan
penyimpanan; perhitungan tetap di `gestures.js` supaya tetap bisa diuji.

## Keamanan layout

Masalahnya: posisi telapak mengikuti tangan, sementara formasi seperti hati atau
pusaran tingginya hampir setinggi layar. Tanpa penjagaan, bagian bawah formasi
keluar bingkai dan terlihat terpotong, terutama di ponsel portrait.

Tiga lapis penjagaan:

1. `bounds` dihitung dari FOV dan `camera.position.z`, bukan dari ukuran canvas,
   jadi angkanya sudah dalam satuan dunia.
2. `verticalExtent(id)` mengembalikan setengah tinggi maksimum tiap formasi.
   `main.js` memakai `room = bounds.h - verticalExtent(gesture) - 0.28` (dibatasi
   maksimum 1.3) untuk menjepit posisi telapak, sehingga formasi tertinggi pun
   tetap muat.
3. Formasi berjari-jari besar (orbit, ring, pusaran) mengalikan radiusnya dengan
   faktor `depth` yang mengecil saat `camZ` kecil, dan `idle()` menskalakan
   Saturnus menurut rasio bingkai (`ringFill` 50% lebar untuk lanskap, 78% untuk
   portrait, tinggi dibatasi `bounds.h / 2.6`).
4. `clampToFrame()` menjepit setiap target sesudah formasi dihitung, dengan
   batas yang menyusut untuk kelopak yang lebih dekat ke kamera.
5. `softLimit()` di dalam `field.update()` menjepit posisi sesudah pegas
   bergerak. Formasi yang targetnya berpindah cepat (pusaran, komet) membuat
   pegas tertinggal di luar bingkai walau targetnya sudah dijepit, jadi batas
   target saja tidak cukup. Batas ini halus: kelopak ditarik kembali bertahap
   mulai 88% batas, sehingga tidak muncul dinding rata di pinggir layar.

Dua lapis terakhir itu jaring pengaman: tiga lapis pertama memperkirakan ukuran,
dua lapis ini memastikan tidak ada satu kelopak pun yang keluar bingkai di
viewport mana pun.

Verifikasi tidak dilakukan dengan mata saja: test memproyeksikan target ke ruang
layar dan memastikan `off == 0` dan lebar sebaran berada di antara 1.2 dan 1.8
kali lebar bingkai. Sapuan 8 formasi di 1440x900 dan 375x812 juga dijalankan di
browser sungguhan, dengan probe `requestAnimationFrame` yang memproyeksikan
`field.pos` setiap frame termasuk saat peralihan gestur. Hasil terakhir: kelopak
terluar tetap 16 sampai 360 px dari tepi kiri dan kanan di layar 375 px, 39
sampai 1398 px di layar 1440 px, dan tidak ada frame dengan kelopak di luar
bingkai. Batas bawah terjauh 787 px dari 812 (26 px sisa) di ponsel dan 879 px
dari 900 di desktop, jadi tidak ada kesan terpotong di bawah.

## Spring dan boom

`petals.js` menyimpan `pos` dan `vel` per kelopak. Tiap frame: gaya pegas menuju
target, redaman, lalu `pos += vel * dt`. Karena target selalu ditulis ulang oleh
`buildFormation()`, mengganti gestur tidak butuh reset apa pun: kelopak otomatis
terbang ke bentuk baru.

`boom(x, y, power)` menambahkan impuls radial ke `vel` dengan arah yang diacak
deterministik per indeks kelopak (`rand(i, salt)`), jadi ledakan selalu sama
untuk kelopak yang sama. Dipakai saat gestur berubah dari mengepal ke jari
terbuka: spring tetap menarik kelopak ke sebaran baru, impuls hanya membuat
transisinya terasa seperti ledakan.

Semua keacakan memakai `rand(i, salt)`, fungsi hash dari indeks, bukan
`Math.random()`. Efeknya: bentuk formasi identik di setiap muat halaman, dan test
bisa membandingkan koordinat persis.

## Uji tanpa browser

`npm test` menjalankan `node --test test/*.test.mjs` (53 test):

- `gestures.test.mjs`: landmark sintetis untuk tiap gestur, termasuk satu set
  dengan aspek 16:9, plus perilaku stabilizer dan margin hati vs mengepal.
- `formations.test.mjs`: tiap formasi menghasilkan `count * 3` angka finite di
  dalam skena, deterministik, dengan lebar sebaran dalam batas bingkai, dan
  `verticalExtent(HEART) >= 1.95`.
- `petals.test.mjs`: `boom()` mengubah kecepatan, bukan posisi; arah berbeda per
  kelopak; `breathing()` dan `heartbeat()` periodik dan berada di 0..1.
- `teach.test.mjs`: penyimpanan contoh pose, pembatasan jumlah contoh, dan
  pengaruhnya ke skor.

`test/helpers.mjs` menyediakan `bbox()` dan `ctx()` (bounds dan ctx palsu) supaya
test formasi tidak perlu membuat renderer.

## Menambah formasi

1. Tambah id di `G` (`src/gestures.js`) dan aturan klasifikasinya di `classify()`.
2. Tulis fungsi formasi di `src/formations.js` dengan tangan `(out, ctx, ...)`,
   tulis posisi lewat `set(out, i, x, y, z)`.
3. Daftarkan di `switch` di `buildFormation()` dan isi `VERTICAL_EXTENT`.
4. Tambah entri di `GESTURE_INFO` (nama Indonesia dan Jepang) dan ikon dock di
   `index.html`.
5. Tambah test di `formations.test.mjs` (finite, di dalam skena, lebar sebaran).
6. Ukur ulang di browser: `window.__sakura.field.targets` dan
   `window.__sakura.camera` cukup untuk memproyeksikan bbox.

## Batas yang diketahui

- Satu tangan saja. `numHands: 1` karena formasi tunggal lebih mudah dibaca.
- Tanpa depth sensor: `z` landmark MediaPipe hanya perkiraan relatif, cukup untuk
  memberi `roll` dan kedalaman, tidak untuk jarak nyata ke kamera.
- Bloom memakai `UnrealBloomPass` di resolusi penuh. Di laptop lama, turunkan
  `?n=1200` lebih dulu sebelum menurunkan kualitas bloom.
- Kamera wajib HTTPS atau `localhost`, jadi uji dari HP harus lewat TLS
  (lihat `docs/hosting-vps.md`).
