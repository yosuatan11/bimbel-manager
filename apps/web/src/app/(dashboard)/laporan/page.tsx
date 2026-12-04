import { db } from "@bimbel/db";
import { requireUser } from "@/server/auth";
import { PageTitle, Card, Badge, Hidden, Empty } from "@/components/ui";
import { ActionForm, Field } from "@/components/form";
import { ReportBody } from "@/components/report-body";
import { dateLabel, reportLabels } from "@/lib/format";
import Link from "next/link";
export default async function Reports({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await requireUser();
  const { status } = await searchParams;
  const selected =
    status === "APPROVED"
      ? "APPROVED"
      : status === "REVISION"
        ? "REVISION"
        : status === "DRAFT"
          ? "DRAFT"
          : "SUBMITTED";
  const reports = await db.report.findMany({
    where: {
      status: selected,
      ...(user.role === "OWNER" ? {} : { authorId: user.id }),
    },
    include: {
      author: true,
      participation: {
        include: { lesson: true, cycle: { include: { student: true } } },
      },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });
  const missing =
    user.role === "TEACHER"
      ? await db.participation.findMany({
          where: {
            attendance: "PRESENT",
            lesson: { teacherId: user.id },
            reports: { none: {} },
          },
          include: { lesson: true, cycle: { include: { student: true } } },
        })
      : [];
  return (
    <>
      <PageTitle
        title="Laporan belajar"
        description="Dari catatan guru menjadi cerita perkembangan untuk orang tua."
      />
      <div className="tabs">
        {Object.entries(reportLabels).map(([value, label]) => (
          <Link
            key={value}
            href={`/laporan?status=${value}`}
            className={selected === value ? "active" : ""}
          >
            {label}
          </Link>
        ))}
      </div>
      <div className="stack">
        {missing.length > 0 && (
          <Card title="Belum ditulis">
            {missing.map((p) => (
              <div className="list-item" key={p.id}>
                <Link className="text-link" href={`/jadwal/${p.lessonId}`}>
                  {p.cycle.student.name} · {dateLabel(p.lesson.startsAt)} → Isi
                  laporan
                </Link>
              </div>
            ))}
          </Card>
        )}
        {reports.length ? (
          reports.map((r) => (
            <Card key={r.id}>
              <div className="section-heading">
                <div>
                  <h2>{r.participation.cycle.student.name}</h2>
                  <small>
                    {dateLabel(r.participation.lesson.startsAt)} ·{" "}
                    {r.author.name} · Versi {r.version}
                  </small>
                </div>
                <Badge tone={r.status === "APPROVED" ? "success" : "warning"}>
                  {reportLabels[r.status]}
                </Badge>
              </div>
              <ReportBody report={r} />
              {r.reviewNote && (
                <div className="notice info">
                  Catatan revisi: {r.reviewNote}
                </div>
              )}
              {user.role === "OWNER" && r.status === "SUBMITTED" ? (
                <>
                  <div className="divider" />
                  <ActionForm command="review" label="Simpan pemeriksaan">
                    <Hidden name="id" value={r.id} />
                    <div className="form-grid">
                      <Field label="Keputusan">
                        <select name="decision">
                          <option value="APPROVED">
                            Setujui dan tampilkan ke orang tua
                          </option>
                          <option value="REVISION">Minta revisi guru</option>
                        </select>
                      </Field>
                      <Field label="Catatan untuk guru (wajib jika revisi)">
                        <textarea name="reviewNote" />
                      </Field>
                    </div>
                  </ActionForm>
                </>
              ) : (
                <div style={{ marginTop: 16 }}>
                  <Link
                    className="text-link"
                    href={`/jadwal/${r.participation.lessonId}`}
                  >
                    Buka pertemuan →
                  </Link>
                </div>
              )}
            </Card>
          ))
        ) : (
          <Card>
            <Empty title="Tidak ada laporan pada status ini" />
          </Card>
        )}
      </div>
    </>
  );
}
