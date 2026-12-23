package store

import (
	"context"
	"strings"
	"testing"
)

// Regresi bug hasil testing 23 Des 2026.
func TestBugfix23Des(t *testing.T) {
	ctx := context.Background()
	st, owner, teacher := setupStore(t)
	teacher2, err := st.CreateTeacher(ctx, owner.ID, CreateTeacherInput{
		Name: "Pak Budi", Email: "budi@bimbel.test", Password: "password123456",
	})
	if err != nil {
		t.Fatal(err)
	}
	cls, err := st.CreateClass(ctx, owner.ID, ClassInput{
		Name: "English", Subject: "English", Service: "GROUP", Location: "Ruang 1",
		Curriculum: "NASIONAL", Price: 480000, TotalSessions: 4, FeePerSession: 25000,
		Schedules: []CreateClassScheduleInput{
			{Label: "Pagi", TeacherID: teacher.ID, DaysOfWeek: []int{1, 3}, StartTime: "08:00", DurationMinutes: 60, Capacity: 10},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	stu, err := st.CreateStudent(ctx, owner.ID, StudentInput{
		Name: "Adik", Level: "SD 5", GuardianName: "Ibu", GuardianPhone: "0811", Curriculum: "NASIONAL",
	})
	if err != nil {
		t.Fatal(err)
	}
	res, err := st.EnrollStudent(ctx, owner.ID, EnrollStudentInput{
		StudentID: stu.ID, ClassID: cls.ID, ScheduleID: cls.Schedules[0].ID, StartDate: "2026-12-28",
	})
	if err != nil {
		t.Fatal(err)
	}

	// Bug 1: enroll privat jam sama harus memberi peringatan bentrok siswa.
	fee := 75000
	priv, err := st.EnrollStudent(ctx, owner.ID, EnrollStudentInput{
		StudentID: stu.ID, TeacherID: teacher2.ID, Name: "Privat Matematika",
		Price: 600000, Total: 4, FeePerSession: &fee,
		DaysOfWeek: []int{1, 3}, StartTime: "08:00", DurationMinutes: 60, StartDate: "2026-12-28",
	})
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, w := range priv.Warnings {
		if strings.Contains(w, "Bentrok jadwal siswa") {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected student conflict warning, got %v", priv.Warnings)
	}

	// Bug 2: STOPPED privat membatalkan sesi mendatang tanpa peserta.
	if _, err := st.UpdateCycleStatus(ctx, owner.ID, priv.Cycle.ID, CycleStatusInput{Status: "STOPPED", QuotaAction: "FORFEIT"}); err != nil {
		t.Fatal(err)
	}
	var schedPriv int
	_ = st.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM lessons WHERE title = 'Privat Matematika' AND status = 'SCHEDULED'
	`).Scan(&schedPriv)
	if schedPriv != 0 {
		t.Fatalf("stopped private lessons still SCHEDULED: %d", schedPriv)
	}

	// Bug 3: transfer guru tidak boleh gagal karena sesi COMPLETED guru tujuan
	// atau sesi kosong guru asal yang tumpang tindih.
	stu2, _ := st.CreateStudent(ctx, owner.ID, StudentInput{Name: "Kakak", Level: "SD 6", GuardianName: "Ibu", GuardianPhone: "0811"})
	cyc2, err := st.CreateCycle(ctx, owner.ID, CreateCycleInput{
		StudentID: stu2.ID, Name: "Privat 4x", Service: "PRIVATE", Price: 400000, Total: 4,
	})
	if err != nil {
		t.Fatal(err)
	}
	_ = st.MarkCyclePaid(ctx, owner.ID, cyc2.ID, "Cash", "X1")
	move, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Privat Pindah", TeacherID: teacher.ID, StartsAt: "2026-12-21T10:00", Weeks: 1, CycleIDs: []string{cyc2.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	// Sesi COMPLETED guru tujuan di jam sama (riwayat) + sesi kosong guru asal.
	done, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Sudah Selesai", TeacherID: teacher2.ID, StartsAt: "2026-12-21T10:00", Weeks: 1, CycleIDs: []string{cyc2.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	det, _ := st.GetLessonDetail(ctx, done.Lessons[0].ID)
	if err := st.FinalizeAttendance(ctx, owner.ID, done.Lessons[0].ID, []AttendanceEntry{
		{ParticipationID: det.Participants[0].ID, Attendance: "PRESENT"},
	}); err != nil {
		t.Fatal(err)
	}
	// Sesi kosong sisa keikutsertaan berhenti (insert langsung, API menolak bentrok guru).
	if _, err := st.db.ExecContext(ctx, `
		INSERT INTO lessons (id, title, teacher_id, starts_at, ends_at, location, status, version, created_at)
		VALUES (?, 'Kosong Tanpa Peserta', ?, '2026-12-21T03:00:00Z', '2026-12-21T04:00:00Z', 'Bimbel Agape', 'SCHEDULED', 1, ?)
	`, newID(), teacher.ID, nowUTC()); err != nil {
		t.Fatal(err)
	}
	n, err := st.TransferTeacherLessons(ctx, owner.ID, teacher.ID, TransferLessonsInput{ToTeacherID: teacher2.ID})
	if err != nil {
		t.Fatalf("transfer must not fail on completed/empty overlap: %v", err)
	}
	if n == 0 {
		t.Fatal("expected at least the private lesson transferred")
	}
	detMove, _ := st.GetLessonDetail(ctx, move.Lessons[0].ID)
	if detMove.Lesson.TeacherID != teacher2.ID {
		t.Fatalf("lesson not transferred: %s", detMove.Lesson.TeacherID)
	}

	// Bug 6: nilai belum disetujui tidak tampil untuk portal.
	sc, err := st.CreateExamScore(ctx, teacher, CreateExamScoreInput{
		StudentID: stu.ID, ExamType: "ULANGAN", Subject: "English", Score: 97, ExamDate: "2026-12-20",
	})
	if err != nil {
		t.Fatal(err)
	}
	approved, err := st.ListApprovedExamScores(ctx, stu.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range approved {
		if a.ID == sc.ID {
			t.Fatal("unapproved score leaked to portal list")
		}
	}
	if err := st.ApproveExamScore(ctx, owner.ID, sc.ID); err != nil {
		t.Fatal(err)
	}
	approved, _ = st.ListApprovedExamScores(ctx, stu.ID)
	if len(approved) != 1 || approved[0].Score != 97 {
		t.Fatalf("approved score must appear: %+v", approved)
	}

	// Bug 4 (backend): perpanjang massal menutup siklus lama (kuota habis) jadi COMPLETED.
	if _, err := st.db.ExecContext(ctx, `UPDATE slots SET consumed_at = ? WHERE cycle_id = ?`, nowUTC(), res.Cycle.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := st.RenewClassCycles(ctx, owner.ID, cls.ID); err != nil {
		t.Fatal(err)
	}
	var oldStatus string
	_ = st.db.QueryRowContext(ctx, `SELECT status FROM cycles WHERE id = ?`, res.Cycle.ID).Scan(&oldStatus)
	if oldStatus != "COMPLETED" {
		t.Fatalf("old cycle status = %s, want COMPLETED", oldStatus)
	}
	var activeCycles int
	_ = st.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM cycles WHERE student_id = ? AND class_id = ? AND COALESCE(status,'ACTIVE') = 'ACTIVE'
	`, stu.ID, cls.ID).Scan(&activeCycles)
	if activeCycles != 1 {
		t.Fatalf("active class cycles = %d, want 1", activeCycles)
	}
}
