import { db } from "@bimbel/db";
import { requireUser } from "@/server/auth";
import { PageTitle, Card } from "@/components/ui";
import { ActionForm, Field } from "@/components/form";
export default async function Settings() {
  await requireUser(true);
  const s = await db.settings.findUnique({ where: { id: "main" } });
  return (
    <>
      <PageTitle
        title="Pengaturan operasional"
        description="Aturan yang jelas membantu pencatatan tetap konsisten."
      />
      <Card
        title="Aturan default"
        description="Perubahan berlaku untuk siklus baru. Siklus berjalan menyimpan aturan sebelumnya."
      >
        <ActionForm command="settings" label="Simpan pengaturan">
          <Field label="Nama bimbel">
            <input name="name" value="Bimbel Agape" readOnly required />
          </Field>
          <div className="form-grid">
            <Field
              label="Bagian guru di tempat (%)"
              hint="Bagian pemilik = 100% dikurangi bagian guru."
            >
              <input
                name="groupPercent"
                type="number"
                min={0}
                max={100}
                defaultValue={s?.groupPercent ?? 30}
                required
              />
            </Field>
            <Field label="Bagian guru privat (%)">
              <input
                name="privatePercent"
                type="number"
                min={0}
                max={100}
                defaultValue={s?.privatePercent ?? 70}
                required
              />
            </Field>
            <Field
              label="Maksimal penggantian per siklus"
              hint="Kuota terpakai saat hak pengganti diberikan."
            >
              <input
                name="maxMakeups"
                type="number"
                min={0}
                max={100}
                defaultValue={s?.maxMakeups ?? undefined}
                required
              />
            </Field>
            <Field
              label="Minimal kabar sebelum jadwal (jam)"
              hint="Tanpa kabar atau terlambat: jatah hangus, fee nol."
            >
              <input
                name="minNoticeHours"
                type="number"
                min={0}
                max={168}
                defaultValue={s?.minNoticeHours ?? undefined}
                required
              />
            </Field>
            <Field label="Durasi sesi default (menit)">
              <input
                name="durationMinutes"
                type="number"
                min={15}
                max={480}
                defaultValue={s?.durationMinutes ?? undefined}
                required
              />
            </Field>
            <Field label="Masa berlaku tautan orang tua (hari)">
              <input
                name="linkDays"
                type="number"
                min={1}
                max={90}
                defaultValue={s?.linkDays ?? undefined}
                required
              />
            </Field>
            <Field label="Jika anak absen pada pengganti">
              <select
                name="makeupAbsencePolicy"
                required
                defaultValue={s?.makeupAbsencePolicy || ""}
              >
                <option value="" disabled>
                  Pilih kebijakan
                </option>
                <option value="RESCHEDULE">
                  Hak tetap ada; jadwalkan ulang
                </option>
                <option value="FORFEIT">Hak pengganti hangus</option>
              </select>
            </Field>
          </div>
          <p>
            Pembatalan jadwal oleh pengelola tidak memotong jatah dan tidak
            menghasilkan fee. Siklus serta hak pengganti tidak otomatis
            kedaluwarsa. Semua waktu menggunakan WIB.
          </p>
        </ActionForm>
      </Card>
    </>
  );
}
