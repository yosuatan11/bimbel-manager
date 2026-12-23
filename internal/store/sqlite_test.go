package store

import (
	"context"
	"path/filepath"
	"testing"
	"time"
)

func TestFullBimbelWorkflow(t *testing.T) {
	ctx := context.Background()
	t.Setenv("OWNER_PASSWORD", "owner-password-123")
	t.Setenv("PARENT_LINK_SECRET", "test-parent-link-secret-0123456789")
	dbPath := filepath.Join(t.TempDir(), "test.db")
	st, err := NewSQLiteStore(dbPath)
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	defer st.Close()

	// 1. Login as default owner
	token, owner, err := st.Login(ctx, "owner@bimbel.local", "owner-password-123", "127.0.0.1", "test", false)
	if err != nil {
		t.Fatalf("Login owner: %v", err)
	}
	if owner.Role != "OWNER" {
		t.Fatalf("expected OWNER, got %s", owner.Role)
	}
	gotUser, err := st.GetSessionUser(ctx, token)
	if err != nil || gotUser.ID != owner.ID {
		t.Fatalf("GetSessionUser failed: %v", err)
	}

	// 2. Configure settings
	maxMakeups := 2
	minNotice := 3
	linkDays := 7
	dur := 60
	policy := "REOPEN"
	groupFee, privateFee := 25000, 70000
	if _, err := st.UpdateSettings(ctx, owner.ID, UpdateSettingsInput{
		Name: "Bimbel Agape", GroupFee: &groupFee, PrivateFee: &privateFee,
		MaxMakeups: &maxMakeups, MinNoticeHours: &minNotice,
		LinkDays: &linkDays, DurationMinutes: &dur, MakeupAbsencePolicy: &policy,
	}); err != nil {
		t.Fatalf("UpdateSettings: %v", err)
	}

	// 3. Create teacher & student
	teacher, err := st.CreateTeacher(ctx, owner.ID, CreateTeacherInput{
		Name: "Bu Sari", Email: "sari@bimbel.test", Password: "password123456", Subjects: "Matematika",
	})
	if err != nil {
		t.Fatalf("CreateTeacher: %v", err)
	}
	student, err := st.CreateStudent(ctx, owner.ID, StudentInput{
		Name: "Andi", Level: "SD 5", GuardianName: "Ibu Ani", GuardianPhone: "08123456789",
	})
	if err != nil {
		t.Fatalf("CreateStudent: %v", err)
	}

	// 4. Create cycle (4 meetings, honor nominal privat Rp 70.000/siswa/sesi), create invoice & mark paid via invoice
	cycle, err := st.CreateCycle(ctx, owner.ID, CreateCycleInput{
		StudentID: student.ID, Name: "Privat Matematika 4x", Service: "PRIVATE", Price: 400000, Total: 4,
	})
	if err != nil {
		t.Fatalf("CreateCycle: %v", err)
	}
	inv, err := st.CreateInvoice(ctx, owner.ID, CreateInvoiceInput{
		CycleID: cycle.ID, DueDate: "2026-12-10", PaymentInfo: "BCA 123456 a.n. Bimbel Agape",
	})
	if err != nil || inv.Amount != 400000 || inv.Status != "UNPAID" {
		t.Fatalf("CreateInvoice: %+v (err=%v)", inv, err)
	}
	if err := st.MarkInvoicePaid(ctx, owner.ID, inv.ID, "Transfer", "TRF-001"); err != nil {
		t.Fatalf("MarkInvoicePaid: %v", err)
	}

	// 5. Schedule lesson & finalize PRESENT
	startStr := time.Now().Add(-time.Hour).In(time.FixedZone("WIB", 7*3600)).Format("2006-01-02T15:04")
	created, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Matematika Pecahan", TeacherID: teacher.ID, StartsAt: startStr, Location: "Ruang 1",
		CycleIDs: []string{cycle.ID},
	})
	if err != nil || len(created.Lessons) != 1 {
		t.Fatalf("CreateLesson: %v", err)
	}

	detail, err := st.GetLessonDetail(ctx, created.Lessons[0].ID)
	if err != nil || len(detail.Participants) != 1 {
		t.Fatalf("GetLessonDetail: %v", err)
	}
	partID := detail.Participants[0].ID

	if err := st.FinalizeAttendance(ctx, teacher.ID, created.Lessons[0].ID, []AttendanceEntry{
		{ParticipationID: partID, Attendance: "PRESENT"},
	}); err != nil {
		t.Fatalf("FinalizeAttendance: %v", err)
	}

	// Verify fee created (70000)
	fees, err := st.ListFees(ctx, teacher.ID)
	if err != nil || len(fees) != 1 || fees[0].Amount != 70000 {
		t.Fatalf("expected 1 fee of 70000, got %+v (err=%v)", fees, err)
	}

	// 6. Save report, submit, approve, and check parent portal
	rep, err := st.SaveReport(ctx, teacher.ID, SaveReportInput{
		ParticipationID: partID, Topic: "Pecahan Senilai", Progress: "Andi memahami konsep dengan baik.",
	})
	if err != nil {
		t.Fatalf("SaveReport: %v", err)
	}
	if err := st.SubmitReport(ctx, teacher.ID, rep.ID); err != nil {
		t.Fatalf("SubmitReport: %v", err)
	}
	if err := st.ReviewReport(ctx, owner.ID, rep.ID, "APPROVED", "Bagus"); err != nil {
		t.Fatalf("ReviewReport: %v", err)
	}

	rawToken, _, err := st.CreateParentLink(ctx, owner.ID, student.ID)
	if err != nil {
		t.Fatalf("CreateParentLink: %v", err)
	}
	// Get-or-create: token permanen yang sama, tidak generate ulang.
	rawToken2, _, err := st.CreateParentLink(ctx, owner.ID, student.ID)
	if err != nil || rawToken2 != rawToken {
		t.Fatalf("expected idempotent permanent token, got %q vs %q (err=%v)", rawToken2, rawToken, err)
	}
	// Token palsu (format permanen, tanda tangan salah) ditolak.
	if _, err := st.GetParentPortalByToken(ctx, student.ID+".1.forgedsignatureforgedsignatureforged12"); err == nil {
		t.Fatalf("expected forged parent token to be rejected")
	}
	// Rotasi: token berubah dan token lama ditolak.
	rotated, _, err := st.RotateParentLink(ctx, owner.ID, student.ID)
	if err != nil || rotated == rawToken {
		t.Fatalf("expected rotation to change token, got %q vs %q (err=%v)", rotated, rawToken, err)
	}
	if _, err := st.GetParentPortalByToken(ctx, rawToken); err == nil {
		t.Fatalf("expected old parent link to be rejected after rotation")
	}
	rawToken = rotated
	portal, err := st.GetParentPortalByToken(ctx, rawToken)
	if err != nil {
		t.Fatalf("GetParentPortalByToken: %v", err)
	}
	if len(portal.Reports) != 1 || portal.Reports[0].Topic != "Pecahan Senilai" {
		t.Fatalf("unexpected portal reports: %+v", portal.Reports)
	}
	// Portal memuat riwayat tagihan lunas + sisa pertemuan.
	if len(portal.Invoices) != 1 || portal.Invoices[0].Status != "PAID" || portal.Invoices[0].PaidAt == nil {
		t.Fatalf("expected paid invoice history in portal, got %+v", portal.Invoices)
	}
	if len(portal.Cycles) != 1 || portal.Cycles[0].RemainingSlots != 3 {
		t.Fatalf("expected remaining slots 3 in portal, got %+v", portal.Cycles)
	}

	// 7. Payout feeIds terpilih: id tidak valid ditolak utuh, id valid dibayar.
	if _, err := st.CreatePayout(ctx, owner.ID, teacher.ID, "PAY-X", []string{fees[0].ID, "tidak-ada"}); err == nil {
		t.Fatalf("expected payout with unknown feeId to be rejected")
	}
	payout, err := st.CreatePayout(ctx, owner.ID, teacher.ID, "PAY-001", []string{fees[0].ID})
	if err != nil || payout.Amount != 70000 {
		t.Fatalf("CreatePayout: %+v (err=%v)", payout, err)
	}
}
