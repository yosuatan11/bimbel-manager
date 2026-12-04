# Hasil verifikasi lokal

Tanggal: 21 September 2026.

## Hasil

| Pemeriksaan | Hasil |
|---|---|
| Build produksi Next.js | Lulus |
| Pemeriksaan TypeScript | Lulus |
| Tes domain | 7 lulus |
| Tes transaksi PostgreSQL | 19 lulus |
| Tes browser Playwright pada build produksi | 4 lulus |

Total 30 tes lulus. Pengujian menggunakan data demonstrasi; belum mencakup akun hosting, deployment Netlify, DNS, HTTPS domain produksi, atau pemulihan backup eksternal.

## Skenario yang diperiksa

- Fee 30%/70%, pembulatan, dan batas waktu pemberitahuan.
- Absen tanpa fee; pengganti menghasilkan fee untuk guru aktual tanpa potongan jatah kedua.
- Kuota habis, absen pada pengganti, finalisasi ganda bersamaan, dan rollback seluruh peserta ketika ada input tidak valid.
- Pembatalan, benturan jadwal, pencegahan pemesanan melebihi jatah, dan finalisasi sebelum waktu belajar.
- Akses guru ke sesi miliknya, larangan perintah pemilik, dan pencegahan pembayaran fee dua kali.
- Laporan absen ditolak; laporan terbit tetap tersedia ketika versi baru menunggu review.
- Login/logout, pendaftaran publik ditolak, seluruh halaman utama dibuka.
- Layout desktop 1440 px dan HP 390 px; halaman utama tidak meluber horizontal.
- Penggantian jenis layanan mengisi persentase guru sesuai konfigurasi.
- Halaman orang tua hanya menampilkan laporan disetujui, tidak menerima penggantian identitas anak lewat query string, dan menolak tautan kedaluwarsa/dicabut.

## Screenshot

- [Dashboard desktop](screenshots/dashboard-desktop.png)
- [Dashboard HP](screenshots/dashboard-mobile.png)
- [Halaman orang tua di HP](screenshots/parent-mobile.png)

## Cara mengulang

Ikuti README untuk database uji terpisah dan seed demonstrasi. Tes browser menyetel ulang laporan contoh Alya ke status menunggu review dan mencabut tautan contoh setelah selesai. Jangan menjalankannya pada database operasional.

Lingkungan sesi awal memakai Node 26.8.2 dan PostgreSQL lokal. Node 24 LTS ditetapkan sebagai target deployment/CI; pemeriksaan CI GitHub belum dijalankan karena kode belum disinkronkan ke remote.
