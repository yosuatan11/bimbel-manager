package store

import (
	"context"
	"testing"
	"time"
)

// Jenjang TK adalah jenjang paling awal sebelum SD: siswa TK bisa dibuat,
// dimasukkan ke kelas, dan tampil dengan level TK di daftar siswa & anggota.
func TestStudentLevelTK(t *testing.T) {
	ctx := context.Background()
	st, owner, teacher := setupStore(t)

	stu, err := st.CreateStudent(ctx, owner.ID, StudentInput{
		Name: "Citra", Level: "TK", GuardianName: "Ibu Citra", GuardianPhone: "0813",
	})
	if err != nil {
		t.Fatal(err)
	}
	if stu.Level != "TK" {
		t.Fatalf("expected level TK, got %q", stu.Level)
	}

	cls, err := st.CreateClass(ctx, owner.ID, ClassInput{
		Name: "Calistung", Subject: "Calistung", Service: "GROUP", Location: "Ruang 1",
		Price: 300000, TotalSessions: 4, FeePerSession: 40000,
		Schedules: []CreateClassScheduleInput{
			{Label: "Pagi", TeacherID: teacher.ID, DaysOfWeek: []int{1}, StartTime: "08:00", DurationMinutes: 45, Capacity: 8},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.EnrollStudent(ctx, owner.ID, EnrollStudentInput{
		StudentID: stu.ID, ClassID: cls.ID, ScheduleID: cls.Schedules[0].ID, StartDate: nextWeekdayYMD(time.Monday),
	}); err != nil {
		t.Fatal(err)
	}

	students, err := st.ListStudents(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, s := range students {
		if s.ID == stu.ID && s.Level == "TK" {
			found = true
		}
	}
	if !found {
		t.Fatal("TK student not shown in student list")
	}

	members, err := st.ListClassMembers(ctx, owner, cls.ID)
	if err != nil {
		t.Fatal(err)
	}
	found = false
	for _, m := range members {
		if m.StudentID == stu.ID && m.Level == "TK" && m.Active {
			found = true
		}
	}
	if !found {
		t.Fatalf("TK student not shown as active class member: %+v", members)
	}

	// Edit siswa tetap menerima TK.
	if err := st.UpdateStudent(ctx, owner.ID, stu.ID, StudentInput{
		Name: "Citra", Level: "TK", GuardianName: "Ibu Citra", GuardianPhone: "0813",
	}); err != nil {
		t.Fatal(err)
	}
}
