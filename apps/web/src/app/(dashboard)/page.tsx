import { db } from "@bimbel/db";
import { requireUser } from "@/server/auth";
import { Card, PageTitle, TextLink, Badge, Empty } from "@/components/ui";
import { DashboardAgenda } from "@/components/dashboard-agenda";
import { rupiah, dateLabel } from "@/lib/format";
import {
  ArrowUpRight,
  Plus,
  Users,
  CalendarDays,
  RotateCcw,
  Wallet,
  CheckCircle2,
} from "lucide-react";
import Link from "next/link";
export default async function Dashboard() {
  const user = await requireUser();
  const owner = user.role === "OWNER";
  const now = new Date();
  const start = new Date(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now) + "T00:00:00+07:00",
  );
  const end = new Date(start.getTime() + 86400000);
  const scope = owner ? {} : { teacherId: user.id };
  const [lessons, studentCount, reports, fees, cycles, settings, makeupCount] =
    await Promise.all([
      db.lesson.findMany({
        where: { ...scope, startsAt: { gte: start, lt: end } },
        include: { teacher: true, participants: true },
        orderBy: { startsAt: "asc" },
      }),
      db.student.count({
        where: {
          active: true,
          ...(!owner
            ? {
                cycles: {
                  some: {
                    participants: { some: { lesson: { teacherId: user.id } } },
                  },
                },
              }
            : {}),
        },
      }),
      db.report.findMany({
        where: owner
          ? { status: "SUBMITTED" }
          : { authorId: user.id, status: { in: ["DRAFT", "REVISION"] } },
        include: {
          author: true,
          participation: {
            include: { cycle: { include: { student: true } }, lesson: true },
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 4,
      }),
      db.fee.aggregate({
        where: { ...scope, payoutId: null },
        _sum: { amount: true },
      }),
      db.cycle.findMany({
        where: {
          paidAt: { not: null },
          ...(!owner
            ? { participants: { some: { lesson: { teacherId: user.id } } } }
            : {}),
        },
        include: { student: true, slots: { include: { makeup: true } } },
        orderBy: { createdAt: "desc" },
      }),
      db.settings.findUnique({ where: { id: "main" } }),
      db.makeup.count({
        where: {
          status: "OPEN",
          ...(!owner
            ? {
                slot: {
                  cycle: {
                    participants: { some: { lesson: { teacherId: user.id } } },
                  },
                },
              }
            : {}),
        },
      }),
    ]);
  const low = cycles
    .filter((c) => {
      const remaining = c.slots.filter((s) => !s.consumedAt).length;
      return remaining > 0 && remaining <= 2;
    })
    .slice(0, 4);
  return (
    <div className="dashboard">
      <PageTitle
        eyebrow="RINGKASAN OPERASIONAL"
        title={`Selamat datang, ${user.name.split(" ")[0]}.`}
        description="Pantau agenda, laporan, dan kebutuhan belajar hari ini."
        action={
          owner ? (
            <Link href="/jadwal#buat" className="button primary">
              <Plus size={16} />
              Jadwal baru
            </Link>
          ) : undefined
        }
      />
      {owner && settings?.maxMakeups == null && (
        <div className="notice info">
          Lengkapi aturan penggantian sebelum membuat paket pertama.{" "}
          <TextLink href="/pengaturan">Atur operasional</TextLink>
        </div>
      )}
      <div className="overview-label">
        <h2>Ringkasan hari ini</h2>
        <span>
          <CalendarDays size={15} />
          {dateLabel(now)} · WIB
        </span>
      </div>
      <div className="overview-metrics">
        {[
          {
            label: "Pertemuan hari ini",
            value: lessons.length,
            detail: `${lessons.filter((l) => l.status === "COMPLETED").length} selesai · ${lessons.filter((l) => l.status === "SCHEDULED").length} terjadwal`,
            href: "#agenda",
            icon: CalendarDays,
            tone: "green",
          },
          {
            label: "Siswa aktif",
            value: studentCount,
            detail: owner
              ? "Dalam pendampingan bimbel"
              : "Dalam penugasan Anda",
            href: "/siswa",
            icon: Users,
            tone: "blue",
          },
          {
            label: "Hak pengganti",
            value: makeupCount,
            detail: "Belum diselesaikan",
            href: "/jadwal",
            icon: RotateCcw,
            tone: "amber",
          },
          {
            label: "Fee belum dibayar",
            value: rupiah(fees._sum.amount || 0),
            detail: owner ? "Total hak fee guru" : "Hak fee mengajar Anda",
            href: "/fee",
            icon: Wallet,
            tone: "green",
          },
        ].map(({ label, value, detail, href, icon: Icon, tone }) => (
          <Link className="overview-metric" href={href} key={label}>
            <div className="metric-label">
              <span className={`metric-icon ${tone}`}>
                <Icon size={18} />
              </span>
              <span>{label}</span>
              <ArrowUpRight size={14} />
            </div>
            <strong>{value}</strong>
            <small>{detail}</small>
          </Link>
        ))}
      </div>
      <div className="dashboard-columns">
        <div id="agenda">
          <Card className="agenda-card">
            <div className="section-heading">
              <div>
                <h2>Agenda hari ini</h2>
                <small>
                  Pilih pertemuan untuk mencatat kehadiran dan laporan.
                </small>
              </div>
              <TextLink href="/jadwal">Semua jadwal</TextLink>
            </div>
            <DashboardAgenda
              lessons={lessons.map((lesson) => ({
                id: lesson.id,
                title: lesson.title,
                startsAt: lesson.startsAt,
                endsAt: lesson.endsAt,
                status: lesson.status,
                location: lesson.location,
                teacher: { name: lesson.teacher.name },
                participants: lesson.participants.map(({ id, makeupId }) => ({
                  id,
                  makeupId,
                })),
              }))}
              owner={owner}
            />
          </Card>
          <Card className="package-card">
            <div className="section-heading">
              <div>
                <h2>Paket mendekati selesai</h2>
                <small>Siapkan kelanjutan belajar sebelum jatah habis.</small>
              </div>
              <TextLink href="/siswa">Lihat siswa</TextLink>
            </div>
            {low.length ? (
              <div className="package-list">
                {low.map((c) => {
                  const remaining = c.slots.filter((s) => !s.consumedAt).length;
                  return (
                    <Link
                      href={`/siswa/${c.studentId}`}
                      key={c.id}
                      className="package-row"
                    >
                      <span className="package-avatar">
                        {c.student.name.slice(0, 1)}
                      </span>
                      <div className="package-name">
                        <h3>{c.student.name}</h3>
                        <p>{c.name}</p>
                      </div>
                      <div className="package-remaining">
                        <Badge tone="warning">Sisa {remaining} pertemuan</Badge>
                        <div className="progress">
                          <span
                            style={{
                              width: `${Math.min(100, (c.slots.filter((s) => s.consumedAt).length / Math.max(1, c.total)) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                      <ArrowUpRight size={16} />
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="package-empty">
                <CheckCircle2 size={20} />
                <p>Belum ada paket dengan sisa 1–2 pertemuan.</p>
              </div>
            )}
          </Card>
        </div>
        <Card className="followup-card">
          <div className="section-heading">
            <div>
              <h2>Perlu ditindaklanjuti</h2>
              <small>
                {owner
                  ? "Laporan menunggu pemeriksaan"
                  : "Laporan perlu dilengkapi"}
              </small>
            </div>
          </div>
          {reports.length ? (
            reports.map((r) => (
              <Link
                key={r.id}
                href={
                  owner ? "/laporan" : `/jadwal/${r.participation.lessonId}`
                }
                className="list-item report-preview"
              >
                <div className="row">
                  <h3>{r.participation.cycle.student.name}</h3>
                  <ArrowUpRight size={16} />
                </div>
                <p>
                  {r.topic} · {r.author.name}
                </p>
                <Badge tone="warning">
                  {owner ? "Perlu review" : "Lengkapi laporan"}
                </Badge>
              </Link>
            ))
          ) : (
            <Empty
              title="Semua sudah tertangani"
              description="Laporan yang perlu ditindaklanjuti akan muncul di sini."
            />
          )}
          <div className="followup-footer">
            <TextLink href="/laporan">Buka laporan belajar</TextLink>
          </div>
        </Card>
      </div>
    </div>
  );
}
