import { db } from "@bimbel/db";
import { requireUser } from "@/server/auth";
import { PageTitle, Card, Empty } from "@/components/ui";
import { dateLabel, timeLabel } from "@/lib/format";
const labels: Record<string, string> = {
  settings: "Pengaturan diperbarui",
  student: "Profil siswa disimpan",
  "student-active": "Status siswa diubah",
  teacher: "Akun guru dibuat",
  "teacher-active": "Status guru diubah",
  class: "Kelas diperbarui",
  cycle: "Siklus dibuat",
  payment: "Paket dilunasi",
  schedule: "Jadwal dibuat",
  "makeup-schedule": "Pengganti dijadwalkan",
  reschedule: "Jadwal diubah",
  cancel: "Jadwal dibatalkan",
  attendance: "Kehadiran difinalisasi",
  reopen: "Kehadiran dibuka untuk koreksi",
  report: "Laporan disimpan",
  review: "Laporan diperiksa",
  "parent-link": "Tautan orang tua dibuat",
  "revoke-link": "Tautan dicabut",
  payout: "Fee dibayarkan",
};
export default async function Activity() {
  await requireUser(true);
  const events = await db.auditEvent.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const users = await db.user.findMany({ select: { id: true, name: true } });
  return (
    <>
      <PageTitle
        title="Riwayat aktivitas"
        description="100 perubahan terakhir untuk membantu penelusuran pencatatan."
      />
      <Card>
        {events.length ? (
          events.map((e) => (
            <div className="list-item" key={e.id}>
              <div className="row">
                <h3>{labels[e.action] || e.action}</h3>
                <small>
                  {dateLabel(e.createdAt)} · {timeLabel(e.createdAt)}
                </small>
              </div>
              <p>
                {users.find((u) => u.id === e.actorId)?.name || "Sistem"}
                {e.detail ? " · " + e.detail : ""}
              </p>
            </div>
          ))
        ) : (
          <Empty title="Belum ada aktivitas" />
        )}
      </Card>
    </>
  );
}
