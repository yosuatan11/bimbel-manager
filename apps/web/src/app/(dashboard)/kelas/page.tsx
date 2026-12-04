import { db } from "@bimbel/db";
import { requireUser } from "@/server/auth";
import { PageTitle, Card, Badge, Hidden } from "@/components/ui";
import { ActionForm, Field } from "@/components/form";
import { serviceLabels } from "@/lib/format";
export default async function Classes() {
  await requireUser(true);
  const [groups, students] = await Promise.all([
    db.classGroup.findMany({
      include: {
        memberships: { where: { active: true }, include: { student: true } },
      },
      orderBy: { name: "asc" },
    }),
    db.student.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
  ]);
  const fields = (group?: (typeof groups)[number]) => (
    <>
      {group && <Hidden name="id" value={group.id} />}
      <div className="form-grid">
        <Field label="Nama kelas">
          <input name="name" required defaultValue={group?.name} />
        </Field>
        <Field label="Fokus belajar">
          <input name="subject" required defaultValue={group?.subject} />
        </Field>
        <Field label="Layanan">
          <select name="service" defaultValue={group?.service || "GROUP"}>
            <option value="GROUP">Kelompok di tempat</option>
            <option value="PRIVATE">Privat di rumah</option>
          </select>
        </Field>
        <Field label="Lokasi">
          <input name="location" required defaultValue={group?.location} />
        </Field>
      </div>
      <Field label="Anggota kelas">
        <div className="check-list">
          {students.map((s) => (
            <label key={s.id}>
              <input
                type="checkbox"
                name="studentIds"
                value={s.id}
                defaultChecked={group?.memberships.some(
                  (m) => m.studentId === s.id,
                )}
              />
              {s.name}
            </label>
          ))}
        </div>
      </Field>
    </>
  );
  return (
    <>
      <PageTitle
        title="Kelas belajar"
        description="Kelompokkan siswa, tetap ikuti siklus masing-masing anak."
      />
      <div className="stack">
        <Card>
          <details className="details-form">
            <summary>+ Buat kelas / privat</summary>
            <ActionForm command="class" label="Simpan kelas">
              {fields()}
            </ActionForm>
          </details>
        </Card>
        <div className="grid-two">
          {groups.map((g) => (
            <Card key={g.id}>
              <div className="row">
                <h2>{g.name}</h2>
                <Badge>{serviceLabels[g.service]}</Badge>
              </div>
              <p>
                {g.subject} · {g.location}
              </p>
              <div className="divider" />
              <p>
                {g.memberships.map((m) => m.student.name).join(", ") ||
                  "Belum ada anggota"}
              </p>
              <details className="details-form">
                <summary>Edit kelas & anggota</summary>
                <ActionForm command="class" label="Perbarui kelas">
                  {fields(g)}
                </ActionForm>
              </details>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}
