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
