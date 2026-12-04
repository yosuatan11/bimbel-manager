import { db } from "@bimbel/db";
import { requireUser } from "@/server/auth";
import { PageTitle, Card, Badge, Hidden } from "@/components/ui";
import { ActionForm, Field } from "@/components/form";
import { ReportBody } from "@/components/report-body";
import { SharedTopic } from "@/components/shared-topic";
import {
  dateLabel,
  timeLabel,
  localInput,
  lessonLabels,
  reportLabels,
} from "@/lib/format";
import { notFound } from "next/navigation";
export default async function Lesson({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const owner = user.role === "OWNER";
  const { id } = await params;
  const lesson = await db.lesson.findFirst({
    where: { id, ...(!owner ? { teacherId: user.id } : {}) },
    include: {
      teacher: true,
      participants: {
        include: {
          cycle: { include: { student: true } },
          reports: { orderBy: { version: "desc" } },
        },
      },
    },
  });
  if (!lesson) notFound();
  const teachers = owner
    ? await db.user.findMany({ where: { role: "TEACHER", active: true } })
    : [];
  return (
    <>
      <PageTitle
        eyebrow="DETAIL PERTEMUAN"
        title={lesson.title}
        description={`${dateLabel(lesson.startsAt)} · ${timeLabel(lesson.startsAt)}–${timeLabel(lesson.endsAt)} WIB · ${lesson.teacher.name} · ${lesson.location}`}
      />
      <div className="stack">
        <div>
          <Badge tone={lesson.status === "COMPLETED" ? "success" : "neutral"}>
            {lessonLabels[lesson.status]}
          </Badge>
          {lesson.cancellationReason && <p>{lesson.cancellationReason}</p>}
        </div>
        {lesson.status === "SCHEDULED" && (
          <Card
            title="Catat kehadiran"
            description="Pilih status setiap anak. Absen memotong jatah, tetapi tidak menghasilkan fee."
          >
            <ActionForm
              command="attendance"
              label="Finalisasi kehadiran"
              confirm="Finalisasi kehadiran? Jatah dan fee akan dihitung sesuai status setiap anak."
            >
              <Hidden name="id" value={id} />
              <Hidden name="version" value={lesson.version} />
              {lesson.participants.map((p) => (
                <section key={p.id} className="card">
                  <div className="row">
                    <h3>{p.cycle.student.name}</h3>
                    <Badge tone={p.makeupId ? "warning" : "neutral"}>
                      {p.makeupId ? "Pengganti" : "Reguler"}
                    </Badge>
                  </div>
                  <p>{p.cycle.name}</p>
                  <div className="form-grid" style={{ marginTop: 16 }}>
                    <Field label="Kehadiran">
                      <select
                        name={`attendance_${p.id}`}
                        required
                        defaultValue=""
                      >
                        <option value="" disabled>
                          Pilih hadir / absen
                        </option>
                        <option value="PRESENT">Hadir</option>
                        <option value="ABSENT">Absen</option>
                      </select>
                    </Field>
                    <Field
                      label="Waktu menerima kabar (WIB)"
                      hint="Kosongkan jika tidak ada pemberitahuan. Hanya dipakai saat absen."
                    >
                      <input name={`notice_${p.id}`} type="datetime-local" />
                    </Field>
                    <Field
                      label="Alasan absen"
                      hint="Wajib diisi jika anak tidak hadir."
                    >
                      <input name={`reason_${p.id}`} />
                    </Field>
                  </div>
                  <small>
                    Kuota pengganti {p.cycle.maxMakeups}; kabar minimal{" "}
                    {p.cycle.minNoticeHours} jam sebelumnya.{" "}
                    {p.makeupId
                      ? `Absen pengganti: ${p.cycle.makeupAbsencePolicy === "FORFEIT" ? "hak hangus" : "boleh dijadwalkan ulang"}.`
                      : ""}
                  </small>
                </section>
              ))}
            </ActionForm>
          </Card>
        )}
        {lesson.status === "COMPLETED" && (
          <Card
            title="Kehadiran & laporan belajar"
            description="Laporan dikirim ke pemilik sebelum dapat dilihat orang tua."
          >
            {lesson.participants.filter((p) => p.attendance === "PRESENT")
              .length > 1 && <SharedTopic />}
            <div className="stack">
              {lesson.participants.map((p) => {
                const report = p.reports[0];
                return (
                  <section className="card" key={p.id}>
                    <div className="row">
                      <h3>{p.cycle.student.name}</h3>
                      <Badge
                        tone={
                          p.attendance === "PRESENT" ? "success" : "warning"
                        }
                      >
                        {p.attendance === "PRESENT" ? "Hadir" : "Absen"}
                        {p.makeupId ? " · Pengganti" : ""}
                      </Badge>
                    </div>
                    {p.attendance === "ABSENT" ? (
                      <p style={{ marginTop: 10 }}>
                        {p.absenceReason} · Fee Rp0
                      </p>
                    ) : (
                      <>
                        {report && (
                          <>
                            <div style={{ margin: "12px 0" }}>
                              <Badge
                                tone={
                                  report.status === "APPROVED"
                                    ? "success"
                                    : "warning"
                                }
                              >
                                {reportLabels[report.status]}
                              </Badge>
                            </div>
                            <ReportBody report={report} />
                            {report.reviewNote && (
                              <div className="notice info">
                                Catatan pemilik: {report.reviewNote}
                              </div>
                            )}
                          </>
                        )}
                        {report?.status !== "SUBMITTED" && (
                          <details
                            open={!report || report.status === "REVISION"}
                            className="details-form"
                          >
                            <summary>
                              {report?.status === "APPROVED"
                                ? "Buat revisi laporan"
                                : "Isi / lanjutkan laporan"}
                            </summary>
                            <ActionForm command="report" label="Simpan laporan">
                              <Hidden name="participationId" value={p.id} />
                              <Hidden
                                name="expectedVersion"
                                value={report?.version ?? 0}
                              />
                              <Field label="Materi atau keterampilan">
                                <input
                                  name="topic"
                                  required
                                  defaultValue={report?.topic}
                                />
                              </Field>
                              <Field label="Tingkat pemahaman">
                                <select
                                  name="understanding"
                                  defaultValue={
                                    report?.understanding || "GUIDED"
                                  }
                                >
                                  <option value="GUIDED">
                                    Perlu bimbingan
                                  </option>
                                  <option value="GROWING">Mulai bisa</option>
                                  <option value="INDEPENDENT">Mandiri</option>
                                </select>
                              </Field>
                              <Field label="Kemajuan yang diamati">
                                <textarea
                                  name="progress"
                                  defaultValue={report?.progress}
                                />
                              </Field>
                              <Field label="Kesulitan">
                                <textarea
                                  name="difficulty"
                                  defaultValue={report?.difficulty}
                                />
                              </Field>
                              <Field label="Latihan / target berikutnya">
                                <textarea
                                  name="nextSteps"
                                  defaultValue={report?.nextSteps}
                                />
                              </Field>
                              <Field label="Simpan sebagai">
                                <select name="intent">
                                  <option value="SUBMITTED">
                                    Kirim untuk diperiksa pemilik
                                  </option>
                                  <option value="DRAFT">Draft dulu</option>
                                </select>
                              </Field>
                            </ActionForm>
                          </details>
                        )}
                      </>
                    )}
                  </section>
                );
              })}
            </div>
          </Card>
        )}
        {owner && lesson.status === "SCHEDULED" && (
          <div className="grid-two">
            <Card>
              <details className="details-form">
                <summary>Ubah jadwal / guru</summary>
                <ActionForm command="reschedule" label="Simpan perubahan">
                  <Hidden name="id" value={id} />
                  <Field label="Guru">
                    <select name="teacherId" defaultValue={lesson.teacherId}>
                      {teachers.map((t) => (
                        <option value={t.id} key={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Jadwal baru (WIB)">
                    <input
                      type="datetime-local"
                      name="startsAt"
                      defaultValue={localInput(lesson.startsAt)}
                      required
                    />
                  </Field>
                  <Field label="Durasi (menit)">
                    <input
                      name="duration"
                      type="number"
                      min={15}
                      max={480}
                      defaultValue={
                        (lesson.endsAt.getTime() - lesson.startsAt.getTime()) /
                        60000
                      }
                      required
                    />
                  </Field>
                  <Field label="Terapkan untuk">
                    <select name="scope">
                      <option value="ONE">Pertemuan ini saja</option>
                      {lesson.seriesId && (
                        <option value="FUTURE">
                          Ini dan jadwal rutin berikutnya
                        </option>
                      )}
                    </select>
                  </Field>
                  <Field label="Alasan perubahan">
                    <input name="reason" required />
                  </Field>
                </ActionForm>
              </details>
            </Card>
            <Card>
              <details className="details-form">
                <summary>Batalkan pertemuan</summary>
                <ActionForm
                  command="cancel"
                  label="Batalkan jadwal"
                  confirm="Batalkan pertemuan ini tanpa memotong jatah atau menghasilkan fee?"
                >
                  <Hidden name="id" value={id} />
                  <Field label="Alasan pembatalan">
                    <input name="reason" required />
                  </Field>
                  <p>
                    Jatah anak tidak dipotong. Buat jadwal baru saat waktu
                    pengganti sudah disepakati.
                  </p>
                </ActionForm>
              </details>
            </Card>
          </div>
        )}
        {owner && lesson.status === "COMPLETED" && (
          <Card>
            <details className="details-form">
              <summary>Koreksi kehadiran</summary>
              <p>
                Buka kembali hanya jika belum ada laporan, pembayaran fee, atau
                jadwal pengganti lanjutan. Kasus yang sudah memiliki data
                lanjutan diblokir agar riwayat tetap konsisten.
              </p>
              <ActionForm
                command="reopen"
                label="Buka kembali pertemuan"
                confirm="Batalkan hasil kehadiran dan fee yang belum dibayar untuk mengisi ulang?"
              >
                <Hidden name="id" value={id} />
                <Field label="Alasan koreksi">
                  <input name="reason" required />
                </Field>
              </ActionForm>
            </details>
          </Card>
        )}
      </div>
    </>
  );
}
