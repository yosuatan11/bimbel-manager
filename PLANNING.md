# Bimbel Manager — Planning, Fitur, dan Aturan

Dokumen ini merangkum perencanaan, fitur yang sudah ada, dan aturan bisnis/teknis
aplikasi **Bimbel Manager** (Bimbel Agape) per **23 Desember 2026**.
Dipakai sebagai acuan bersama sebelum mengembangkan fitur berikutnya.

---

## 1. Ringkasan Produk

- **Tujuan:** mengelola operasional bimbel dalam satu aplikasi: siswa, paket
  belajar, kelas, jadwal, absensi, laporan belajar, tagihan wali, honor guru,
  dan portal wali.
- **Pengguna:** Owner (pemilik/pengelola), Guru, dan Wali murid (lewat tautan
  portal, tanpa akun).
- **Alamat:** https://bimbel.yosua.web.id
- **Manual:** `/manual-owner.pdf` dan `/manual-guru.pdf` di dalam aplikasi,
  format per layar dengan penanda bernomor di tombol + alur pemakaian.
- **Video tutorial:** Owner dan Guru, rekaman layar hidup dengan petunjuk klik.

### Status terkini

- Database produksi **sengaja direset owner pada 22 Desember 2026** untuk mulai
  bersih. Saat dokumen ini dibuat, produksi kosong: hanya akun Owner,
  pengaturan kembali awal (honor Rp 0, No. WhatsApp Admin kosong, info bank
  masih contoh). Data lama tersimpan sebagai cadangan di server.
- Kode terakhir ter-deploy 15 Desember 2026 (skema honor nominal tetap).
- Manual + video Owner versi "mulai dari nol" selesai 22 Desember 2026;
  pemasangan PDF baru ke aplikasi menunggu keputusan owner.

---

## 2. Planning (Arah Pengembangan)

### Prinsip pengembangan

1. **Batch kecil, terverifikasi.** Setiap batch perubahan: backup dulu, tes
   otomatis + skenario, deploy, verifikasi produksi, commit lokal.
2. **Keputusan kebijakan tidak dibundel diam-diam.** Pilihan yang mengubah
   aturan bisnis (mis. siapa boleh mengatur jadwal, cara hitung honor) harus
   dikonfirmasi owner tersendiri, tidak ikut "gas semua".
3. **Data contoh hanya di instance uji.** Produksi tidak diisi data uji.
4. **Format dokumentasi tetap:** manual PDF per layar terpisah Owner/Guru
   dengan penanda tombol; video rekaman hidup berpetunjuk klik, layar stabil,
   transisi antar bab. Tidak diulang tanya tiap revisi.
5. **Bahasa antarmuka:** Bahasa Indonesia, istilah sehari-hari bimbel
   (Paket, Honor Guru, Pilihan Paket, Daftar Siswa Cepat).

### Urutan setup dari nol (setelah reset)

1. Pengaturan awal: honor nominal Kelompok/Privat, No. WhatsApp Admin,
   info bank, kuota pengganti, batas jam kabar, kebijakan absen pengganti.
2. Tambah akun guru.
3. Buat Pilihan Paket (termasuk nominal honor per paket).
4. Daftar Siswa Cepat (siswa + paket + tagihan + tautan wali sekaligus).
5. Buat kelas dan anggota (bila kelompok).
6. Buat jadwal (boleh multi-hari per minggu).
7. Jalankan sesi → Selesaikan Sesi (absen + laporan).
8. Review laporan, tagih wali, bayar honor guru.

### Ide pengembangan berikutnya (belum diputuskan)

- Pengingat otomatis terjadwal (bukan hanya tombol WA manual).
- Laporan keuangan ringkas per bulan (pemasukan vs honor keluar).
- Ekspor data (siswa/tagihan/honor) ke spreadsheet.
- Notifikasi ke guru saat jadwal berubah.
- Uji pemakaian sesi nyata bersama guru, lalu perbaiki temuan lapangan.

Item di atas adalah usulan, bukan komitmen. Prioritas ditentukan owner.

---

## 3. Fitur yang Sudah Ada

### 3.1 Akun dan keamanan

- Login email + kata sandi; sesi cookie aman (HttpOnly, Secure di HTTPS).
- Peran **OWNER** dan **TEACHER** dengan hak akses berbeda (lihat Aturan).
- Ganti kata sandi membatalkan sesi lain; kata sandi minimal 12 karakter.
- Token sesi disimpan sebagai hash SHA-256; tidak ada kata sandi bawaan di kode.
- Pembatasan laju login (rate limit) dan catatan audit login/gagal/logout.
- Log server mencatat durasi tiap mutasi dan pesan error, untuk menelusuri
  keluhan "simpan lambat" atau gagal simpan.

### 3.2 Beranda dan Perlu Tindakan

- Ringkasan angka penting (siswa aktif, sesi, tagihan, honor).
- Panel **Perlu Tindakan**: sesi jatuh tempo/lewat yang belum diabsen,
  laporan menunggu review, tagihan belum lunas yang dekat jatuh tempo,
  paket berbayar dengan sisa 1–2 pertemuan.
- Tampilan guru menyesuaikan: tugasnya sendiri (draft/revisi laporan, sesi).

### 3.3 Siswa dan paket belajar

- **Daftar Siswa Cepat (wizard 1 pintu):** satu formulir membuat siswa,
  paket belajar, tagihan, dan tautan wali secara atomik (gagal = tidak ada
  data setengah jadi / duplikat saat diulang).
- Paket belajar (siklus): nama, layanan Kelompok/Privat, harga, jumlah
  pertemuan, nominal honor terkunci, sisa pertemuan terlihat.
- Paket belum lunas tetap terlihat dan bisa dijadwalkan, ditandai
  "(belum lunas)"; absensi ditolak sampai lunas.
- **Perpanjang paket 1 klik:** menyalin harga, pertemuan, nominal honor,
  kebijakan pengganti; opsional langsung buat tagihan.
- **Pilihan Paket (template):** tambah, ubah, nonaktifkan; template nonaktif
  tidak muncul di pilihan dan ditolak untuk paket baru.

### 3.4 Kelas

- Kelas kelompok dengan mata pelajaran, layanan, lokasi.
- Tambah anggota massal via centang banyak siswa sekaligus (idempoten:
  yang sudah anggota dilewati).

### 3.5 Jadwal

- Buat jadwal cepat: judul dan lokasi boleh kosong (terisi otomatis),
  guru bawaan owner, peserta dipilih via centang.
- **Pola multi-hari:** pilih hari (Senin–Minggu) × jumlah minggu, mis.
  Senin+Kamis selama 4 minggu = 8 sesi sekali buat; semua sesi dicek bentrok
  dulu, gagal satu = tidak ada yang tersimpan.
- Ubah jadwal (judul, guru, waktu, durasi, lokasi) dengan cek bentrok guru.
- Duplikat sesi ke tanggal lain; batalkan sesi.
- Filter jadwal per guru, pencarian, badge "Hari ini" dan "Besok".
- Tombol **Ingatkan via WA** ke wali untuk sesi besok.

### 3.6 Jadwal kosong guru (ketersediaan)

- Guru menyetor jadwal kosong mingguan (per hari, rentang jam) di menu
  **Jadwal Kosong Saya**.
- Owner melihat ringkasannya saat membuat jadwal.
- Jadwal di luar ketersediaan guru **memperingatkan, tidak memblokir**:
  peringatan kuning tampil, jadwal tetap tersimpan.

### 3.7 Selesaikan Sesi (absensi + laporan)

- Satu panel untuk satu sesi: materi diisi sekali untuk semua peserta,
  semua bawaan Hadir, tiap siswa bisa diubah Hadir/Izin/Absen,
  tombol **Semua Hadir**, progres + tingkat pemahaman per siswa hadir.
- Satu tombol **Simpan Absen & Laporan** menyimpan semuanya atomik;
  laporan bisa langsung diajukan untuk review owner atau disimpan draft.
- Sesi yang belum mulai tidak bisa difinalisasi; absensi harus lengkap
  untuk semua peserta tepat satu kali.

### 3.8 Laporan belajar

- Alur: Draft → Diajukan → Disetujui / Minta Revisi (dengan catatan) →
  diperbaiki guru → diajukan lagi.
- Owner me-review isi laporan lengkap, bukan hanya judul.
- Laporan tampil di portal wali setelah disetujui.

### 3.9 Keuangan: tagihan wali

- Tagihan terhubung ke paket; buat tagihan bersamaan paket secara atomik.
- Tandai lunas dengan pilihan metode + referensi pembayaran; status paket
  dan tagihan selalu sinkron.
- Tombol **Ingatkan via WA** ke nomor wali (template berisi nomor tagihan,
  nama siswa, nominal, jatuh tempo).
- Riwayat tagihan (belum lunas dan lunas) tampil di portal wali.

### 3.10 Keuangan: honor guru

- **Nominal tetap per siswa per sesi** (bukan persentase), diatur tiga lapis:
  1. Default di Pengaturan (Kelompok dan Privat terpisah),
  2. Per Pilihan Paket,
  3. Bisa diubah saat membuat paket siswa, lalu terkunci untuk paket itu.
- Sesi kelompok 5 siswa hadir = honor 5 × nominal.
- Pembayaran honor per sesi terpilih: centang sesi, **Pilih Semua/Kosongkan**,
  bayar sekaligus; pilihan tidak valid ditolak seluruhnya (tidak membayar
  sebagian diam-diam).
- Guru melihat honornya sendiri di menu **Honor Saya**.

### 3.11 Tautan dan portal wali

- **Tautan permanen per siswa:** tautan yang sama bisa ditampilkan dan
  dikirim ulang berkali-kali, tidak berganti tiap klik. Ada tombol
  **Ganti Tautan** (mencabut tautan lama) dan **Cabut Akses**.
- Portal wali menampilkan: sisa pertemuan, jadwal berikutnya, laporan
  disetujui, riwayat tagihan, info bank, dan tombol **Konfirmasi via
  WhatsApp** ke admin untuk tagihan belum lunas.
- Data portal diminimalkan: tanpa alamat, catatan internal, nomor wali,
  referensi pembayaran, atau nominal honor.

### 3.12 Pengaturan dan administrasi

- Pengaturan: nama bimbel, honor nominal Kelompok/Privat, kuota pengganti,
  batas jam kabar, masa berlaku tautan wali, durasi bawaan, kebijakan absen
  pengganti, info bank, No. WhatsApp Admin.
- **Backup database** konsisten (snapshot) dari aplikasi, plus backup
  otomatis harian di server disimpan 14 hari.
- **Log audit:** siapa melakukan apa (buat/ubah/batal jadwal, bayar, tautan,
  login, dll).
- Semua input dan teks angka memakai **thousand separator** Indonesia
  (ketik 75000 tampil 75.000; teks Rp 75.000).
- Toast notifikasi kanan bawah hilang otomatis; kartu error melayang;
  penjaga formulir belum tersimpan; konfirmasi untuk aksi destruktif/finansial.

---

## 4. Aturan Bisnis (Keputusan Final)

1. **Kelola jadwal hanya Owner.** Guru tidak membuat/mengubah/membatalkan
   jadwal; guru menyetor jadwal kosong mingguan sebagai bahan pertimbangan.
   Jadwal di luar ketersediaan hanya diperingatkan, tidak diblokir.
2. **Izin dan Absen perlakuannya sama**, termasuk hak sesi pengganti.
   Tidak ada status Izin tersendiri; badge menampilkan "Izin" bila alasannya
   izin. Keputusan ini final, tidak diusulkan ulang kecuali owner membuka.
3. **Honor guru = nominal tetap per siswa per sesi**, bukan persentase.
   Nominal diatur owner sendiri; contoh angka di manual/video adalah data
   uji, bukan pilihan owner. Nominal Rp 0 berarti honor tidak terbentuk,
   jadi nominal default harus diisi sebelum membuat paket siswa baru.
4. **Paket belum lunas boleh dijadwalkan, tidak boleh diabsen.**
   Absensi ditolak sampai paket lunas.
5. **Sesi pengganti** mengikuti kuota dan kebijakan di Pengaturan
   (kuota maksimum, batas jam kabar, kebijakan absen). Sesi pengganti tidak
   bisa dipakai ganda untuk dua peserta.
6. **Tautan wali permanen** per siswa; mengganti tautan mencabut yang lama.
   Mengubah rahasia tautan di server membatalkan semua tautan permanen,
   jadi tidak boleh diganti sembarangan.
7. **Guru hanya melihat siswanya sendiri** dan tidak melihat alamat, catatan
   internal, nomor wali, referensi pembayaran, info bank, nominal honor
   pengaturan/paket, maupun honor guru lain.
8. **Finalisasi sesi hanya oleh Owner atau guru sesi itu.**
9. **Data produksi tidak diisi data uji.** Reset database 22 Desember 2026
   disengaja; cadangan data lama tidak dipulihkan tanpa instruksi owner.

---

## 5. Aturan Teknis dan Operasional

- **Stack:** Go (backend) + React/Vite (frontend, tertanam di binary),
  SQLite (WAL), Docker Compose di server Hermes-A1 (Oracle Cloud A1,
  Batam), layanan hanya loopback di belakang nginx, HTTPS via Cloudflare.
- **Deploy:** edit source → build frontend → build binary di host →
  `docker compose build/up` → verifikasi container, log, dan HTTPS publik.
- **Commit lokal per batch, tidak di-push** tanpa instruksi owner.
  Jangan commit/push/deploy tanpa izin eksplisit.
- **Backup sebelum perubahan** (source + database) dan backup DB otomatis
  harian 02:30, simpan 14 hari.
- **Validasi:** harga, jumlah pertemuan, durasi 15–480 menit, nominal honor
  Rp 0–10.000.000, persen lama 0–100, format tanggal/jam WIB konsisten.
- **Waktu:** seluruh tampilan dan perhitungan hari memakai zona Asia/Jakarta.
- **Keamanan:** token ter-hash, tautan wali HMAC dengan rahasia di env
  server (tidak di database/git/chat), body JSON dibatasi, error internal
  tidak bocor ke pengguna, aksi penting tercatat di log audit.
- **Pengujian:** `go vet` + `go test` di server dan skenario end-to-end di
  instance uji terpisah (database sementara) sebelum menyatakan selesai;
  laporkan yang terverifikasi dan yang belum teruji di sesi nyata.

---

## 6. Riwayat Keputusan Penting

| Tanggal | Keputusan |
| --- | --- |
| 13 Des 2026 | Fokus Bimbel Manager lebih dulu; absensi+laporan disederhanakan jadi panel Selesaikan Sesi; thousand separator di semua angka |
| 13 Des 2026 | Kelola jadwal tetap Owner; guru menyetor jadwal kosong |
| 14 Des 2026 | Izin dan Absen sama saja (final) |
| 14 Des 2026 | Tautan wali permanen (tidak generate ulang tiap kirim) |
| 14 Des 2026 | Manual PDF berscreenshot terpisah Owner/Guru, format per layar berpenanda; video tutorial rekaman hidup berpetunjuk klik, layar stabil |
| 15 Des 2026 | Honor guru nominal tetap per siswa per sesi, menggantikan persentase; nominal diatur owner sendiri |
| 22 Des 2026 | Database produksi direset sengaja, mulai dari nol; jangan tambahkan data ke produksi |

### Koreksi aturan 23 Desember 2026

- **Honor guru baru mulai dihitung setelah selesai mengajar.** Honor tidak
  terbentuk saat jadwal dibuat atau paket dibeli; honor terbentuk per siswa
  hadir setelah sesi diselesaikan (absensi final). Di menu Keuangan, honor
  yang tampil sebagai siap dibayar hanya dari sesi yang sudah selesai.
- **Jadwal pengganti hanya untuk privat.** Siswa kelas kelompok yang absen
  tidak mendapat sesi pengganti; kuota pengganti dan tombol "Jadwalkan
  Pengganti" hanya berlaku untuk keikutsertaan privat.
- **Honor milik guru yang benar-benar mengajar.** Bila ada guru pengganti,
  honor satu pertemuan itu untuk guru pengganti, bukan guru tetap kelas.
  Di panel Selesaikan Sesi ada pilihan "Diajar oleh" (bawaan guru terjadwal,
  bisa diganti), dan honor terbentuk ke guru yang dipilih itu.

---

## 7. Rancangan Flow Baru (23 Desember 2026)

Diskusi penyederhanaan flow karena model Siswa–Kelas–Jadwal–Paket yang
sekarang terasa muter: empat konsep tumpang tindih untuk satu hal sederhana
("anak ini les apa, sama siapa, kapan, bayar berapa").

### Model baru: keikutsertaan sebagai pusat

- Menu utama tinggal **Siswa, Kelas, Jadwal, Keuangan**. Menu Paket dan
  Pilihan Paket hilang, melebur ke form Kelas/Privat.
- **Kelas (kelompok)** dibuat sekali: nama, mapel, guru, harga paket, jumlah
  pertemuan, nominal honor, hari & jam rutin. Memasukkan siswa ke kelas
  otomatis membentuk tagihan dan kuota pertemuan siswa itu.
- **Privat tidak ditampilkan sebagai kelas.** Privat tampil di halaman Siswa
  ("Privat Matematika — Bu Sari, Senin & Kamis 16.00, sisa 3 pertemuan").
  Siswa privat berhenti tidak meninggalkan kelas kosong/sampah di daftar.
  Di dalam sistem privat dan kelompok satu mesin yang sama.
- **Satu siswa bisa punya banyak keikutsertaan** sekaligus, mis. privat
  Matematika dan kelas kelompok Bahasa Inggris. Kuota, jadwal, absensi,
  laporan, tagihan, honor tiap keikutsertaan terpisah. Berhenti dari satu
  tidak mengganggu yang lain. Sistem memperingatkan bentrok jadwal siswa.
- **Jadwal terbentuk otomatis** dari hari rutin kelas/privat, peserta
  otomatis anggota aktif. Jadwal tinggal dilihat, digeser, dibatalkan
  per sesi, atau diganti gurunya per sesi.
- **Siswa berhenti:** dikeluarkan dari keikutsertaan dengan status Berhenti,
  riwayat tetap tersimpan, otomatis tidak ikut sesi berikutnya. Sisa kuota
  dipilih per kasus: hangus, dibekukan (bisa dipakai bila kembali), atau
  refund prorata. **Cuti** berbeda: tidak ikut sesi selama cuti, kuota
  tidak berkurang, bisa aktif lagi tanpa daftar ulang.
- Kelas kelompok yang semua siswanya berhenti otomatis masuk arsip,
  tidak menumpuk di daftar utama.

### Efisiensi flow lain

1. **Setup awal berurutan:** checklist setup di Beranda menuntun
   Pengaturan → Guru → Kelas/Privat → Siswa, hilang sendiri bila lengkap.
2. **Laporan tidak dobel:** "salin progres ke semua" di Selesaikan Sesi dan
   review massal "Setujui Semua" untuk laporan satu sesi.
3. **Satu menu Keuangan:** ringkasan masuk vs keluar, honor siap dibayar
   muncul sebagai tugas di Beranda. **Honor baru dihitung setelah selesai
   mengajar**, per siswa hadir, dan **milik guru yang benar-benar mengajar**
   (pilihan "Diajar oleh" di Selesaikan Sesi untuk guru pengganti).
4. **Perpanjang massal** semua anggota kelas sekaligus, tagihan terbentuk
   semua.
5. **Pengingat WA massal:** "Ingatkan Semua" untuk tagihan jatuh tempo dan
   sesi besok, daftar siap kirim.
6. **Jadwal kosong guru berlaku terus** sampai diubah, bukan disetor
   mingguan; pengingat bila belum pernah diisi.
7. **Daftar Siswa Cepat dipangkas:** nama siswa, nama wali, nomor WA,
   pilih kelas/privat, selesai. Tagihan dan tautan wali otomatis.
8. **Jadwal pengganti hanya untuk privat.** Siswa kelompok yang absen tidak
   mendapat sesi pengganti. Tombol "Jadwalkan Pengganti" muncul di
   Selesaikan Sesi khusus peserta privat yang absen.

### Aturan formulir (UX)

- **Satu formulir dalam satu tampilan.** Klik satu tombol membuka satu form;
  tidak boleh muncul dua form sekaligus dalam satu halaman/layar, karena
  membingungkan pengguna mana yang harus diisi dan mana yang tersimpan.
- Form panjang dipecah bertahap dalam satu form yang sama (langkah 1, 2, 3),
  bukan ditumpuk sebagai form-form terpisah yang tampil bersamaan.
- Setiap form punya satu tombol simpan utama yang jelas, dan tombol batal
  yang menutup form itu saja.
- Halaman daftar/detail hanya menampilkan data dan tombol aksi; form
  tambah/ubah selalu membuka tampilan/modal tersendiri yang fokus.

---

## 8. Flow Tambahan yang Perlu Dirancang (23 Desember 2026)

Hasil analisa lanjutan; owner menyatakan semuanya oke untuk masuk planning.
Item bertanda "keputusan owner" menunggu aturan dari owner sebelum dibangun.

1. **Siswa trial:** sesi coba 1x tanpa tagihan dan tanpa kuota, lalu satu
   tombol "Jadi Siswa" mengubahnya jadi keikutsertaan resmi.
2. **Bayar cicilan/sebagian:** **SKIP sementara** (keputusan owner 23 Desember 2026). Pembayaran tetap lunas di awal sebelum absensi.
3. **Diskon dan kakak-beradik:** diskon per siswa saat masuk kelas/privat,
   tercatat di tagihan agar tidak jadi selisih hitungan.
4. **Hari libur / kelas diliburkan:** liburkan satu sesi atau rentang
   tanggal; sesi batal, kuota tidak berkurang, honor tidak terbentuk,
   wali bisa diingatkan via WA.
5. **Guru berhenti:** flow "Pindahkan Semua ke Guru Lain" untuk seluruh
   kelas dan privat guru itu sekaligus; riwayat honor lama tetap milik
   guru lama.
6. **Wali banyak anak:** satu tautan portal berisi semua anak wali itu;
   pengingat tagihan bisa digabung.
7. **Pindah kelas / naik level:** sisa kuota ikut pindah ke kelas/guru
   baru, riwayat tetap tersambung.
8. **Kelas intensif sementara:** kelas berbatas pertemuan (mis. persiapan
   ujian 6x) yang otomatis selesai dan terarsip saat kuota habis.
9. **Frekuensi laporan ke wali:** **Keputusan final (23 Desember 2026): tetap per sesi** untuk kelompok maupun privat, karena orang tua bisa mengakses portal kapan saja.
10. **Peran Admin/staf:** peran ketiga selain Owner dan Guru, bisa input
    operasional tanpa melihat keuangan dan honor.

### Urutan prioritas usulan

- Dekat ke lapangan: trial (1), cicilan (2), libur (4), guru berhenti (5).
- Menyusul: diskon (3), pindah kelas (7), intensif (8), wali banyak anak
  (6), peran Admin (10), frekuensi laporan (9).

### Kelas satu nama, banyak pilihan jam (23 Desember 2026)

Contoh: Kelas English punya sesi pagi, siang, sore. Bentuknya **satu kelas**,
bukan tiga kelas terpisah:

- **Nama kelas sama, paket sama:** harga, jumlah pertemuan, dan nominal honor
  diatur sekali di kelas.
- Di dalam kelas ada **Pilihan Jam** (Pagi/Siang/Sore), masing-masing punya
  hari rutin, jam, guru, dan kapasitas sendiri. Yang beda hanya jadwal dan
  gurunya.
- Siswa masuk ke kelas lalu memilih jam; kuota dan tagihan mengikuti kelas,
  jadwal mengikuti jam pilihan. Pindah jam tidak mengubah kuota/tagihan.
- Pilihan jam boleh menimpa harga/honor kelas bila memang beda, setting
  kelas tetap jadi bawaan.
- Siswa tidak bisa ikut dua jam di kelas yang sama; kapasitas penuh
  diperingatkan saat memasukkan siswa.
- Daftar Kelas tetap satu baris per kelas; pilihan jam terlihat saat kelas
  dibuka, lengkap dengan jumlah siswa per jam.
- **Edit pilihan jam (31 Desember 2026):** label, guru, hari, jam, durasi,
  kapasitas, dan override harga/honor bisa diubah dari halaman Kelas.
  Sesi mendatang yang belum mulai milik siswa aktif digeser mengikuti pola
  baru dengan jumlah sisa pertemuan tetap; sesi selesai/berlangsung tidak
  diubah. Bentrok guru/siswa diperingatkan, tidak memblokir. Kapasitas
  tidak boleh di bawah siswa aktif dan tidak boleh ada pilihan jam identik
  di kelas yang sama. Override harga/honor berlaku untuk pendaftaran baru.
- **Jenjang TK (31 Desember 2026):** TK adalah jenjang paling awal sebelum
  SD 1 di semua form siswa (tambah, edit, trial, wizard).

### Keputusan analisa lanjutan 23 Desember 2026

- **Ruangan: SKIP.** Tidak perlu pengelolaan ruangan.
- **Bentrok guru antar kelas: MASUK PLANNING.** Sistem memperingatkan keras
  bila guru yang sama dipasang di dua jam/sesi yang tumpang tindih.
- **Bukti transfer wali: GAS.** Wali unggah bukti di portal, owner setujui,
  tagihan otomatis lunas.
- **Pengumuman ke wali: BOLEH.** Pengumuman tampil di portal wali + daftar
  WA siap kirim.
- **Level/kurikulum per pilihan jam: SKIP.**
- **Status Telat/izin mendadak: SKIP.** Absensi tetap Hadir/Izin/Absen.
- **Nilai/hasil ujian: BOLEH**, flow di bawah.
- **Pendaftaran mandiri wali: DITUNDA.** Tautan register orang tua tidak
  dibuat dulu atas keputusan owner 23 Desember 2026. Portal wali tetap
  lewat tautan permanen seperti sekarang.
- **Pembayaran honor: ditransfer per selesai 1 siklus.** Honor terbentuk
  per sesi selesai mengajar, tetapi dibayar ke guru setelah satu siklus
  paket siswa selesai, bukan mingguan/bulanan. Rekap honor per siklus.
- **Ekspor data owner: GAS.** Ekspor siswa, tagihan, honor ke spreadsheet.

#### Flow nilai/hasil ujian

1. Di halaman siswa atau Selesaikan Sesi, guru/owner mencatat nilai:
   jenis (Ulangan, UTS, UAS, Try Out), mata pelajaran, nilai, tanggal,
   catatan singkat. Tidak wajib tiap sesi, hanya saat ada hasil.
2. Nilai tampil sebagai riwayat per siswa, terpisah per mata pelajaran,
   dengan perbandingan nilai terakhir vs sebelumnya.
3. Portal wali menampilkan riwayat nilai anaknya setelah owner menyetujui
   catatan itu, sebagai bukti perkembangan.
4. Beranda owner menampilkan siswa yang nilainya turun berturut-turut
   sebagai bahan perhatian, bukan hukuman otomatis.

### Kurikulum nempel di kelas (23 Desember 2026)

Paket berbeda antar kurikulum sekolah (Nasional vs Internasional).
Keputusan owner: kurikulum diatur **di kelas**, bukan di siswa.

- Form kelas punya pilihan Kurikulum: Nasional / Internasional. Harga,
  jumlah pertemuan, dan nominal honor mengikuti kelas; pilihan jam di
  dalamnya mewarisi kurikulum kelas.
- Data siswa mencatat sekolah dan jenis kurikulumnya sebagai info.
- Memasukkan siswa ke kelas yang kurikulumnya beda dengan sekolahnya
  memunculkan peringatan, tidak dilarang (bisa sengaja, mis. penguatan
  dasar). Keputusan di owner.
- Siswa pindah sekolah/kurikulum: pindahkan keikutsertaannya ke kelas
  kurikulum baru, sisa kuota ikut.

---

## 9. Status Pengerjaan Planning (23 Desember 2026)

Perbaikan berdasarkan planning terpasang di produksi 23 Desember 2026
jam 14.04, tes otomatis lulus, produksi 200.

### Sudah dikerjakan

- Bukti transfer wali: unggah di portal, owner setujui, tagihan lunas.
- Pengumuman ke wali.
- Nilai ujian dengan persetujuan owner sebelum tampil ke wali.
- Ekspor siswa, tagihan, honor ke CSV.
- Liburkan sesi per rentang tanggal.
- Pindahkan semua jadwal guru berhenti ke guru lain.
- Guru pengganti: "Diajar oleh" di Selesaikan Sesi, honor ke yang mengajar.
- Setujui semua laporan satu sesi.
- Kurikulum Nasional/Internasional dikenal di data.
- Hapus sesi oleh owner.

### Belum dikerjakan

- Model keikutsertaan: menu masih Siswa & Paket / Kelas & Pilihan Paket /
  Jadwal terpisah. Privat di halaman Siswa, jadwal otomatis dari kelas,
  kelas satu nama banyak Pilihan Jam belum ada.
- Trial, cicilan, diskon kakak-beradik, wali banyak anak, pindah kelas,
  kelas intensif, peran Admin.
- Aturan satu formulir satu tampilan belum terverifikasi di layar.

### Batch model keikutsertaan (23 Desember 2026 sore)

Terpasang di produksi jam 14.42, tes lulus, produksi 200:

- Menu menjadi Siswa dan Kelas terpisah.
- Keikutsertaan (enrollment) siswa ke kelas/privat.
- Pilihan Jam di dalam kelas (tambah/hapus jadwal jam).
- Siswa trial.
- Status keikutsertaan (berhenti/cuti).
- Perpanjang semua anggota kelas sekaligus.
- Beranda diperbarui.

Keputusan owner tercatat: cicilan SKIP sementara (lunas di awal sebelum
absensi); laporan ke wali tetap per sesi untuk kelompok dan privat.

Belum: diskon kakak-beradik, wali banyak anak, pindah kelas, kelas
intensif, peran Admin; privat di halaman Siswa dan satu formulir satu
tampilan belum terverifikasi di layar.

### Batch peran Admin, pindah kelas, wali banyak anak (23 Desember 2026)

Terpasang di produksi jam 15.08, tes lulus, produksi 200:

- **Peran Admin:** input operasional (siswa, trial, enrollment, kelas,
  jadwal, review laporan); keuangan dan honor tetap Owner.
- **Pindah Kelas:** sisa kuota ikut pindah.
- **Kelas intensif dan arsip** kelas dikenal sistem.
- **Wali banyak anak:** pengelompokan otomatis lewat No. HP Wali yang sama
  persis pada 2+ siswa aktif. Tiap anak tetap punya tautan portal aktif,
  tetapi di portal salah satu anak muncul bar "Anak Lainnya:" berisi tombol
  nama & jenjang anak lain; klik langsung berpindah portal anak itu
  (jadwal, tagihan, bukti transfer, nilai, laporan). Wali cukup simpan
  1 tautan.

- **Diskon per siswa** saat enrollment, dengan catatan diskon; tidak boleh
  melebihi harga paket, tagihan memakai harga bersih.

### Bug testing 23 Des 2026 diperbaiki

- Bentrok jadwal siswa diperingatkan saat enrollment (non-blocking).
- Keikutsertaan Berhenti/Cuti: sesi mendatang tanpa peserta dibatalkan,
  tidak tampil Terjadwal di jadwal/portal.
- Pindah jadwal guru berhenti hanya bentrok sesi SCHEDULED berpeserta guru
  tujuan; sesi COMPLETED/kosong tidak lagi memblokir.
- UI Siswa: tombol Pindah Kelas satu; perpanjang massal menutup siklus lama
  sebagai Selesai (riwayat), bukan aktif dobel.
- Navigasi mobile: grid bawah mengikuti jumlah menu (owner 6), klik Siswa
  berpindah normal.
- Nilai ujian guru berstatus PENDING tidak tampil di portal sebelum
  disetujui owner (terbukti tes terarah nilai unik).
