import { db } from "@bimbel/db";
import { requireUser } from "@/server/auth";
import { PageTitle, Card, Hidden, Badge } from "@/components/ui";
import { ActionForm, Field } from "@/components/form";
import { LessonList } from "@/components/lesson-list";
import { localInput, dateLabel } from "@/lib/format";
import Link from "next/link";
export default async function Schedule({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; teacher?: string; day?: string }>;
}) {
  const user = await requireUser();
  const owner = user.role === "OWNER";
  const query = await searchParams;
  const status =
    query.status === "COMPLETED"
      ? "COMPLETED"
      : query.status === "CANCELLED"
        ? "CANCELLED"
        : "SCHEDULED";
  const day =
    query.day && /^\d{4}-\d{2}-\d{2}$/.test(query.day)
      ? new Date(query.day + "T00:00:00+07:00")
      : null;
  const [lessons, teachers, cycles, groups, settings, makeups] =
    await Promise.all([
      db.lesson.findMany({
        where: {
          status,
          ...(!owner
            ? { teacherId: user.id }
            : query.teacher
              ? { teacherId: query.teacher }
              : {}),
          ...(day
            ? { startsAt: { gte: day, lt: new Date(day.getTime() + 86400000) } }
            : {}),
        },
        include: { teacher: true, participants: true },
        orderBy: { startsAt: status === "COMPLETED" ? "desc" : "asc" },
        take: 100,
      }),
      owner
        ? db.user.findMany({
            where: { role: "TEACHER", active: true },
            orderBy: { name: "asc" },
          })
        : [],
      owner
        ? db.cycle.findMany({
            where: {
              paidAt: { not: null },
              student: { active: true },
              slots: { some: { consumedAt: null } },
            },
            include: { student: true, slots: true },
            orderBy: { student: { name: "asc" } },
          })
        : [],
      owner ? db.classGroup.findMany({ where: { active: true } }) : [],
      db.settings.findUnique({ where: { id: "main" } }),
      owner
        ? db.makeup.findMany({
            where: { status: "OPEN" },
            include: {
              slot: { include: { cycle: { include: { student: true } } } },
              attempts: { include: { lesson: true } },
            },
          })
        : [],
    ]);
  return (
    <>
      <PageTitle
        title="Jadwal belajar"
        description="Pertemuan yang terencana, pembelajaran yang lebih tenang."
      />
      <div className="tabs">
        <Link className={status === "SCHEDULED" ? "active" : ""} href="/jadwal">
          Terjadwal
        </Link>
        <Link
          className={status === "COMPLETED" ? "active" : ""}
          href="/jadwal?status=COMPLETED"
        >
          Selesai
        </Link>
        <Link
          className={status === "CANCELLED" ? "active" : ""}
          href="/jadwal?status=CANCELLED"
        >
          Dibatalkan
        </Link>
      </div>
      <div className="stack">
        <Card>
          <form className="form-grid">
            <Hidden name="status" value={status} />
            <Field label="Tanggal">
              <input type="date" name="day" defaultValue={query.day} />
            </Field>
            {owner && (
              <Field label="Guru">
                <select name="teacher" defaultValue={query.teacher}>
                  <option value="">Semua guru</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <button className="button secondary">Terapkan filter</button>
          </form>
          <LessonList lessons={lessons} />
          <small>
            Menampilkan maksimal 100 pertemuan. Gunakan filter tanggal untuk
            mempersempit.
          </small>
        </Card>
        {owner && (
          <>
            <div id="buat">
              <Card
                title="Buat jadwal"
                description="Pengulangan mingguan menggunakan hari dan jam yang sama."
              >
                <ActionForm command="schedule" label="Simpan jadwal">
                  <div className="form-grid">
                    <Field label="Judul pertemuan">
                      <input name="title" required placeholder="Calistung A" />
                    </Field>
                    <Field label="Guru">
                      <select name="teacherId" required>
                        <option value="">Pilih guru</option>
                        {teachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Kelas (opsional)">
                      <select name="classId">
                        <option value="">Tanpa kelas</option>
                        {groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Lokasi">
                      <input
                        name="location"
                        required
                        placeholder="Ruang 1 / alamat siswa"
                      />
                    </Field>
                    <Field label="Pertemuan pertama (WIB)">
                      <input
                        type="datetime-local"
                        name="startsAt"
                        required
                        defaultValue={localInput()}
                      />
                    </Field>
                    <Field label="Durasi (menit)">
                      <input
                        name="duration"
                        type="number"
                        min={15}
                        max={480}
                        required
                        defaultValue={settings?.durationMinutes ?? undefined}
                      />
                    </Field>
                    <Field label="Jumlah pertemuan mingguan">
                      <input
                        name="repeat"
                        type="number"
                        min={1}
                        max={24}
                        defaultValue={1}
                        required
                      />
                    </Field>
                  </div>
                  <Field
                    label="Peserta dan siklus"
                    hint="Pilih satu siklus lunas per anak. Jika memilih kelas, peserta harus menjadi anggota kelas tersebut."
                  >
                    <div className="check-list">
                      {cycles.map((c) => (
                        <label key={c.id}>
                          <input type="checkbox" name="cycleIds" value={c.id} />
                          <span>
                            {c.student.name} · {c.name} · sisa{" "}
                            {c.slots.filter((s) => !s.consumedAt).length}
                          </span>
                        </label>
                      ))}
                      {!cycles.length && (
                        <p>Belum ada siklus lunas dengan jatah tersisa.</p>
                      )}
                    </div>
                  </Field>
                </ActionForm>
              </Card>
            </div>
            <Card
              title="Hak pengganti terbuka"
              description="Fee baru dihitung ketika pertemuan pengganti terlaksana."
            >
              {makeups.length ? (
                makeups.map((m) => {
                  const scheduled = m.attempts.find(
                    (a) => a.lesson.status === "SCHEDULED",
                  );
                  return (
                    <div key={m.id} className="list-item">
                      <div className="row">
                        <h3>{m.slot.cycle.student.name}</h3>
                        <Badge tone="warning">
                          Slot {m.slot.number} · {m.slot.cycle.name}
                        </Badge>
                      </div>
                      {scheduled ? (
                        <p>
                          Terjadwal {dateLabel(scheduled.lesson.startsAt)} ·{" "}
                          <Link
                            className="text-link"
                            href={`/jadwal/${scheduled.lessonId}`}
                          >
                            Buka pertemuan
                          </Link>
                        </p>
                      ) : (
                        <details className="details-form">
                          <summary>Jadwalkan pengganti</summary>
                          <ActionForm
                            command="makeup-schedule"
                            label="Simpan pengganti"
                          >
                            <Hidden name="makeupId" value={m.id} />
                            <div className="form-grid">
                              <Field label="Guru pengganti">
                                <select name="teacherId" required>
                                  <option value="">Pilih guru</option>
                                  {teachers.map((t) => (
                                    <option key={t.id} value={t.id}>
                                      {t.name}
                                    </option>
                                  ))}
                                </select>
                              </Field>
                              <Field label="Jadwal (WIB)">
                                <input
                                  name="startsAt"
                                  type="datetime-local"
                                  required
                                />
                              </Field>
                              <Field label="Durasi (menit)">
                                <input
                                  name="duration"
                                  type="number"
                                  min={15}
                                  max={480}
                                  required
                                  defaultValue={
                                    settings?.durationMinutes ?? undefined
                                  }
                                />
                              </Field>
                              <Field label="Lokasi">
                                <input name="location" required />
                              </Field>
                            </div>
                          </ActionForm>
                        </details>
                      )}
                    </div>
                  );
                })
              ) : (
                <p>Tidak ada hak pengganti terbuka.</p>
              )}
            </Card>
          </>
        )}
      </div>
    </>
  );
}
