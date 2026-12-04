import { db } from "@bimbel/db";
import { requireUser } from "@/server/auth";
import { PageTitle, Card, Badge, Hidden, Empty } from "@/components/ui";
import { ActionForm, Field } from "@/components/form";
export default async function Teachers() {
  await requireUser(true);
  const teachers = await db.user.findMany({
    where: { role: "TEACHER" },
    include: { _count: { select: { lessons: true } } },
    orderBy: { name: "asc" },
  });
  return (
    <>
      <PageTitle
        title="Guru & pendamping"
        description="Orang-orang di balik setiap kemajuan anak."
      />
      <div className="stack">
        <Card>
          <details className="details-form">
            <summary>+ Tambah akun guru</summary>
            <ActionForm command="teacher" label="Buat akun guru">
              <div className="form-grid">
                <Field label="Nama">
                  <input name="name" required />
                </Field>
                <Field label="Email login">
                  <input name="email" type="email" required />
                </Field>
                <Field label="Kontak">
                  <input name="phone" type="tel" />
                </Field>
                <Field label="Bidang / jenjang">
                  <input name="subjects" />
                </Field>
                <Field
                  label="Kata sandi awal"
                  hint="Minimal 12 karakter. Guru dapat menggantinya melalui halaman Akun."
                >
                  <input
                    name="password"
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    required
                  />
                </Field>
              </div>
            </ActionForm>
          </details>
        </Card>
        <div className="student-grid">
          {teachers.map((t) => (
            <Card key={t.id}>
              <div className="row">
                <span className="student-avatar">{t.name.slice(0, 2)}</span>
                <Badge tone={t.active ? "success" : "neutral"}>
                  {t.active ? "Aktif" : "Nonaktif"}
                </Badge>
              </div>
              <h2 style={{ marginTop: 16 }}>{t.name}</h2>
              <p>{t.subjects || "Bidang belum diisi"}</p>
              <p>{t.email}</p>
              <p>{t.phone}</p>
              <small>{t._count.lessons} jadwal tercatat</small>
              <details className="details-form">
                <summary>Kelola akses</summary>
                <ActionForm
                  command="teacher-active"
                  label={t.active ? "Nonaktifkan akun" : "Aktifkan akun"}
                  confirm={
                    t.active
                      ? "Nonaktifkan akun guru? Sesi login akan dicabut."
                      : undefined
                  }
                >
                  <Hidden name="id" value={t.id} />
                  <Hidden name="active" value={String(!t.active)} />
                </ActionForm>
              </details>
            </Card>
          ))}
        </div>
        {!teachers.length && (
          <Card>
            <Empty title="Belum ada guru" />
          </Card>
        )}
      </div>
    </>
  );
}
