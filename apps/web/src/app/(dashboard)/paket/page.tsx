import { db } from "@bimbel/db";
import { requireUser } from "@/server/auth";
import { Card, PageTitle, Badge, Hidden, Empty } from "@/components/ui";
import { ActionForm, Field } from "@/components/form";
import { rupiah, serviceLabels } from "@/lib/format";
export default async function Packages() {
  await requireUser(true);
  const templates = await db.packageTemplate.findMany({
    orderBy: { name: "asc" },
  });
  const fields = (item?: (typeof templates)[number]) => (
    <>
      {item && <Hidden name="id" value={item.id} />}
      <div className="form-grid">
        <Field label="Nama template">
          <input name="name" required defaultValue={item?.name} />
        </Field>
        <Field label="Layanan">
          <select name="service" defaultValue={item?.service || "GROUP"}>
            <option value="GROUP">Kelompok di tempat</option>
            <option value="PRIVATE">Privat di rumah</option>
          </select>
        </Field>
        <Field label="Harga paket (rupiah)">
          <input
            name="price"
            type="number"
            min={1}
            max={1000000000}
            required
            defaultValue={item?.price}
          />
        </Field>
        <Field label="Jumlah pertemuan">
          <input
            name="total"
            type="number"
            min={1}
            max={100}
            required
            defaultValue={item?.total ?? 8}
          />
        </Field>
      </div>
    </>
  );
  return (
    <>
      <PageTitle
        title="Katalog paket"
        description="Siapkan pilihan paket untuk mempercepat pembuatan siklus siswa."
      />
      <div className="stack">
        <Card>
          <details className="details-form">
            <summary>+ Tambah template paket</summary>
            <ActionForm command="package-template" label="Simpan template">
              {fields()}
            </ActionForm>
          </details>
        </Card>
        <div className="grid-two">
          {templates.map((t) => (
            <Card key={t.id}>
              <div className="row">
                <h2>{t.name}</h2>
                <Badge tone={t.active ? "success" : "neutral"}>
                  {t.active ? "Aktif" : "Diarsipkan"}
                </Badge>
              </div>
              <p>{serviceLabels[t.service]}</p>
              <h3 style={{ marginTop: 12 }}>
                {rupiah(t.price)} · {t.total} pertemuan
              </h3>
              <details className="details-form">
                <summary>Edit template</summary>
                <ActionForm
                  command="package-template"
                  label="Perbarui template"
                >
                  {fields(t)}
                </ActionForm>
                <div className="divider" />
                <ActionForm
                  command="package-template-active"
                  label={t.active ? "Arsipkan template" : "Aktifkan template"}
                >
                  <Hidden name="id" value={t.id} />
                  <Hidden name="active" value={String(!t.active)} />
                </ActionForm>
              </details>
              <small>
                Perubahan template tidak mengubah siklus yang sudah dibuat.
              </small>
            </Card>
          ))}
        </div>
        {!templates.length && (
          <Card>
            <Empty
              title="Belum ada template"
              description="Paket tetap dapat diisi manual dari halaman siswa."
            />
          </Card>
        )}
      </div>
    </>
  );
}
