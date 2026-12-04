export const rupiah = (amount: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
export const dateLabel = (date: Date | string) =>
  new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(date));
export const timeLabel = (date: Date | string) =>
  new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(date));
export function localInput(date = new Date()) {
  return new Date(date.getTime() + 7 * 3600000).toISOString().slice(0, 16);
}
export const understanding: Record<string, string> = {
  GUIDED: "Perlu bimbingan",
  GROWING: "Mulai bisa",
  INDEPENDENT: "Mandiri",
};
export const reportLabels: Record<string, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Menunggu review",
  REVISION: "Perlu revisi",
  APPROVED: "Disetujui",
};
export const lessonLabels: Record<string, string> = {
  SCHEDULED: "Terjadwal",
  COMPLETED: "Selesai",
  CANCELLED: "Dibatalkan",
};
export const serviceLabels: Record<string, string> = {
  GROUP: "Kelompok · di tempat",
  PRIVATE: "Privat · di rumah",
};
