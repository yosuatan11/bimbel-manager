import { db } from "@bimbel/db";
import { requireUser } from "@/server/auth";
import { PageTitle, Card, Stat, Badge, Hidden, Empty } from "@/components/ui";
import { ActionForm, Field } from "@/components/form";
import { rupiah, dateLabel, localInput } from "@/lib/format";
export default async function Fees({
  searchParams,
}: {
  searchParams: Promise<{ teacher?: string; month?: string }>;
}) {
  const user = await requireUser();
  const owner = user.role === "OWNER";
  const q = await searchParams;
  const month =
    q.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month) ? q.month : undefined;
  const from = month ? new Date(month + "-01T00:00:00+07:00") : null;
  const until = from
    ? new Date(
        Date.UTC(Number(month!.slice(0, 4)), Number(month!.slice(5, 7)), 1) -
          7 * 3600000,
      )
    : null;
  const where = {
    ...(!owner
      ? { teacherId: user.id }
      : q.teacher
        ? { teacherId: q.teacher }
        : {}),
    ...(from && until ? { earnedAt: { gte: from, lt: until } } : {}),
  };
  const [fees, teachers, completedSessions] = await Promise.all([
    db.fee.findMany({
      where,
      include: {
        teacher: true,
        participation: {
          include: { lesson: true, cycle: { include: { student: true } } },
        },
        payout: true,
      },
      orderBy: { earnedAt: "desc" },
    }),
    owner
      ? db.user.findMany({
          where: { role: "TEACHER" },
          orderBy: { name: "asc" },
        })
      : [],
    db.lesson.findMany({
      where: {
        status: "COMPLETED",
        ...(!owner
          ? { teacherId: user.id }
          : q.teacher
            ? { teacherId: q.teacher }
            : {}),
        ...(from && until ? { startsAt: { gte: from, lt: until } } : {}),
      },
      select: {
        id: true,
        participants: { select: { makeupId: true, attendance: true } },
      },
    }),
  ]);
  const earned = fees.reduce((a, f) => a + f.amount, 0),
    paid = fees.filter((f) => f.payoutId).reduce((a, f) => a + f.amount, 0);
  const replacementSessions = completedSessions.filter((s) =>
    s.participants.some((p) => p.makeupId),
  ).length;
  return (
    <>
      <PageTitle
        title={owner ? "Fee mengajar" : "Fee saya"}
        description="Hak fee dari pembelajaran yang benar-benar terlaksana."
      />
      <Card>
        <form className="form-grid">
          {owner && (
            <Field label="Guru">
              <select name="teacher" defaultValue={q.teacher}>
                <option value="">Semua guru</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Periode pertemuan">
            <input name="month" type="month" defaultValue={month} />
          </Field>
          <button className="button secondary">Terapkan filter</button>
        </form>
      </Card>
      <div className="stats" style={{ marginTop: 20 }}>
        <Stat
          label="Fee diperoleh"
          value={rupiah(earned)}
          detail="Dalam filter terpilih"
        />
        <Stat
          label="Sudah dibayar"
          value={rupiah(paid)}
          detail="Pembayaran dicatat pemilik"
        />
        <Stat
          label="Belum dibayar"
          value={rupiah(earned - paid)}
          detail="Hak fee tersisa"
          accent
        />
        <Stat
          label="Pertemuan selesai"
          value={completedSessions.length}
          detail={`${completedSessions.length - replacementSessions} reguler · ${replacementSessions} pengganti`}
        />
      </div>
      <div className="stack">
        <Card title="Rincian fee">
          {fees.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Pertemuan</th>
                    <th>Siswa / guru</th>
                    <th>Jenis</th>
                    <th>Fee</th>
                    <th>Pembayaran</th>
                  </tr>
                </thead>
                <tbody>
                  {fees.map((f) => (
                    <tr key={f.id}>
                      <td>
                        {dateLabel(f.earnedAt)}
                        <br />
                        <small>{f.participation.lesson.title}</small>
                      </td>
                      <td>
                        {f.participation.cycle.student.name}
                        <br />
                        <small>{f.teacher.name}</small>
                      </td>
                      <td>
                        {f.participation.makeupId ? "Pengganti" : "Reguler"}
                      </td>
                      <td>{rupiah(f.amount)}</td>
                      <td>
                        <Badge tone={f.payoutId ? "success" : "warning"}>
                          {f.payoutId ? "Dibayar" : "Belum dibayar"}
                        </Badge>
                        {f.payout && (
                          <small style={{ display: "block" }}>
                            {dateLabel(f.payout.paidAt)} · {f.payout.reference}
                          </small>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="Belum ada fee tercatat"
              description="Fee muncul setelah kehadiran anak yang belajar difinalisasi."
            />
          )}
        </Card>
        {owner &&
          teachers
            .filter((t) =>
              fees.some((f) => f.teacherId === t.id && !f.payoutId),
            )
            .map((t) => (
              <Card key={t.id}>
                <details className="details-form">
                  <summary>Catat pembayaran · {t.name}</summary>
                  <ActionForm
                    command="payout"
                    label="Catat pembayaran fee"
                    confirm="Pastikan pembayaran sudah dilakukan. Tandai fee terpilih sebagai dibayar?"
                  >
                    <Hidden name="teacherId" value={t.id} />
                    <div className="check-list">
                      {fees
                        .filter((f) => f.teacherId === t.id && !f.payoutId)
                        .map((f) => (
                          <label key={f.id}>
                            <input type="checkbox" name="feeIds" value={f.id} />
                            <span>
                              {dateLabel(f.earnedAt)} ·{" "}
                              {f.participation.cycle.student.name} ·{" "}
                              {rupiah(f.amount)}
                            </span>
                          </label>
                        ))}
                    </div>
                    <Field label="Tanggal bayar (WIB)">
                      <input
                        type="datetime-local"
                        name="paidAt"
                        required
                        defaultValue={localInput()}
                      />
                    </Field>
                    <Field label="Referensi / metode pembayaran">
                      <input
                        name="reference"
                        required
                        placeholder="Transfer bank / nomor transaksi"
                      />
                    </Field>
                  </ActionForm>
                </details>
              </Card>
            ))}
      </div>
    </>
  );
}
