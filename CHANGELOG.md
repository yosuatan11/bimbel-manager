# Changelog

Semua perubahan penting dicatat di sini. Versi mengikuti Semantic Versioning; perubahan berikutnya ditambahkan pada bagian Unreleased sebelum dirilis.

## [Unreleased]

### Menunggu konfigurasi eksternal

- Autentikasi SSH dan sinkronisasi ke repo `yosuatan11/bimbel-manager`.
- Pembuatan database Neon, deployment Netlify, dan pengaitan domain milik pengguna.

### Deployment lokal

- Connector `cloudflared` aktif sebagai service systemd dan menerima konfigurasi tunnel dari dashboard.
- Origin Next.js berjalan di `127.0.0.1:3000` melalui user-level systemd service `bimbel-manager` yang enabled dan restart-on-failure.
- Tunnel `bimbel agape` pada akun Cloudflare domain dikonfigurasi via CLI untuk `bimbel-agape.biz.id`; token disimpan sebagai file permission `600` dan connector user-level dipasang.
- Dokumentasi Cloudflare Tunnel dan prosedur service ditambahkan ke `docs/DEPLOYMENT.md`.

## [0.1.0] — 2026-09-21

### Added

- Monorepo pnpm dengan aplikasi Next.js, paket database Prisma, dan paket logika bisnis.
- Login pemilik/guru memakai Better Auth, pendaftaran publik tertutup, sesi database, dan perubahan kata sandi.
- Tampilan mobile dan desktop: dashboard, siswa, detail siswa, guru, kelas, jadwal, pertemuan, laporan, fee, pengaturan, dan aktivitas.
- Siklus individual, harga paket, pelunasan di awal, serta snapshot persentase dan kebijakan penggantian.
- Katalog template paket, pengarsipan template, dan pengisian persentase otomatis berdasarkan layanan.
- Jadwal reguler mingguan, perubahan satu/rangkaian jadwal, pembatalan, dan validasi benturan.
- Kehadiran per anak dengan pencatatan alasan absen dan waktu pemberitahuan.
- Hak pengganti yang terkait dengan slot asal; kebijakan absen pengganti dapat dikonfigurasi.
- Fee berbasis pembelajaran terlaksana: absen nol, pengganti membayar guru aktual tanpa pemotongan jatah tambahan.
- Pembulatan fee deterministik per slot, rekap, dan pencatatan pembayaran fee terpilih.
- Draft, pengajuan, revisi, persetujuan, dan versi laporan perkembangan.
- Penyalinan materi bersama ke laporan kelas yang masih kosong; catatan anak tetap individual.
- Temporary link orang tua dengan hash token, batas waktu, pencabutan, dan penyaringan laporan terbit.
- Riwayat audit serta koreksi terbatas untuk pertemuan yang belum memiliki dampak lanjutan.
- Migrasi PostgreSQL, seed akun pemilik, dan data demo opsional.
- Pengujian domain, transaksi database, serta browser desktop/mobile.
- Dokumentasi planning, setup, keputusan implementasi, dan deployment.

### Reliability and access control

- Transaksi serializable dan constraint unik mencegah penggandaan slot, hak pengganti, fee, dan pembayaran.
- Pemeriksaan role dan penugasan di server, termasuk saat form dimanipulasi.
- Laporan belum disetujui tidak ditampilkan ke orang tua; versi lama tetap terbit saat revisi menunggu pemeriksaan.
- Form autentikasi menggunakan POST dan menunggu kesiapan interaksi sebelum dapat dikirim.

### Verification

- Verifikasi lokal: build produksi dan TypeScript lulus, 26 tes domain/transaksi serta 4 tes browser lulus. Rincian dan screenshot tersedia di `docs/VERIFICATION.md`.

### Known limitations

- Belum dideploy ke hosting publik permanen; SSH GitHub dan database production masih perlu dikonfigurasi.
- Koreksi setelah laporan/pembayaran/pengganti lanjutan diblokir; belum ada ledger penyesuaian fee.
- Unggah bukti bayar, pemulihan email, dan kalender visual belum tersedia; lihat README untuk cakupan lengkap.
