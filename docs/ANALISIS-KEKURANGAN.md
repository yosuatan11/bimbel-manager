# Analisis Kekurangan Project — Bimbel Manager (Bimbel Agape)

Tanggal analisis: 7 Oktober 2026
Cakupan: kode `apps/web`, `packages/db`, `packages/domain`, tes, CI, dan dokumentasi.

Secara umum project sudah solid untuk MVP: logika bisnis (slot, pengganti, fee) rapi, transaksi serializable untuk finalisasi kehadiran, token tautan orang tua di-hash, serta tersedia tes domain, transaksi, dan E2E. Berikut bagian yang masih kurang, diurutkan berdasarkan prioritas.

---

## 🔴 1. Kritis

| # | Masalah | Dampak | Tindakan |
|---|---|---|---|
| 1.1 | **Belum ada satu commit pun.** `git log` → *"cabang 'main' belum memiliki komit"*; semua file untracked. | Seluruh pekerjaan bisa hilang; CI belum pernah berjalan. | Commit awal dan push ke `yosuatan11/bimbel-manager`. |
| 1.2 | File asing di root: `713325040_18079351835362058_6102951436999553431_n.jpg`. | Ikut ter-commit tanpa sengaja. | Hapus/pindahkan sebelum commit pertama. |
| 1.3 | **Tidak ada strategi backup database.** `docs/DEPLOYMENT.md` tidak membahas backup/restore; database dev di `/tmp`. | Risiko kehilangan data keuangan dan laporan anak. | `pg_dump` terjadwal (systemd timer) atau PITR Neon; uji restore. |
| 1.4 | Arah deployment ambigu: dokumen Netlify + Neon, tetapi yang aktif self-host + Cloudflare Tunnel (`scripts/*.service`). | Konfigurasi ganda, membingungkan saat produksi. | Tetapkan satu target deployment dan sesuaikan dokumen. |

---

## 🟠 2. Fitur yang belum ada (direncanakan di planning)

| Area | Kekurangan | Lokasi |
|---|---|---|
| Guru | Command `teacher` **hanya membuat**; tidak bisa edit profil guru. Pemilik tidak bisa reset kata sandi guru dari aplikasi. | `apps/web/src/server/service.ts` (command `teacher`) |
| Siklus | Tidak bisa dibatalkan/dikoreksi; tidak ada status *Dibatalkan*, refund, atau masa berlaku. | `service.ts` (command `cycle`), `schema.prisma` (`Cycle`) |
| Pembayaran paket | Nominal bayar tidak dicatat (diasumsikan = harga); tidak ada unggah bukti bayar. | `service.ts` (command `payment`) |
| Fee guru | Tidak ada ledger penyesuaian; payout yang salah tidak bisa dibatalkan (void). | `service.ts` (command `payout`) |
| Koreksi kehadiran | `reopen` diblokir bila sudah ada laporan, fee terbayar, atau pengganti → kesalahan input sering tidak bisa diperbaiki. | `service.ts` (command `reopen`) |
| Kelas | `Membership` tanpa periode (tanggal mulai/selesai); tidak ada command nonaktifkan kelas walau `ClassGroup.active` ada. | `schema.prisma`, `service.ts` (command `class`) |
| Pengganti | Belum ada pengecualian kuota manual oleh pemilik (dengan alasan tercatat). | `service.ts` (command `attendance`) |
| Laporan | Pemilik tidak bisa mengedit laporan langsung, hanya setujui/minta revisi. | `service.ts` (command `review`) |
| Reschedule | Lokasi tidak bisa diubah saat memindah jadwal. | `service.ts` (command `reschedule`) |
| Jadwal | Pengulangan hanya mingguan, maksimal 24; tidak ada tampilan kalender. | `service.ts` (command `schedule`) |
| Notifikasi | Tidak ada reset kata sandi via email, tidak ada kirim tautan via WhatsApp. | — |

---

## 🟡 3. Kualitas kode & arsitektur

- **`execute()` di `service.ts` ±800 baris** dengan rantai `if/else` berbasis string command.
  - Usulan: registry `{ [command]: { schema, ownerOnly, run } }`, satu file per domain (siswa, jadwal, kehadiran, laporan, fee).
  - Daftar command guru (`["attendance", "report", "password"]`) saat ini di-hardcode.
- **Kode mati:** command `password` hanya melempar error — hapus.
- **Schema lemah tipe:**
  - `Settings.makeupAbsencePolicy`, `Cycle.makeupAbsencePolicy`, `Report.understanding` bertipe `String` → jadikan `enum`.
  - Tidak ada `CHECK` constraint di migrasi (`price > 0`, `0 ≤ teacherPercent ≤ 100`, `total > 0`, dll.).
- **`AuditEvent`** tanpa relasi ke `User` dan tanpa nilai sebelum/sesudah (diff).
- **`revoke-link`** tidak memeriksa keberadaan link → error Prisma `P2025` tampil sebagai pesan generik "periksa koneksi".
- **Tidak ada ESLint**, hanya Prettier; tidak ada script `lint`.
- **Pagination minim:** ±22 `findMany` di halaman, hanya ±5 yang memakai `take`. Halaman Aktivitas, Fee, dan Siswa akan melambat seiring data bertambah.

---

## 🟡 4. Keamanan & operasional

- `auth.ts` → `trustedOrigins` memuat `http://bimbel-agape.biz.id` (non-HTTPS) dan localhost di semua environment. Atur per environment.
- `next.config.ts` belum memiliki **Content-Security-Policy** dan **Strict-Transport-Security**.
- Rate limit global 40 req/menit; pastikan ada aturan lebih ketat untuk endpoint login (`customRules`).
- Tidak ada error tracking/monitoring (hanya `console.error`).
- Tidak ada endpoint health check untuk Cloudflare Tunnel/systemd.
- Belum ada prosedur rotasi `BETTER_AUTH_SECRET` dan pemulihan akun pemilik.

---

## 🟡 5. Testing & CI

- CI (`.github/workflows/ci.yml`) belum menjalankan **E2E Playwright** dan **lint**.
- Skenario belum teruji:
  - `reopen` dengan berbagai kondisi blokir.
  - `reschedule` scope `FUTURE` pada rangkaian jadwal.
  - Kuota pengganti penuh / batas jam pemberitahuan tepat di batas.
  - `payout` bersamaan (race condition).
- Kriteria penerimaan **AC-19** (lebar 360 px tanpa scroll horizontal) dan **AC-20** (gagal simpan tanpa sukses palsu) belum diotomasi.

---

## ✅ 6. Rekomendasi urutan pengerjaan

1. Bersihkan file asing → commit pertama → push → pastikan CI hijau.
2. Siapkan backup database dan uji restore.
3. Edit guru + reset kata sandi guru + batalkan siklus (paling terasa di operasional harian).
4. Refactor `service.ts` menjadi handler per command; tambah enum dan `CHECK` constraint.
5. Ledger penyesuaian fee, void payout, dan koreksi kehadiran lanjutan.
6. Tambah ESLint, E2E di CI, CSP/HSTS, pagination, dan monitoring.
