export class BusinessError extends Error {}

export function allocateFee(
  price: number,
  meetings: number,
  teacherPercent: number,
  slotIndex: number,
) {
  if (
    ![price, meetings, teacherPercent, slotIndex].every(Number.isSafeInteger) ||
    price < 0 ||
    meetings < 1 ||
    teacherPercent < 0 ||
    teacherPercent > 100 ||
    slotIndex < 0 ||
    slotIndex >= meetings
  )
    throw new BusinessError("Nilai paket atau slot tidak valid.");
  const total = Math.round((price * teacherPercent) / 100);
  return Math.floor(total / meetings) + (slotIndex < total % meetings ? 1 : 0);
}

export function qualifiesForMakeup(input: {
  startsAt: Date;
  notifiedAt: Date | null;
  minNoticeHours: number;
  maxMakeups: number;
  granted: number;
}) {
  return (
    input.notifiedAt !== null &&
    input.notifiedAt.getTime() <=
      input.startsAt.getTime() - input.minNoticeHours * 3_600_000 &&
    input.granted < input.maxMakeups
  );
}

export function cycleState(
  total: number,
  used: number,
  pending: number,
  paid: boolean,
) {
  if (!paid) return "Menunggu pembayaran";
  if (used < total) return "Aktif";
  return pending > 0 ? "Menunggu pengganti" : "Selesai";
}

export function overlaps(
  a: { startsAt: Date; endsAt: Date },
  b: { startsAt: Date; endsAt: Date },
) {
  return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

export function jakartaDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))
    throw new BusinessError("Tanggal dan jam tidak valid.");
  const date = new Date(value + ":00+07:00");
  if (
    !Number.isFinite(date.getTime()) ||
    new Date(date.getTime() + 7 * 3600000).toISOString().slice(0, 16) !== value
  )
    throw new BusinessError("Tanggal tidak valid.");
  return date;
}
