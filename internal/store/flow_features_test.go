package store

import (
	"context"
	"testing"

	"bimbel/internal/domain"
)

func mkStudentCycle(t *testing.T, st *SQLiteStore, ownerID, name string) (Student, Cycle) {
	t.Helper()
	ctx := context.Background()
	stu, err := st.CreateStudent(ctx, ownerID, StudentInput{
		Name: name, Level: "SD 5", GuardianName: "Wali " + name, GuardianPhone: "0812",
	})
	if err != nil {
		t.Fatal(err)
	}
	cyc, err := st.CreateCycle(ctx, ownerID, CreateCycleInput{
		StudentID: stu.ID, Name: "Privat 4x", Service: "PRIVATE", Price: 400000, Total: 4,
	})
	if err != nil {
		t.Fatal(err)
	}
	return stu, cyc
}

func TestCreateLessonMultiDay(t *testing.T) {
	ctx := context.Background()
	st, owner, teacher := setupStore(t)
	_, cyc := mkStudentCycle(t, st, owner.ID, "Andi")

	// 14 Des 2026 = Senin. Senin+Kamis selama 2 minggu = 4 sesi.
	created, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Multi", TeacherID: teacher.ID, StartsAt: "2026-12-14T15:00",
		Weeks: 2, DaysOfWeek: []int{4, 1}, CycleIDs: []string{cyc.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(created.Warnings) != 1 {
		t.Fatalf("expected belum-setor warning, got %v", created.Warnings)
	}
	if len(created.Lessons) != 4 {
		t.Fatalf("expected 4 occurrences, got %d", len(created.Lessons))
	}
	for _, l := range created.Lessons {
		if l.SeriesID == nil || *l.SeriesID != *created.Lessons[0].SeriesID {
			t.Fatalf("occurrences must share series_id: %+v", created.Lessons)
		}
	}
	// Urut kronologis: 14, 17, 21, 24 Des (15:00 WIB = 08:00 UTC).
	wantDays := []string{"2026-12-14", "2026-12-17", "2026-12-21", "2026-12-24"}
	for i, want := range wantDays {
		if got := created.Lessons[i].StartsAt[:10]; got != want {
			t.Fatalf("occurrence %d: want %s got %s", i, want, created.Lessons[i].StartsAt)
		}
	}

	// Mulai Rabu 16 Des, hari Senin+Rabu, 2 minggu: Senin minggu pertama
	// (14 Des) dilewati -> 16, 21, 23 Des = 3 sesi.
	created2, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Multi2", TeacherID: teacher.ID, StartsAt: "2026-12-16T10:00",
		Weeks: 2, DaysOfWeek: []int{1, 3}, CycleIDs: []string{cyc.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(created2.Lessons) != 3 {
		t.Fatalf("expected 3 occurrences after skipping past day, got %d", len(created2.Lessons))
	}

	// Bentrok di satu occurrence menggagalkan seluruh seri (atomik).
	before, err := st.ListLessons(ctx, teacher.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Bentrok", TeacherID: teacher.ID, StartsAt: "2026-12-14T15:30",
		Weeks: 2, DaysOfWeek: []int{1, 4}, CycleIDs: []string{cyc.ID},
	}); err == nil {
		t.Fatal("expected conflict to fail whole series")
	}
	after, err := st.ListLessons(ctx, teacher.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	if len(after) != len(before) {
		t.Fatalf("conflicting series must insert nothing: before=%d after=%d", len(before), len(after))
	}

	// Validasi hari.
	for _, days := range [][]int{{7}, {-1}, {1, 1}} {
		if _, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
			Title: "Invalid", TeacherID: teacher.ID, StartsAt: "2027-01-04T15:00",
			Weeks: 1, DaysOfWeek: days, CycleIDs: []string{cyc.ID},
		}); err == nil {
			t.Fatalf("expected daysOfWeek %v to be rejected", days)
		}
	}
}

func TestRenewCycle(t *testing.T) {
	ctx := context.Background()
	st, owner, _ := setupStore(t)
	stu, cyc := mkStudentCycle(t, st, owner.ID, "Andi")
	if err := st.MarkCyclePaid(ctx, owner.ID, cyc.ID, "Transfer", "TRF-1"); err != nil {
		t.Fatal(err)
	}

	res, err := st.RenewCycle(ctx, owner.ID, cyc.ID, RenewCycleInput{
		CreateInvoice: true, DueDate: "2026-12-27",
	})
	if err != nil {
		t.Fatal(err)
	}
	if res.Cycle.ID == cyc.ID || res.Cycle.StudentID != stu.ID ||
		res.Cycle.Name != cyc.Name || res.Cycle.Price != cyc.Price ||
		res.Cycle.Total != cyc.Total || res.Cycle.TeacherPercent != cyc.TeacherPercent ||
		res.Cycle.PaidAt != nil || res.Cycle.UsedSlots != 0 {
		t.Fatalf("renewed cycle mismatch: %+v (old %+v)", res.Cycle, cyc)
	}
	if res.Invoice == nil || res.Invoice.CycleID != res.Cycle.ID ||
		res.Invoice.Amount != cyc.Price || res.Invoice.Status != "UNPAID" {
		t.Fatalf("renew invoice mismatch: %+v", res.Invoice)
	}
	if _, err := st.RenewCycle(ctx, owner.ID, "tidak-ada", RenewCycleInput{}); err == nil {
		t.Fatal("expected renew of unknown cycle to fail")
	}
}

func TestDuplicateLessonOwnerOnlyAndAvailability(t *testing.T) {
	ctx := context.Background()
	st, owner, teacher := setupStore(t)
	other, err := st.CreateTeacher(ctx, owner.ID, CreateTeacherInput{
		Name: "Pak Budi", Email: "budi@bimbel.test", Password: "password123456",
	})
	if err != nil {
		t.Fatal(err)
	}
	_, cyc := mkStudentCycle(t, st, owner.ID, "Andi")

	// Kelola jadwal tetap owner saja: guru buat/ubah/batal/duplikat -> 403.
	if _, err := st.CreateLesson(ctx, teacher.ID, CreateLessonInput{
		Title: "Sesi Sari", TeacherID: teacher.ID, StartsAt: "2026-12-14T15:00",
		CycleIDs: []string{cyc.ID},
	}); !domain.IsForbiddenError(err) {
		t.Fatalf("expected teacher create lesson forbidden, got %v", err)
	}
	created, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Sesi Sari", TeacherID: teacher.ID, StartsAt: "2026-12-14T15:00",
		CycleIDs: []string{cyc.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	lesson := created.Lessons[0]
	if len(created.Warnings) != 1 {
		t.Fatalf("expected belum-setor warning, got %v", created.Warnings)
	}
	if _, err := st.UpdateLesson(ctx, teacher.ID, lesson.ID, UpdateLessonInput{
		Title: "Diubah Sari", TeacherID: teacher.ID, StartsAt: "2026-12-14T16:00",
	}); !domain.IsForbiddenError(err) {
		t.Fatalf("expected teacher update forbidden, got %v", err)
	}
	if err := st.CancelLesson(ctx, teacher.ID, lesson.ID, ""); !domain.IsForbiddenError(err) {
		t.Fatalf("expected teacher cancel forbidden, got %v", err)
	}
	if err := st.AddParticipant(ctx, teacher.ID, lesson.ID, cyc.ID, nil); !domain.IsForbiddenError(err) {
		t.Fatalf("expected teacher add participant forbidden, got %v", err)
	}
	if _, err := st.DuplicateLesson(ctx, teacher.ID, lesson.ID, "2026-12-21T15:00"); !domain.IsForbiddenError(err) {
		t.Fatalf("expected teacher duplicate forbidden, got %v", err)
	}

	// Guru setor jadwal kosong: Senin 13:00-17:00.
	slots, err := st.SetAvailability(ctx, teacher.ID, SetAvailabilityInput{
		Slots: []AvailabilitySlotInput{{DayOfWeek: 1, StartTime: "13:00", EndTime: "17:00"}},
	})
	if err != nil || len(slots) != 1 || slots[0].TeacherID != teacher.ID {
		t.Fatalf("set availability: %+v err=%v", slots, err)
	}
	// Guru tidak boleh mengatur jadwal kosong guru lain.
	if _, err := st.SetAvailability(ctx, teacher.ID, SetAvailabilityInput{
		TeacherID: other.ID,
		Slots:     []AvailabilitySlotInput{{DayOfWeek: 2, StartTime: "13:00", EndTime: "17:00"}},
	}); !domain.IsForbiddenError(err) {
		t.Fatalf("expected set other availability forbidden, got %v", err)
	}
	// Slot tumpang tindih di hari sama ditolak; jam invalid ditolak.
	if _, err := st.SetAvailability(ctx, teacher.ID, SetAvailabilityInput{
		Slots: []AvailabilitySlotInput{
			{DayOfWeek: 1, StartTime: "13:00", EndTime: "15:00"},
			{DayOfWeek: 1, StartTime: "14:00", EndTime: "16:00"},
		},
	}); err == nil {
		t.Fatal("expected overlapping availability to fail")
	}
	if _, err := st.SetAvailability(ctx, teacher.ID, SetAvailabilityInput{
		Slots: []AvailabilitySlotInput{{DayOfWeek: 1, StartTime: "17:00", EndTime: "13:00"}},
	}); err == nil {
		t.Fatal("expected end<=start availability to fail")
	}
	// Owner lihat semua, guru hanya miliknya.
	all, err := st.ListAvailability(ctx, owner)
	if err != nil || len(all) != 1 {
		t.Fatalf("owner availability list: %+v err=%v", all, err)
	}
	own, err := st.ListAvailability(ctx, other)
	if err != nil || len(own) != 0 {
		t.Fatalf("other teacher availability must be empty: %+v err=%v", own, err)
	}
	// Owner boleh mengatur untuk guru mana pun.
	if _, err := st.SetAvailability(ctx, owner.ID, SetAvailabilityInput{
		TeacherID: other.ID,
		Slots:     []AvailabilitySlotInput{{DayOfWeek: 3, StartTime: "09:00", EndTime: "12:00"}},
	}); err != nil {
		t.Fatal(err)
	}

	// Duplikat owner ke Senin 15:00 (di dalam availability) -> tanpa warning,
	// peserta tersalin.
	dup, err := st.DuplicateLesson(ctx, owner.ID, lesson.ID, "2026-12-21T15:00")
	if err != nil {
		t.Fatal(err)
	}
	if dup.Lesson.TeacherID != teacher.ID || dup.Lesson.Status != "SCHEDULED" ||
		dup.Lesson.ParticipantCount != 1 || len(dup.Warnings) != 0 {
		t.Fatalf("duplicate mismatch: %+v", dup)
	}
	detail, err := st.GetLessonDetail(ctx, dup.Lesson.ID)
	if err != nil || len(detail.Participants) != 1 || detail.Participants[0].CycleID != cyc.ID {
		t.Fatalf("duplicate participants: %+v err=%v", detail.Participants, err)
	}
	// Di luar availability (Senin 19:00) tetap dibuat tapi ada warning.
	outside, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Malam", TeacherID: teacher.ID, StartsAt: "2026-12-28T19:00",
		CycleIDs: []string{cyc.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(outside.Warnings) != 1 {
		t.Fatalf("expected outside-availability warning, got %v", outside.Warnings)
	}
	// Update ke luar availability juga warning, tidak diblokir.
	warnings, err := st.UpdateLesson(ctx, owner.ID, dup.Lesson.ID, UpdateLessonInput{
		Title: "Sesi Sari", TeacherID: teacher.ID, StartsAt: "2026-12-21T19:00",
	})
	if err != nil || len(warnings) != 1 {
		t.Fatalf("update warnings: %v err=%v", warnings, err)
	}
	// Duplikat ke waktu bentrok ditolak.
	if _, err := st.DuplicateLesson(ctx, owner.ID, lesson.ID, "2026-12-14T15:30"); err == nil {
		t.Fatal("expected duplicate conflict to fail")
	}
}

func TestBulkClassMembersAndUpdatePackage(t *testing.T) {
	ctx := context.Background()
	st, owner, _ := setupStore(t)
	cls, err := st.CreateClass(ctx, owner.ID, ClassInput{
		Name: "Matematika SD", Subject: "Matematika", Service: "GROUP", Location: "Ruang 1",
	})
	if err != nil {
		t.Fatal(err)
	}
	s1, _ := mkStudentCycle(t, st, owner.ID, "Andi")
	s2, _ := mkStudentCycle(t, st, owner.ID, "Bina")
	s3, _ := mkStudentCycle(t, st, owner.ID, "Citra")

	res, err := st.AddClassMembersBulk(ctx, owner.ID, cls.ID, []string{s1.ID, s2.ID, s1.ID})
	if err != nil {
		t.Fatal(err)
	}
	if res.Added != 2 || res.Skipped != 0 {
		t.Fatalf("bulk first: %+v", res)
	}
	// Idempotent: yang sudah anggota dilewati.
	res, err = st.AddClassMembersBulk(ctx, owner.ID, cls.ID, []string{s1.ID, s2.ID, s3.ID})
	if err != nil {
		t.Fatal(err)
	}
	if res.Added != 1 || res.Skipped != 2 {
		t.Fatalf("bulk second: %+v", res)
	}
	if _, err := st.AddClassMembersBulk(ctx, owner.ID, cls.ID, []string{"tidak-ada"}); err == nil {
		t.Fatal("expected unknown student to fail bulk")
	}

	pkg, err := st.CreatePackage(ctx, owner.ID, PackageInput{
		Name: "Grup 8x", Service: "GROUP", Price: 600000, Total: 8,
	})
	if err != nil {
		t.Fatal(err)
	}
	inactive := false
	upd, err := st.UpdatePackage(ctx, owner.ID, pkg.ID, PackageInput{
		Name: "Grup 8x Baru", Service: "GROUP", Price: 650000, Total: 8, Active: &inactive,
	})
	if err != nil {
		t.Fatal(err)
	}
	if upd.Active || upd.Price != 650000 || upd.Name != "Grup 8x Baru" {
		t.Fatalf("updated package mismatch: %+v", upd)
	}
	// Template nonaktif tetap terdaftar tapi tidak bisa dipakai cycle baru.
	pkgs, err := st.ListPackages(ctx)
	if err != nil || len(pkgs) != 1 || pkgs[0].Active {
		t.Fatalf("inactive package must stay listed: %+v err=%v", pkgs, err)
	}
	if _, err := st.CreateCycle(ctx, owner.ID, CreateCycleInput{
		StudentID: s1.ID, TemplateID: pkg.ID,
	}); err == nil {
		t.Fatal("expected inactive template to be rejected for new cycle")
	}
}

func TestDeleteLesson(t *testing.T) {
	ctx := context.Background()
	st, owner, teacher := setupStore(t)
	_, cyc := mkStudentCycle(t, st, owner.ID, "Budi")
	if err := st.MarkCyclePaid(ctx, owner.ID, cyc.ID, "Cash", "TEST"); err != nil {
		t.Fatal(err)
	}

	created, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Sesi Hapus", TeacherID: teacher.ID, StartsAt: "2026-12-01T15:00",
		Weeks: 3, CycleIDs: []string{cyc.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(created.Lessons) != 3 {
		t.Fatalf("expected 3 lessons, got %d", len(created.Lessons))
	}

	// Non-owner dilarang hapus
	if err := st.DeleteLesson(ctx, teacher.ID, created.Lessons[0].ID); err == nil {
		t.Fatal("expected non-owner delete to fail")
	}

	// Hapus sesi SCHEDULED (dengan peserta belum diabsen) harus berhasil
	if err := st.DeleteLesson(ctx, owner.ID, created.Lessons[0].ID); err != nil {
		t.Fatalf("delete scheduled lesson failed: %v", err)
	}

	// Cancel lalu hapus sesi CANCELLED harus berhasil
	if err := st.CancelLesson(ctx, owner.ID, created.Lessons[1].ID, "Kelebihan jadwal"); err != nil {
		t.Fatal(err)
	}
	if err := st.DeleteLesson(ctx, owner.ID, created.Lessons[1].ID); err != nil {
		t.Fatalf("delete cancelled lesson failed: %v", err)
	}

	// Sesi yang sudah difinalisasi / COMPLETED tidak boleh dihapus
	detail, err := st.GetLessonDetail(ctx, created.Lessons[2].ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := st.FinalizeAttendance(ctx, owner.ID, created.Lessons[2].ID, []AttendanceEntry{
		{ParticipationID: detail.Participants[0].ID, Attendance: "PRESENT"},
	}); err != nil {
		t.Fatal(err)
	}
	if err := st.DeleteLesson(ctx, owner.ID, created.Lessons[2].ID); err == nil {
		t.Fatal("expected completed lesson delete to fail")
	}

	// Pastikan hanya 1 sesi tersisa dan hanya 1 slot yang terpakai (dari sesi yang COMPLETED)
	lessons, err := st.ListLessons(ctx, "", "")
	if err != nil {
		t.Fatal(err)
	}
	if len(lessons) != 1 || lessons[0].ID != created.Lessons[2].ID {
		t.Fatalf("unexpected remaining lessons: %+v", lessons)
	}
}

func TestKoreksiAturan23Des(t *testing.T) {
	ctx := context.Background()
	st, owner, teacher1 := setupStore(t)

	teacher2, err := st.CreateTeacher(ctx, owner.ID, CreateTeacherInput{
		Name: "Guru Pengganti", Email: "pengganti@bimbel.local", Password: "passwordpanjang123",
	})
	if err != nil {
		t.Fatal(err)
	}

	sGroup, err := st.CreateStudent(ctx, owner.ID, StudentInput{
		Name: "Siswa Grup", Level: "SD 5", GuardianName: "Wali Grup", GuardianPhone: "0811",
	})
	if err != nil {
		t.Fatal(err)
	}
	fee50 := 50000
	cycGroup, err := st.CreateCycle(ctx, owner.ID, CreateCycleInput{
		StudentID: sGroup.ID, Name: "Grup 4x", Service: "GROUP", Price: 400000, Total: 4, FeePerSession: &fee50,
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := st.MarkCyclePaid(ctx, owner.ID, cycGroup.ID, "Cash", "G1"); err != nil {
		t.Fatal(err)
	}

	sPriv, cycPriv := mkStudentCycle(t, st, owner.ID, "Siswa Privat")
	if err := st.MarkCyclePaid(ctx, owner.ID, cycPriv.ID, "Cash", "P1"); err != nil {
		t.Fatal(err)
	}

	// Siklus dengan honor Rp 0 tidak boleh membuat baris di fees
	sZero, err := st.CreateStudent(ctx, owner.ID, StudentInput{
		Name: "Siswa Nol", Level: "SD 5", GuardianName: "Wali Nol", GuardianPhone: "0813",
	})
	if err != nil {
		t.Fatal(err)
	}
	fee0 := 0
	cycZero, err := st.CreateCycle(ctx, owner.ID, CreateCycleInput{
		StudentID: sZero.ID, Name: "Privat Nol", Service: "PRIVATE", Price: 100000, Total: 2, FeePerSession: &fee0,
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := st.MarkCyclePaid(ctx, owner.ID, cycZero.ID, "Cash", "Z1"); err != nil {
		t.Fatal(err)
	}

	// 1. Siswa GROUP absen tidak mendapat makeup; siswa PRIVATE absen (notifiedAt jauh sebelumnya) mendapat makeup.
	res1, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Sesi Makeup Cek", TeacherID: teacher1.ID, StartsAt: "2026-12-01T15:00",
		Weeks: 1, CycleIDs: []string{cycGroup.ID, cycPriv.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	det1, err := st.GetLessonDetail(ctx, res1.Lessons[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	notice := "2026-11-30T10:00"
	var entries1 []AttendanceEntry
	for _, p := range det1.Participants {
		entries1 = append(entries1, AttendanceEntry{
			ParticipationID: p.ID, Attendance: "ABSENT", NotifiedAt: &notice, AbsenceReason: "Izin sakit",
		})
	}
	if err := st.FinalizeAttendance(ctx, owner.ID, res1.Lessons[0].ID, entries1); err != nil {
		t.Fatal(err)
	}

	groupDetail, err := st.GetStudentDetail(ctx, owner, sGroup.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(groupDetail.Makeups) != 0 {
		t.Fatalf("GROUP student should not get makeup, got %d", len(groupDetail.Makeups))
	}
	privDetail, err := st.GetStudentDetail(ctx, owner, sPriv.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(privDetail.Makeups) != 1 {
		t.Fatalf("PRIVATE student should get 1 makeup, got %d", len(privDetail.Makeups))
	}

	// 2. FinishLesson dengan ActualTeacherID = teacher2 menghasilkan honor milik teacher2,
	//    dan peserta dengan fee Rp 0 tidak membentuk baris honor.
	res2, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Sesi Pengganti Guru", TeacherID: teacher1.ID, StartsAt: "2026-12-02T15:00",
		Weeks: 1, CycleIDs: []string{cycGroup.ID, cycZero.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	det2, err := st.GetLessonDetail(ctx, res2.Lessons[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	var entries2 []AttendanceEntry
	var reports2 []FinishReportInput
	for _, p := range det2.Participants {
		entries2 = append(entries2, AttendanceEntry{ParticipationID: p.ID, Attendance: "PRESENT"})
		reports2 = append(reports2, FinishReportInput{
			ParticipationID: p.ID, Topic: "Aljabar", Progress: "Paham dengan baik", Understanding: "Baik",
		})
	}
	if _, err := st.FinishLesson(ctx, owner.ID, res2.Lessons[0].ID, FinishLessonInput{
		Entries: entries2, Reports: reports2, ActualTeacherID: teacher2.ID,
	}); err != nil {
		t.Fatal(err)
	}

	det2After, err := st.GetLessonDetail(ctx, res2.Lessons[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	if det2After.Lesson.TeacherID != teacher2.ID {
		t.Fatalf("expected lesson teacher_id=%s, got %s", teacher2.ID, det2After.Lesson.TeacherID)
	}
	fees, err := st.ListFees(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	if len(fees) != 1 {
		t.Fatalf("expected exactly 1 fee (zero-fee excluded), got %d: %+v", len(fees), fees)
	}
	if fees[0].TeacherID != teacher2.ID || fees[0].Amount != 50000 {
		t.Fatalf("expected fee for teacher2 amount 50000, got %+v", fees[0])
	}
}

func TestHolidayCancelAndTransferTeacher(t *testing.T) {
	ctx := context.Background()
	st, owner, teacher1 := setupStore(t)

	teacher2, err := st.CreateTeacher(ctx, owner.ID, CreateTeacherInput{
		Name: "Guru Baru", Email: "baru@bimbel.local", Password: "passwordpanjang123",
	})
	if err != nil {
		t.Fatal(err)
	}

	_, cyc := mkStudentCycle(t, st, owner.ID, "Citra")
	if err := st.MarkCyclePaid(ctx, owner.ID, cyc.ID, "Cash", "C1"); err != nil {
		t.Fatal(err)
	}

	// Buat 3 sesi: 1 Des (COMPLETED), 10 Des (SCHEDULED -> diliburkan), 17 Des (SCHEDULED -> dipindah)
	lPast, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Sesi Lalu", TeacherID: teacher1.ID, StartsAt: "2026-12-01T15:00", Weeks: 1, CycleIDs: []string{cyc.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	detPast, err := st.GetLessonDetail(ctx, lPast.Lessons[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := st.FinalizeAttendance(ctx, owner.ID, lPast.Lessons[0].ID, []AttendanceEntry{
		{ParticipationID: detPast.Participants[0].ID, Attendance: "PRESENT"},
	}); err != nil {
		t.Fatal(err)
	}

	lHol, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Sesi Libur", TeacherID: teacher1.ID, StartsAt: "2026-12-10T15:00", Weeks: 1, CycleIDs: []string{cyc.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	lMove, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Sesi Pindah", TeacherID: teacher1.ID, StartsAt: "2026-12-17T15:00", Weeks: 1, CycleIDs: []string{cyc.ID},
	})
	if err != nil {
		t.Fatal(err)
	}

	// 1. Liburkan rentang 9–11 Des 2026 -> hanya Sesi Libur yang dibatalkan
	cancelled, err := st.CancelLessonsByDateRange(ctx, owner.ID, HolidayCancelInput{
		StartDate: "2026-12-09", EndDate: "2026-12-11", Reason: "Libur Nasional",
	})
	if err != nil || cancelled.Cancelled != 1 {
		t.Fatalf("expected 1 cancelled, got %+v err=%v", cancelled, err)
	}
	detHol, _ := st.GetLessonDetail(ctx, lHol.Lessons[0].ID)
	if detHol.Lesson.Status != "CANCELLED" || detHol.Lesson.CancellationReason == nil || *detHol.Lesson.CancellationReason != "Libur Nasional" {
		t.Fatalf("unexpected holiday lesson state: %+v", detHol.Lesson)
	}

	// 2. Buat sesi bentrok di teacher2 pada 17 Des 15:00 -> TransferTeacherLessons harus ditolak
	conflict, err := st.CreateLesson(ctx, owner.ID, CreateLessonInput{
		Title: "Bentrok", TeacherID: teacher2.ID, StartsAt: "2026-12-17T15:00", Weeks: 1,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.TransferTeacherLessons(ctx, owner.ID, teacher1.ID, TransferLessonsInput{
		ToTeacherID: teacher2.ID, Deactivate: true,
	}); err == nil {
		t.Fatal("expected conflict error when transferring overlapping lesson")
	}

	// Hapus sesi bentrok, lalu transfer harus berhasil dan menonaktifkan teacher1
	if err := st.DeleteLesson(ctx, owner.ID, conflict.Lessons[0].ID); err != nil {
		t.Fatal(err)
	}
	transferred, err := st.TransferTeacherLessons(ctx, owner.ID, teacher1.ID, TransferLessonsInput{
		ToTeacherID: teacher2.ID, Deactivate: true,
	})
	if err != nil || transferred != 1 {
		t.Fatalf("expected 1 transferred, got %d err=%v", transferred, err)
	}

	detMove, _ := st.GetLessonDetail(ctx, lMove.Lessons[0].ID)
	if detMove.Lesson.TeacherID != teacher2.ID {
		t.Fatalf("expected moved lesson teacher=%s, got %s", teacher2.ID, detMove.Lesson.TeacherID)
	}
	detPastAfter, _ := st.GetLessonDetail(ctx, lPast.Lessons[0].ID)
	if detPastAfter.Lesson.TeacherID != teacher1.ID {
		t.Fatalf("completed lesson must stay on teacher1, got %s", detPastAfter.Lesson.TeacherID)
	}
	users, _ := st.ListUsers(ctx, owner)
	for _, u := range users {
		if u.ID == teacher1.ID && u.Active {
			t.Fatal("expected teacher1 to be deactivated")
		}
	}
}
