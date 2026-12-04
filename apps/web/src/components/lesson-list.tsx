import Link from "next/link";
import { dateLabel, timeLabel, lessonLabels } from "@/lib/format";
import { Badge, Empty } from "./ui";
type Item = {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  status: string;
  location: string;
  teacher: { name: string };
  participants: { id: string; makeupId: string | null }[];
};
export function LessonList({ lessons }: { lessons: Item[] }) {
  return lessons.length ? (
    <div>
      {lessons.map((l) => (
        <Link className="lesson-row" href={`/jadwal/${l.id}`} key={l.id}>
          <div className="lesson-time">
            {timeLabel(l.startsAt)}
            <small>{timeLabel(l.endsAt)}</small>
          </div>
          <span className="lesson-line" />
          <div className="lesson-main">
            <h3>{l.title}</h3>
            <p>
              {dateLabel(l.startsAt)} · {l.teacher.name}
            </p>
            <p>
              {l.participants.length} siswa · {l.location}
            </p>
          </div>
          <Badge
            tone={
              l.status === "COMPLETED"
                ? "success"
                : l.status === "CANCELLED"
                  ? "danger"
                  : l.participants.some((p) => p.makeupId)
                    ? "warning"
                    : "neutral"
            }
          >
            {l.participants.some((p) => p.makeupId) ? "Pengganti · " : ""}
            {lessonLabels[l.status]}
          </Badge>
        </Link>
      ))}
    </div>
  ) : (
    <Empty
      title="Jadwal masih kosong"
      description="Pertemuan yang dijadwalkan akan muncul di sini."
    />
  );
}
