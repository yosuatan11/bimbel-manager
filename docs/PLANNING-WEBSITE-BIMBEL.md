# Planning Website Manajemen Bimbel

Versi: 0.1 — draft untuk review  
Tanggal: 21 September 2026  
Bahasa antarmuka: Indonesia  
Target utama: website nyaman digunakan dari HP

## 1. Tujuan dan status dokumen

Website membantu pemilik memantau perkembangan anak, mengatur jadwal, menghitung pemakaian paket, dan menghitung fee guru berdasarkan pembelajaran yang benar-benar berlangsung.

Dokumen ini merangkum diskusi kebutuhan serta mengusulkan desain produk dan implementasi logikanya. Dokumen ini bukan aplikasi yang sudah dibangun.

Penanda keputusan:

- **Disepakati:** dinyatakan atau dikonfirmasi pengguna dalam diskusi.
- **Usulan:** rancangan untuk direview, belum menjadi keputusan pengguna.
- **Perlu keputusan:** aturan yang belum dijawab atau masih memiliki interpretasi.

Jika ada perbedaan dengan diskusi sebelumnya, keputusan terbaru berlaku: **anak absen tidak menghasilkan fee; fee dihitung setelah pembelajaran pengganti terlaksana dan diberikan kepada guru yang mengajarnya.**

## 2. Kondisi operasional

| Aspek | Kondisi yang disepakati |
|---|---|
| Cabang | Satu cabang |
| Jumlah awal | Sekitar 20 siswa dan 10 guru |
| Layanan di tempat | Pembelajaran kelompok |
| Layanan privat | Guru datang ke rumah siswa |
| Jenjang | Calistung hingga SMA |
| Pencatatan sekarang | Notes di HP |
| Siklus | Berlaku per anak, biasanya 8 atau 12 pertemuan |
| Jadwal | Umumnya rutin, dapat berubah sesuai kesepakatan |
| Pembayaran paket | Lunas di awal; website untuk tracking |
| Pengguna login | Pemilik dan guru |
| Orang tua | Temporary link dari website |
| Publikasi laporan | Diperiksa pemilik sebelum terlihat oleh orang tua |

Masalah prioritas:

1. Pemilik dan orang tua belum memiliki riwayat perkembangan anak yang jelas.
2. Jumlah pertemuan dan sisa paket sulit dipantau.
3. Pembagian fee guru masih perlu dihitung manual.
4. Jadwal dan penggantian pertemuan perlu ditelusuri.

## 3. Cakupan MVP

### 3.1 Fitur inti

- Login pemilik dan guru.
- Data siswa, kontak orang tua, guru, kelas, dan layanan.
- Paket dan siklus individual.
- Pencatatan pembayaran paket lunas.
- Jadwal rutin, perubahan jadwal, dan jadwal pengganti.
- Kehadiran per anak.
- Pengelolaan hak penggantian.
- Laporan perkembangan per anak.
- Pemeriksaan, permintaan revisi, dan persetujuan laporan oleh pemilik.
- Temporary link orang tua.
- Rekap pertemuan dan fee guru.
- Pengaturan persentase fee serta aturan penggantian.

### 3.2 Fitur pendukung yang diusulkan

- Penandaan pembayaran fee guru secara manual.
- Riwayat perubahan data penting.
- Penanda jadwal bentrok.
- Filter laporan berdasarkan siswa, guru, dan periode.
- Pengingat di dalam dashboard untuk laporan yang belum diisi atau diperiksa.

### 3.3 Di luar MVP yang diusulkan

- Payment gateway, cicilan, dan penagihan otomatis.
- Pengiriman WhatsApp otomatis; tautan dapat disalin dan dibagikan manual.
- Akun login orang tua dan siswa.
- Pembelajaran online, video meeting, ujian online, serta bank soal.
- Aplikasi Android/iOS terpisah.
- Manajemen banyak cabang.
- Akuntansi lengkap, pajak, dan penggajian selain fee mengajar.

## 4. Hak akses

Rincian pembatasan berikut merupakan usulan desain akses.

| Aktivitas | Pemilik | Guru | Orang tua |
|---|---|---|---|
| Kelola siswa, kelas, paket | Semua | Lihat yang ditugaskan | Tidak |
| Kelola konfigurasi | Ya | Tidak | Tidak |
| Lihat jadwal | Semua | Jadwal sendiri | Jadwal anak terkait |
| Ubah jadwal/guru | Ya | Mengajukan atau koordinasi; perubahan oleh pemilik | Tidak |
| Isi kehadiran | Ya, untuk koreksi | Pertemuan yang ditugaskan | Tidak |
| Isi laporan | Koreksi dengan riwayat | Siswa yang diajar | Tidak |
| Periksa dan setujui laporan | Ya | Tidak | Tidak |
| Lihat perkembangan | Semua | Siswa yang ditugaskan | Hanya anak terkait dan laporan disetujui |
| Lihat fee | Semua | Fee sendiri | Tidak |
| Catat pembayaran | Ya | Tidak | Tidak |
| Buat/cabut temporary link | Ya | Tidak | Tidak |

Guru tidak mendapat akses ke seluruh database siswa hanya karena memiliki akun. Akses riwayat setelah penugasan guru berakhir perlu dibatasi sesuai kebijakan pemilik.

## 5. Data utama

### 5.1 Siswa dan kontak

Usulan data minimum:

- Nama siswa.
- Jenjang: calistung atau kelas sekolah.
- Sekolah, opsional.
- Nama dan nomor kontak orang tua/wali.
- Alamat belajar untuk privat.
- Catatan kebutuhan belajar yang relevan.
- Status aktif/nonaktif.
- Riwayat kelas, siklus, kehadiran, dan perkembangan.

Data identitas yang tidak diperlukan untuk operasional tidak perlu dikumpulkan.

### 5.2 Guru

- Nama dan kontak.
- Akun login dan status aktif.
- Mata pelajaran/jenjang yang ditangani.
- Penugasan kelas atau privat.
- Jadwal, riwayat mengajar, dan fee.

### 5.3 Kelas dan layanan

- Jenis layanan: kelompok di tempat atau privat di rumah.
- Nama kelas dan mata pelajaran/fokus belajar.
- Daftar peserta dan periode keanggotaan.
- Lokasi, guru, serta pola jadwal.
- Durasi sesi disimpan; nilai default perlu ditentukan.

Siswa dalam kelas yang sama dapat memiliki siklus dan sisa pertemuan berbeda.

### 5.4 Paket dan siklus

Paket adalah template; siklus adalah pembelian/penggunaan paket oleh seorang anak.

Setiap siklus menyimpan:

- Siswa, layanan, dan fokus belajar.
- Harga paket dan jumlah pertemuan.
- Tanggal mulai.
- Persentase guru dan pemilik.
- Batas penggantian serta syarat pemberitahuan.
- Pembayaran paket.
- Status dan riwayat pemakaian.
- Hak penggantian yang masih terbuka.

**Usulan:** simpan salinan aturan saat siklus dibuat. Perubahan konfigurasi global hanya berlaku untuk siklus baru. Koreksi siklus berjalan dilakukan pemilik secara eksplisit, disertai alasan.

## 6. Logika pertemuan dan penggantian

### 6.1 Istilah

- **Pertemuan reguler:** pertemuan yang menggunakan satu jatah siklus.
- **Pertemuan pengganti:** pembelajaran untuk mengganti pertemuan asal anak yang absen.
- **Jatah terpakai:** jumlah hak reguler yang sudah dipotong.
- **Hak pengganti:** kesempatan belajar pengganti yang masih berlaku.
- **Belajar terlaksana:** anak hadir dan menerima pembelajaran.
- **Fee diperoleh:** hak fee karena pembelajaran terlaksana; berbeda dari fee yang sudah dibayarkan.

### 6.2 Aturan utama

| Kejadian | Jatah reguler | Hak pengganti | Fee |
|---|---|---|---|
| Siswa hadir pada reguler | Dipotong 1 | Tidak dibuat | Dihitung untuk guru aktual |
| Siswa absen dan memenuhi aturan penggantian | Dipotong 1 | Dibuat | Nol saat absen |
| Siswa absen dan tidak memenuhi aturan | Dipotong 1; hangus | Tidak dibuat | Nol |
| Siswa hadir pada pengganti | Tidak dipotong lagi | Diselesaikan | Dihitung untuk guru aktual pengganti |
| Jadwal masih akan datang | Belum dipotong | Belum berubah | Belum dihitung |

Interpretasi kerja: “memotong jatah sebelumnya” berarti pengganti memakai jatah asal yang sudah dipotong, bukan memotong jatah tambahan. Ini mengikuti rangkuman terakhir diskusi; review kembali bila maksud operasional berbeda.

**Usulan untuk guru membatalkan:** tidak memotong jatah, tidak memakai kuota penggantian siswa, dan tidak menghasilkan fee. Jadwal dipindahkan sampai pembelajaran terlaksana. Aturan ini belum dikonfirmasi pengguna.

### 6.3 Penghitungan sisa paket

- Total jatah = jumlah pertemuan dalam siklus.
- Terpakai = jumlah pertemuan reguler yang difinalisasi sebagai hadir atau absen.
- Sisa reguler = total jatah − terpakai.
- Sisa pengganti = jumlah hak pengganti yang belum selesai dan belum kedaluwarsa.
- Jumlah belajar terlaksana = reguler hadir + pengganti hadir.

Sisa reguler dan sisa pengganti ditampilkan terpisah. Sisa reguler nol tidak selalu berarti semua kewajiban belajar selesai.

Contoh: paket 8, reguler hadir 6, absen yang berhak pengganti 2. Sisa reguler 0, hak pengganti 2, belajar terlaksana 6. Setelah kedua pengganti terlaksana: sisa reguler 0, hak pengganti 0, belajar terlaksana 8.

### 6.4 Penentuan kelayakan pengganti

Konfigurasi yang diminta:

- Maksimal penggantian per siklus.
- Minimal pemberitahuan sebelum jadwal, dalam jam.

Usulan aturan terukur:

1. Guru menandai absen.
2. Guru mengisi ada/tidak ada kabar, waktu menerima kabar, dan alasan.
3. Sistem membandingkan waktu kabar dengan waktu mulai jadwal.
4. Pemberitahuan tepat pada batas minimum dianggap memenuhi syarat.
5. Tanpa kabar atau terlambat dianggap tidak memenuhi syarat waktu.
6. Jika syarat waktu terpenuhi dan kuota masih ada, sistem membuat hak pengganti.
7. Satu pertemuan asal hanya boleh memiliki satu hak pengganti.
8. Kuota dianggap terpakai saat hak diberikan, agar tidak dapat dipesan melebihi batas.

Langkah 4–8 adalah usulan dan perlu persetujuan. Nilai default kuota dan jam belum diputuskan; pemilik harus mengisinya saat pengaturan awal.

**Usulan:** pemilik dapat memberikan pengecualian dengan alasan yang tercatat. Guru tidak dapat mengubah aturan siklus.

### 6.5 Menjadwalkan pengganti

- Pilih anak dan hak pengganti yang masih terbuka.
- Pilih waktu, lokasi, serta guru pengganti.
- Hubungkan ke pertemuan asal dan siklus asal.
- Pertemuan pengganti mengikuti harga dan persentase siklus asal.
- Saat anak hadir, hak diselesaikan dan fee diberikan kepada guru aktual.
- Perubahan jadwal pengganti tidak membuat hak baru.

**Perlu keputusan:** jika anak kembali absen pada pengganti, apakah hak langsung hangus atau boleh dijadwalkan ulang. Sistem tidak boleh otomatis menganggap salah satunya sudah disepakati.

### 6.6 Penutupan siklus

Usulan status:

- Menunggu pembayaran.
- Aktif.
- Menunggu pengganti: sisa reguler nol tetapi hak pengganti masih ada.
- Selesai: sisa reguler nol dan tidak ada hak terbuka.
- Dibatalkan: hanya oleh pemilik dengan alasan dan penanganan pembayaran terpisah.

Masa berlaku siklus/pengganti, refund, dan penghentian paket belum ditentukan. Jangan otomatis menghanguskan hak berdasarkan tanggal yang belum disepakati.

## 7. Logika fee dan pembayaran

### 7.1 Rumus yang disepakati

Fee guru per anak untuk satu pembelajaran:

    harga paket / jumlah pertemuan × persentase guru

Default:

| Layanan | Guru | Pemilik |
|---|---:|---:|
| Di tempat | 30% | 70% |
| Privat | 70% | 30% |

Persentase fleksibel dan harus berjumlah 100%.

Untuk kelompok, fee sesi adalah penjumlahan fee anak yang benar-benar belajar pada sesi tersebut. Anak absen tidak menghasilkan fee, walaupun guru tetap mengajar anak lainnya.

### 7.2 Waktu pencatatan fee

**Disepakati:** fee berasal dari pembelajaran yang terlaksana, bukan absen.

**Usulan:** fee dicatat saat kehadiran pertemuan difinalisasi. Persetujuan laporan perkembangan hanya mengatur publikasi ke orang tua, tidak menunda hak fee. Pemilik perlu mereview usulan pemisahan ini.

Tidak ada fee sementara untuk anak absen dan tidak ada mekanisme pengalihan fee dari guru awal. Fee baru dibuat untuk guru aktual saat pengganti terlaksana.

### 7.3 Contoh perhitungan

Contoh berikut menggunakan nominal ilustrasi.

**Kelompok:** paket Rp800.000 untuk 8 pertemuan, guru 30%.

- Nilai per pertemuan anak: Rp100.000.
- Fee guru per anak hadir: Rp30.000.
- Sesi diikuti 3 anak hadir dan 1 anak absen dengan paket sama.
- Fee sesi: 3 × Rp30.000 = Rp90.000.
- Anak absen: fee Rp0.
- Saat anak tersebut mengikuti pengganti, guru aktual mendapat Rp30.000.

**Privat:** paket Rp1.200.000 untuk 12 pertemuan, guru 70%.

- Fee per pembelajaran: Rp70.000.
- Anak absen: fee Rp0.
- Pengganti diajar guru B: guru B mendapat Rp70.000; guru A tidak mendapat fee untuk pertemuan asal.

### 7.4 Pembulatan

Usulan implementasi:

- Simpan uang sebagai bilangan bulat rupiah.
- Hitung total alokasi guru untuk satu siklus dengan pembulatan yang konsisten.
- Bagi alokasi ke slot pertemuan; sisa rupiah dibagikan secara deterministik.
- Pengganti mewarisi nilai slot asal.
- Jangan membulatkan ulang berdasarkan urutan input atau perubahan jadwal.

Tujuannya agar total fee tidak bergeser karena pembulatan berulang. Metode ini perlu direview sebelum implementasi.

### 7.5 Pembayaran orang tua dan guru

Pembayaran paket orang tua:

- Nominal, tanggal, metode, referensi/catatan.
- Lunas di awal; tidak perlu cicilan.
- Bukti bayar opsional sebagai usulan.
- Usulan: siklus diaktifkan setelah pemilik mencatat pembayaran lunas.

Pembayaran fee guru, usulan:

- Rekap menurut guru dan periode.
- Pisahkan diperoleh, sudah dibayar, dan belum dibayar.
- Pemilik mencatat tanggal serta nominal pembayaran.
- Pertemuan pengganti ditampilkan dalam jumlah mengajar dan menghasilkan fee hanya ketika terlaksana.
- Koreksi fee yang sudah dibayar memakai catatan penyesuaian, bukan menghapus histori.

Jadwal pembayaran guru belum diputuskan.

### 7.6 Pelaporan keuangan

Pisahkan:

- Uang paket yang diterima.
- Fee guru yang diperoleh.
- Fee guru yang sudah dibayar.
- Alokasi pemilik dari pembelajaran yang terlaksana.

Jangan menyebut uang masuk dikurangi fee terbayar sebagai laba bersih karena biaya operasional belum dicatat. Perlakuan bagian guru dari pertemuan hangus tanpa pembelajaran belum disepakati; jangan otomatis menambahkannya ke alokasi pemilik.

## 8. Jadwal dan pencatatan mengajar

### 8.1 Jadwal rutin

Usulan data: hari, jam mulai, durasi, periode, lokasi, kelas/anak, dan guru utama.

Saat diubah, pemilik memilih:

- Pertemuan ini saja.
- Pertemuan ini dan jadwal berikutnya yang belum terlaksana.

Jadwal yang sudah selesai tidak ikut berubah. Rekaman peserta sesi menyimpan siklus yang digunakan agar pembaruan kelas tidak mengubah histori.

### 8.2 Benturan

Usulan validasi:

- Guru memiliki jadwal tumpang tindih.
- Anak memiliki jadwal tumpang tindih.
- Peserta tidak memiliki siklus aktif atau hak pengganti yang sesuai.

Untuk MVP, benturan waktu diblokir kecuali dikoreksi pemilik. Waktu perjalanan privat belum dihitung otomatis; dapat dicatat sebagai jeda jadwal.

### 8.3 Menyelesaikan pertemuan

1. Guru membuka jadwal.
2. Memastikan guru aktual dan waktu.
3. Menandai setiap anak hadir atau absen; tidak ada default otomatis hadir.
4. Mengisi pemberitahuan untuk yang absen.
5. Menyimpan finalisasi kehadiran.
6. Sistem memproses pemakaian jatah, hak pengganti, dan fee.
7. Guru mengisi laporan belajar untuk anak yang hadir.
8. Laporan dikirim untuk pemeriksaan pemilik.

**Usulan MVP:** satu guru aktual per sesi. Pengajaran bersama beberapa guru dalam satu sesi belum dicakup.

## 9. Laporan perkembangan

### 9.1 Format yang diusulkan

- Tanggal dan guru: otomatis dari sesi.
- Materi atau keterampilan.
- Tingkat pemahaman: perlu bimbingan, mulai bisa, mandiri.
- Kemajuan yang diamati.
- Kesulitan atau hal yang perlu dibantu.
- Latihan/target berikutnya.

Untuk calistung, contoh materi: mengenali huruf, membaca suku kata, menulis, berhitung. Untuk sekolah: mata pelajaran dan topik, misalnya pecahan atau persamaan kuadrat.

Materi kelompok dapat diisi sekali, tetapi tingkat pemahaman dan catatan tetap per anak. Tidak membuat laporan perkembangan seolah anak belajar ketika anak absen.

### 9.2 Status dan publikasi

    Draft → Diajukan → Disetujui
                    → Perlu revisi → Diajukan kembali

- Guru dapat menyimpan draft.
- Pemilik melihat antrean laporan.
- Pemilik menyetujui atau mengirim catatan revisi.
- Orang tua hanya melihat versi yang disetujui.
- Usulan: revisi laporan yang telah terbit menjadi versi baru; versi lama tetap terlihat sampai versi baru disetujui.
- Persetujuan tidak mengubah jatah atau menggandakan fee.

**Perlu keputusan:** apakah kehadiran dan sisa paket terlihat langsung sebelum laporan perkembangan disetujui. Usulan: ya, karena data tersebut berbeda dari isi laporan belajar.

### 9.3 Ringkasan perkembangan

Usulan MVP: timeline laporan dan filter materi/periode. Perbandingan pemahaman dilakukan untuk keterampilan yang sama; hindari satu skor rata-rata yang mencampur calistung dengan topik SMA.

## 10. Temporary link orang tua

Disepakati: orang tua mengakses melalui tautan sementara dari website.

Usulan alur:

1. Pemilik membuka detail siswa.
2. Membuat tautan dengan waktu kedaluwarsa.
3. Menyalin tautan untuk dibagikan.
4. Orang tua membuka halaman anak tanpa akun.
5. Pemilik bisa mencabut tautan kapan saja.

Isi halaman:

- Nama anak dan program.
- Sisa reguler dan hak pengganti secara terpisah.
- Jadwal berikutnya.
- Riwayat kehadiran.
- Laporan perkembangan yang telah disetujui.

Desain keamanan yang diusulkan:

- Token acak yang sulit ditebak; satu tautan hanya untuk satu anak.
- Simpan hash token di server.
- Validasi kedaluwarsa dan pencabutan setiap permintaan.
- Hindari nama, nomor telepon, atau ID berurutan sebagai kredensial di URL.
- Tautan tidak membuka fee, catatan internal, atau data anak lain.
- Halaman tidak diindeks mesin pencari dan tidak dicache secara publik.
- Hindari token masuk ke log dan analitik.
- Akses melalui tautan berarti siapa pun yang menerima tautan dapat membukanya; usulan opsi PIN dapat dipertimbangkan setelah MVP.

Durasi default tautan belum diputuskan. Halaman tautan kedaluwarsa menampilkan instruksi menghubungi pengelola.

## 11. Desain pengalaman pengguna

Seluruh bagian visual berikut merupakan usulan untuk review, bukan keputusan merek yang sudah disepakati.

### 11.1 Prinsip desain

- Mobile sebagai prioritas; tetap nyaman pada tablet dan desktop.
- Halaman mengutamakan tindakan harian.
- Satu tombol utama yang jelas per proses.
- Form pendek dengan pilihan cepat dan catatan tambahan.
- Informasi uang, sisa pertemuan, dan status tidak hanya dibedakan lewat warna.
- Istilah antarmuka sederhana: “Sisa pertemuan”, “Hak pengganti”, “Fee belum dibayar”.
- Tanggal dan jam menggunakan zona waktu operasional yang konsisten; usulan Asia/Jakarta.

### 11.2 Gaya visual

| Elemen | Usulan |
|---|---|
| Nuansa | Bersih, hangat, profesional |
| Warna utama | Teal gelap #0F766E |
| Latar | #F8FAFC |
| Kartu | Putih, border abu-abu tipis |
| Teks utama | #0F172A |
| Tipografi | Font sistem sans-serif agar ringan |
| Tombol | Tinggi minimum 44 px |
| Input | Teks minimum 16 px |
| Radius kartu | 12 px |
| Jarak | Kelipatan 4 atau 8 px |

Warna status: hijau untuk selesai, kuning untuk perlu tindakan, merah untuk masalah, abu-abu untuk belum diproses. Semua status tetap memiliki label teks; kontras perlu diverifikasi saat implementasi.

### 11.3 Navigasi

Pemilik di HP:

- Beranda.
- Jadwal.
- Siswa.
- Review.
- Lainnya: guru, kelas, fee, pembayaran, pengaturan.

Guru di HP:

- Hari ini.
- Jadwal.
- Laporan.
- Fee saya.

Orang tua: satu halaman anak dengan bagian Ringkasan, Perkembangan, dan Pertemuan. Tidak membutuhkan dashboard administrasi.

Desktop memakai sidebar dan ruang konten lebih lebar. Daftar mobile menggunakan kartu; tabel digunakan ketika ruang cukup.

## 12. Rancangan halaman

### 12.1 Beranda pemilik

Urutan informasi:

1. Jadwal hari ini.
2. Laporan menunggu review.
3. Anak dengan sisa paket sedikit.
4. Hak pengganti yang belum dijadwalkan.
5. Ringkasan fee belum dibayar.

Wireframe konseptual:

    Halo, Pemilik                         [Profil]
    Senin, 21 September

    [Jadwal hari ini: 5] [Perlu review: 3]

    Perlu ditindaklanjuti
    • 2 anak memiliki sisa 1 pertemuan
    • 1 pengganti belum dijadwalkan

    Jadwal hari ini
    15.00  Calistung A
    Guru: Rina · 4 siswa · Di tempat
    [Lihat pertemuan]

    Beranda | Jadwal | Siswa | Review | Lainnya

### 12.2 Detail siswa

Bagian:

- Identitas dan kontak wali.
- Siklus aktif: pembayaran, sisa reguler, hak pengganti.
- Jadwal berikutnya.
- Timeline perkembangan.
- Riwayat pertemuan dan paket.
- Tombol “Buat tautan orang tua”.

Jika ada beberapa siklus, masing-masing ditampilkan terpisah agar jatah tidak tercampur.

### 12.3 Jadwal

- Tampilan agenda harian sebagai default mobile.
- Pilihan mingguan.
- Filter guru, layanan, atau kelas untuk pemilik.
- Label reguler/pengganti serta lokasi.
- Form tambah atau ubah jadwal.

### 12.4 Pertemuan guru

    Calistung A
    Senin · 15.00–16.00 · Di tempat

    Kehadiran
    Alya     [Hadir] [Absen]
    Bima     [Hadir] [Absen]

    Materi bersama
    [Membaca suku kata .............]

    Catatan Alya
    Pemahaman [Mulai bisa ▼]
    Kemajuan  [....................]
    Latihan   [....................]

    [Simpan draft] [Kirim laporan]

Finalisasi kehadiran merupakan tindakan terpisah yang jelas dari mengirim laporan. Tombol menampilkan ringkasan dampak sebelum finalisasi.

### 12.5 Review pemilik

- Daftar laporan menunggu review.
- Detail siswa, sesi, guru, dan isi laporan.
- Tombol “Setujui” atau “Minta revisi”.
- Kolom alasan revisi.
- Label “Belum terlihat orang tua” sebelum disetujui.

### 12.6 Fee guru

- Filter periode.
- Total fee diperoleh, sudah dibayar, belum dibayar.
- Rincian tanggal, anak/kelas, reguler/pengganti, dan nominal.
- Jumlah sesi mengajar berbeda dari jumlah kontribusi anak.
- Guru hanya melihat rekap sendiri.

### 12.7 Halaman orang tua

    Perkembangan Alya
    Program Calistung

    Sisa reguler: 2
    Hak pengganti: 1
    Berikutnya: Kamis, 24 September · 15.00

    Laporan terbaru
    Membaca suku kata
    Mulai bisa
    “Sudah membaca ba-bi-bu tanpa bantuan…”

    [Lihat riwayat perkembangan]
    [Lihat riwayat pertemuan]

Tidak menampilkan draft, komentar internal review, atau fee.

### 12.8 Kondisi kosong dan gagal

- Belum ada laporan: “Laporan perkembangan belum tersedia.”
- Data gagal dimuat: tombol coba lagi.
- Penyimpanan gagal: input tetap tersedia untuk dicoba kembali.
- Tombol submit tidak bisa ditekan berulang saat permintaan diproses.
- Tautan kedaluwarsa/dicabut: halaman akses tidak tersedia.
- Sisa paket nol: tampilkan alasan dan pilihan memilih hak pengganti atau membuat siklus baru.

## 13. Rancangan data konseptual

Ini usulan model data, belum mengikat framework atau database tertentu.

| Entitas | Fungsi |
|---|---|
| users | Akun pemilik/guru dan status akses |
| teachers | Profil pengajar |
| students | Profil siswa |
| guardians | Kontak orang tua/wali |
| student_guardians | Hubungan siswa dengan wali |
| classes | Kelas kelompok atau penugasan privat |
| class_memberships | Keanggotaan siswa beserta periode |
| package_templates | Template jumlah pertemuan/harga/layanan |
| student_cycles | Siklus individual dan snapshot aturan |
| package_payments | Catatan pelunasan paket |
| schedule_series | Pola jadwal rutin |
| sessions | Kejadian jadwal, lokasi, status, guru aktual |
| session_students | Peserta sesi, siklus, kehadiran, waktu pemberitahuan |
| cycle_slots | Slot hak pertemuan dan nilai fee asal |
| makeup_entitlements | Hak pengganti beserta pertemuan asal |
| progress_reports | Status laporan, siswa, sesi, dan pengirim |
| progress_report_versions | Isi dan versi persetujuan |
| fee_entries | Fee per anak/slot dan guru penerima |
| teacher_payouts | Pembayaran fee guru |
| payout_allocations | Pengaitan pembayaran dengan fee |
| parent_access_links | Token hash, siswa, masa berlaku, pencabutan |
| settings | Default operasional |
| audit_events | Riwayat tindakan dan koreksi |

Relasi penting:

- Satu siswa dapat memiliki banyak siklus.
- Satu sesi dapat diikuti banyak anak dengan siklus berbeda.
- Satu slot reguler memiliki paling banyak satu hak pengganti.
- Satu slot hanya menghasilkan satu fee aktif, baik dari reguler hadir maupun pengganti hadir.
- Fee selalu menunjuk siswa, siklus, sesi terlaksana, dan guru aktual.
- Laporan selalu menunjuk siswa dan sesi belajar.

## 14. Aturan konsistensi dan koreksi

Usulan implementasi:

1. Finalisasi kehadiran, potongan jatah, hak pengganti, dan fee diproses dalam satu transaksi.
2. Permintaan yang terkirim ulang tidak menggandakan pencatatan.
3. Slot siklus tidak boleh terpakai oleh dua pertemuan.
4. Hak pengganti tidak boleh diselesaikan dua kali.
5. Guru tanpa penugasan tidak dapat mengisi atau membaca sesi tersebut.
6. Laporan disetujui tidak dapat diam-diam diganti oleh draft baru.
7. Sisa reguler tidak boleh negatif.
8. Data historis tidak dihapus hanya karena guru/siswa dinonaktifkan.
9. Koreksi finalisasi oleh pemilik memerlukan alasan dan memperbarui seluruh dampak terkait.
10. Jika ada pengganti yang sudah berlangsung, koreksi pertemuan asal harus menangani hubungan tersebut secara eksplisit.
11. Fee yang sudah dibayar tidak dihapus; koreksi menghasilkan penyesuaian yang dapat ditelusuri.
12. Dua perangkat yang mengubah data bersamaan harus mendeteksi konflik.

Website memerlukan koneksi untuk penyimpanan. Mode offline penuh bukan cakupan MVP; jangan menampilkan “tersimpan” sebelum server mengonfirmasi.

## 15. Konfigurasi

| Pengaturan | Nilai awal/status |
|---|---|
| Jumlah pertemuan paket | Umumnya 8 atau 12; dapat diatur |
| Guru/pemilik di tempat | 30% / 70% |
| Guru/pemilik privat | 70% / 30% |
| Maksimal penggantian | Belum ditentukan |
| Minimal pemberitahuan | Belum ditentukan, dalam jam |
| Durasi sesi | Belum ditentukan |
| Masa berlaku temporary link | Belum ditentukan |
| Masa berlaku siklus/pengganti | Belum ditentukan |
| Zona waktu | Usulan Asia/Jakarta |
| Batas “paket hampir habis” | Usulan sisa 2 pertemuan |
| Jadwal pembayaran guru | Belum ditentukan |

Konfigurasi wajib yang belum ditentukan ditampilkan dalam pengaturan awal; jangan mengisi nilai asumsi tanpa terlihat oleh pemilik.

## 16. Kriteria penerimaan

| ID | Skenario | Hasil yang diharapkan |
|---|---|---|
| AC-01 | Pemilik membuat siklus 8 pertemuan untuk anak | Sisa reguler 8, hak pengganti 0 |
| AC-02 | Dua anak satu kelas berbeda siklus | Pemakaian masing-masing dihitung terpisah |
| AC-03 | Anak hadir reguler | Jatah turun 1, fee guru aktual tercatat sekali |
| AC-04 | Anak absen dan berhak pengganti | Jatah turun 1, hak pengganti dibuat, fee nol |
| AC-05 | Anak absen tanpa hak pengganti | Jatah turun 1 dan hangus, fee nol |
| AC-06 | Pengganti terlaksana | Tidak ada potongan tambahan, hak selesai, fee tercatat |
| AC-07 | Pengganti diajar guru berbeda | Hanya guru aktual pengganti mendapat fee slot tersebut |
| AC-08 | Kelompok 3 hadir dan 1 absen | Fee hanya dari 3 anak hadir |
| AC-09 | Finalisasi dikirim dua kali | Jatah dan fee tidak terduplikasi |
| AC-10 | Konfigurasi global berubah | Siklus lama tetap memakai snapshot aturan |
| AC-11 | Guru mengirim laporan | Orang tua belum dapat melihat sebelum persetujuan |
| AC-12 | Pemilik meminta revisi | Guru menerima catatan; laporan belum diterbitkan |
| AC-13 | Pemilik menyetujui | Versi disetujui terlihat melalui tautan anak |
| AC-14 | Tautan kedaluwarsa atau dicabut | Konten anak tidak bisa diakses |
| AC-15 | Tautan anak A mencoba data anak B | Akses ditolak |
| AC-16 | Guru A mencoba melihat fee guru B | Akses ditolak |
| AC-17 | Sisa reguler nol, ada hak pengganti | Siklus menunjukkan menunggu pengganti |
| AC-18 | Pembulatan pada harga tidak habis dibagi | Alokasi slot konsisten dengan total alokasi siklus |
| AC-19 | Form dipakai pada lebar 360 px | Tidak ada scroll horizontal pada alur utama |
| AC-20 | Penyimpanan gagal | Tidak ada sukses palsu; input dapat dicoba ulang |

Skenario yang bergantung pada usulan aturan baru baru menjadi kriteria final setelah aturan tersebut disetujui.

## 17. Urutan pengerjaan yang diusulkan

1. Review aturan bisnis dan rancangan halaman.
2. Fondasi akun, hak akses, siswa, guru, kelas, dan konfigurasi.
3. Paket, pembayaran, serta siklus individual.
4. Jadwal, kehadiran, jatah, dan penggantian.
5. Perhitungan serta rekap fee.
6. Laporan perkembangan dan review pemilik.
7. Temporary link orang tua.
8. Pemeriksaan akses, kasus perhitungan, koreksi, dan penggunaan mobile.
9. Uji coba dengan data contoh sebelum memasukkan data operasional.

Pilihan teknologi, hosting, domain, anggaran, dan target tanggal pengerjaan belum dibahas. Arsitektur awal yang diusulkan adalah satu aplikasi web dengan server dan database relasional; belum perlu layanan terpisah yang kompleks.

## 18. Daftar keputusan untuk review pemilik

### A. Validasi keputusan inti

- [ ] Paket berlaku per anak.
- [ ] Reguler absen memotong jatah, tetapi tidak menghasilkan fee.
- [ ] Pengganti menggunakan jatah asal tanpa potongan kedua.
- [ ] Fee baru dihitung ketika belajar terlaksana, kepada guru aktual.
- [ ] Anak yang hangus tanpa pengganti tidak menghasilkan fee guru.
- [ ] Persentase default dapat dikonfigurasi.
- [ ] Pembayaran paket lunas di awal dan dicatat manual.
- [ ] Laporan harus disetujui pemilik sebelum terlihat oleh orang tua.

### B. Aturan yang belum diputuskan

- [ ] Maksimal penggantian per siklus: ______.
- [ ] Minimal pemberitahuan sebelum jadwal: ______ jam.
- [ ] Jika guru membatalkan, setujui usulan tidak memotong jatah/kuota dan tidak ada fee sampai belajar terlaksana.
- [ ] Jika anak absen pada jadwal pengganti: hangus atau boleh dijadwalkan ulang?
- [ ] Apakah siklus dan hak pengganti memiliki masa berlaku?
- [ ] Apakah kuota penggantian dihitung saat hak diberikan?
- [ ] Apakah pemilik dapat memberi pengecualian penggantian?
- [ ] Apakah fee langsung dicatat setelah finalisasi kehadiran, terpisah dari persetujuan laporan?
- [ ] Apakah kehadiran dan sisa paket langsung terlihat sebelum laporan disetujui?
- [ ] Masa berlaku default temporary link: ______.
- [ ] Durasi sesi reguler dan privat: ______.
- [ ] Jadwal pembayaran fee guru: ______.
- [ ] Perlakuan alokasi keuangan untuk jatah hangus tanpa pembelajaran.
- [ ] Setujui metode pembulatan alokasi fee.
- [ ] Apakah satu anak boleh memiliki beberapa siklus aktif bersamaan, misalnya dua mata pelajaran?
- [ ] Kebijakan pembatalan paket, refund, atau perpindahan layanan jika diperlukan.

### C. Review desain dan implementasi

- [ ] Nama bimbel, logo, serta warna merek.
- [ ] Navigasi pemilik dan guru.
- [ ] Form perkembangan cukup singkat untuk diisi setiap pertemuan.
- [ ] Informasi pada halaman orang tua sudah sesuai.
- [ ] Cakupan MVP dan fitur yang ditunda.
- [ ] Teknologi, hosting, domain, anggaran, dan target peluncuran.

Dokumen dapat direvisi berdasarkan daftar review ini sebelum menjadi spesifikasi implementasi final.
