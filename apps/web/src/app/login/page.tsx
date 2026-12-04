import { LoginForm } from "@/components/login-form";
import Image from "next/image";
import logo from "../../../../../logo.jpg";
export default function Login() {
  return (
    <div className="login-shell">
      <section className="login-story">
        <div className="brand">
          <span className="brand-mark">
            <Image src={logo} alt="" priority />
          </span>
          <span>
            <strong>Bimbel Agape</strong>
            <small>LEARNING CENTER</small>
          </span>
        </div>
        <div>
          <div className="login-kicker">SELAMAT DATANG DI BIMBEL AGAPE</div>
          <h1>
            Kelola pembelajaran.
            <br />
            Tumbuh bersama.
          </h1>
          <p>
            Satu ruang untuk mengikuti perkembangan anak dan mengelola setiap
            pertemuan belajar.
          </p>
        </div>
        <small>Smart learning management for every growing mind.</small>
      </section>
      <main className="login-main">
        <div className="login-box">
          <div className="eyebrow">PORTAL BIMBEL AGAPE</div>
          <h1>Masuk ke akun Anda</h1>
          <p>Mulai hari dengan melihat perjalanan belajar mereka.</p>
          <LoginForm />
        </div>
      </main>
    </div>
  );
}
