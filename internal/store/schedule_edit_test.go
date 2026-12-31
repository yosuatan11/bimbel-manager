package store

import (
	"context"
	"strings"
	"testing"
	"time"
)

func nextWeekdayYMD(wd time.Weekday) string {
	wib := time.FixedZone("WIB", 7*3600)
	day := time.Now().In(wib).AddDate(0, 0, 1)
	for day.Weekday() != wd {
		day = day.AddDate(0, 0, 1)
	}
	return day.Format("2006-01-02")
}

func TestUpdateClassScheduleShiftsFutureLessons(t *testing.T) {
	ctx := context.Background()
	st, owner, teacher := setupStore(t)
	teacher2, err := st.CreateTeacher(ctx, owner.ID, CreateTeacherInput{
		Name: "Pak Budi", Email: "budi@bimbel.test", Password: "password123456",
	})
	if err != nil {
		t.Fatal(err)
	}
	cls, err := st.CreateClass(ctx, owner.ID, ClassInput{
		Name: "Matematika", Subject: "Matematika", Service: "GROUP", Location: "Ruang 1",
		Price: 400000, TotalSessions: 4, FeePerSession: 50000,
		Schedules: []CreateClassScheduleInput{
			{Label: "Sore", TeacherID: teacher.ID, DaysOfWeek: []int{1}, StartTime: "16:00", DurationMinutes: 60, Capacity: 5},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	sch := cls.Schedules[0]
	stu, err := st.CreateStudent(ctx, owner.ID, StudentInput{Name: "Aldi", Level: "SMP 7", GuardianName: "Ibu Aldi", GuardianPhone: "0811"})
	if err != nil {
		t.Fatal(err)
	}
	res, err := st.EnrollStudent(ctx, owner.ID, EnrollStudentInput{
		StudentID: stu.ID, ClassID: cls.ID, ScheduleID: sch.ID, StartDate: nextWeekdayYMD(time.Monday),
	})
	if err != nil {
		t.Fatal(err)
	}
	if res.LessonsCreated != 4 {
		t.Fatalf("expected 4 lessons, got %d", res.LessonsCreated)
	}

	// Kelas lain: guru baru mengajar Rabu 18:00 dan siswa yang sama ikut di
	// sana, supaya edit ke Rabu 17:30 memicu peringatan bentrok guru+siswa.
	cls2, err := st.CreateClass(ctx, owner.ID, ClassInput{
		Name: "Bahasa Inggris", Subject: "English", Service: "GROUP", Location: "Ruang 2",
		Price: 400000, TotalSessions: 4, FeePerSession: 50000,
		Schedules: []CreateClassScheduleInput{
			{Label: "Malam", TeacherID: teacher2.ID, DaysOfWeek: []int{3}, StartTime: "18:00", DurationMinutes: 60, Capacity: 5},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.EnrollStudent(ctx, owner.ID, EnrollStudentInput{
		StudentID: stu.ID, ClassID: cls2.ID, ScheduleID: cls2.Schedules[0].ID, StartDate: nextWeekdayYMD(time.Wednesday),
	}); err != nil {
		t.Fatal(err)
	}

	// Sesi pertama dianggap sudah selesai di masa lalu.
	var firstID, firstStarts string
	if err := st.db.QueryRowContext(ctx, `
		SELECT id, starts_at FROM lessons WHERE schedule_id = ? ORDER BY starts_at LIMIT 1
	`, sch.ID).Scan(&firstID, &firstStarts); err != nil {
		t.Fatal(err)
	}
	past := time.Now().UTC().AddDate(0, 0, -7).Format(time.RFC3339Nano)
	if _, err := st.db.ExecContext(ctx, `
		UPDATE lessons SET status = 'COMPLETED', starts_at = ?, ends_at = ? WHERE id = ?
	`, past, past, firstID); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.ExecContext(ctx, `
		UPDATE participations SET attendance = 'PRESENT' WHERE lesson_id = ?
	`, firstID); err != nil {
		t.Fatal(err)
	}

	feeOv := 75000
	upd, err := st.UpdateClassSchedule(ctx, owner.ID, cls.ID, sch.ID, CreateClassScheduleInput{
		Label: "Sore Baru", TeacherID: teacher2.ID, DaysOfWeek: []int{3},
		StartTime: "17:30", DurationMinutes: 90, Capacity: 5, FeeOverride: &feeOv,
	}, false)
	if err != nil {
		t.Fatal(err)
	}
	if upd.LessonsMoved != 3 {
		t.Fatalf("expected 3 future lessons moved, got %d", upd.LessonsMoved)
	}
	joined := strings.Join(upd.Warnings, " | ")
	if !strings.Contains(joined, "tumpang tindih dengan Bahasa Inggris") {
		t.Fatalf("expected teacher conflict warning, got %q", joined)
	}
	if !strings.Contains(joined, "Bentrok jadwal siswa: Aldi") {
		t.Fatalf("expected student conflict warning, got %q", joined)
	}
	if upd.Schedule.Label != "Sore Baru" || upd.Schedule.TeacherID != teacher2.ID ||
		upd.Schedule.StartTime != "17:30" || upd.Schedule.DurationMinutes != 90 ||
		upd.Schedule.FeeOverride == nil || *upd.Schedule.FeeOverride != feeOv {
		t.Fatalf("unexpected updated schedule: %+v", upd.Schedule)
	}

	// Sesi selesai tidak berubah.
	var doneStarts, doneTeacher, doneStatus string
	if err := st.db.QueryRowContext(ctx, `
		SELECT starts_at, teacher_id, status FROM lessons WHERE id = ?
	`, firstID).Scan(&doneStarts, &doneTeacher, &doneStatus); err != nil {
		t.Fatal(err)
	}
	if doneStarts != past || doneTeacher != teacher.ID || doneStatus != "COMPLETED" {
		t.Fatalf("completed lesson changed: %s %s %s", doneStarts, doneTeacher, doneStatus)
	}

	// Tiga sesi mendatang: Rabu 17:30 WIB, guru baru, jumlah tetap.
	wib := time.FixedZone("WIB", 7*3600)
	rows, err := st.db.QueryContext(ctx, `
		SELECT starts_at, ends_at, teacher_id, title FROM lessons
		WHERE schedule_id = ? AND status = 'SCHEDULED' ORDER BY starts_at
	`, sch.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	count := 0
	var prev time.Time
	for rows.Next() {
		var sISO, eISO, tid, title string
		if err := rows.Scan(&sISO, &eISO, &tid, &title); err != nil {
			t.Fatal(err)
		}
		start, err := time.Parse(time.RFC3339Nano, sISO)
		if err != nil {
			t.Fatal(err)
		}
		end, err := time.Parse(time.RFC3339Nano, eISO)
		if err != nil {
			t.Fatal(err)
		}
		local := start.In(wib)
		if local.Weekday() != time.Wednesday || local.Hour() != 17 || local.Minute() != 30 {
			t.Fatalf("lesson not shifted to Wed 17:30 WIB: %s", local)
		}
		if end.Sub(start) != 90*time.Minute {
			t.Fatalf("duration not updated: %s", end.Sub(start))
		}
		if tid != teacher2.ID {
			t.Fatalf("teacher not updated: %s", tid)
		}
		if title != "Matematika — Sore Baru" {
			t.Fatalf("title not updated: %s", title)
		}
		if !prev.IsZero() && !start.After(prev) {
			t.Fatalf("lessons not in ascending order")
		}
		prev = start
		count++
	}
	if count != 3 {
		t.Fatalf("expected 3 scheduled lessons, got %d", count)
	}

	// Sisa pertemuan siswa tetap: 4 partisipasi (1 selesai + 3 mendatang).
	var parts int
	if err := st.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM participations WHERE cycle_id = ?
	`, res.Cycle.ID).Scan(&parts); err != nil {
		t.Fatal(err)
	}
	if parts != 4 {
		t.Fatalf("participations changed: %d", parts)
	}

	// Snapshot siklus aktif mengikuti pola baru; harga/honor siklus tetap.
	var cycTeacher, cycDays, cycStart, cycName string
	var cycDur, cycPrice, cycFee int
	if err := st.db.QueryRowContext(ctx, `
		SELECT teacher_id, days_of_week, start_time, duration_minutes, name, price, fee_per_session
		FROM cycles WHERE id = ?
	`, res.Cycle.ID).Scan(&cycTeacher, &cycDays, &cycStart, &cycDur, &cycName, &cycPrice, &cycFee); err != nil {
		t.Fatal(err)
	}
	if cycTeacher != teacher2.ID || cycDays != "3" || cycStart != "17:30" || cycDur != 90 || cycName != "Matematika — Sore Baru" {
		t.Fatalf("cycle snapshot not updated: %s %s %s %d %s", cycTeacher, cycDays, cycStart, cycDur, cycName)
	}
	if cycPrice != 400000 || cycFee != 50000 {
		t.Fatalf("cycle price/fee must keep enrollment snapshot: %d %d", cycPrice, cycFee)
	}

	// Audit log tercatat.
	var audits int
	if err := st.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM audit_events WHERE action = 'UPDATE_CLASS_SCHEDULE' AND entity_id = ?
	`, sch.ID).Scan(&audits); err != nil {
		t.Fatal(err)
	}
	if audits != 1 {
		t.Fatalf("expected 1 audit event, got %d", audits)
	}

	// Edit ala Admin (preserveFeeOverride) tidak menghapus honor khusus.
	upd2, err := st.UpdateClassSchedule(ctx, owner.ID, cls.ID, sch.ID, CreateClassScheduleInput{
		Label: "Sore Baru", TeacherID: teacher2.ID, DaysOfWeek: []int{3},
		StartTime: "17:30", DurationMinutes: 90, Capacity: 6,
	}, true)
	if err != nil {
		t.Fatal(err)
	}
	if upd2.Schedule.FeeOverride == nil || *upd2.Schedule.FeeOverride != feeOv {
		t.Fatalf("fee override must be preserved for admin edit: %+v", upd2.Schedule.FeeOverride)
	}
}

func TestUpdateClassScheduleValidation(t *testing.T) {
	ctx := context.Background()
	st, owner, teacher := setupStore(t)
	cls, err := st.CreateClass(ctx, owner.ID, ClassInput{
		Name: "IPA", Subject: "IPA", Service: "GROUP", Location: "Ruang 1",
		Price: 300000, TotalSessions: 4, FeePerSession: 40000,
		Schedules: []CreateClassScheduleInput{
			{Label: "Pagi", TeacherID: teacher.ID, DaysOfWeek: []int{1}, StartTime: "09:00", DurationMinutes: 60, Capacity: 5},
			{Label: "Siang", TeacherID: teacher.ID, DaysOfWeek: []int{2}, StartTime: "13:00", DurationMinutes: 60, Capacity: 5},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	schPagi, schSiang := cls.Schedules[0], cls.Schedules[1]
	for _, name := range []string{"Aldi", "Bela"} {
		stu, err := st.CreateStudent(ctx, owner.ID, StudentInput{Name: name, Level: "SD 5", GuardianName: "Wali " + name, GuardianPhone: "0811"})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := st.EnrollStudent(ctx, owner.ID, EnrollStudentInput{
			StudentID: stu.ID, ClassID: cls.ID, ScheduleID: schPagi.ID, StartDate: nextWeekdayYMD(time.Monday),
		}); err != nil {
			t.Fatal(err)
		}
	}

	base := CreateClassScheduleInput{
		Label: "Pagi", TeacherID: teacher.ID, DaysOfWeek: []int{1},
		StartTime: "09:00", DurationMinutes: 60, Capacity: 5,
	}

	// Kapasitas di bawah siswa aktif (2) ditolak.
	bad := base
	bad.Capacity = 1
	if _, err := st.UpdateClassSchedule(ctx, owner.ID, cls.ID, schPagi.ID, bad, false); err == nil ||
		!strings.Contains(err.Error(), "Kapasitas tidak boleh di bawah") {
		t.Fatalf("expected capacity rejection, got %v", err)
	}

	// Identik dengan pilihan jam lain di kelas yang sama ditolak.
	bad = base
	bad.DaysOfWeek = []int{2}
	bad.StartTime = "13:00"
	if _, err := st.UpdateClassSchedule(ctx, owner.ID, cls.ID, schPagi.ID, bad, false); err == nil ||
		!strings.Contains(err.Error(), "identik") {
		t.Fatalf("expected identical schedule rejection, got %v", err)
	}

	// Jam tidak valid ditolak.
	bad = base
	bad.StartTime = "25:00"
	if _, err := st.UpdateClassSchedule(ctx, owner.ID, cls.ID, schPagi.ID, bad, false); err == nil {
		t.Fatal("expected invalid time rejection")
	}

	// Pilihan jam dari kelas lain / tidak ditemukan ditolak.
	if _, err := st.UpdateClassSchedule(ctx, owner.ID, cls.ID, "tidak-ada", base, false); err == nil {
		t.Fatal("expected not-found rejection")
	}
	_ = schSiang

	// Edit valid tanpa perubahan pola tetap berhasil dan sesi tidak berkurang.
	upd, err := st.UpdateClassSchedule(ctx, owner.ID, cls.ID, schPagi.ID, base, false)
	if err != nil {
		t.Fatal(err)
	}
	if upd.LessonsMoved != 4 {
		t.Fatalf("expected 4 lessons rescheduled in place, got %d", upd.LessonsMoved)
	}
}
