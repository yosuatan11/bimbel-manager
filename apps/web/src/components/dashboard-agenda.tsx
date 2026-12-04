"use client";

import { useState } from "react";
import { CalendarDays } from "lucide-react";
import Link from "next/link";
import { LessonList } from "./lesson-list";
import type { ComponentProps } from "react";

export function DashboardAgenda({
  lessons,
  owner,
}: ComponentProps<typeof LessonList> & { owner: boolean }) {
  const [filter, setFilter] = useState("ALL");
  const visible = lessons.filter(
    (lesson) => filter === "ALL" || lesson.status === filter,
  );
  const filters = [
    ["ALL", "Semua"],
    ["SCHEDULED", "Terjadwal"],
    ["COMPLETED", "Selesai"],
    ["CANCELLED", "Dibatalkan"],
  ];

  return (
    <>
      <div
        className="agenda-filters"
        role="group"
        aria-label="Filter agenda hari ini"
      >
        {filters.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {label}
            <span>
              {
                lessons.filter(
                  (lesson) => value === "ALL" || lesson.status === value,
                ).length
              }
            </span>
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {visible.length ? (
          <LessonList lessons={visible} />
        ) : (
          <div className="agenda-empty">
            <span className="empty-icon">
              <CalendarDays size={25} />
            </span>
            <h3>
              {lessons.length
                ? "Tidak ada pertemuan di status ini"
                : "Hari ini belum ada jadwal"}
            </h3>
            <p>
              {lessons.length
                ? "Pilih status lain untuk melihat agenda hari ini."
                : "Lihat agenda mendatang atau siapkan pertemuan berikutnya."}
            </p>
            <Link
              className="button secondary"
              href={owner && !lessons.length ? "/jadwal#buat" : "/jadwal"}
            >
              {owner && !lessons.length ? "Buat jadwal" : "Lihat jadwal"}
            </Link>
          </div>
        )}
      </div>
    </>
  );
}
