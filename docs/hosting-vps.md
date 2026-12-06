# Hosting di VPS dan akses lewat browser

## Jawaban singkat

Bisa. Proyek ini situs statis tanpa build step dan tanpa dependensi runtime di
server, jadi VPS apa pun yang bisa menjalankan Caddy atau Nginx cukup. Satu
syarat keras: **HTTPS**. Browser hanya mengizinkan `getUserMedia` di secure
context, jadi membuka `http://ip-vps` akan menampilkan permintaan kamera yang
langsung ditolak.

Ringkasan kebutuhan:

| Kebutuhan | Nilai |
|---|---|
| Runtime server | tidak ada (berkas statis) |
| Build step | tidak ada |
| Node.js di server | opsional, hanya untuk uji lokal |
| RAM | 512 MB cukup, semua beban di browser pengunjung |
| Port | 80 (redirect) dan 443 |
| TLS | wajib, Let's Encrypt cukup |
| Ukuran berkas yang dikirim | 41.5 MB total (lihat tabel di bawah) |

## Berkas yang perlu dikirim

Hanya ini, sisanya tidak perlu naik ke server:

```
index.html
styles.css
src/
vendor/
models/
```

`docs/`, `test/`, `shots/`, `tools/`, `node_modules/` tidak diperlukan untuk
runtime.

| Bagian | Ukuran | Catatan |
|---|---|---|
| `vendor/mediapipe/` | 30.7 MB | dua varian WASM, browser hanya mengunduh satu |
| `models/hand_landmarker.task` | 7.8 MB | model, wajib |
| `vendor/three/` | 2.4 MB | `three.core.js` paling besar (1.47 MB) |
| `vendor/fonts/` | 0.49 MB | 17 `.woff2` |
| `src/` | 0.1 MB | kode aplikasi |
| `index.html` + `styles.css` | 0.02 MB | |

Yang benar-benar terunduh pada kunjungan pertama sekitar 20 MB (satu varian WASM
lebih model lebih Three.js). Dengan kompresi di server, angka itu turun banyak
karena WASM memampat dengan baik: 14.9 MB menjadi sekitar 4.3 MB dengan gzip,
model 7.8 MB menjadi sekitar 5.8 MB.

## Resep Caddy

Caddy paling sedikit konfigurasinya karena sertifikat diurus otomatis. Contoh
untuk domain `sakura.contoh.com`:

```caddyfile
sakura.contoh.com {
	root * /srv/sakura
	encode zstd gzip

	# Berkas besar yang isinya tidak pernah berubah: cache lama.
	@immutable path /vendor/* /models/*
	header @immutable Cache-Control "public, max-age=31536000, immutable"

	# WASM harus dikirim dengan tipe yang benar, kalau tidak instantiate gagal.
	@wasm path *.wasm
	header @wasm Content-Type application/wasm

	# HTML dan kode aplikasi selalu dicek ulang.
	@fresh path / /index.html /styles.css /src/*
	header @fresh Cache-Control "no-cache"

	file_server
}
```

Langkahnya:

```bash
sudo mkdir -p /srv/sakura
# dari komputer lokal:
rsync -av --delete index.html styles.css src vendor models \
  root@IP_VPS:/srv/sakura/
sudo systemctl reload caddy
```

Kalau belum punya domain, `sslip.io` bisa dipakai sebagai nama sementara
(`sakura.IP-DENGAN-TITIK.sslip.io` mengarah ke IP itu), dan Let's Encrypt tetap
bisa menerbitkan sertifikat karena verifikasinya lewat HTTP.

## Resep Nginx

```nginx
server {
    listen 443 ssl http2;
    server_name sakura.contoh.com;

    ssl_certificate     /etc/letsencrypt/live/sakura.contoh.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/sakura.contoh.com/privkey.pem;

    root /srv/sakura;
    index index.html;

    # Wajib: tanpa ini WASM ditolak browser.
    types {
        application/wasm wasm;
        text/javascript  js mjs;
        font/woff2       woff2;
        application/octet-stream task;
    }
    default_type application/octet-stream;
    include /etc/nginx/mime.types;

    gzip on;
    gzip_comp_level 6;
    gzip_types text/css text/javascript application/javascript application/wasm
               application/json image/svg+xml;

    location ~* ^/(vendor|models)/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }

    location / {
        add_header Cache-Control "no-cache";
        try_files $uri $uri/ /index.html;
    }
}

server {
    listen 80;
    server_name sakura.contoh.com;
    return 301 https://$host$request_uri;
}
```

Sertifikat:

```bash
sudo certbot --nginx -d sakura.contoh.com
```

## Alternatif tanpa mengurus VPS

Karena semua path relatif (`./vendor/...`, `./src/main.js`) situs ini juga jalan
di subpath, jadi opsi gratis berikut bisa dipakai:

- **GitHub Pages**: unggah repo publik, aktifkan Pages dari branch `main` folder
  `/`. HTTPS otomatis, `.wasm` dikirim dengan tipe benar.
- **Cloudflare Pages** atau **Netlify**: hubungkan repo, tanpa perintah build,
  direktori publik `.`. Kompresi Brotli dan cache sudah diatur.

Batas yang perlu diketahui: GitHub Pages membatasi 1 GB per situs dan 100 MB per
berkas, sedangkan repo ini sekitar 46 MB dengan berkas terbesar 14.9 MB, jadi
masih longgar. VPS lebih tepat kalau ingin kontrol header cache, kompresi, atau
menaruh demo di domain sendiri bersama proyek lain (mis. di belakang Caddy yang
sama dengan layanan lain).

## Daftar periksa setelah deploy

```bash
curl -sI https://DOMAIN/ | head -5
curl -sI https://DOMAIN/vendor/mediapipe/wasm/vision_wasm_internal.wasm | grep -i content-type
curl -sI https://DOMAIN/models/hand_landmarker.task | grep -iE 'content-type|content-length'
```

Yang harus benar:

1. `https://` hijau, tidak ada peringatan sertifikat.
2. WASM mengembalikan `Content-Type: application/wasm`.
3. Model mengembalikan 200 dengan ukuran sekitar 7.8 MB.
4. Buka situs, izin kamera muncul, dan panel status berubah menjadi "Kamera
   aktif". Kalau izin tidak muncul sama sekali, alamatnya masih `http://`.
5. DevTools, tab Network: tidak ada permintaan ke domain luar (tidak ada
   `fonts.googleapis.com`, tidak ada CDN Three.js).
6. Tab Console: tidak ada error MIME atau `WebAssembly.instantiate` gagal.
7. Uji gestur `0` (Saturnus), `5` (mengepal, bernapas), `3` (hati, berdenyut).

## Masalah yang sering muncul

| Gejala | Sebab | Perbaikan |
|---|---|---|
| Kamera tidak diminta | halaman dibuka lewat `http://` atau IP | pakai HTTPS, atau `localhost` saat uji lokal |
| `NotReadableError: Device in use` | kamera dipakai tab atau aplikasi lain | tutup tab lain, tekan `D` lalu nyalakan lagi |
| `Failed to fetch dynamically imported module` | WASM atau model 404 karena folder tidak ikut terkirim | cek `vendor/mediapipe/wasm/` dan `models/` di server |
| `Incorrect response MIME type` untuk `.wasm` | server mengirim `application/octet-stream` | tambahkan tipe `application/wasm` |
| Memuat sangat lama di 3G | 20 MB aset | gunakan `?n=1200`, atau taruh di CDN |
| Halaman putih tanpa error | `importmap` tidak didukung browser lama | pakai Chrome, Edge, Firefox, atau Safari versi terbaru |

## Kalau ingin di belakang reverse proxy yang sudah ada

Banyak VPS sudah menjalankan Caddy atau Nginx untuk layanan lain. Cukup tambah
satu blok `server`/site baru yang menunjuk ke direktori statis. Tidak perlu port
aplikasi, karena tidak ada proses Node yang harus hidup terus: `server.mjs` hanya
untuk pengembangan lokal.

Kalau Caddy di VPS itu berjalan di dalam Docker (pola yang umum: satu folder
`/opt/stack` berisi `compose.yml` dan `Caddyfile`, semua situs dilayani satu
kontainer Caddy), cukup dua langkah:

1. Salin berkas situs ke host, di luar folder konfigurasi:

   ```bash
   rsync -av --delete index.html styles.css src vendor models \
     root@IP_VPS:/opt/stack/sites/sakura/
   ```

2. Tambahkan satu site block di `Caddyfile`, lalu muat ulang tanpa mematikan
   layanan lain:

   ```bash
   docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile
   ```

   Blok itu memakai `root * /srv/sakura` bila folder `sites/` di-mount ke `/srv/`
   di dalam kontainer, seperti contoh resep Caddy di atas. Header cache, `gzip`,
   dan tipe `application/wasm` tetap perlu, karena kontainer Caddy tidak mengatur
   itu sendiri.

Varian tanpa domain tetap mungkin: `sakura.IP-DENGAN-TITIK.sslip.io` mengarah ke
IP itu tanpa mengubah DNS, dan Let's Encrypt menerbitkan sertifikatnya lewat
HTTP. Dengan begitu demo bisa dibuka dari browser mana pun, termasuk dari ponsel,
dan kamera tetap diizinkan karena asalnya HTTPS.
