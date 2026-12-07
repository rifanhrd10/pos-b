# Bayaro POS

Aplikasi Point of Sale berbasis web untuk operasional bisnis Food & Beverage: mengelola menu, melayani pesanan, mencatat pembayaran, memantau stok antar-outlet, dan merekonsiliasi kas saat pergantian shift.

Bayaro menggabungkan dashboard pengelola dan antarmuka kasir dalam satu aplikasi Next.js. Struktur datanya mendukung beberapa bisnis (*multi-tenant*), dengan outlet, karyawan, pengaturan, dan transaksi yang terhubung ke bisnis masing-masing.

[Lihat aplikasi](https://pos.bayaro.id) · [Workflow CI/CD](https://github.com/rifanhrd10/pos-b/actions/workflows/deploy.yml) · [Model database](prisma/schema.prisma)

## Mengapa project ini dibuat?

Operasional kedai tidak berhenti pada pencatatan penjualan. Pengelola perlu mengetahui stok setiap outlet, membatasi akses karyawan, meninjau laporan, dan membandingkan uang kas aktual dengan transaksi yang tercatat. Kasir membutuhkan alur yang berbeda: memilih outlet, membuka shift, memasukkan pesanan, dan menyelesaikan pembayaran.

Bayaro memodelkan kebutuhan tersebut sebagai satu alur operasional. Project ini memperlihatkan implementasi aplikasi full-stack yang mencakup antarmuka pengguna, autentikasi, logika bisnis di server, database relasional, integrasi layanan eksternal, dan deployment melalui CI/CD.

## Tampilan aplikasi

### Dashboard pengelola

![Dashboard Bayaro dengan ringkasan pendapatan, transaksi, dan grafik omzet](docs/assets/screenshots/manual-assets-dashboard.png)

### Antarmuka kasir

![Antarmuka kasir Bayaro dengan denah meja dan panel pesanan aktif](docs/assets/screenshots/manual-assets-pos.png)

Screenshot di atas berasal dari dokumentasi dengan data demo. Tampilan tersebut menunjukkan kondisi saat pengambilan gambar, bukan metrik penggunaan atau jaminan tampilan versi terbaru.

## Fitur utama

| Area | Yang tersedia |
| --- | --- |
| Akun dan onboarding | Registrasi, login, serta pengaturan awal bisnis dan outlet. |
| Multi-outlet | Pengelolaan outlet dan pemilihan konteks outlet untuk operasional. |
| Karyawan dan hak akses | Role, permission, penugasan outlet, serta PIN kasir. |
| Katalog menu | Produk, kategori, varian, topping, harga, dan gambar produk. |
| POS kasir | Pesanan dine-in/takeaway, meja, keranjang, catatan pesanan, dan pesanan yang ditahan. |
| Pembayaran | Tunai, QRIS statis dengan upload gambar, transfer bank, dan integrasi Midtrans/Xendit. |
| Persediaan | Stok per outlet, penyesuaian stok, opname, transfer, dan daftar stok rendah. |
| Shift dan kas | Pembukaan shift, saldo awal, penutupan shift, dan rekonsiliasi kas. |
| Pelanggan dan promo | Data pelanggan, riwayat transaksi, voucher, bundle, dan pengaturan promo. |
| Dashboard dan laporan | Ringkasan penjualan, laporan produk/inventori/kasir, grafik, dan ekspor Excel. |
| Administrasi platform | Pengelolaan bisnis, paket, permintaan pembayaran langganan, dan log aktivitas. |
| Struk dan printer | Pengaturan struk serta implementasi ESC/POS melalui Web Bluetooth dan Web Serial. |
| API mobile | Endpoint versi `/api/v1` untuk autentikasi, perangkat, shift, laporan, dan sinkronisasi. |
| Bantuan penyusunan menu | Integrasi Gemini untuk rekomendasi produk dan membaca gambar menu, dengan API key yang dikonfigurasi. |

Integrasi pembayaran memerlukan akun merchant, kredensial, dan konfigurasi callback. QRIS statis tetap membutuhkan konfirmasi pembayaran manual. Dukungan printer bergantung pada browser dan perangkat; keberadaan implementasi bukan jaminan kompatibilitas semua printer.

## Alur penggunaan

1. Pengelola mendaftarkan akun dan menyelesaikan onboarding bisnis.
2. Pengelola menyiapkan outlet, menu, stok, metode pembayaran, serta akses karyawan.
3. Kasir masuk melalui akun dashboard atau halaman `/kasir/enter` dengan alur identifikasi toko, outlet, dan PIN.
4. Kasir membuka shift, mencatat pesanan, lalu memproses pembayaran.
5. Saat shift ditutup, kasir mencatat kas aktual untuk rekonsiliasi. Pengelola dapat meninjau transaksi dan laporan.

## Arsitektur dan keputusan teknis

```mermaid
flowchart TD
    Web[Dashboard dan POS web] --> Next[Next.js App Router]
    Mobile[Klien mobile] --> API[Route Handlers /api/v1]
    Next --> Actions[Server Actions]
    Next --> Routes[Route Handlers]
    Actions --> Prisma[Prisma ORM]
    Routes --> Prisma
    API --> Prisma
    Prisma --> DB[(PostgreSQL)]
    Routes --> External[Payment gateway dan Gemini]
    Actions --> External
```

- Next.js App Router menempatkan halaman dashboard, kasir, Server Actions, dan endpoint HTTP dalam satu codebase. Perubahan antarmuka dan logika bisnis dapat dikelola bersama tanpa backend web terpisah.
- PostgreSQL menyimpan relasi bisnis, outlet, karyawan, pesanan, dan pembayaran. Prisma menyediakan akses bertipe dan riwayat migrasi schema.
- NextAuth menggunakan autentikasi credentials dan sesi JWT untuk web. Kode permission dan konteks bisnis berada di sisi server untuk digunakan pada operasi pengelolaan data.
- Route Handlers menangani kebutuhan HTTP seperti upload, callback pembayaran, dan API mobile. API mobile memiliki modul autentikasi dan sinkronisasi tersendiri.
- Docker memaketkan aplikasi untuk deployment. Data PostgreSQL dan file upload menggunakan volume persisten pada konfigurasi Compose.

Implementasi terkait dapat ditelusuri di [`src/actions`](src/actions), [`src/lib/auth.ts`](src/lib/auth.ts), [`src/lib/permissions.ts`](src/lib/permissions.ts), dan [`src/app/api`](src/app/api).

Sinkronisasi transaksi mobile memeriksa langganan toko dari sesi login yang terverifikasi saat kiriman diterima. Toko berstatus aktif, trial, atau grace dapat mengirim antrean lama tanpa bergantung pada waktu penerbitan lisensi offline. Kiriman yang sebelumnya ditolak karena lisensi dapat dicoba ulang dengan mutation ID yang sama; validasi outlet, perangkat, item, dan nominal tetap berlaku. Respons diterima hanya diberikan setelah transaksi tersimpan.

## Teknologi

| Bagian | Teknologi |
| --- | --- |
| Framework | Next.js 15, React 19, TypeScript |
| Database | PostgreSQL, Prisma ORM 6 |
| Autentikasi web | NextAuth v5 beta, bcryptjs |
| Antarmuka | Tailwind CSS 3, Lucide, driver.js |
| Validasi | Zod |
| Grafik dan ekspor | Recharts, xlsx |
| Integrasi | Midtrans, Xendit, Google Gemini |
| Delivery | GitHub Actions, Docker, GHCR, VPS |

Versi dependency mengikuti [`package.json`](package.json) dan `package-lock.json`.

## Menjalankan secara lokal

### Prasyarat

- Node.js 20 dan npm, sesuai konfigurasi CI/Docker saat ini.
- PostgreSQL 16 untuk menyamai database pada CI dan Docker Compose.
- Database development khusus. Jangan gunakan koneksi database produksi untuk mencoba seed atau perubahan schema.

### 1. Ambil source dan install dependency

```bash
git clone https://github.com/rifanhrd10/pos-b.git
cd pos-b
npm ci
cp .env.example .env
```

### 2. Siapkan database dan environment

Buat database kosong `bayaro_pos` beserta user PostgreSQL lokal yang memiliki akses ke database tersebut. Isi `.env` dengan kredensial lokalmu:

```dotenv
DATABASE_URL="postgresql://LOCAL_USER:LOCAL_PASSWORD@127.0.0.1:5432/bayaro_pos"
AUTH_SECRET="GANTI_DENGAN_SECRET_ACAK"
AUTH_URL="http://localhost:3000"
NEXTAUTH_URL="http://localhost:3000"
```

`LOCAL_USER`, `LOCAL_PASSWORD`, dan nilai `AUTH_SECRET` di atas adalah placeholder yang harus diganti. Gunakan output perintah berikut sebagai `AUTH_SECRET`:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

`.env` diabaikan oleh Git. Jangan memasukkan kredensial database atau layanan eksternal ke repository.

### 3. Terapkan schema dan jalankan aplikasi

```bash
npx prisma generate
npx prisma migrate deploy
npm run dev
```

Buka [http://localhost:3000](http://localhost:3000). Registrasi akun melalui `/register`, lalu ikuti onboarding.

### Data demo lokal (opsional)

Untuk database development khusus yang ingin diisi contoh bisnis, produk, karyawan, dan transaksi:

```bash
npm run db:seed
```

Seeder membuat akun dengan kredensial tetap untuk pengujian. Detailnya ada di [`prisma/seed.ts`](prisma/seed.ts). Jangan jalankan seeder pada database produksi atau database berisi data penting.

Tiga shortcut akun demo pada halaman login hanya dirender saat `NODE_ENV=development`, seperti ketika menjalankan `npm run dev`. Build production tidak menampilkan shortcut tersebut. Pembatasan tampilan ini tidak menghapus atau menonaktifkan akun yang pernah dibuat oleh seeder.

### Konfigurasi tambahan

| Konfigurasi | Kegunaan |
| --- | --- |
| `GEMINI_API_KEY` | Fallback key integrasi Gemini; kode juga menerima key milik owner. |
| `UPLOAD_DIR` | Direktori penyimpanan file; default `public/uploads`. |
| `MOBILE_AUTH_SECRET` | Secret autentikasi mobile; fallback ke `AUTH_SECRET`. |
| `MOBILE_MEDIA_BASE_URL` | Base URL file media dalam respons sinkronisasi mobile. |

Konfigurasikan kredensial payment gateway melalui pengaturan pembayaran aplikasi. Gunakan kredensial sandbox/test sebelum mencoba transaksi; jangan memakai kredensial pembayaran produksi pada salinan DB lokal.

## Perintah pengembangan

| Perintah | Kegunaan |
| --- | --- |
| `npm run dev` | Menjalankan development server. |
| `npm run build` | Membuat build production Next.js. |
| `npm start` | Menjalankan hasil build production. |
| `npm run db:seed` | Mengisi data contoh ke database development. |
| `npx tsc --noEmit --incremental false` | Memeriksa tipe TypeScript. |
| `npx prisma migrate dev --name nama_perubahan` | Membuat migration saat pengembangan; gunakan hanya pada database development. |
| `npx prisma migrate deploy` | Menerapkan migration yang sudah tersimpan. |
| `npx prisma studio` | Membuka antarmuka penelusuran database. |

## CI/CD dan deployment

Workflow ada di [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).

```mermaid
flowchart LR
    PR[PR ke main] --> Checks[Migrasi dan schema drift + TypeScript dan build]
    Checks --> Review[Review dan merge]
    Review --> Main[Push ke main]
    Main --> Validate[Validasi ulang]
    Main --> Image[Build dan push image ke GHCR]
    Validate --> Deploy[Deploy VPS dan terapkan migrasi]
    Image --> Deploy
```

- PR ke `main` menjalankan `check-migrations` dan `check-app`. Job publish image dan deploy tidak berjalan pada event PR.
- Cek migrasi menggunakan database PostgreSQL sementara: menerapkan migration, memeriksa status, lalu membandingkan schema hasilnya dengan `schema.prisma`.
- Push ke `main` menjalankan validasi serta build image. Deploy menunggu seluruh job yang dibutuhkan berhasil, kemudian memperbarui container dan menerapkan migration.
- Workflow juga mendukung pemicu manual. Guard publish/deploy tetap membatasi keduanya ke branch `main`.
- Workflow memerlukan secret `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, dan `AUTH_SECRET`. `GEMINI_API_KEY` digunakan bila integrasi AI diaktifkan; registry memakai `GITHUB_TOKEN`.

[`Dockerfile`](Dockerfile) menggunakan multi-stage build. [`docker-compose.yml`](docker-compose.yml) menyediakan service aplikasi dan PostgreSQL, dengan volume terpisah untuk database dan upload. Konfigurasi Compose saat ini mengarah ke domain produksi dan image registry; sesuaikan sebelum digunakan pada environment lain.

Proteksi branch adalah pengaturan GitHub terpisah dari workflow. Adanya CI tidak otomatis melarang merge tanpa checks. Repository ini juga belum memiliki alur deployment staging dalam workflow tersebut.

## Struktur repository

```text
prisma/                  Schema, migration, dan seed data
src/actions/             Server Actions untuk operasi bisnis
src/app/(auth)/          Login dan registrasi
src/app/(dashboard)/     Dashboard serta halaman pengelolaan
src/app/(kasir)/         Antarmuka POS
src/app/(kasir-public)/  Alur masuk kasir menggunakan PIN
src/app/(itadmin)/       Administrasi platform
src/app/api/             Upload, callback pembayaran, dan API mobile
src/components/          Komponen antarmuka
src/lib/                 Auth, permission, gateway, printer, dan utilitas
public/                  Asset publik dan direktori upload lokal
docs/                    Dokumentasi, screenshot, manual, dan bahan branding
scripts/                 Generator manual, seed tambahan, dan alat pemeliharaan
prototypes/              Prototype Vite yang terpisah dari aplikasi utama
.github/workflows/       Validasi PR dan deployment
```

## Cakupan dan batasan

Source code memuat implementasi fitur yang dijelaskan di atas. Ketersediaan integrasi eksternal tetap bergantung pada konfigurasi layanan, kredensial, dan perangkat yang digunakan. README ini tidak menyatakan seluruh integrasi sudah diuji end-to-end pada setiap environment.

CI saat ini memeriksa migration, schema drift, TypeScript, dan build aplikasi. Pemeriksaan tersebut belum mencakup pengujian end-to-end seluruh alur kasir, pembayaran merchant, sinkronisasi mobile, atau kompatibilitas printer fisik.

Endpoint mobile tersedia di repository ini, tetapi aplikasi klien mobile tidak menjadi bagian dari source web ini. Dokumentasi kebutuhan dan fase pengembangan dapat dibaca di [`docs/phases`](docs/phases).
