# Keputusan implementasi MVP

Dokumen ini melengkapi planning awal; rekomendasi belum dianggap persetujuan operasional otomatis.

## Keputusan dari percakapan

- Next.js monorepo, SQL PostgreSQL, arah hosting Netlify Free + Neon Free.
- Domain sudah dimiliki pengguna; nama domain belum diberikan.
- Repo tujuan `yosuatan11/bimbel-manager`; SSH disiapkan kemudian.
- Fee saat absen adalah nol. Fee baru muncul ketika pembelajaran reguler atau pengganti terlaksana, untuk guru aktual.
- Pengganti tidak memotong jatah kedua.
- Laporan harus diperiksa pemilik.

## Aturan yang dijadikan konfigurasi

Kuota penggantian, minimum jam kabar, masa tautan, durasi sesi, dan kebijakan absen pengganti harus diisi pada instalasi operasional. Angka contoh hanya diberikan oleh seed demo.

Persentase guru, harga, jumlah pertemuan, serta aturan pengganti disimpan pada siklus. Penggantian konfigurasi global tidak mengubah siklus lama.

## Pilihan sementara yang terlihat di aplikasi

- Guru membatalkan → pengelola membatalkan/memindahkan jadwal; jatah tidak dipotong, fee nol.
- Hak pengganti memakai kuota saat hak diberikan, bukan saat terlaksana.
- Tanpa kabar atau kabar kurang dari batas → tidak mendapat hak pengganti.
- Fee dicatat setelah finalisasi kehadiran, terpisah dari publikasi laporan.
- Kehadiran/sisa paket terlihat kepada orang tua sebelum persetujuan isi laporan.
- Tidak ada masa kedaluwarsa siklus atau pengganti.
- Siswa dapat memiliki beberapa siklus aktif, tetapi satu siswa hanya memakai satu siklus dalam satu sesi.

## Konsistensi

Setiap slot reguler dapat dikonsumsi sekali. Slot memiliki paling banyak satu hak pengganti dan satu fee. Pengganti menunjuk slot asal sehingga harga serta pembulatan tidak berubah saat guru/jadwal berganti.

Finalisasi seluruh peserta diproses dalam transaksi serializable. Kesalahan pada satu peserta membatalkan seluruh perubahan sesi. Konflik transaksi dicoba ulang; pengiriman ganda tidak menambah fee.

Jadwal rutin memesan kapasitas jatah tanpa memotongnya. Saat dibuat, jumlah jadwal aktif ditambah jadwal baru tidak boleh melebihi slot reguler tersisa. Pembatalan mengembalikan kapasitas pemesanan.

Pembayaran fee menunjuk fee konkret sehingga satu fee tidak dibayar dua kali. Rekap bukan laba bersih. Bagian guru yang hangus tanpa pembelajaran tidak otomatis dipindahkan ke pendapatan pemilik.

## Akses dan publikasi

Role pada akun diperiksa ulang dari database. Guru hanya mengubah sesi miliknya. Tautan orang tua menggunakan token acak 256-bit yang disimpan sebagai SHA-256, dibatasi siswa, dan dicek masa berlaku/pencabutannya setiap akses. Query halaman orang tua hanya mengambil kolom yang diperlukan.

Revisi laporan yang telah disetujui menjadi versi baru; halaman orang tua mengambil versi disetujui terbaru per pertemuan. Input React dirender sebagai teks, bukan HTML mentah.

## Batas koreksi

Pemilik dapat membuka kembali finalisasi hanya jika belum ada laporan, fee terbayar, atau jadwal pengganti turunan. Pembukaan mengembalikan slot/hak dan menghapus fee belum dibayar di dalam transaksi; alasan disimpan dalam audit. Kasus lanjutan diblokir agar histori tidak berubah diam-diam. Alur ledger penyesuaian perlu dirancang sebelum membuka koreksi kasus tersebut.

## Struktur

- `apps/web/src/server/service.ts`: command aplikasi, otorisasi dan transaksi.
- `apps/web/src/server/actions.ts`: adapter form, penanganan kesalahan aman, revalidasi halaman.
- `apps/web/src/server/auth.ts`: login dan pemeriksaan sesi.
- `packages/domain`: hitung fee, kuota, status siklus, dan waktu.
- `packages/db`: schema, migrasi, client, dan seed.
- `tests`: aturan domain, transaksi PostgreSQL, dan alur browser.

## Selanjutnya

Fitur yang belum tersedia tercatat di README dan changelog; jangan menganggap seluruh usulan planning awal telah diimplementasikan. Sebelum penggunaan nyata, pemilik perlu mereview konfigurasi operasional dan batas koreksi, mengganti data demo, serta menguji akun guru dan tautan orang tua pada domain produksi.
