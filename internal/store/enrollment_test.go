package store

import (
	"context"
	"testing"
)

func TestCoreEnrollmentFlow(t *testing.T) {
	ctx := context.Background()
	st, owner, teacher := setupStore(t)

	// 1. Buat kelas kelompok dengan 2 pilihan jam (Pagi & Sore)
	cls, err := st.CreateClass(ctx, owner.ID, ClassInput{
		Name: "English Cambridge", Subject: "English", Service: "GROUP", Location: "Ruang 1",
		Curriculum: "INTERNASIONAL", Price: 400000, TotalSessions: 4, FeePerSession: 50000,
		Schedules: []CreateClassScheduleInput{
			{Label: "Pagi", TeacherID: teacher.ID, DaysOfWeek: []int{1, 4}, StartTime: "09:00", DurationMinutes: 60, Capacity: 5},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(cls.Schedules) != 1 {
		t.Fatalf("expected 1 initial schedule, got %d", len(cls.Schedules))
	}
	schPagi := cls.Schedules[0]
	schSore, _, err := st.AddClassSchedule(ctx, owner.ID, cls.ID, CreateClassScheduleInput{
		Label: "Sore", TeacherID: teacher.ID, DaysOfWeek: []int{2, 5}, StartTime: "16:00", DurationMinutes: 60, Capacity: 5,
	})
	if err != nil {
		t.Fatal(err)
	}

	s1, err := st.CreateStudent(ctx, owner.ID, StudentInput{
		Name: "Aldi", Level: "SMP 7", GuardianName: "Ibu Aldi", GuardianPhone: "0811", Curriculum: "NASIONAL",
	})
	if err != nil {
		t.Fatal(err)
	}
	s2, err := st.CreateStudent(ctx, owner.ID, StudentInput{
		Name: "Bela", Level: "SMP 7", GuardianName: "Ibu Bela", GuardianPhone: "0812", Curriculum: "INTERNASIONAL",
	})
	if err != nil {
		t.Fatal(err)
	}

	// 2. Daftarkan Aldi & Bela ke Pilihan Jam Pagi -> 4 sesi (tidak dobel), masing-masing 2 peserta
	res1, err := st.EnrollStudent(ctx, owner.ID, EnrollStudentInput{
		StudentID: s1.ID, ClassID: cls.ID, ScheduleID: schPagi.ID, StartDate: "2026-12-28",
	})
	if err != nil {
		t.Fatal(err)
	}
	if res1.LessonsCreated != 4 || res1.Invoice == nil || len(res1.Warnings) == 0 {
		t.Fatalf("unexpected enroll res1 (expected 4 lessons, invoice, curriculum warning): %+v", res1)
	}
	res2, err := st.EnrollStudent(ctx, owner.ID, EnrollStudentInput{
		StudentID: s2.ID, ClassID: cls.ID, ScheduleID: schPagi.ID, StartDate: "2026-12-28",
	})
	if err != nil {
		t.Fatal(err)
	}
	if res2.LessonsCreated != 0 {
		t.Fatalf("second student in same schedule must reuse existing lessons, created=%d", res2.LessonsCreated)
	}

	// 3. Aldi tidak boleh daftar ke Pilihan Jam Sore di kelas yang sama
	if _, err := st.EnrollStudent(ctx, owner.ID, EnrollStudentInput{
		StudentID: s1.ID, ClassID: cls.ID, ScheduleID: schSore.ID, StartDate: "2026-12-28",
	}); err == nil {
		t.Fatal("expected error enrolling same student in second schedule of same class")
	}

	// 4. Daftarkan siswa Privat -> jadwal privat & tagihan terbentuk
	feePriv := 80000
	resPriv, err := st.EnrollStudent(ctx, owner.ID, EnrollStudentInput{
		StudentID: s1.ID, TeacherID: teacher.ID, Name: "Privat Matematika",
		Price: 600000, Total: 4, FeePerSession: &feePriv,
		DaysOfWeek: []int{3}, StartTime: "15:00", DurationMinutes: 60, StartDate: "2026-12-28",
	})
	if err != nil {
		t.Fatal(err)
	}
	if resPriv.LessonsCreated != 4 || resPriv.Invoice == nil || resPriv.Cycle.Service != "PRIVATE" {
		t.Fatalf("unexpected private enroll: %+v", resPriv)
	}

	// 5. Cuti (PAUSED) -> keluar dari sesi mendatang; Aktifkan lagi -> masuk kembali
	if _, err := st.UpdateCycleStatus(ctx, owner.ID, res1.Cycle.ID, CycleStatusInput{Status: "PAUSED"}); err != nil {
		t.Fatal(err)
	}
	if _, err := st.UpdateCycleStatus(ctx, owner.ID, res1.Cycle.ID, CycleStatusInput{Status: "ACTIVE"}); err != nil {
		t.Fatal(err)
	}

	if err := st.MarkInvoicePaid(ctx, owner.ID, res1.Invoice.ID, "Cash", "OK"); err != nil {
		t.Fatal(err)
	}

	// 6. Berhenti semua anggota kelas (REFUND) -> refund prorata & kelas terarsip
	stop1, err := st.UpdateCycleStatus(ctx, owner.ID, res1.Cycle.ID, CycleStatusInput{
		Status: "STOPPED", QuotaAction: "REFUND",
	})
	if err != nil {
		t.Fatal(err)
	}
	if stop1.RefundAmount != 400000 || stop1.ClassArchived {
		t.Fatalf("expected refund 400000 and not yet archived, got %+v", stop1)
	}
	stop2, err := st.UpdateCycleStatus(ctx, owner.ID, res2.Cycle.ID, CycleStatusInput{
		Status: "STOPPED", QuotaAction: "FREEZE",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !stop2.ClassArchived {
		t.Fatalf("expected class to be archived when last member stops: %+v", stop2)
	}
}

func TestTrialDiscountAndCycleFeeRecap(t *testing.T) {
	ctx := context.Background()
	st, owner, teacher := setupStore(t)

	// 1. Buat siswa trial + 1 sesi coba tanpa tagihan
	trialRes, err := st.CreateTrialStudent(ctx, owner.ID, TrialStudentInput{
		Name: "Tono Trial", Level: "SD 5", GuardianName: "Ibu Tono", GuardianPhone: "0819",
		TeacherID: teacher.ID, StartsAt: "2026-12-28T15:00", Location: "Ruang 1",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !trialRes.Student.IsTrial || trialRes.Lesson == nil {
		t.Fatalf("expected trial student with lesson, got %+v", trialRes)
	}

	// 2. Jadi Siswa (daftar kelas dengan diskon Rp 50.000) -> is_trial jadi false, harga bersih 350.000
	cls, err := st.CreateClass(ctx, owner.ID, ClassInput{
		Name: "Matematika", Subject: "Matematika", Service: "GROUP", Location: "Ruang 1",
		Price: 400000, TotalSessions: 1, FeePerSession: 60000,
		Schedules: []CreateClassScheduleInput{
			{Label: "Sore", TeacherID: teacher.ID, DaysOfWeek: []int{1}, StartTime: "15:00"},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	enr, err := st.EnrollStudent(ctx, owner.ID, EnrollStudentInput{
		StudentID: trialRes.Student.ID, ClassID: cls.ID, ScheduleID: cls.Schedules[0].ID,
		StartDate: "2026-12-01", Discount: 50000, DiscountNote: "Kakak-beradik",
	})
	if err != nil {
		t.Fatal(err)
	}
	if enr.Cycle.Price != 350000 || enr.Cycle.Discount != 50000 || enr.Invoice == nil || enr.Invoice.Amount != 350000 {
		t.Fatalf("unexpected discounted enroll: cycle=%+v inv=%+v", enr.Cycle, enr.Invoice)
	}
	detAfter, _ := st.GetStudentDetail(ctx, owner, trialRes.Student.ID)
	if detAfter.Student.IsTrial {
		t.Fatal("expected is_trial to become false after official enrollment")
	}

	// 3. Lunasi & selesaikan 1 sesi -> ListFees harus punya CycleID, CycleName, CycleCompleted=true
	if err := st.MarkInvoicePaid(ctx, owner.ID, enr.Invoice.ID, "Cash", "OK"); err != nil {
		t.Fatal(err)
	}
	lessons, _ := st.ListLessons(ctx, "", "SCHEDULED")
	var targetLessonID string
	for _, l := range lessons {
		if l.ClassID != nil && *l.ClassID == cls.ID {
			targetLessonID = l.ID
		}
	}
	ldet, _ := st.GetLessonDetail(ctx, targetLessonID)
	if err := st.FinalizeAttendance(ctx, owner.ID, targetLessonID, []AttendanceEntry{
		{ParticipationID: ldet.Participants[0].ID, Attendance: "PRESENT"},
	}); err != nil {
		t.Fatal(err)
	}
	fees, err := st.ListFees(ctx, "")
	if err != nil || len(fees) != 1 {
		t.Fatalf("expected 1 fee, got %d err=%v", len(fees), err)
	}
	if fees[0].CycleID != enr.Cycle.ID || !fees[0].CycleCompleted {
		t.Fatalf("expected fee linked to completed cycle, got %+v", fees[0])
	}
}
