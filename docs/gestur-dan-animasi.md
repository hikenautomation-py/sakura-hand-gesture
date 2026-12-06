# Gestur dan animasi

Dokumen ini menjelaskan apa yang memicu tiap formasi, ritme apa yang dipakai,
dan angka mana yang boleh diubah kalau ingin terasa berbeda.

## Peta gestur

| Id | Pemicu (ringkas) | Formasi | Ritme | Pusat |
|---|---|---|---|---|
| `IDLE` (0) | tidak ada tangan terdeteksi | Saturnus: cincin miring + bola berputar | spin lambat | tengah halaman |
| `ORBIT` (1) | lima jari terbuka | kelopak menyebar memenuhi bingkai | napas tipis | telapak |
| `COMET` (2) | telunjuk dan jari tengah rapat | ekor komet mengikuti jejak jari | napas tipis | ujung jari |
| `HEART` (3) | ujung telunjuk menyilang melewati ujung ibu jari | hati | **denyut** 54 BPM | telapak + 0.05 |
| `BEAM` (4) | telunjuk menunjuk | berkas cahaya memanjang | napas tipis | ujung jari |
| `CORE` (5) | tangan mengepal | inti padat | **napas** 4.6 s | telapak |
| `RING` (6) | gestur OK | cincin mengembang | napas tipis | telapak |
| `VORTEX` (7) | telunjuk dan jari tengah terbuka | pusaran | napas tipis | telapak |

Aturan klasifikasi lengkap ada di `classify()` (`src/gestures.js`); angkanya
dikumpulkan di objek `T` di berkas yang sama. Ringkasan yang penting:

- gestur OK dan gestur hati sama-sama mempertemukan ibu jari dan telunjuk, jadi
  pembedanya adalah jari lain: OK melengkung, hati tiga jari berdiri,
- gestur hati tidak menuntut ujung jari benar-benar menempel. Di foto tangan
  sungguhan jaraknya 0.30-0.46 lebar telapak (`test/fixtures/real-hand-landmarks.json`),
  jadi pinch renggang (`pinch < T.deepPinch`) diterima asalkan ujung telunjuk
  melewati ujung ibu jari (`crossOver > 0`) — itulah yang membedakannya dari
  kepalan dengan telunjuk terlipat,
- telunjuk menunjuk dibedakan dari dua jari rapat lewat sudut lipatan jari tengah,
- gestur mengepal dikenali dari semua ujung jari dekat telapak, bukan dari
  kepalan visual. Telunjuk yang terlipat tapi terbaca "lurus" juga ditolak
  sebagai `BEAM` kalau arahnya menyimpang >55° dari sumbu telapak
  (`indexPalmAngle`), karena itu tanda buku jari menghadap kamera.

## Satu gestur, satu ritme

Prinsipnya: jangan dua ritme aktif sekaligus, karena hasilnya terbaca sebagai
getaran tanpa makna. `main.js` menghitung keduanya per frame lalu mengirim nol
untuk yang tidak dipakai:

```js
breath = gesture === G.CORE  ? breathing(time, 4.6) : 0;
beat   = gesture === G.HEART ? heartbeat(time, 54)  : 0;
```

Karena hanya satu gestur yang aktif pada satu waktu, `ctx.breath` dan `ctx.beat`
tidak pernah bernilai positif bersamaan. Semua komponen (geometri, ukuran
kelopak, glow, cahaya inti, kekuatan bloom) membaca dua nilai itu, sehingga satu
gestur terasa sebagai satu denyut yang serempak, bukan lima animasi terpisah.

### Napas (gestur mengepal)

`breathing(time, period = 4.6)` mengembalikan gelombang kosinus 0..1: 0 di dasar,
1 di puncak, simetris, tanpa hentakan saat berbalik arah. Periode 4.6 detik
berarti sekitar 13 tarikan napas per menit, dekat napas manusia santai.

| Bagian | Rumus | Efek |
|---|---|---|
| radius inti | `R = 0.5 + 0.5 * breath` | mengembang dua kali lipat, lalu mengempis |
| halo (12% kelopak) | `1.02 + 0.32 * breath` | mengembang sedikit lebih jauh dari inti |
| kilau | `0.02 + 0.05 * breath` | permukaan berdesir saat mengembang |
| cahaya inti | `16 + 34 * breath` | terang naik-turun bersama volume |
| bloom | `+0.12 * breath` | puncak napas sedikit lebih bercahaya |
| ukuran kelopak | `+0.1 * breath` | kelopak ikut membesar tipis |

Yang membuatnya terasa "bernapas" adalah amplitudo besar dengan transisi mulus.
Kalau terasa terlalu cepat, naikkan periode ke 5.5 atau 6. Kalau terasa terlalu
tipis, naikkan koefisien `0.5` pada `R = 0.5 + 0.5 * breath` ke 0.65 supaya
selisih kempis dan mengembang lebih lebar. Jangan mempercepat napas agar terlihat
seperti denyut: itu tugas gestur hati, dan dua ritme cepat bersamaan terbaca
sebagai getaran.

### Denyut (gestur hati)

`heartbeat(time, bpm = 54)` adalah dua ketukan Gaussian dalam satu periode: ketuk
utama di `u = 0.05` (lebar 0.055) dan ketuk kedua yang lebih ringan di `u = 0.26`
(lebar 0.07, amplitudo 0.6). Hasilnya dibatasi 1, jadi puncaknya tidak pernah
melewati satu. Pada 54 BPM satu siklus 1.11 detik, ritme istirahat orang dewasa.

| Bagian | Rumus | Efek |
|---|---|---|
| skala hati | `2.05 * scale * (1 + 0.16 * beat)` | seluruh bentuk hati membesar saat ketukan |
| ukuran kelopak | `+0.16 * beat + 0.05 * breath` | kelopak ikut mengembang tipis, bukan hanya bergeser |
| glow di telapak | `+0.32 * beat + 0.12 * breath` | kilau terbesar, ini yang paling terbaca |
| cahaya inti | `0.2 + 0.36 * beat + 0.09 * breath` | inti menyala saat ketukan |
| radius glow | `8 + 9 * beat` | lingkaran cahaya menyempit saat istirahat, melebar saat ketukan |
| bloom | `+0.2 * beat`, `flash` dijepit 0.28 | layar berdenyut halus tanpa memutihkan bentuk |

Ketukan kedua sengaja ada supaya terdengar seperti "lub-dub", bukan metronom.
Kalau ingin lebih dramatis, naikkan amplitudo ketukan kedua dari `0.6` ke `0.8`;
kalau ingin lebih tenang, turunkan `bpm` ke 48.

Amplitudo di tabel sudah diturunkan sekali dari versi pertama. Waktu itu bloom,
glow, dan cahaya inti naik bersamaan sampai bentuk hati memutih dan hilang di
puncak ketukan: pada beberapa bingkai berturut-turut, sebagian besar area hati
menjadi hampir putih penuh (r, g, b di atas 250). Sekarang puncaknya diukur dengan cara
yang sama: 0% piksel nyaris putih, sementara nilai runtime masih bergerak
(`emissiveIntensity` 0.2 ke 0.56, skala glow 6.65 ke 9.49, opasitas 0.1 ke 0.32).
Artinya denyutnya tetap terasa, hanya tidak lagi menelan bentuknya. Kalau ingin
mengembalikan kilau lama, naikkan koefisien `beat` di `src/petals.js` satu per
satu, lalu ukur ulang pikselnya: begitu bentuk hati mulai memutih, amplitudonya
sudah terlalu besar.

## Ledakan dari mengepal ke jari terbuka

Urutan yang diinginkan: genggam, inti bernapas, lalu jari dibuka dan kelopak
menyebar seperti ledakan.

1. Saat gestur berubah `CORE` ke `ORBIT`, `main.js` memanggil
   `field.boom(palm.x, palm.y, 1)`.
2. `boom()` menambahkan impuls radial ke `vel` tiap kelopak, arahnya diacak
   deterministik per indeks, jadi ledakan selalu identik untuk kelopak yang sama.
3. Bentuk akhirnya sudah jauh lebih lebar: inti genggam beradius sekitar 1.09 di
   bingkai 778 px, sedangkan sebaran `ORBIT` mencapai 3.22 sebelum koreksi
   kedalaman dan 2.9 sesudahnya. Spring tetap menarik kelopak ke target baru,
   impuls hanya mempercepat awal, bukan menggantikan bentuk akhir.
4. `flash` ikut naik dan menambah `0.55` ke bloom selama sekitar setengah detik,
   jadi ledakan terasa punya kilatan.

Urutan baliknya (jari terbuka ke mengepal) tidak memakai impuls, hanya spring.
Itu disengaja: mengumpul terasa seperti ditarik, menyebar terasa seperti meledak.

## Saturnus saat menunggu tangan

`idle()` membagi kelopak 62% ke cincin dan 38% ke bola planet:

- cincin: elips dengan kemiringan `tilt = 0.52` rad (sekitar 30 derajat),
  celah Cassini di sekitar 0.72 radius, berputar `time * 0.1`,
- bola: sebaran seragam di permukaan bola, berputar lebih cepat,
- skala menyesuaikan bingkai: `ringFill` 50% lebar untuk lanskap, 78% untuk
  portrait, dengan tinggi dibatasi `bounds.h / 2.6` dan `fit` dijepit 0.3..1.05,
- pusatnya `bounds.h * 0.1` di atas titik tengah, dan glow mengikuti pusat itu
  (bukan telapak), karena saat standby tidak ada tangan.

Saturnus adalah alasan `IDLE` tetap punya bentuk: layar kosong terbaca seperti
aplikasi rusak, sementara planet yang berputar terbaca sebagai "menunggu".

## Keamanan layout bawah

Setiap formasi punya setengah tinggi maksimum di `VERTICAL_EXTENT`
(`src/formations.js`):

| Formasi | Extent | Catatan |
|---|---|---|
| `HEART` | 2.0 | paling tinggi, hampir setinggi layar |
| `RING` | 1.9 | cincin luar |
| `CORE` | 1.85 | inti plus halo |
| `VORTEX` | 1.8 | pusaran |
| `COMET` | 0.9 | memanjang horizontal |
| `ORBIT`, `BEAM`, `IDLE` | 0 | mengatur posisi sendiri |

`main.js` memakai `room = bounds.h - verticalExtent(gesture) - 0.28` (maksimum
1.3) untuk menjepit posisi telapak.

Tiga koreksi bekerja bersama:

- `depth = max(0.78, 1 - 0.9 / max(1.5, camZ))` mengecilkan radius formasi
  melingkar supaya tidak melewati tepi kiri-kanan,
- `idle()` menskalakan Saturnus menurut rasio bingkai seperti dijelaskan di atas,
- `clampToFrame()` di `main.js` menjepit setiap target sesudah formasinya
  dihitung. Batasnya `(setengah lebar pandang - 0.14) * near`, dengan
  `near = clamp((camZ - z) / camZ, 0.6, 1)`: kelopak yang lebih dekat ke kamera
  tampil lebih lebar, jadi ruangnya menyusut sebanding. Tanpa ini, di ponsel
  portrait sisa beberapa kelopak tetap keluar tepi (cincin sampai -22 px, berkas
  -10 px) walaupun radius formasinya sudah diperkecil.

Hasil pengukuran delapan formasi, di 1440x900 dan 375x812: tidak ada kelopak di
luar bingkai (`off = 0` di semua formasi), margin bawah 14% sampai 61% dari
tinggi layar, margin atas minimal 1,5% (berkas). Jadi tidak ada kesan terpotong
di bawah maupun di atas.

## Hati dan mengepal sering tertukar

Keduanya mempertemukan ibu jari dan telunjuk, jadi ada wilayah abu-abu. Solusi
yang dipakai bukan menggeser ambang (itu hanya memindahkan masalah), tetapi:

- `heartCoreMargin()` mengukur selisih skor kedua kandidat,
- kalau selisih di bawah ambang, `ui.setAmbiguity(true)` menampilkan saran halus
  untuk membuka panel ajari gestur,
- panel `T` menyimpan beberapa contoh pose nyata per gestur ke `localStorage`
  (kunci `sakura-gesture-teach-v1`), dan jarak ke contoh itu masuk ke skor.

Saran pemakaian: ajari gestur hati dua atau tiga kali dengan tangan yang sama
seperti saat dipakai, lalu ajari gestur mengepal. Setelah itu kedua gestur
terpisah tanpa perlu mengubah kode. Hapus kunci `sakura-gesture-teach-v1` di
DevTools untuk mengembalikan ke perilaku bawaan.

## Peta penyetelan

| Ingin mengubah | Ubah di |
|---|---|
| ambang klasifikasi | `T` di `src/gestures.js` |
| saran gestur ambigu | `heartCoreMargin()` dan `setAmbiguity()` |
| periode napas | `breathing(time, 4.6)` di `main.js` |
| tempo denyut | `heartbeat(time, 54)` di `main.js` |
| kekuatan denyut pada kelopak | `0.16 * beat` dan `0.32 * beat` di `src/petals.js` |
| kekuatan denyut pada bentuk hati | `0.16 * beat` di `src/formations.js` |
| radius dan kekuatan glow | `8 + 9 * beat` dan `glowBeat * 0.2` di `main.js` |
| jepitan bingkai | `clampToFrame()` di `main.js` |
| skala Saturnus | `ringFill` dan `fit` di `idle()` |
| tinggi aman per formasi | `VERTICAL_EXTENT` |
| kekuatan ledakan | argumen `power` pada `field.boom()` |
| jumlah kelopak | `?n=`, atau nilai default di `main.js` |

## Jeda manual

Tombol **Jeda** di pojok kanan atas (`#pauseBtn`) atau tombol `P` membekukan
seluruh gerak kelopak, bukan hanya animasi UI. Tombolnya tetap bisa ditekan saat
tangan tidak terdeteksi, jadi berguna untuk memotret satu bingkai formasi.

Cara kerjanya:

- `animTime` hanya bertambah saat tidak dijeda, jadi fase napas dan denyut
  berhenti di tempatnya,
- `step = paused ? 0 : dt`, dan `step` inilah yang dipakai spring posisi,
  rotasi, ukuran, kilau, sorot inti, serta siklus demo otomatis, sehingga
  bingkai demi bingkai benar-benar identik,
- label tombol berganti `Jeda` ke `Lanjut` dan `aria-pressed` mengikuti, jadi
  pembaca layar tahu statusnya.

Diuji di browser: delta rata-rata posisi kelopak 0.021 per bingkai saat berjalan,
0.000 saat dijeda, dan 0.020 lagi setelah dilanjutkan.

## Aksesibilitas gerak

`styles.css` memuat `prefers-reduced-motion: reduce`. Kalau preferensi itu aktif,
CSS mematikan animasi UI (toast, intro, dock), dan `ctx.calm` di `main.js`
menjadi 0: drift ambient, wobble, dan putaran Saturnus berhenti, jadi kelopak
duduk diam di formasinya. Bentuk yang bermakna tetap hidup: napas `CORE` dan
denyut `HEART` sengaja dibiarkan, karena keduanya yang memberi tahu gestur mana
yang sedang terbaca.
