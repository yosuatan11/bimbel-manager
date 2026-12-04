"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  CalendarDays,
  Users,
  BookOpen,
  Wallet,
  Settings,
  GraduationCap,
  Layers,
  History,
  MoreHorizontal,
  Package,
} from "lucide-react";
const items = [
  { href: "/", label: "Ringkasan", icon: LayoutDashboard },
  { href: "/jadwal", label: "Jadwal belajar", icon: CalendarDays },
  { href: "/siswa", label: "Siswa", icon: Users },
  { href: "/laporan", label: "Laporan belajar", icon: BookOpen },
  { href: "/fee", label: "Fee mengajar", icon: Wallet },
  { href: "/guru", label: "Guru", icon: GraduationCap, owner: true },
  { href: "/kelas", label: "Kelas", icon: Layers, owner: true },
  { href: "/paket", label: "Katalog paket", icon: Package, owner: true },
  { href: "/pengaturan", label: "Pengaturan", icon: Settings, owner: true },
  {
    href: "/aktivitas",
    label: "Riwayat aktivitas",
    icon: History,
    owner: true,
  },
];
const groups = [
  { label: "Ikhtisar", hrefs: ["/"] },
  { label: "Pendampingan", hrefs: ["/jadwal", "/siswa", "/laporan"] },
  {
    label: "Operasional",
    hrefs: ["/fee", "/guru", "/kelas", "/paket"],
  },
  { label: "Sistem", hrefs: ["/pengaturan", "/aktivitas"] },
];
export function Nav({
  owner,
  mobile = false,
}: {
  owner: boolean;
  mobile?: boolean;
}) {
  const path = usePathname();
  const filtered = items.filter((i) => !i.owner || owner);
  const shown = mobile ? filtered.slice(0, 4) : filtered;
  if (!mobile) {
    return (
      <nav className="side-nav" aria-label="Navigasi utama">
        {groups.map((group) => {
          const groupItems = shown.filter((item) =>
            group.hrefs.includes(item.href),
          );
          if (!groupItems.length) return null;
          return (
            <div className="nav-group" key={group.label}>
              <div className="nav-group-label">{group.label}</div>
              {groupItems.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className={
                    (href === "/" ? path === "/" : path.startsWith(href))
                      ? "active"
                      : ""
                  }
                >
                  <Icon size={18} />
                  <span>{label}</span>
                </Link>
              ))}
            </div>
          );
        })}
      </nav>
    );
  }
  return (
    <nav
      className={mobile ? "mobile-nav" : "side-nav"}
      aria-label={mobile ? "Navigasi mobile" : "Navigasi utama"}
    >
      {shown.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className={
            (href === "/" ? path === "/" : path.startsWith(href))
              ? "active"
              : ""
          }
        >
          <Icon size={19} />
          <span>{label}</span>
        </Link>
      ))}
      {mobile && (
        <Link href="/lainnya" className={path === "/lainnya" ? "active" : ""}>
          <MoreHorizontal size={20} />
          <span>Lainnya</span>
        </Link>
      )}
    </nav>
  );
}
