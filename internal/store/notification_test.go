package store

import (
	"context"
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"bimbel/internal/domain"
)

// Laporan yang diajukan guru sampai ke pemilik; hasil review sampai ke guru; pelaku tidak
// mendapat notifikasi atas perbuatannya sendiri; tanda baca bekerja per pengguna.
func TestNotificationsFollowReportFlow(t *testing.T) {
	ctx := context.Background()
	t.Setenv("OWNER_PASSWORD", "owner-password-123")
	t.Setenv("PARENT_LINK_SECRET", "test-parent-link-secret-0123456789")
	st, err := NewSQLiteStore(filepath.Join(t.TempDir(), "n.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	_, owner, err := st.Login(ctx, "owner@bimbel.local", "owner-password-123", "127.0.0.1", "test", false)
	if err != nil {
		t.Fatal(err)
	}
	mx, mn, ld, dur, gf, pf, pol := 2, 3, 7, 60, 25000, 70000, "REOPEN"
	if _, err := st.UpdateSettings(ctx, owner.ID, UpdateSettingsInput{
		Name: "Bimbel", GroupFee: &gf, PrivateFee: &pf, MaxMakeups: &mx, MinNoticeHours: &mn,
		LinkDays: &ld, DurationMinutes: &dur, MakeupAbsencePolicy: &pol,
	}); err != nil {
		t.Fatal(err)
	}
	teacher, err := st.CreateTeacher(ctx, owner.ID, CreateTeacherInput{Name: "Bu Sari", Email: "sari@n.test", Password: "password123456"})
	if err != nil {
		t.Fatal(err)
	}
	student, err := st.CreateStudent(ctx, owner.ID, StudentInput{Name: "Andi", Level: "SD 5", GuardianName: "Ibu Ani", GuardianPhone: "0812"})
	if err != nil {
		t.Fatal(err)
	}
	cycle, err := st.CreateCycle(ctx, owner.ID, CreateCycleInput{StudentID: student.ID, Name: "Privat 4x", Service: "PRIVATE", Price: 400000, Total: 4})
	if err != nil {
		t.Fatal(err)
	}
	if err := st.MarkCyclePaid(ctx, owner.ID, cycle.ID, "Transfer", ""); err != nil {
		t.Fatal(err)
	}
	start := time.Now().Add(-time.Hour).In(time.FixedZone("WIB", 7*3600)).Format("2006-01-02T15:04")
	created, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{Title: "Matematika Pecahan", TeacherID: teacher.ID, StartsAt: start, Location: "R1", CycleIDs: []string{cycle.ID}})
	if err != nil {
		t.Fatal(err)
	}
	lessonID := created.Lessons[0].ID

	list := func(uid string) NotificationList {
		t.Helper()
		l, err := st.ListNotifications(ctx, uid, 0)
		if err != nil {
			t.Fatal(err)
		}
		return l
	}
	if l := list(teacher.ID); l.Unread != 1 || l.Items[0].Kind != "LESSON_SCHEDULED" || l.Items[0].LinkID != lessonID {
		t.Fatalf("guru harus diberi tahu jadwal baru: %+v", l)
	}
	if l := list(owner.ID); l.Unread != 0 {
		t.Fatalf("pemilik tidak diberi tahu perbuatannya sendiri: %+v", l)
	}

	detail, err := st.GetLessonDetail(ctx, lessonID)
	if err != nil {
		t.Fatal(err)
	}
	if err := st.FinalizeAttendance(ctx, teacher.ID, lessonID, []AttendanceEntry{{ParticipationID: detail.Participants[0].ID, Attendance: "PRESENT"}}); err != nil {
		t.Fatal(err)
	}
	rep, err := st.SaveReport(ctx, teacher.ID, SaveReportInput{ParticipationID: detail.Participants[0].ID, Topic: "Pecahan", Progress: "Baik"})
	if err != nil {
		t.Fatal(err)
	}
	if err := st.SubmitReport(ctx, teacher.ID, rep.ID); err != nil {
		t.Fatal(err)
	}
	l := list(owner.ID)
	if l.Unread != 1 || l.Items[0].Kind != "REPORT_SUBMITTED" || l.Items[0].Actor != "Bu Sari" || l.Items[0].Subject != "Matematika Pecahan" {
		t.Fatalf("pemilik harus diberi tahu laporan diajukan: %+v", l)
	}

	if err := st.ReviewReport(ctx, owner.ID, rep.ID, "REVISION", "Tambah contoh soal"); err != nil {
		t.Fatal(err)
	}
	if l := list(teacher.ID); l.Unread != 2 || l.Items[0].Kind != "REPORT_REVISION" || l.Items[0].Extra != "· Tambah contoh soal" {
		t.Fatalf("guru harus diberi tahu revisi: %+v", l)
	}

	if err := st.MarkNotificationsRead(ctx, teacher.ID, []string{list(teacher.ID).Items[0].ID}); err != nil {
		t.Fatal(err)
	}
	if l := list(teacher.ID); l.Unread != 1 || l.Items[0].ReadAt == nil {
		t.Fatalf("satu notifikasi ditandai dibaca: %+v", l)
	}
	// Menandai milik orang lain tidak berpengaruh.
	if err := st.MarkNotificationsRead(ctx, owner.ID, []string{list(teacher.ID).Items[1].ID}); err != nil {
		t.Fatal(err)
	}
	if l := list(teacher.ID); l.Unread != 1 {
		t.Fatalf("notifikasi guru tidak boleh ditandai pemilik: %+v", l)
	}
	if err := st.MarkNotificationsRead(ctx, teacher.ID, nil); err != nil {
		t.Fatal(err)
	}
	if l := list(teacher.ID); l.Unread != 0 {
		t.Fatalf("tandai semua dibaca: %+v", l)
	}
}

func TestInvoiceProofNotifiesOwnerOnlyAndReadLimitIsBusinessError(t *testing.T) {
	ctx := context.Background()
	t.Setenv("OWNER_PASSWORD", "owner-password-123")
	t.Setenv("PARENT_LINK_SECRET", "test-parent-link-secret-0123456789")
	st, err := NewSQLiteStore(filepath.Join(t.TempDir(), "n2.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	_, owner, err := st.Login(ctx, "owner@bimbel.local", "owner-password-123", "127.0.0.1", "test", false)
	if err != nil {
		t.Fatal(err)
	}
	mx, mn, ld, dur, gf, pf, pol := 2, 3, 7, 60, 25000, 70000, "REOPEN"
	if _, err := st.UpdateSettings(ctx, owner.ID, UpdateSettingsInput{
		Name: "Bimbel", GroupFee: &gf, PrivateFee: &pf, MaxMakeups: &mx, MinNoticeHours: &mn,
		LinkDays: &ld, DurationMinutes: &dur, MakeupAbsencePolicy: &pol,
	}); err != nil {
		t.Fatal(err)
	}
	admin, err := st.CreateTeacher(ctx, owner.ID, CreateTeacherInput{
		Name: "Admin Satu", Email: "admin@n.test", Password: "password123456", Role: "ADMIN",
	})
	if err != nil {
		t.Fatal(err)
	}
	student, err := st.CreateStudent(ctx, owner.ID, StudentInput{Name: "Budi", Level: "SD 6", GuardianName: "Ibu Budi", GuardianPhone: "0812"})
	if err != nil {
		t.Fatal(err)
	}
	cycle, err := st.CreateCycle(ctx, owner.ID, CreateCycleInput{StudentID: student.ID, Name: "Privat 4x", Service: "PRIVATE", Price: 400000, Total: 4})
	if err != nil {
		t.Fatal(err)
	}
	inv, err := st.CreateInvoice(ctx, owner.ID, CreateInvoiceInput{CycleID: cycle.ID})
	if err != nil {
		t.Fatal(err)
	}
	if err := st.SaveInvoiceProof(ctx, student.ID, inv.ID, "image/png", []byte("fake-png")); err != nil {
		t.Fatal(err)
	}
	ownerList, err := st.ListNotifications(ctx, owner.ID, 0)
	if err != nil {
		t.Fatal(err)
	}
	if ownerList.Unread != 1 || ownerList.Items[0].Kind != "INVOICE_PROOF" {
		t.Fatalf("owner must receive INVOICE_PROOF, got %+v", ownerList)
	}
	adminList, err := st.ListNotifications(ctx, admin.ID, 0)
	if err != nil {
		t.Fatal(err)
	}
	if adminList.Unread != 0 {
		t.Fatalf("admin must not receive INVOICE_PROOF, got %+v", adminList)
	}

	tooMany := make([]string, 201)
	for i := range tooMany {
		tooMany[i] = fmt.Sprintf("n-%d", i)
	}
	if err := st.MarkNotificationsRead(ctx, owner.ID, tooMany); !domain.IsBusinessError(err) {
		t.Fatalf("expected business error for >200 notification ids, got %v", err)
	}
}
