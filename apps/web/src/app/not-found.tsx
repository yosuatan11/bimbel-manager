import Link from "next/link";
export default function NotFound() {
  return (
    <main className="parent-shell">
      <h1>Halaman tidak tersedia</h1>
      <p>
        Tautan mungkin sudah kedaluwarsa, dicabut, atau tidak sesuai. Hubungi
        pengelola bimbel untuk mendapatkan akses.
      </p>
      <Link className="button secondary" href="/">
        Kembali
      </Link>
    </main>
  );
}
