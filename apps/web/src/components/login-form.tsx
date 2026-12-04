"use client";
import { createAuthClient } from "better-auth/react";
import { useState, useEffect } from "react";
import { Field } from "./form";
const client = createAuthClient();
export function LoginForm() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <form
      method="post"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        setError("");
        const data = new FormData(e.currentTarget);
        try {
          const result = await client.signIn.email({
            email: String(data.get("email")),
            password: String(data.get("password")),
          });
          if (result.error)
            setError(
              "Email atau kata sandi tidak sesuai, atau terlalu banyak percobaan. Silakan coba kembali.",
            );
          else window.location.assign("/");
        } catch {
          setError("Tidak dapat terhubung. Periksa koneksi Anda.");
        } finally {
          setPending(false);
        }
      }}
    >
      <Field label="Email">
        <input
          name="email"
          type="email"
          autoComplete="username"
          required
          placeholder="nama@email.com"
        />
      </Field>
      <Field label="Kata sandi">
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          placeholder="Masukkan kata sandi"
        />
      </Field>
      {error && (
        <div role="alert" className="notice danger">
          {error}
        </div>
      )}
      <button disabled={pending || !ready} className="button primary">
        {pending ? "Memeriksa…" : "Masuk ke ruang belajar →"}
      </button>
      <small>
        Akun disiapkan oleh pemilik bimbel. Hubungi pemilik jika membutuhkan
        bantuan akses.
      </small>
    </form>
  );
}
export function PasswordForm() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [msg, setMsg] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <form
      method="post"
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        const form = e.currentTarget;
        const d = new FormData(form);
        try {
          const result = await client.changePassword({
            currentPassword: String(d.get("current")),
            newPassword: String(d.get("new")),
            revokeOtherSessions: true,
          });
          setMsg(
            result.error
              ? "Kata sandi belum berubah. Periksa kata sandi lama dan panjang minimal 12 karakter."
              : "Kata sandi berhasil diubah.",
          );
          if (!result.error) form.reset();
        } catch {
          setMsg("Gagal terhubung. Coba lagi.");
        } finally {
          setPending(false);
        }
      }}
    >
      <Field label="Kata sandi saat ini">
        <input
          name="current"
          type="password"
          autoComplete="current-password"
          required
        />
      </Field>
      <Field label="Kata sandi baru">
        <input
          name="new"
          type="password"
          minLength={12}
          autoComplete="new-password"
          required
        />
      </Field>
      <button className="button primary" disabled={pending || !ready}>
        Ubah kata sandi
      </button>
      {msg && <p role="status">{msg}</p>}
    </form>
  );
}
