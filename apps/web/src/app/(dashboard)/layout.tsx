import { requireUser } from "@/server/auth";
import { Nav } from "@/components/nav";
import { logout } from "@/server/actions";
import { LogOut, Sparkles } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import logo from "../../../../../logo.jpg";
import "./workspace.css";
export const dynamic = "force-dynamic";
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link href="/" className="brand">
          <span className="brand-mark">
            <Image src={logo} alt="" priority />
          </span>
          <span>
            <strong>Bimbel Agape</strong>
            <small>LEARNING CENTER</small>
          </span>
        </Link>
        <div className="nav-caption">MENU UTAMA</div>
        <Nav owner={user.role === "OWNER"} />
        <div className="sidebar-note">
          <Sparkles size={22} />
          <strong>Belajar jadi lebih rapi.</strong>
          <p>
            Pantau proses belajar,
            <br />
            rayakan setiap kemajuan.
          </p>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <span className="breadcrumb">
            Bimbel Agape <span aria-hidden="true"> / </span>{" "}
            {user.role === "OWNER" ? "Ruang pemilik" : "Ruang guru"}
          </span>
          <div className="user-menu">
            <span className="avatar">
              {user.name
                .split(" ")
                .map((n) => n[0])
                .slice(0, 2)
                .join("")}
            </span>
            <span>
              <strong>{user.name}</strong>
              <small>{user.role === "OWNER" ? "Pemilik" : "Guru"}</small>
            </span>
            <form action={logout}>
              <button aria-label="Keluar" className="logout">
                <LogOut size={17} />
              </button>
            </form>
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
      <Nav owner={user.role === "OWNER"} mobile />
    </div>
  );
}
