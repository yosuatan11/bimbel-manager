# Deployment Netlify + Neon / Cloudflare Tunnel

Status: origin lokal dan Cloudflare Tunnel aktif; deployment hosting permanen, database production, dan SSH GitHub belum dikerjakan.

## 1. GitHub

Remote lokal: `git@github.com:yosuatan11/bimbel-manager.git`.

Setelah SSH dikonfigurasi, jalankan `git fetch origin` dan periksa branch/histori remote. Folder saat ini dibuat lokal karena repo belum dapat dibaca; jangan force-push atau menimpa isi remote. Jika repo memiliki commit, integrasikan perubahan pada branch baru berdasarkan histori tersebut.

Sebelum commit, pastikan `.env`, credential, database lokal, `test-results`, dan `node_modules` tidak ikut terlacak.

## 2. Neon

1. Buat proyek PostgreSQL dan pilih wilayah sedekat mungkin dengan runtime aplikasi.
2. Simpan pooled connection sebagai `DATABASE_URL` dan direct connection sebagai `DIRECT_URL`.
3. Gunakan database/branch terpisah untuk produksi, preview, dan pengujian.
4. Dari terminal tepercaya dengan variabel produksi, jalankan `pnpm db:generate` dan `pnpm db:migrate`.
5. Jalankan seed dengan `SEED_DEMO=false`, email pemilik, dan kata sandi kuat.
6. Hindari memasang `OWNER_PASSWORD` atau `DEMO_TEACHER_PASSWORD` di Netlify; keduanya hanya diperlukan saat seed lokal.

Jangan menjalankan seed demonstrasi di produksi. Jangan menaruh foto atau berkas besar di tabel PostgreSQL.

## 3. Netlify

1. Hubungkan repo GitHub.
2. Base directory: root repository. Package directory: `apps/web` bila diminta UI Netlify.
3. Build command: `pnpm build`; publish directory: `apps/web/.next`.
4. `netlify.toml` mengaktifkan adapter Next.js dan menetapkan Node 24/pnpm.
5. Atur secret environment: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`.
6. `DIRECT_URL` hanya diperlukan oleh proses migrasi; build aplikasi tidak menjalankan migrasi secara otomatis.
7. Mulai dari domain `.netlify.app` untuk smoke test. Ganti `BETTER_AUTH_URL` ketika memakai domain sendiri.

Netlify perlu mengemas paket workspace dan generated Prisma client. `pnpm build` menjalankan generate sebelum build Next.js. Deployment pertama tetap perlu diverifikasi karena adapter dan environment hosting dapat berbeda dari lokal.

## 4. Domain

Tambahkan domain/subdomain yang diinginkan di pengaturan domain Netlify dan ikuti record DNS yang ditampilkan Netlify. Jangan menyalin IP atau target CNAME generik dari dokumen ini. Pertahankan record email yang sudah ada.

Pastikan HTTPS aktif. `BETTER_AUTH_URL` harus memakai URL kanonis persis, misalnya `https://bimbel.domain-anda.id`. Gunakan satu host kanonis untuk menghindari mismatch cookie dan Origin pada Server Actions.

## 5. Verifikasi produksi

- Login/logout pemilik dan guru berhasil.
- Guru tidak dapat membuka halaman pemilik atau sesi guru lain.
- Satu finalisasi tidak menggandakan jatah/fee saat dikirim ulang.
- Orang tua hanya melihat laporan disetujui; tautan kedaluwarsa/dicabut gagal diakses.
- Tautan orang tua memakai respons private/no-store dan tidak terindeks.
- Periksa layout HP dan pesan gagal simpan.
- Jangan cache halaman data siswa secara publik.
- Hindari merekam URL lengkap temporary link pada analitik/log tambahan.

## 6. Menjalankan lokal/VPS melalui Cloudflare Tunnel

Cloudflare Tunnel cocok ketika Next.js berjalan di laptop, server rumah, atau VPS sendiri. Tunnel yang dikelola dari dashboard harus memiliki Published application dengan service `http://localhost:3000`; connector `cloudflared` berjalan sebagai service systemd dan tidak memerlukan port forwarding.

Di mesin origin:

```bash
sudo install -m 0644 scripts/bimbel-manager.service /etc/systemd/system/bimbel-manager.service
sudo systemctl daemon-reload
sudo systemctl enable --now bimbel-manager
sudo systemctl status bimbel-manager --no-pager
```

Jika tidak memiliki akses `sudo`, pasang sebagai service user:

```bash
mkdir -p ~/.config/systemd/user
install -m 0644 scripts/bimbel-manager.user.service ~/.config/systemd/user/bimbel-manager.service
systemctl --user daemon-reload
systemctl --user enable --now bimbel-manager
systemctl --user status bimbel-manager --no-pager
```

Untuk tunnel yang dikelola dari CLI, simpan token dengan permission `600`, lalu pasang service connector user:

```bash
umask 077
cloudflared tunnel token "bimbel agape" > /tmp/bimbel-agape.token
install -m 600 /tmp/bimbel-agape.token ~/.cloudflared/bimbel-agape.token
rm -f /tmp/bimbel-agape.token
install -m 0644 scripts/bimbel-agape-cloudflared.user.service ~/.config/systemd/user/bimbel-agape-cloudflared.service
systemctl --user daemon-reload
systemctl --user enable --now bimbel-agape-cloudflared
```

Pastikan connector tunnel sudah aktif:

```bash
sudo systemctl enable --now cloudflared
sudo systemctl status cloudflared --no-pager
```

Jangan menyimpan token tunnel di repository. `BETTER_AUTH_URL` di `.env` harus diubah ke hostname publik HTTPS yang dibuat di Cloudflare, lalu service aplikasi di-restart:

```bash
sudo systemctl restart bimbel-manager
```

Jika route tunnel menggunakan port lain, ubah `Environment=PORT=3000` dan `service` pada dashboard secara bersamaan. `502 Bad Gateway` biasanya berarti service Next.js berhenti atau port pada dashboard tidak sama dengan port aplikasi.

## 7. Kuota dan backup

Pantau kredit Netlify dan kuota Neon. Paket gratis dapat membatasi akses ketika kuota habis; tidak ada jaminan kecukupan hanya dari jumlah siswa.

Siapkan backup database berkala ke lokasi terpisah dan uji pemulihannya. Jangan mengandalkan snapshot pengembangan atau folder `/tmp`. Akun hosting, secret, backup, dan DNS tetap menjadi konfigurasi eksternal yang belum dikerjakan pada workspace ini.

Referensi resmi: [Next.js di Netlify](https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/), [harga Netlify](https://www.netlify.com/pricing/), [paket gratis Neon](https://neon.com/blog/how-to-make-the-most-of-neons-free-plan).
