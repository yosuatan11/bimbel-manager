import { db } from "@bimbel/db";
import { tokenHash } from "@/server/service";
import { notFound } from "next/navigation";
import { Card, Stat, Badge, Empty } from "@/components/ui";
import { ReportBody } from "@/components/report-body";
import { dateLabel, timeLabel, serviceLabels } from "@/lib/format";
import { Heart } from "lucide-react";
import Image from "next/image";
import logo from "../../../../../../logo.jpg";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Perkembangan anak",
  robots: { index: false, follow: false },
};
export default async function Parent({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) notFound();
  const link = await db.parentLink.findFirst({
    where: {
      tokenHash: tokenHash(token),
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: {
      expiresAt: true,
      student: {
        select: {
          name: true,
          level: true,
          cycles: {
            select: {
              id: true,
              name: true,
              service: true,
              total: true,
              paidAt: true,
              slots: {
                select: {
                  consumedAt: true,
                  makeup: { select: { status: true } },
                },
              },
              participants: {
                select: {
                  id: true,
                  attendance: true,
                  makeupId: true,
                  lesson: {
                    select: {
                      title: true,
                      startsAt: true,
                      endsAt: true,
                      status: true,
                      location: true,
                      teacher: { select: { name: true } },
                    },
                  },
                  reports: {
                    where: { status: "APPROVED" },
                    orderBy: { version: "desc" },
                    take: 1,
                    select: {
                      id: true,
                      topic: true,
                      understanding: true,
                      progress: true,
                      difficulty: true,
                      nextSteps: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!link) notFound();
  const student = link.student;
  const participants = student.cycles
    .flatMap((c) => c.participants)
    .sort((a, b) => b.lesson.startsAt.getTime() - a.lesson.startsAt.getTime());
  const upcoming = participants
    .filter(
      (p) => p.lesson.status === "SCHEDULED" && p.lesson.startsAt >= new Date(),
    )
    .sort((a, b) => a.lesson.startsAt.getTime() - b.lesson.startsAt.getTime());
  const reports = participants.filter((p) => p.reports.length);
  return (
    <main className="parent-shell">
      <header className="parent-header">
        <div className="brand">
          <span className="brand-mark">
            <Image src={logo} alt="" priority />
          </span>
          <span>
            <strong>Bimbel Agape</strong>
            <small>RUANG ORANG TUA</small>
          </span>
        </div>
        <Badge tone="success">Akses pribadi</Badge>
      </header>
      <div className="eyebrow">CERITA PERKEMBANGAN</div>
      <h1>Langkah belajar {student.name}</h1>
      <p>{student.level} · Bersama, kita dampingi prosesnya.</p>
      <div className="hero">
        <div>
          <h2>
            Kemajuan kecil hari ini,
            <br />
            bekal besar untuk esok.
          </h2>
          <p>Berikut catatan guru yang telah diperiksa pengelola bimbel.</p>
        </div>
        <Heart size={44} strokeWidth={1.3} />
      </div>
      <div className="stack">
        <Card title="Paket belajar">
          {student.cycles
            .filter((c) => c.paidAt)
            .map((c) => (
              <section key={c.id} className="list-item">
                <h3>{c.name}</h3>
                <p>{serviceLabels[c.service]}</p>
                <div
                  className="stats"
                  style={{ marginTop: 14, marginBottom: 0 }}
                >
                  <Stat
                    label="Sisa reguler"
                    value={c.slots.filter((s) => !s.consumedAt).length}
                    detail={`Dari ${c.total} pertemuan`}
                  />
                  <Stat
                    label="Hak pengganti"
                    value={
                      c.slots.filter((s) => s.makeup?.status === "OPEN").length
                    }
                    detail="Belum diselesaikan"
                  />
                </div>
              </section>
            ))}
        </Card>
        <Card title="Pertemuan berikutnya">
          {upcoming.length ? (
            upcoming.slice(0, 4).map((p) => (
              <div key={p.id} className="list-item">
                <div className="row">
                  <h3>
                    {dateLabel(p.lesson.startsAt)} ·{" "}
                    {timeLabel(p.lesson.startsAt)} WIB
                  </h3>
                  <Badge>{p.makeupId ? "Pengganti" : "Reguler"}</Badge>
                </div>
                <p>
                  {p.lesson.teacher.name} · {p.lesson.location}
                </p>
              </div>
            ))
          ) : (
            <p>
              Jadwal berikutnya belum tersedia. Hubungi pengelola untuk
              informasi.
            </p>
          )}
        </Card>
        <Card title="Perjalanan belajar">
          {reports.length ? (
            reports.map((p) => (
              <div className="list-item" key={p.id}>
                <div className="section-heading">
                  <h3>{dateLabel(p.lesson.startsAt)}</h3>
                  <small>{p.lesson.teacher.name}</small>
                </div>
                <ReportBody report={p.reports[0]} />
              </div>
            ))
          ) : (
            <Empty
              title="Catatan belajar segera hadir"
              description="Laporan akan tampil setelah diperiksa pemilik bimbel."
            />
          )}
        </Card>
        <Card title="Riwayat kehadiran">
          {participants
            .filter((p) => p.attendance)
            .map((p) => (
              <div className="list-item row" key={p.id}>
                <span>
                  {dateLabel(p.lesson.startsAt)}
                  <small style={{ display: "block" }}>
                    {p.makeupId ? "Pengganti" : "Reguler"}
                  </small>
                </span>
                <Badge
                  tone={p.attendance === "PRESENT" ? "success" : "warning"}
                >
                  {p.attendance === "PRESENT" ? "Hadir" : "Absen"}
                </Badge>
              </div>
            ))}
        </Card>
      </div>
      <p className="footer-note">
        Tautan berlaku sampai {dateLabel(link.expiresAt)}. Simpan tautan ini
        untuk keluarga Anda.
      </p>
    </main>
  );
}
