package store

import (
	"context"
	"path/filepath"
	"testing"
	"time"
)

func setupStore(t *testing.T) (*SQLiteStore, User, User) {
	t.Helper()
	t.Setenv("OWNER_PASSWORD", "owner-password-123")
	t.Setenv("PARENT_LINK_SECRET", "test-parent-link-secret-0123456789")
	st, err := NewSQLiteStore(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	t.Cleanup(func() { st.Close() })
	ctx := context.Background()
	_, owner, err := st.Login(ctx, "owner@bimbel.local", "owner-password-123", "127.0.0.1", "test", false)
	if err != nil {
		t.Fatalf("login owner: %v", err)
	}
	maxM, minN, lDays, dur := 2, 3, 7, 60
	pol := "REOPEN"
	if _, err := st.UpdateSettings(ctx, owner.ID, UpdateSettingsInput{
		Name: "Bimbel Agape", GroupPercent: 30, PrivatePercent: 70,
		MaxMakeups: &maxM, MinNoticeHours: &minN, LinkDays: &lDays,
		DurationMinutes: &dur, MakeupAbsencePolicy: &pol,
	}); err != nil {
		t.Fatalf("settings: %v", err)
	}
	teacher, err := st.CreateTeacher(ctx, owner.ID, CreateTeacherInput{
		Name: "Bu Sari", Email: "sari@bimbel.test", Password: "password123456",
	})
	if err != nil {
		t.Fatalf("teacher: %v", err)
	}
	return st, owner, teacher
}

func TestMarkCyclePaidSyncsInvoice(t *testing.T) {
	ctx := context.Background()
	st, owner, _ := setupStore(t)
	stu, err := st.CreateStudent(ctx, owner.ID, StudentInput{
		Name: "Andi", Level: "SD 5", GuardianName: "Ibu Ani", GuardianPhone: "0812",
	})
	if err != nil {
		t.Fatal(err)
	}
	cyc, err := st.CreateCycle(ctx, owner.ID, CreateCycleInput{
		StudentID: stu.ID, Name: "Privat 4x", Service: "PRIVATE", Price: 400000, Total: 4,
	})
	if err != nil {
		t.Fatal(err)
	}
	inv, err := st.CreateInvoice(ctx, owner.ID, CreateInvoiceInput{CycleID: cyc.ID, DueDate: "2026-12-20"})
	if err != nil {
		t.Fatal(err)
	}
	if err := st.MarkCyclePaid(ctx, owner.ID, cyc.ID, "Transfer", "TRF-9"); err != nil {
		t.Fatal(err)
	}
	invoices, err := st.ListInvoices(ctx, "")
	if err != nil || len(invoices) != 1 {
		t.Fatalf("invoices: %+v err=%v", invoices, err)
	}
	if invoices[0].ID != inv.ID || invoices[0].Status != "PAID" || invoices[0].PaidAt == nil {
		t.Fatalf("expected invoice PAID after MarkCyclePaid, got %+v", invoices[0])
	}
}

func TestFinishLessonAtomicAndPartialRejected(t *testing.T) {
	ctx := context.Background()
	st, owner, teacher := setupStore(t)
	other, err := st.CreateTeacher(ctx, owner.ID, CreateTeacherInput{
		Name: "Pak Budi", Email: "budi@bimbel.test", Password: "password123456",
	})
	if err != nil {
		t.Fatal(err)
	}

	res, err := st.WizardRegister(ctx, owner.ID, WizardRegisterInput{
		Student:          StudentInput{Name: "Andi", Level: "SD 5", GuardianName: "Ibu Ani", GuardianPhone: "0812"},
		Cycle:            CreateCycleInput{Name: "Privat 4x", Service: "PRIVATE", Price: 400000, Total: 4},
		CreateInvoice:    true,
		InvoiceDueDate:   "2026-12-20",
		CreateParentLink: true,
	})
	if err != nil {
		t.Fatalf("wizard: %v", err)
	}
	if res.Invoice == nil || res.ParentLink == nil || res.ParentLink.Token == "" {
		t.Fatalf("wizard result incomplete: %+v", res)
	}
	if err := st.MarkInvoicePaid(ctx, owner.ID, res.Invoice.ID, "Transfer", "TRF-1"); err != nil {
		t.Fatal(err)
	}

	stu2, err := st.CreateStudent(ctx, owner.ID, StudentInput{
		Name: "Bina", Level: "SD 6", GuardianName: "Ibu B", GuardianPhone: "0813",
	})
	if err != nil {
		t.Fatal(err)
	}
	cyc2, err := st.CreateCycle(ctx, owner.ID, CreateCycleInput{
		StudentID: stu2.ID, Name: "Privat 4x", Service: "PRIVATE", Price: 400000, Total: 4,
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := st.MarkCyclePaid(ctx, owner.ID, cyc2.ID, "Transfer", "TRF-2"); err != nil {
		t.Fatal(err)
	}

	startStr := time.Now().Add(-time.Hour).In(time.FixedZone("WIB", 7*3600)).Format("2006-01-02T15:04")
	created, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Sesi", TeacherID: teacher.ID, StartsAt: startStr,
		CycleIDs: []string{res.Cycle.ID, cyc2.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	detail, err := st.GetLessonDetail(ctx, created.Lessons[0].ID)
	if err != nil || len(detail.Participants) != 2 {
		t.Fatalf("detail: %+v err=%v", detail, err)
	}
	p1, p2 := detail.Participants[0].ID, detail.Participants[1].ID

	// Partial attendance must be rejected and leave the lesson SCHEDULED.
	if err := st.FinalizeAttendance(ctx, teacher.ID, created.Lessons[0].ID, []AttendanceEntry{
		{ParticipationID: p1, Attendance: "PRESENT"},
	}); err == nil {
		t.Fatal("expected partial finalize to fail")
	}
	// Other teacher must not finalize.
	if err := st.FinalizeAttendance(ctx, other.ID, created.Lessons[0].ID, []AttendanceEntry{
		{ParticipationID: p1, Attendance: "PRESENT"},
		{ParticipationID: p2, Attendance: "PRESENT"},
	}); err == nil {
		t.Fatal("expected cross-teacher finalize to fail")
	}

	out, err := st.FinishLesson(ctx, teacher.ID, created.Lessons[0].ID, FinishLessonInput{
		Entries: []AttendanceEntry{
			{ParticipationID: p1, Attendance: "PRESENT"},
			{ParticipationID: p2, Attendance: "ABSENT", AbsenceReason: "Izin"},
		},
		Reports: []FinishReportInput{
			{ParticipationID: p1, Topic: "Pecahan", Progress: "Baik", Understanding: "Baik"},
		},
		Submit: true,
	})
	if err != nil {
		t.Fatalf("finish: %v", err)
	}
	if len(out.Reports) != 1 || out.Reports[0].Status != "SUBMITTED" {
		t.Fatalf("finish reports: %+v", out.Reports)
	}
	detail, err = st.GetLessonDetail(ctx, created.Lessons[0].ID)
	if err != nil || detail.Lesson.Status != "COMPLETED" {
		t.Fatalf("lesson not completed: %+v err=%v", detail.Lesson, err)
	}
}
