package store

import (
	"strings"
	"testing"
	"time"
)

func (f criticalFixture) pay(cycleID string) {
	f.t.Helper()
	f.must(f.st.MarkCyclePaid(f.ctx, f.owner.ID, cycleID, "Transfer", ""))
}

// startNow memundurkan sesi terjadwal pertama siklus agar bisa diabsen.
func (f criticalFixture) startNow(cycleID string) LessonDetail {
	f.t.Helper()
	var id string
	f.must(f.st.db.QueryRowContext(f.ctx, `
		SELECT l.id FROM lessons l JOIN participations p ON p.lesson_id = l.id
		WHERE p.cycle_id = ? AND l.status = 'SCHEDULED' ORDER BY l.starts_at LIMIT 1`, cycleID).Scan(&id))
	start := time.Now().UTC().Add(-2 * time.Hour)
	_, err := f.st.db.ExecContext(f.ctx, `UPDATE lessons SET starts_at = ?, ends_at = ? WHERE id = ?`,
		start.Format(time.RFC3339Nano), start.Add(time.Hour).Format(time.RFC3339Nano), id)
	f.must(err)
	return f.detail(id)
}

func (f criticalFixture) detail(id string) LessonDetail {
	f.t.Helper()
	d, err := f.st.GetLessonDetail(f.ctx, id)
	f.must(err)
	return d
}

func (f criticalFixture) wantErr(err error, contains string) {
	f.t.Helper()
	if err == nil || !strings.Contains(err.Error(), contains) {
		f.t.Fatalf("expected error containing %q, got %v", contains, err)
	}
}

func (f criticalFixture) secondTeacher() User {
	f.t.Helper()
	u, err := f.st.CreateTeacher(f.ctx, f.owner.ID, CreateTeacherInput{Name: "Guru Dua", Email: "dua@bimbel.test", Password: "password-uji-123"})
	f.must(err)
	return u
}

func TestStoppedFrozenCycleCanResume(t *testing.T) {
	f := newCriticalFixture(t)
	r := f.enroll(f.student("Alya"), f.class("Mat"))
	f.setStatus(r.Cycle.ID, "STOPPED", "FREEZE")
	back := f.setStatus(r.Cycle.ID, "ACTIVE", "")
	if back.LessonsRestored != 4 || !back.InvoiceCreated || f.scheduled(r.Cycle.ID) != 4 {
		t.Fatalf("unexpected resume: %+v scheduled=%d", back, f.scheduled(r.Cycle.ID))
	}
	if n := f.count(`SELECT COUNT(*) FROM invoices WHERE cycle_id = ? AND status = 'UNPAID'`, r.Cycle.ID); n != 1 {
		t.Fatalf("expected one open invoice, got %d", n)
	}
	if n := f.count(`SELECT COUNT(*) FROM memberships WHERE active = 1 AND status = 'ACTIVE'`); n != 1 {
		t.Fatalf("membership not restored: %d", n)
	}
	p := f.private(f.student("Dewi"))
	f.setStatus(p.Cycle.ID, "STOPPED", "FORFEIT")
	_, err := f.st.UpdateCycleStatus(f.ctx, f.owner.ID, p.Cycle.ID, CycleStatusInput{Status: "ACTIVE"})
	f.wantErr(err, "dihanguskan")
}

func TestRefundIsRecorded(t *testing.T) {
	f := newCriticalFixture(t)
	r := f.private(f.student("Dewi"))
	f.pay(r.Cycle.ID)
	f.setStatus(r.Cycle.ID, "STOPPED", "REFUND")
	_, err := f.st.UpdateCycleStatus(f.ctx, f.owner.ID, r.Cycle.ID, CycleStatusInput{Status: "STOPPED", QuotaAction: "REFUND"})
	f.wantErr(err, "sudah berhenti")
	_, err = f.st.UpdateCycleStatus(f.ctx, f.owner.ID, r.Cycle.ID, CycleStatusInput{Status: "ACTIVE"})
	f.wantErr(err, "direfund")
	f.must(f.st.MarkRefundPaid(f.ctx, f.owner.ID, r.Cycle.ID))
	f.wantErr(f.st.MarkRefundPaid(f.ctx, f.owner.ID, r.Cycle.ID), "sudah ditandai")
	cycles, err := f.st.ListCycles(f.ctx, f.owner, "")
	f.must(err)
	if c := cycles[0]; c.RefundAmount != 600000 || c.RefundPaidAt == nil || c.StoppedAt == nil || c.QuotaAction != "REFUND" {
		t.Fatalf("refund not recorded: %+v", c)
	}
}

func TestOldTrialLessonGetsParticipant(t *testing.T) {
	f := newCriticalFixture(t)
	res, err := f.st.CreateTrialStudent(f.ctx, f.owner.ID, TrialStudentInput{
		Name: "Tono", Level: "SD 4", GuardianName: "W", GuardianPhone: "0812", TeacherID: f.teacher.ID, StartsAt: "2027-01-05T15:00",
	})
	f.must(err)
	for _, q := range []string{`DELETE FROM participations`, `DELETE FROM slots`, `DELETE FROM cycles`} {
		_, err := f.st.db.ExecContext(f.ctx, q)
		f.must(err)
	}
	f.must(f.st.repairTrialLessons())
	f.must(f.st.repairTrialLessons())
	if d := f.detail(res.Lesson.ID); len(d.Participants) != 1 || d.Participants[0].Paid == nil || !*d.Participants[0].Paid {
		t.Fatalf("trial lesson not repaired: %+v", d.Participants)
	}
}

func TestUnpaidStudentDoesNotBlockClassAttendance(t *testing.T) {
	f := newCriticalFixture(t)
	c := f.class("Mat")
	paid, unpaid := f.enroll(f.student("Alya"), c), f.enroll(f.student("Bima"), c)
	f.pay(paid.Cycle.ID)
	d := f.startNow(paid.Cycle.ID)
	part := map[string]string{}
	for _, p := range d.Participants {
		part[p.CycleID] = p.ID
	}
	present := func(cycleID string) []AttendanceEntry {
		return []AttendanceEntry{{ParticipationID: part[cycleID], Attendance: "PRESENT"}}
	}
	f.wantErr(f.st.FinalizeAttendance(f.ctx, f.owner.ID, d.Lesson.ID, present(unpaid.Cycle.ID)), "wajib diisi")
	f.must(f.st.FinalizeAttendance(f.ctx, f.owner.ID, d.Lesson.ID, present(paid.Cycle.ID)))
	if n := f.count(`SELECT COUNT(*) FROM slots WHERE cycle_id = ? AND consumed_at IS NOT NULL`, unpaid.Cycle.ID); n != 0 {
		t.Fatal("unpaid slot consumed")
	}
	// Tetap harus lunas dulu sebelum absennya diisi; pesan errornya generik
	// agar guru tidak melihat status pembayaran siswa.
	f.wantErr(f.st.FinalizeAttendance(f.ctx, f.owner.ID, d.Lesson.ID, present(unpaid.Cycle.ID)), "belum dapat difinalisasi")
	f.pay(unpaid.Cycle.ID)
	lessons, err := f.st.ListLessons(f.ctx, "", "COMPLETED")
	f.must(err)
	if len(lessons) != 1 || lessons[0].HeldCount != 1 {
		t.Fatalf("held attendance not surfaced: %+v", lessons)
	}
	f.must(f.st.FinalizeAttendance(f.ctx, f.owner.ID, d.Lesson.ID, present(unpaid.Cycle.ID)))
	f.wantErr(f.st.FinalizeAttendance(f.ctx, f.owner.ID, d.Lesson.ID, present(unpaid.Cycle.ID)), "sudah difinalisasi")
	if n := f.count(`SELECT COUNT(*) FROM fees`); n != 2 {
		t.Fatalf("expected 2 fees, got %d", n)
	}
}

func TestMakeupCanBeScheduledAndRescheduled(t *testing.T) {
	f := newCriticalFixture(t)
	r := f.private(f.student("Dewi"))
	f.pay(r.Cycle.ID)
	absent := func(d LessonDetail, notified *string) {
		f.must(f.st.FinalizeAttendance(f.ctx, f.owner.ID, d.Lesson.ID, []AttendanceEntry{{ParticipationID: d.Participants[0].ID, Attendance: "ABSENT", NotifiedAt: notified}}))
	}
	early := time.Now().UTC().Add(-24 * time.Hour).Format(time.RFC3339Nano)
	absent(f.startNow(r.Cycle.ID), &early)
	open := func() []OpenMakeup {
		m, err := f.st.ListOpenMakeups(f.ctx)
		f.must(err)
		return m
	}
	if len(open()) != 1 {
		t.Fatalf("expected one open makeup, got %+v", open())
	}
	id := open()[0].ID
	schedule := func(at string) Lesson {
		res, err := f.st.ScheduleMakeup(f.ctx, f.owner.ID, id, ScheduleMakeupInput{TeacherID: f.teacher.ID, StartsAt: at})
		f.must(err)
		return res.Lesson
	}
	first := schedule("2027-03-01T09:00")
	if len(open()) != 0 {
		t.Fatal("scheduled makeup still listed")
	}
	f.must(f.st.CancelLesson(f.ctx, f.owner.ID, first.ID, ""))
	second := schedule("2027-03-02T09:00")
	_, err := f.st.db.ExecContext(f.ctx, `UPDATE lessons SET starts_at = ? WHERE id = ?`, early, second.ID)
	f.must(err)
	absent(f.detail(second.ID), nil) // kebijakan REOPEN: hak terbuka lagi
	third := schedule("2027-03-03T09:00")
	_, err = f.st.db.ExecContext(f.ctx, `UPDATE lessons SET starts_at = ? WHERE id = ?`, early, third.ID)
	f.must(err)
	d := f.detail(third.ID)
	f.must(f.st.FinalizeAttendance(f.ctx, f.owner.ID, third.ID, []AttendanceEntry{{ParticipationID: d.Participants[0].ID, Attendance: "PRESENT"}}))
	if n := f.count(`SELECT COUNT(*) FROM makeups WHERE status = 'COMPLETED'`); n != 1 || len(open()) != 0 {
		t.Fatal("makeup not completed")
	}
}

func TestPrivateTeacherConflictWarns(t *testing.T) {
	f := newCriticalFixture(t)
	if r := f.private(f.student("Dewi")); len(r.Warnings) != 0 {
		t.Fatalf("unexpected warnings: %v", r.Warnings)
	}
	if r := f.private(f.student("Eka")); len(r.Warnings) != 1 || !strings.Contains(r.Warnings[0], "4 sesi bentrok") {
		t.Fatalf("expected conflict warning, got %v", r.Warnings)
	}
}

func TestHolidayCreatesReplacementSessions(t *testing.T) {
	f := newCriticalFixture(t)
	c := f.class("Mat")
	a, b, p := f.enroll(f.student("Alya"), c), f.enroll(f.student("Bima"), c), f.private(f.student("Dewi"))
	wib := time.FixedZone("WIB", 7*3600)
	from, to := time.Now().In(wib), time.Now().In(wib).AddDate(0, 0, 40)
	res, err := f.st.CancelLessonsByDateRange(f.ctx, f.owner.ID, HolidayCancelInput{StartDate: from.Format("2006-01-02"), EndDate: to.Format("2006-01-02")})
	f.must(err)
	if res.Cancelled != 8 || res.Rescheduled != 8 || len(res.Warnings) != 0 {
		t.Fatalf("unexpected result: %+v", res)
	}
	for _, id := range []string{a.Cycle.ID, b.Cycle.ID, p.Cycle.ID} {
		if n := f.scheduled(id); n != 4 {
			t.Fatalf("expected 4 sessions, got %d", n)
		}
	}
	end := time.Date(to.Year(), to.Month(), to.Day()+1, 0, 0, 0, 0, wib).UTC().Format(time.RFC3339Nano)
	if n := f.count(`SELECT COUNT(*) FROM lessons WHERE status = 'SCHEDULED' AND starts_at < ?`, end); n != 0 {
		t.Fatalf("%d replacement sessions fall inside the holiday", n)
	}
}

func TestTeacherTransferMovesClassSchedule(t *testing.T) {
	f := newCriticalFixture(t)
	c, two := f.class("Mat"), f.secondTeacher()
	f.enroll(f.student("Alya"), c)
	_, err := f.st.TransferTeacherLessons(f.ctx, f.owner.ID, f.teacher.ID, TransferLessonsInput{ToTeacherID: two.ID, Deactivate: true})
	f.must(err)
	f.enroll(f.student("Bima"), c)
	for _, table := range []string{"class_schedules", "cycles", "lessons"} {
		if n := f.count(`SELECT COUNT(*) FROM `+table+` WHERE teacher_id = ?`, f.teacher.ID); n != 0 {
			t.Fatalf("%s still has %d rows for the old teacher", table, n)
		}
	}
	_, err = f.st.db.ExecContext(f.ctx, `UPDATE users SET active = 0 WHERE id = ?`, two.ID)
	f.must(err)
	_, err = f.st.EnrollStudent(f.ctx, f.owner.ID, EnrollStudentInput{StudentID: f.student("Cici").ID, ClassID: c.ID, ScheduleID: c.Schedules[0].ID})
	f.wantErr(err, "sudah tidak aktif")
}

func TestScheduleWithMembersCannotBeDeleted(t *testing.T) {
	f := newCriticalFixture(t)
	c := f.class("Mat")
	r := f.enroll(f.student("Alya"), c)
	f.wantErr(f.st.DeleteClassSchedule(f.ctx, f.owner.ID, c.Schedules[0].ID), "Masih ada 1 siswa")
	f.setStatus(r.Cycle.ID, "STOPPED", "FREEZE")
	f.must(f.st.DeleteClassSchedule(f.ctx, f.owner.ID, c.Schedules[0].ID))
	if n := f.count(`SELECT COUNT(*) FROM lessons WHERE status = 'SCHEDULED'`); n != 0 {
		t.Fatalf("%d sessions left", n)
	}
}

func TestRenewCycleKeepsRoutine(t *testing.T) {
	f := newCriticalFixture(t)
	r := f.enroll(f.student("Alya"), f.class("Mat"))
	res, err := f.st.RenewCycle(f.ctx, f.owner.ID, r.Cycle.ID, RenewCycleInput{})
	f.must(err)
	if res.LessonsScheduled != 4 || f.scheduled(res.Cycle.ID) != 4 || f.scheduled(r.Cycle.ID) != 4 {
		t.Fatalf("unexpected renewal: %+v", res)
	}
	if n := f.count(`SELECT COUNT(*) FROM lessons WHERE status = 'SCHEDULED'`); n != 8 {
		t.Fatalf("expected 8 separate sessions, got %d", n)
	}
	// Menghentikan salah satu paket tidak mengeluarkan siswa dari kelas.
	f.setStatus(res.Cycle.ID, "STOPPED", "FREEZE")
	if n := f.count(`SELECT COUNT(*) FROM memberships WHERE active = 1`); n != 1 {
		t.Fatal("membership lost while another package is running")
	}
}

func TestParentLinkWithoutExpiry(t *testing.T) {
	t.Setenv("PARENT_LINK_SECRET", "rahasia-uji-untuk-tautan-wali-1234567890")
	f := newCriticalFixture(t)
	s := f.student("Alya")
	setDays := func(days int) {
		_, err := f.st.db.ExecContext(f.ctx, `UPDATE settings SET link_days = ? WHERE id = 'main'`, days)
		f.must(err)
	}
	setDays(7)
	_, link, err := f.st.CreateParentLink(f.ctx, f.owner.ID, s.ID)
	f.must(err)
	if exp, _ := parseTimeRFC3339(link.ExpiresAt); time.Until(exp) > 8*24*time.Hour {
		t.Fatalf("limited link lasts too long: %s", link.ExpiresAt)
	}
	setDays(0)
	raw, link, err := f.st.CreateParentLink(f.ctx, f.owner.ID, s.ID)
	f.must(err)
	if !strings.HasPrefix(link.ExpiresAt, "9999") {
		t.Fatalf("link still expires: %s", link.ExpiresAt)
	}
	_, err = f.st.GetParentPortalByToken(f.ctx, raw)
	f.must(err)
	f.must(f.st.RevokeParentLink(f.ctx, f.owner.ID, link.ID))
	_, err = f.st.GetParentPortalByToken(f.ctx, raw)
	f.wantErr(err, "dicabut")
}

func TestWizardRegisterPreservesEnrollmentInvoiceDueDate(t *testing.T) {
	f := newCriticalFixture(t)
	dueDate := "2027-04-15"
	res, err := f.st.WizardRegister(f.ctx, f.owner.ID, WizardRegisterInput{
		Student: StudentInput{Name: "Citra", Level: "SMP 8", GuardianName: "Ibu Citra", GuardianPhone: "0813"},
		Enrollment: &EnrollStudentInput{
			TeacherID: f.teacher.ID, Name: "Privat Mat", Price: 400000, Total: 4,
			DaysOfWeek: []int{1}, StartTime: "16:00", DurationMinutes: 60, Location: "R1",
		},
		CreateInvoice:  true,
		InvoiceDueDate: dueDate,
	})
	f.must(err)
	if res.Invoice == nil || res.Invoice.DueDate != dueDate {
		t.Fatalf("expected invoice due date %s, got %+v", dueDate, res.Invoice)
	}
}

func TestScheduleMakeupWarnsOnStudentConflict(t *testing.T) {
	f := newCriticalFixture(t)
	otherTeacher := f.secondTeacher()
	stu := f.student("Fajar")
	r1 := f.private(stu)
	f.pay(r1.Cycle.ID)

	// Give Fajar an open makeup right.
	early := time.Now().UTC().Add(-24 * time.Hour).Format(time.RFC3339Nano)
	d := f.startNow(r1.Cycle.ID)
	f.must(f.st.FinalizeAttendance(f.ctx, f.owner.ID, d.Lesson.ID, []AttendanceEntry{
		{ParticipationID: d.Participants[0].ID, Attendance: "ABSENT", NotifiedAt: &early},
	}))
	open, err := f.st.ListOpenMakeups(f.ctx)
	f.must(err)
	if len(open) != 1 {
		t.Fatalf("expected 1 open makeup, got %+v", open)
	}

	// Create another SCHEDULED lesson for Fajar at the exact same slot with another teacher.
	r2, err := f.st.CreateCycle(f.ctx, f.owner.ID, CreateCycleInput{
		StudentID: stu.ID, Name: "Privat IPA", Service: "PRIVATE", Price: 400000, Total: 4,
	})
	f.must(err)
	f.pay(r2.ID)
	_, err = f.st.CreateLesson(f.ctx, f.owner.ID, CreateLessonInput{
		Title: "IPA Rutin", TeacherID: otherTeacher.ID, StartsAt: "2027-03-10T10:00",
		DurationMinutes: 60, Location: "R2", CycleIDs: []string{r2.ID},
	})
	f.must(err)

	// Schedule makeup with the first teacher at the same time: teacher is free, student collides.
	res, err := f.st.ScheduleMakeup(f.ctx, f.owner.ID, open[0].ID, ScheduleMakeupInput{
		TeacherID: f.teacher.ID, StartsAt: "2027-03-10T10:00", DurationMinutes: 60, Location: "R1",
	})
	f.must(err)
	found := false
	for _, w := range res.Warnings {
		if strings.Contains(w, "bentrok") {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("expected student conflict warning, got %v", res.Warnings)
	}
}
