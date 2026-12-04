"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="parent-shell">
      <h1>Halaman belum dapat dimuat</h1>
      <p>
        Periksa koneksi dan coba lagi. Jika ini instalasi baru, pastikan
        database dan konfigurasi server telah disiapkan.
      </p>
      <button className="button primary" onClick={reset}>
        Coba lagi
      </button>
    </main>
  );
}
