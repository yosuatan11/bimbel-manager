import { db } from "@bimbel/db";
import { requireUser } from "@/server/auth";
import { PageTitle, Card, Badge, Empty } from "@/components/ui";
import { ActionForm, Field } from "@/components/form";
import Link from "next/link";
import { ArrowUpRight, Plus } from "lucide-react";
export default async function Students({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await requireUser();
  const { q = "" } = await searchParams;
  const students = await db.student.findMany({
    where: {
      name: { contains: q, mode: "insensitive" },
      ...(user.role !== "OWNER"
        ? {
            cycles: {
              some: {
                participants: { some: { lesson: { teacherId: user.id } } },
              },
            },
          }
        : {}),
    },
    include: { cycles: { include: { slots: { include: { makeup: true } } } } },
    orderBy: { name: "asc" },
  });
  return (
    <>
      <PageTitle
        title="Siswa & perjalanan belajar"
        description="Kenali kebutuhan mereka, ikuti setiap kemajuannya."
      />
      <div className="stack">
        <form className="row">
          <input
            className="search-input"
            style={{ maxWidth: 350 }}
            name="q"
            defaultValue={q}
            placeholder="Cari nama siswa…"
            aria-label="Cari siswa"
          />
          <button className="button secondary">Cari</button>
        </form>
        {user.role === "OWNER" && (
          <Card>
            <details className="details-form">
              <summary>
                <Plus size={16} />
                Tambah siswa
              </summary>
              <ActionForm command="student" label="Simpan siswa">
                <div className="form-grid">
                  <Field label="Nama siswa">
                    <input name="name" required />
                  </Field>
                  <Field label="Jenjang / kelas">
                    <input
                      name="level"
                      required
                      placeholder="Calistung / Kelas 5 SD / Kelas 10 SMA"
                    />
                  </Field>
                  <Field label="Sekolah">
                    <input name="school" />
                  </Field>
                  <Field label="Nama orang tua / wali">
                    <input name="guardianName" required />
                  </Field>
                  <Field label="Nomor WhatsApp wali">
                    <input name="guardianPhone" type="tel" required />
                  </Field>
                  <Field label="Alamat belajar privat">
                    <input name="address" />
                  </Field>
                </div>
                <Field label="Catatan kebutuhan belajar">
                  <textarea name="notes" />
                </Field>
              </ActionForm>
            </details>
          </Card>
        )}
        {students.length ? (
          <div className="student-grid">
            {students.map((s) => {
              const remaining = s.cycles.reduce(
                (n, c) =>
                  n + c.slots.filter((x) => !x.consumedAt && c.paidAt).length,
                0,
              );
              return (
                <Link
                  key={s.id}
                  href={`/siswa/${s.id}`}
                  className="card student-card"
                >
                  <div className="row">
                    <span className="student-avatar">
                      {s.name
                        .split(" ")
                        .map((n) => n[0])
                        .slice(0, 2)
                        .join("")}
                    </span>
                    <Badge tone={s.active ? "success" : "neutral"}>
                      {s.active ? "Aktif" : "Nonaktif"}
                    </Badge>
                  </div>
                  <h3 style={{ marginTop: 16 }}>{s.name}</h3>
                  <p>
                    {s.level} {s.school ? "· " + s.school : ""}
                  </p>
                  <div className="student-footer">
                    <span>{remaining} sisa pertemuan reguler</span>
                    <ArrowUpRight size={17} />
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <Card>
            <Empty
              title="Belum ada siswa"
              description="Tambahkan siswa pertama untuk memulai pencatatan."
            />
          </Card>
        )}
      </div>
    </>
  );
}
