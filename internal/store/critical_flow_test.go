package store

import (
	"context"
	"testing"
	"time"
)

type criticalFixture struct {
	ctx            context.Context
	st             *SQLiteStore
	owner, teacher User
	t              *testing.T
}

func newCriticalFixture(t *testing.T) criticalFixture {
	t.Helper()
	st, owner, teacher := setupStore(t)
	return criticalFixture{ctx: context.Background(), st: st, owner: owner, teacher: teacher, t: t}
}

func (f criticalFixture) must(err error) {
	f.t.Helper()
	if err != nil {
		f.t.Fatal(err)
	}
}

func (f criticalFixture) count(query string, args ...any) int {
	f.t.Helper()
	var n int
	f.must(f.st.db.QueryRowContext(f.ctx, query, args...).Scan(&n))
	return n
}

func (f criticalFixture) student(name string) Student {
	f.t.Helper()
	s, err := f.st.CreateStudent(f.ctx, f.owner.ID, StudentInput{Name: name, Level: "SD 5", GuardianName: "Wali " + name, GuardianPhone: "0811"})
	f.must(err)
	return s
}

func (f criticalFixture) class(name string) ClassGroup {
	f.t.Helper()
	c, err := f.st.CreateClass(f.ctx, f.owner.ID, ClassInput{
		Name: name, Subject: "Matematika", Service: "GROUP", Location: "Ruang 1", Price: 400000, TotalSessions: 4, FeePerSession: 30000,
		Schedules: []CreateClassScheduleInput{{Label: "Sore", TeacherID: f.teacher.ID, DaysOfWeek: []int{1, 4}, StartTime: "16:00", DurationMinutes: 90}},
	})
	f.must(err)
	return c
}

func (f criticalFixture) enroll(s Student, c ClassGroup) EnrollResult {
	f.t.Helper()
	r, err := f.st.EnrollStudent(f.ctx, f.owner.ID, EnrollStudentInput{StudentID: s.ID, ClassID: c.ID, ScheduleID: c.Schedules[0].ID})
	f.must(err)
	return r
}

func (f criticalFixture) private(s Student) EnrollResult {
	f.t.Helper()
	r, err := f.st.EnrollStudent(f.ctx, f.owner.ID, EnrollStudentInput{
		StudentID: s.ID, TeacherID: f.teacher.ID, Name: "Privat " + s.Name, Price: 600000, Total: 4,
		DaysOfWeek: []int{3}, StartTime: "13:00", DurationMinutes: 90, Location: "Rumah",
	})
	f.must(err)
	return r
}

func (f criticalFixture) setStatus(cycleID, status, quota string) CycleStatusResult {
	f.t.Helper()
	r, err := f.st.UpdateCycleStatus(f.ctx, f.owner.ID, cycleID, CycleStatusInput{Status: status, QuotaAction: quota})
	f.must(err)
	return r
}

func (f criticalFixture) scheduled(cycleID string) int {
	f.t.Helper()
	return f.count(`SELECT COUNT(*) FROM participations p JOIN lessons l ON l.id = p.lesson_id WHERE p.cycle_id = ? AND l.status = 'SCHEDULED'`, cycleID)
}

func TestRenewClassSkipsUnfinishedQuota(t *testing.T) {
	f := newCriticalFixture(t)
	cls := f.class("Mat")
	done, open := f.enroll(f.student("Habis"), cls), f.enroll(f.student("Sisa"), cls)
	_, err := f.st.db.ExecContext(f.ctx, `UPDATE slots SET consumed_at = ? WHERE cycle_id = ?`, nowUTC(), done.Cycle.ID)
	f.must(err)

	res, err := f.st.RenewClassCycles(f.ctx, f.owner.ID, cls.ID)
	f.must(err)
	if res.Renewed != 1 || res.Skipped != 1 {
		t.Fatalf("want 1 renewed and 1 skipped, got %+v", res)
	}
	if n := f.count(`SELECT COUNT(*) FROM cycles WHERE student_id = ?`, open.Cycle.StudentID); n != 1 {
		t.Fatalf("student with remaining quota must not get a new cycle, cycles=%d", n)
	}
	if n := f.scheduled(open.Cycle.ID); n != 4 {
		t.Fatalf("remaining sessions must stay scheduled, got %d", n)
	}
	res, err = f.st.RenewClassCycles(f.ctx, f.owner.ID, cls.ID)
	f.must(err)
	if res.Renewed != 0 || res.Skipped != 2 {
		t.Fatalf("second renew must skip everyone, got %+v", res)
	}
}

func TestStopOnlyCancelsOwnEmptyLessons(t *testing.T) {
	f := newCriticalFixture(t)
	empty, err := f.st.CreateLesson(f.ctx, f.owner.ID, CreateLessonInput{
		Title: "Belum ada peserta", TeacherID: f.teacher.ID, StartsAt: time.Now().AddDate(0, 0, 3).Format("2006-01-02") + "T07:00",
	})
	f.must(err)
	cls := f.class("Mat")
	a, b := f.enroll(f.student("A"), cls), f.enroll(f.student("B"), cls)
	priv := f.private(f.student("C"))

	f.setStatus(priv.Cycle.ID, "STOPPED", "FORFEIT")
	f.setStatus(a.Cycle.ID, "STOPPED", "FORFEIT")
	det, err := f.st.GetLessonDetail(f.ctx, empty.Lessons[0].ID)
	f.must(err)
	if det.Lesson.Status != "SCHEDULED" {
		t.Fatalf("unrelated empty lesson became %s", det.Lesson.Status)
	}
	if n := f.scheduled(b.Cycle.ID); n != 4 {
		t.Fatalf("classmate sessions changed: %d", n)
	}
	if n := f.count(`SELECT COUNT(*) FROM lessons WHERE title = 'Privat C' AND status = 'SCHEDULED'`); n != 0 {
		t.Fatalf("stopped private lessons still scheduled: %d", n)
	}
}

func TestTrialLessonCanBeFinished(t *testing.T) {
	f := newCriticalFixture(t)
	start := time.Now().Add(-2 * time.Hour).In(time.FixedZone("WIB", 7*3600)).Format("2006-01-02T15:04")
	trial, err := f.st.CreateTrialStudent(f.ctx, f.owner.ID, TrialStudentInput{
		Name: "Tono", Level: "SD 4", GuardianName: "Ibu", GuardianPhone: "0811", TeacherID: f.teacher.ID, StartsAt: start,
	})
	f.must(err)
	det, err := f.st.GetLessonDetail(f.ctx, trial.Lesson.ID)
	f.must(err)
	if len(det.Participants) != 1 {
		t.Fatalf("trial lesson participants = %d, want 1", len(det.Participants))
	}
	pid := det.Participants[0].ID
	_, err = f.st.FinishLesson(f.ctx, f.teacher.ID, trial.Lesson.ID, FinishLessonInput{
		Entries: []AttendanceEntry{{ParticipationID: pid, Attendance: "PRESENT"}},
		Reports: []FinishReportInput{{ParticipationID: pid, Topic: "Pecahan", Progress: "Baik", Understanding: "Baik"}},
		Submit:  true,
	})
	f.must(err)
	if inv, fee := f.count(`SELECT COUNT(*) FROM invoices`), f.count(`SELECT COUNT(*) FROM fees`); inv != 0 || fee != 0 {
		t.Fatalf("trial must not create invoice/fee, got %d/%d", inv, fee)
	}
	if n := f.count(`SELECT is_trial FROM students WHERE id = ?`, trial.Student.ID); n != 1 {
		t.Fatal("student must stay trial until enrolled")
	}
}

func TestWizardEnrollsDirectlyIntoClass(t *testing.T) {
	f := newCriticalFixture(t)
	cls := f.class("Mat")
	in := WizardRegisterInput{
		Student:       StudentInput{Name: "Baru", Level: "SD 5", GuardianName: "Ibu", GuardianPhone: "0811"},
		Enrollment:    &EnrollStudentInput{ClassID: cls.ID, ScheduleID: cls.Schedules[0].ID},
		CreateInvoice: true, CreateParentLink: true,
	}
	res, err := f.st.WizardRegister(f.ctx, f.owner.ID, in)
	f.must(err)
	if res.Invoice == nil || res.ParentLink == nil || res.LessonsCreated != 4 || f.scheduled(res.Cycle.ID) != 4 {
		t.Fatalf("incomplete registration: %+v", res)
	}
	if n := f.count(`SELECT COUNT(*) FROM invoices`); n != 1 {
		t.Fatalf("invoices = %d, want 1", n)
	}
	// Gagal di tengah = tidak ada siswa setengah jadi.
	in.Student.Name, in.Enrollment = "Gagal", &EnrollStudentInput{ClassID: cls.ID, ScheduleID: "tidak-ada"}
	if _, err := f.st.WizardRegister(f.ctx, f.owner.ID, in); err == nil {
		t.Fatal("expected invalid schedule to fail")
	}
	if n := f.count(`SELECT COUNT(*) FROM students WHERE name = 'Gagal'`); n != 0 {
		t.Fatal("failed wizard left a student behind")
	}
}

func TestRemoveClassMemberStopsEnrollment(t *testing.T) {
	f := newCriticalFixture(t)
	cls := f.class("Mat")
	a, b := f.enroll(f.student("A"), cls), f.enroll(f.student("B"), cls)
	f.must(f.st.RemoveClassMember(f.ctx, f.owner.ID, cls.ID, a.Cycle.StudentID))
	if n := f.count(`SELECT COUNT(*) FROM cycles WHERE id = ? AND status = 'STOPPED'`, a.Cycle.ID); n != 1 {
		t.Fatal("enrollment must be STOPPED")
	}
	if f.scheduled(a.Cycle.ID) != 0 || f.scheduled(b.Cycle.ID) != 4 {
		t.Fatalf("sessions: removed=%d other=%d", f.scheduled(a.Cycle.ID), f.scheduled(b.Cycle.ID))
	}
	if n := f.count(`SELECT COUNT(*) FROM invoices WHERE cycle_id = ? AND status = 'UNPAID'`, a.Cycle.ID); n != 0 {
		t.Fatal("unpaid invoice must be cancelled")
	}
}

func TestResumeRestoresRoutineLessons(t *testing.T) {
	f := newCriticalFixture(t)
	for _, enr := range []EnrollResult{f.private(f.student("P")), f.enroll(f.student("G"), f.class("Mat"))} {
		// Tanggal yang diliburkan tidak boleh dibuat ulang saat aktif kembali.
		var first string
		f.must(f.st.db.QueryRowContext(f.ctx, `
			SELECT MIN(l.starts_at) FROM lessons l JOIN participations p ON p.lesson_id = l.id WHERE p.cycle_id = ?
		`, enr.Cycle.ID).Scan(&first))
		_, err := f.st.db.ExecContext(f.ctx, `
			UPDATE lessons SET status = 'CANCELLED', cancellation_reason = 'Libur'
			WHERE starts_at = ? AND id IN (SELECT lesson_id FROM participations WHERE cycle_id = ?)
		`, first, enr.Cycle.ID)
		f.must(err)

		f.setStatus(enr.Cycle.ID, "PAUSED", "")
		if n := f.scheduled(enr.Cycle.ID); n != 0 {
			t.Fatalf("%s: paused but %d sessions left", enr.Cycle.Name, n)
		}
		res := f.setStatus(enr.Cycle.ID, "ACTIVE", "")
		if n := f.scheduled(enr.Cycle.ID); n != 4 || res.LessonsRestored != 4 || len(res.Warnings) != 0 {
			t.Fatalf("%s: restored %d sessions, result %+v", enr.Cycle.Name, n, res)
		}
		if n := f.count(`SELECT COUNT(*) FROM lessons WHERE starts_at = ? AND status = 'SCHEDULED'`, first); n != 0 {
			t.Fatalf("%s: holiday was rescheduled", enr.Cycle.Name)
		}
		if n := f.count(`
			SELECT COUNT(*) FROM lessons l JOIN participations p ON p.lesson_id = l.id
			WHERE p.cycle_id = ? AND l.status = 'SCHEDULED' AND ROUND((julianday(l.ends_at) - julianday(l.starts_at)) * 1440) = 90
		`, enr.Cycle.ID); n != 4 {
			t.Fatalf("%s: duration not preserved on %d sessions", enr.Cycle.Name, 4-n)
		}
	}
}

func TestStopUnpaidHasNoRefundAndProtectsProof(t *testing.T) {
	f := newCriticalFixture(t)
	unpaid, paid, proof := f.private(f.student("U")), f.private(f.student("L")), f.private(f.student("B"))
	res := f.setStatus(unpaid.Cycle.ID, "STOPPED", "REFUND")
	if res.RefundAmount != 0 || res.InvoicesCancelled != 1 {
		t.Fatalf("unpaid stop: %+v", res)
	}
	f.must(f.st.MarkInvoicePaid(f.ctx, f.owner.ID, paid.Invoice.ID, "Cash", "OK"))
	if res := f.setStatus(paid.Cycle.ID, "STOPPED", "REFUND"); res.RefundAmount != 600000 || res.InvoicesCancelled != 0 {
		t.Fatalf("paid stop: %+v", res)
	}
	f.must(f.st.SaveInvoiceProof(f.ctx, proof.Cycle.StudentID, proof.Invoice.ID, "image/png", []byte("x")))
	if _, err := f.st.UpdateCycleStatus(f.ctx, f.owner.ID, proof.Cycle.ID, CycleStatusInput{Status: "STOPPED", QuotaAction: "REFUND"}); err == nil {
		t.Fatal("stop must be refused while a transfer proof awaits review")
	}
	if n := f.scheduled(proof.Cycle.ID); n != 4 {
		t.Fatalf("refused stop must change nothing, sessions=%d", n)
	}
}
