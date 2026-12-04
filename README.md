# Bimbel Manager

Website manajemen bimbel untuk pemilik, guru, dan orang tua. Antarmuka berbahasa Indonesia dan dirancang untuk HP maupun desktop.

## Status

Implementasi MVP lokal. Belum dipublikasikan ke Netlify atau domain produksi. Remote disiapkan sebagai `git@github.com:yosuatan11/bimbel-manager.git`; autentikasi SSH dan sinkronisasi histori repo dilakukan kemudian.

Nama produk dan identitas yang digunakan adalah **Bimbel Agape**.

## Stack

- Next.js 16 App Router, React 19, TypeScript.
- pnpm workspaces: `apps/web`, `packages/db`, `packages/domain`.
- PostgreSQL, Prisma 7 dengan adapter `pg`.
- Better Auth untuk login, sesi, perubahan kata sandi, dan pembatasan percobaan login. Pendaftaran publik dinonaktifkan.
- Tailwind CSS 4, komponen lokal yang dapat digunakan ulang, ikon Lucide.
- Vitest untuk aturan bisnis dan transaksi; Playwright untuk alur browser.

## Fitur

- Profil siswa/wali, guru, kelas, dan anggota kelas.
- Siklus individual dengan harga, jumlah pertemuan, aturan fee/penggantian yang disalin saat dibuat.
- Katalog template paket dan persentase guru yang otomatis mengikuti layanan saat membuat siklus.
- Pencatatan paket lunas dan rekap pembayaran fee guru.
- Jadwal mingguan, perubahan satu atau jadwal berikutnya, pembatalan, dan deteksi benturan.
- Kehadiran per anak, jatah reguler, hak pengganti, serta guru aktual pengganti.
- Draft laporan, pengajuan, revisi, persetujuan, dan versi laporan terbit.
- Materi bersama dapat disalin ke laporan kosong pada kelas; perkembangan tetap dicatat per anak.
- Tautan orang tua bertoken acak, kedaluwarsa, dapat dicabut, dan hanya menampilkan laporan disetujui.
- Pembatasan akses di server dan riwayat perubahan.

## Menjalankan

Gunakan Node.js 24 LTS dan pnpm 11.26.0. PostgreSQL lokal atau Neon dapat digunakan.

```bash
pnpm install
cp .env.example .env
```

Isi `.env`:

- `DATABASE_URL`: koneksi aplikasi, gunakan pooled URL dari Neon bila tersedia.
- `DIRECT_URL`: koneksi langsung untuk migrasi.
- `BETTER_AUTH_URL`: `http://localhost:3000` untuk lokal, URL HTTPS domain untuk produksi.
- `BETTER_AUTH_SECRET`: rahasia acak minimal 32 karakter; buat dengan `openssl rand -base64 32`.
- `OWNER_EMAIL`, `OWNER_PASSWORD`, `OWNER_NAME`: akun pemilik pertama; kata sandi minimal 12 karakter.
- `SEED_DEMO=false` untuk instalasi operasional.

```bash
pnpm db:generate
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Buka http://localhost:3000 dan masuk dengan akun dari `.env`. Seed tidak mengubah kata sandi akun yang sudah ada.

Urutan penggunaan: Pengaturan → Guru → Siswa → Siklus → Catat lunas → Kelas → Jadwal → Kehadiran → Laporan → Review → Tautan orang tua.

### Data demonstrasi

Untuk database kosong khusus percobaan, set `SEED_DEMO=true` dan `DEMO_TEACHER_PASSWORD` minimal 12 karakter sebelum seed. Akun guru contoh: `guru1@bimbel.test` dan `guru2@bimbel.test`. Kata sandi berasal dari variabel tersebut, tidak ditulis ke repository.

Seed demonstrasi memasang contoh kuota pengganti 2, kabar minimal 3 jam, durasi 60 menit, tautan 7 hari, dan absen pengganti dapat dijadwalkan ulang. Angka ini **hanya data demo**, bukan keputusan operasional pemilik. Instalasi tanpa demo meminta pemilik mengisi aturan sendiri.

Workspace pengembangan awal menggunakan PostgreSQL sementara di `/tmp/bimbel-manager-pg`, port `55439`. Ini hanya untuk pengembangan; jangan memakai folder sementara sebagai penyimpanan produksi.

## Verifikasi

```bash
pnpm typecheck
pnpm test
pnpm build
```

`pnpm test` menjalankan tes domain. Tes integrasi memerlukan database PostgreSQL **terpisah** melalui `TEST_DATABASE_URL` dan dilewati jika variabel ini tidak ada:

```bash
DATABASE_URL="$TEST_DATABASE_URL" DIRECT_URL="$TEST_DATABASE_URL" pnpm db:migrate
TEST_DATABASE_URL="$TEST_DATABASE_URL" pnpm test
```

Jangan arahkan `TEST_DATABASE_URL` ke database produksi. Tes integrasi membuat dan membersihkan fixture serta memperbarui pengaturan dalam database tes.

Tes browser memerlukan aplikasi berjalan dan database demonstrasi:

```bash
pnpm exec playwright install chromium
pnpm test:e2e
```

## Aturan penting

1. Hadir reguler: potong satu jatah, buat fee guru aktual.
2. Absen reguler: potong satu jatah, fee nol; hak pengganti mengikuti kuota dan waktu kabar.
3. Hadir pengganti: gunakan slot asal, tanpa potongan kedua; fee untuk guru aktual pengganti.
4. Absen pengganti: fee nol; hak tetap terbuka atau hangus sesuai konfigurasi siklus.
5. Pembatalan jadwal sebelum finalisasi: tidak memotong jatah dan tidak menghasilkan fee.
6. Finalisasi memakai transaksi serializable, retry konflik, dan constraint unik slot/fee.
7. Fee dibuat saat finalisasi kehadiran; persetujuan laporan hanya mengatur publikasi.
8. Guru/pemilik memakai sesi login; orang tua tidak memperoleh sesi administrasi.

## Batas versi awal

- Koreksi kehadiran tersedia sebelum ada laporan, pembayaran fee, atau rangkaian pengganti lanjutan. Koreksi kasus yang sudah berdampak pada data lanjutan diblokir; alur penyesuaian keuangan belum tersedia.
- Belum ada unggah bukti bayar, refund, penghangusan berdasarkan tanggal, atau pengecualian kuota pengganti manual.
- Satu wali utama per siswa dan satu guru per sesi.
- Tidak ada mode offline, pengiriman WhatsApp otomatis, atau email reset kata sandi. Guru dapat mengganti kata sandi setelah login; pemulihan akun dilakukan operator secara lokal.
- Jadwal berupa agenda dan pengulangan mingguan; belum ada kalender drag-and-drop.
- Akses guru ke histori siswa didasarkan pada penugasan sesi yang tercatat; pengakhiran akses per periode belum tersedia.

Rincian keputusan implementasi: [docs/IMPLEMENTATION.md](docs/IMPLEMENTATION.md). Panduan deployment: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Riwayat perubahan: [CHANGELOG.md](CHANGELOG.md).

Hasil pengujian dan screenshot: [docs/VERIFICATION.md](docs/VERIFICATION.md).
