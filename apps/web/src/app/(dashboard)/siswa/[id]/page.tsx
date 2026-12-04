import { db } from "@bimbel/db";
import { requireUser } from "@/server/auth";
import { PageTitle, Card, Badge, Empty, Hidden } from "@/components/ui";
import { ActionForm, Field } from "@/components/form";
import { ReportBody } from "@/components/report-body";
import { CycleFields } from "@/components/cycle-fields";
import {
  rupiah,
  dateLabel,
  localInput,
  serviceLabels,
  reportLabels,
} from "@/lib/format";
import { cycleState } from "@bimbel/domain";
import { notFound } from "next/navigation";
import Link from "next/link";
export default async function StudentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const owner = user.role === "OWNER";
  const { id } = await params;
  const student = await db.student.findFirst({
    where: {
      id,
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
    include: {
      cycles: {
        orderBy: { createdAt: "desc" },
        include: {
          slots: { include: { makeup: true } },
          participants: {
            include: {
              lesson: { include: { teacher: true } },
              reports: { orderBy: { version: "desc" } },
            },
            orderBy: { lesson: { startsAt: "desc" } },
          },
        },
      },
      parentLinks: owner ? { orderBy: { createdAt: "desc" } } : false,
    },
  });
  if (!student) notFound();
  const settings = await db.settings.findUnique({ where: { id: "main" } });
  const templates = owner
    ? await db.packageTemplate.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
      })
    : [];
  const reports = student.cycles
    .flatMap((c) =>
      c.participants.flatMap((p) =>
        p.reports.slice(0, 1).map((r) => ({ ...r, lesson: p.lesson })),
      ),
    )
    .sort((a, b) => b.lesson.startsAt.getTime() - a.lesson.startsAt.getTime());
  return (
    <>
      <PageTitle
        eyebrow="PROFIL SISWA"
        title={student.name}
        description={`${student.level} · ${student.school || "Sekolah belum diisi"}`}
      />
      <div className="grid-main">
        <div className="stack">
          <Card
            title="Siklus belajar"
            description="Sisa reguler dan hak pengganti dicatat secara terpisah."
          >
            {student.cycles.length ? (
              student.cycles.map((c) => {
                const used = c.slots.filter((s) => s.consumedAt).length;
                const open = c.slots.filter(
                  (s) => s.makeup?.status === "OPEN",
                ).length;
                return (
                  <div className="list-item" key={c.id}>
                    <div className="row">
                      <h3>{c.name}</h3>
                      <Badge tone={c.paidAt ? "success" : "warning"}>
                        {cycleState(c.total, used, open, !!c.paidAt)}
                      </Badge>
                    </div>
                    <p>
                      {serviceLabels[c.service]} · Mulai {dateLabel(c.startsAt)}
                    </p>
                    <div className="progress">
                      <span style={{ width: `${(used / c.total) * 100}%` }} />
                    </div>
                    <div className="row">
                      <span>
                        {c.total - used} / {c.total} reguler tersisa
                      </span>
                      <Badge tone="warning">{open} hak pengganti</Badge>
                    </div>
                    {owner && (
                      <>
                        <p>
                          {rupiah(c.price)} · Guru {c.teacherPercent}% ·
                          Pengganti maks. {c.maxMakeups} · Kabar min.{" "}
                          {c.minNoticeHours} jam
                        </p>
                        {c.paidAt ? (
                          <p>
                            Lunas {dateLabel(c.paidAt)} · {c.paymentMethod}
                          </p>
                        ) : (
                          <details className="details-form">
                            <summary>Catat pelunasan paket</summary>
                            <ActionForm command="payment" label="Tandai lunas">
                              <Hidden name="id" value={c.id} />
                              <Field label="Tanggal pembayaran (WIB)">
                                <input
                                  type="datetime-local"
                                  name="paidAt"
                                  required
                                  defaultValue={localInput()}
                                />
                              </Field>
                              <Field label="Metode">
                                <select name="paymentMethod">
                                  <option>Transfer bank</option>
                                  <option>Tunai</option>
                                  <option>QRIS</option>
                                </select>
                              </Field>
                              <Field label="Referensi / catatan">
                                <input name="paymentReference" />
                              </Field>
                            </ActionForm>
                          </details>
                        )}
                      </>
                    )}
                  </div>
                );
              })
            ) : (
              <Empty title="Belum ada siklus belajar" />
            )}
          </Card>
          {owner && (
            <Card>
              <details className="details-form">
                <summary>+ Buat siklus baru</summary>
                <ActionForm command="cycle" label="Buat siklus">
                  <Hidden name="studentId" value={id} />
                  <CycleFields
                    templates={templates}
                    groupPercent={settings?.groupPercent ?? 30}
                    privatePercent={settings?.privatePercent ?? 70}
                    startsAt={localInput()}
                  />
                  <p>
                    Aturan penggantian disalin dari Pengaturan. Setelah dibuat,
                    catat pembayaran lunas untuk mengaktifkan paket.
                  </p>
                </ActionForm>
              </details>
            </Card>
          )}
          <Card
            title="Perjalanan belajar"
            description="Catatan perkembangan tiap pertemuan."
          >
            {reports.length ? (
              reports.map((r) => (
                <div key={r.id} className="list-item">
                  <div className="row">
                    <h3>
                      {dateLabel(r.lesson.startsAt)} · {r.lesson.teacher.name}
                    </h3>
                    <Badge
                      tone={r.status === "APPROVED" ? "success" : "warning"}
                    >
                      {reportLabels[r.status]}
                    </Badge>
                  </div>
                  <div style={{ marginTop: 14 }}>
                    <ReportBody report={r} />
                  </div>
                </div>
              ))
            ) : (
              <Empty
                title="Perjalanan baru dimulai"
                description="Catatan guru akan muncul setelah pertemuan belajar."
              />
            )}
          </Card>
          <Card title="Riwayat pertemuan">
            {student.cycles
              .flatMap((c) => c.participants)
              .sort(
                (a, b) =>
                  b.lesson.startsAt.getTime() - a.lesson.startsAt.getTime(),
              )
              .map((p) => (
                <Link
                  href={`/jadwal/${p.lesson.id}`}
                  key={p.id}
                  className="list-item"
                  style={{ display: "block" }}
                >
                  <div className="row">
                    <h3>{p.lesson.title}</h3>
                    <Badge>
                      {p.attendance === "PRESENT"
                        ? "Hadir"
                        : p.attendance === "ABSENT"
                          ? "Absen"
                          : p.lesson.status === "CANCELLED"
                            ? "Dibatalkan"
                            : "Terjadwal"}
                    </Badge>
                  </div>
                  <p>
                    {dateLabel(p.lesson.startsAt)} ·{" "}
                    {p.makeupId ? "Pengganti" : "Reguler"}
                  </p>
                </Link>
              ))}
          </Card>
        </div>
        <div className="stack">
          <Card title="Informasi siswa">
            <div className="report-body">
              <div>
                <strong>Orang tua / wali</strong>
                {student.guardianName}
              </div>
              <div>
                <strong>Kontak</strong>
                {student.guardianPhone}
              </div>
              {student.address && (
                <div>
                  <strong>Alamat belajar</strong>
                  {student.address}
                </div>
              )}
              <div>
                <strong>Catatan internal</strong>
                {student.notes || "Belum ada catatan."}
              </div>
            </div>
          </Card>
          {owner && (
            <>
              <Card
                title="Akses orang tua"
                description="Hanya laporan yang disetujui akan terlihat."
              >
                <ActionForm command="parent-link" label="Buat temporary link">
                  <Hidden name="studentId" value={id} />
                  <Field label="Berlaku selama (hari)">
                    <input
                      type="number"
                      name="days"
                      min={1}
                      max={90}
                      required
                      defaultValue={settings?.linkDays ?? undefined}
                    />
                  </Field>
                </ActionForm>
                {student.parentLinks.map((l) => (
                  <div className="list-item" key={l.id}>
                    <small>Berlaku sampai {dateLabel(l.expiresAt)}</small>
                    {l.revokedAt ? (
                      <Badge>Dicabut</Badge>
                    ) : l.expiresAt < new Date() ? (
                      <Badge>Kedaluwarsa</Badge>
                    ) : (
                      <ActionForm
                        command="revoke-link"
                        label="Cabut akses"
                        confirm="Cabut akses tautan ini?"
                      >
                        <Hidden name="id" value={l.id} />
                      </ActionForm>
                    )}
                  </div>
                ))}
              </Card>
              <Card>
                <details className="details-form">
                  <summary>Edit data siswa</summary>
                  <ActionForm command="student" label="Simpan profil">
                    <Hidden name="id" value={id} />
                    <Field label="Nama">
                      <input name="name" required defaultValue={student.name} />
                    </Field>
                    <Field label="Jenjang">
                      <input
                        name="level"
                        required
                        defaultValue={student.level}
                      />
                    </Field>
                    <Field label="Sekolah">
                      <input name="school" defaultValue={student.school} />
                    </Field>
                    <Field label="Nama wali">
                      <input
                        name="guardianName"
                        required
                        defaultValue={student.guardianName}
                      />
                    </Field>
                    <Field label="Kontak wali">
                      <input
                        name="guardianPhone"
                        required
                        defaultValue={student.guardianPhone}
                      />
                    </Field>
                    <Field label="Alamat">
                      <input name="address" defaultValue={student.address} />
                    </Field>
                    <Field label="Catatan">
                      <textarea name="notes" defaultValue={student.notes} />
                    </Field>
                  </ActionForm>
                  <div className="divider" />
                  <ActionForm
                    command="student-active"
                    label={
                      student.active ? "Nonaktifkan siswa" : "Aktifkan siswa"
                    }
                  >
                    <Hidden name="id" value={id} />
                    <Hidden name="active" value={String(!student.active)} />
                  </ActionForm>
                </details>
              </Card>
            </>
          )}
        </div>
      </div>
    </>
  );
}
