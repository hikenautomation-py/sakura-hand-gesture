# Hosting di Vercel lewat import repo GitHub

## Jawaban singkat

Bisa, dan tidak perlu ubah kode. Proyek ini situs statis tanpa build step, jadi
Vercel cukup menyajikan berkas apa adanya dari root repo. Yang perlu disiapkan
hanya `vercel.json` (header MIME + cache) dan pengaturan "no build" di dashboard.
Sudah diuji lokal dengan server statis polos (`python3 -m http.server`, tanpa
`server.mjs`): 123 fps, semua gestur pindah normal, konsol bersih.

Kelebihan cara ini: setiap `git push` ke `main` otomatis jadi deploy baru, HTTPS
dan domain `*.vercel.app` gratis, dan tidak ada server yang perlu dirawat.

## Yang sudah disiapkan di repo

| Berkas | Isi |
|---|---|
| `vercel.json` | `framework: null` + tanpa build/install, header `.wasm` = `application/wasm`, `.task` = `application/octet-stream`, cache panjang untuk `vendor/`, `no-cache` untuk `index.html`, plus `Permissions-Policy: camera=(self)` |
| `.vercelignore` | menyingkirkan `node_modules`, `test/`, `final/`, `shots/` dari unggahan saat deploy pakai CLI |

`vercel.json` sudah divalidasi terhadap skema resmi `openapi.vercel.sh/vercel.json`
(0 error), dan `no build` penting: kalau Vercel salah mendeteksi framework, ia
akan menjalankan `npm run build` yang tidak ada lalu gagal.

## Langkah deploy

1. Pastikan repo sudah di GitHub dan branch `main` berisi `vercel.json`.
2. Buka <https://vercel.com/new>, login dengan akun GitHub.
3. Pilih **Import Git Repository**, lalu repo `sakura-hand-gesture`.
4. Di halaman konfigurasi:
   - **Framework Preset**: `Other`
   - **Root Directory**: `./` (biarkan kosong)
   - **Build and Output Settings**: kosongkan Build Command, Output Directory,
     dan Install Command (buka panelnya lalu matikan override).
5. Klik **Deploy**. Build selesai dalam hitungan detik karena tidak ada yang
   dikompilasi, hanya 94 berkas statis yang diunggah.
6. Buka `https://<project>.vercel.app`. Klik **Nyalakan Kamera**, browser minta
   izin, selesai.

Domain sendiri: **Settings → Domains → Add**, lalu arahkan CNAME ke
`cname.vercel-dns.com` (atau nameserver ke Vercel). HTTPS diterbitkan otomatis.

## Yang perlu diketahui

| Hal | Kenyataan |
|---|---|
| Ukuran deploy | 41.5 MB, terdiri dari 2 berkas `.wasm` (~14.9 MB), model `.task` (7.8 MB), three.js, font |
| Batas Hobby | unggahan statis 100 MB dan 15.000 berkas, jadi masih lega |
| Instant deploy | hanya untuk paket ≤ 100 berkas **dan** ≤ 25 MB, jadi proyek ini memakai build container biasa (tetap cepat, beberapa detik) |
| Bandwidth | Hobby 100 GB/bulan. Setelah kunjungan pertama, `vendor/` dan `models/` tersimpan di cache browser (1 tahun untuk `vendor/`, 7 hari untuk model) |
| Kamera | wajib HTTPS, dan `*.vercel.app` sudah HTTPS |
| Pemrosesan | tetap di perangkat pengunjung, tidak ada API atau server yang menerima frame kamera |
| `npm install` | tidak dijalankan di Vercel. `three` dan `@mediapipe/tasks-vision` hanya untuk kenyamanan dev lokal, salinannya sudah ada di `vendor/` |

Kalau suatu saat aset membesar melewati 100 MB, pindahkan `models/` dan
`vendor/mediapipe/` ke CDN atau object storage, lalu ubah path di `index.html`.

## Alternatif tanpa GitHub

```bash
npm i -g vercel
vercel login
vercel --prod
```

`.vercelignore` akan menyingkirkan `node_modules`, `test/`, `final/`, `shots/`
supaya unggahan tetap ramping.

## Kalau mau tetap di VPS

Lihat [hosting-vps.md](hosting-vps.md). Isinya sama statis, bedanya kamu yang
mengurus TLS dan proses web server.
