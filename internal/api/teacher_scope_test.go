package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sort"
	"testing"
	"time"

	"bimbel/internal/store"
)

// TestTeacherClassListScope memastikan daftar Kelas untuk akun GURU hanya
// berisi kelas yang dia ajar: guru di Pilihan Jam aktif, guru siklus aktif,
// atau pengampu sesi mendatang/terjadwal (termasuk pengganti). Kelas yang
// hanya pernah diajar di masa lalu tidak tampil. Owner/Admin melihat semua.
// Anggota kelas orang lain ditolak 403 untuk guru.
func TestTeacherClassListScope(t *testing.T) {
	t.Setenv("OWNER_PASSWORD", "owner-password-123")
	t.Setenv("PARENT_LINK_SECRET", "test-parent-link-secret-0123456789")
	st, err := store.NewSQLiteStore(filepath.Join(t.TempDir(), "class_scope_test.db"))
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	defer st.Close()
	srv := httptest.NewServer(NewRouter(st))
	defer srv.Close()

	owner := newClient(t, srv.URL)
	if code, _ := owner.do("POST", "/api/auth/login", map[string]string{
		"email": "owner@bimbel.local", "password": "owner-password-123",
	}); code != http.StatusOK {
		t.Fatalf("owner login status=%d", code)
	}

	mkUser := func(name, email, role string) store.User {
		t.Helper()
		code, raw := owner.do("POST", "/api/users", map[string]string{
			"name": name, "email": email, "password": "password123456", "role": role,
		})
		if code != http.StatusCreated && code != http.StatusOK {
			t.Fatalf("create user %s status=%d body=%s", email, code, raw)
		}
		var u store.User
		if err := json.Unmarshal(raw, &u); err != nil || u.ID == "" {
			t.Fatalf("create user %s: %v body=%s", email, err, raw)
		}
		return u
	}
	teacherA := mkUser("Guru A", "a@bimbel.test", "TEACHER")
	teacherB := mkUser("Guru B", "b@bimbel.test", "TEACHER")
	mkUser("Admin Uji", "admin@bimbel.test", "ADMIN")

	mkClass := func(name, scheduleTeacherID string) store.ClassGroup {
		t.Helper()
		code, raw := owner.do("POST", "/api/classes", map[string]any{
			"name": name, "subject": "Matematika", "service": "GROUP", "location": "R1",
			"price": 200000, "totalSessions": 4,
			"schedules": []map[string]any{
				{"label": "Sore", "teacherId": scheduleTeacherID, "daysOfWeek": []int{1, 3}, "startTime": "15:00"},
			},
		})
		if code != http.StatusCreated {
			t.Fatalf("create class %s status=%d body=%s", name, code, raw)
		}
		var c store.ClassGroup
		if err := json.Unmarshal(raw, &c); err != nil || c.ID == "" {
			t.Fatalf("create class %s: %v body=%s", name, err, raw)
		}
		return c
	}

	// Kelas A: Pilihan Jam diajar Guru A. Kelas B: Pilihan Jam Guru B.
	classA := mkClass("Kelas A", teacherA.ID)
	classB := mkClass("Kelas B", teacherB.ID)
	// Kelas Pengganti: Pilihan Jam Guru B, tetapi Guru A terjadwal mengajar
	// sesi mendatang (pengganti) di kelas ini.
	classSub := mkClass("Kelas Pengganti", teacherB.ID)
	// Kelas Lama: Pilihan Jam Guru B; Guru A hanya pernah mengajar sesi yang
	// sudah selesai di masa lalu -> tidak boleh tampil untuk Guru A.
	classOld := mkClass("Kelas Lama", teacherB.ID)
	// Kelas Siklus: Pilihan Jam Guru B, tetapi ada siklus aktif atas nama
	// Guru A di kelas ini.
	classCycle := mkClass("Kelas Siklus", teacherB.ID)

	now := time.Now().UTC()
	insertLesson := func(id, classID, teacherID, status string, start time.Time) {
		t.Helper()
		_, err := st.DB().Exec(
			`INSERT INTO lessons (id, title, class_id, teacher_id, starts_at, ends_at, location, status, version, created_at)
			 VALUES (?, 'Sesi Uji', ?, ?, ?, ?, 'R1', ?, 0, ?)`,
			id, classID, teacherID,
			start.Format(time.RFC3339Nano), start.Add(time.Hour).Format(time.RFC3339Nano),
			status, now.Format(time.RFC3339Nano))
		if err != nil {
			t.Fatalf("insert lesson %s: %v", id, err)
		}
	}
	insertLesson("lesson-sub-a", classSub.ID, teacherA.ID, "SCHEDULED", now.Add(24*time.Hour))
	insertLesson("lesson-old-a", classOld.ID, teacherA.ID, "COMPLETED", now.Add(-7*24*time.Hour))
	// Sesi mendatang Guru B di Kelas A tidak mengubah kepemilikan Kelas A.
	insertLesson("lesson-sub-b", classA.ID, teacherB.ID, "SCHEDULED", now.Add(48*time.Hour))

	// Siklus aktif Guru A di Kelas Siklus (siswa dummy untuk FK).
	if _, err := st.DB().Exec(
		`INSERT INTO students (id, name, level, guardian_name, guardian_phone, active, created_at)
		 VALUES ('student-scope', 'Siswa Uji', 'SD 5', 'Wali Uji', '0800', 1, ?)`,
		now.Format(time.RFC3339Nano)); err != nil {
		t.Fatalf("insert student: %v", err)
	}
	if _, err := st.DB().Exec(
		`INSERT INTO cycles (id, student_id, name, service, price, total, teacher_percent, fee_per_session,
		                     max_makeups, min_notice_hours, makeup_absence_policy, starts_at, created_at,
		                     class_id, teacher_id, status)
		 VALUES ('cycle-scope', 'student-scope', 'Siklus Uji', 'GROUP', 200000, 4, 0, 0,
		         2, 3, 'REOPEN', ?, ?, ?, ?, 'ACTIVE')`,
		now.Format(time.RFC3339Nano), now.Format(time.RFC3339Nano), classCycle.ID, teacherA.ID); err != nil {
		t.Fatalf("insert cycle: %v", err)
	}

	login := func(email string) *apiClient {
		t.Helper()
		c := newClient(t, srv.URL)
		if code, raw := c.do("POST", "/api/auth/login", map[string]string{
			"email": email, "password": "password123456",
		}); code != http.StatusOK {
			t.Fatalf("login %s status=%d body=%s", email, code, raw)
		}
		return c
	}
	classNames := func(c *apiClient) []string {
		t.Helper()
		code, raw := c.do("GET", "/api/classes", nil)
		if code != http.StatusOK {
			t.Fatalf("GET /api/classes status=%d body=%s", code, raw)
		}
		var classes []store.ClassGroup
		if err := json.Unmarshal(raw, &classes); err != nil {
			t.Fatalf("decode classes: %v body=%s", err, raw)
		}
		names := []string{}
		for _, cl := range classes {
			names = append(names, cl.Name)
		}
		sort.Strings(names)
		return names
	}
	assertNames := func(who string, got, want []string) {
		t.Helper()
		sort.Strings(want)
		if len(got) != len(want) {
			t.Fatalf("%s classes=%v, want %v", who, got, want)
		}
		for i := range want {
			if got[i] != want[i] {
				t.Fatalf("%s classes=%v, want %v", who, got, want)
			}
		}
	}

	clientA := login("a@bimbel.test")
	clientB := login("b@bimbel.test")
	clientAdmin := login("admin@bimbel.test")

	// Guru A: kelasnya sendiri + kelas pengganti terjadwal + kelas siklus
	// aktifnya; BUKAN Kelas B dan BUKAN Kelas Lama (hanya pernah diajar).
	assertNames("teacherA", classNames(clientA),
		[]string{"Kelas A", "Kelas Pengganti", "Kelas Siklus"})
	// Guru B: semua kelas ber-Pilihan-Jam dirinya + Kelas A (sesi pengganti
	// mendatang di sana).
	assertNames("teacherB", classNames(clientB),
		[]string{"Kelas A", "Kelas B", "Kelas Lama", "Kelas Pengganti", "Kelas Siklus"})
	// Owner & Admin: semua kelas.
	all := []string{"Kelas A", "Kelas B", "Kelas Lama", "Kelas Pengganti", "Kelas Siklus"}
	assertNames("owner", classNames(owner), append([]string{}, all...))
	assertNames("admin", classNames(clientAdmin), append([]string{}, all...))

	// Detail/anggota: guru boleh kelasnya, ditolak 403 untuk kelas orang lain
	// (termasuk kelas lama yang pernah diajar dan id yang tidak ada).
	if code, raw := clientA.do("GET", "/api/classes/"+classA.ID+"/members", nil); code != http.StatusOK {
		t.Fatalf("teacherA members own class status=%d body=%s", code, raw)
	}
	if code, raw := clientA.do("GET", "/api/classes/"+classSub.ID+"/members", nil); code != http.StatusOK {
		t.Fatalf("teacherA members substitute class status=%d body=%s", code, raw)
	}
	for _, id := range []string{classB.ID, classOld.ID, "kelas-tidak-ada"} {
		if code, raw := clientA.do("GET", "/api/classes/"+id+"/members", nil); code != http.StatusForbidden {
			t.Fatalf("teacherA members class %s status=%d, want 403 body=%s", id, code, raw)
		}
	}
	if code, raw := owner.do("GET", "/api/classes/"+classB.ID+"/members", nil); code != http.StatusOK {
		t.Fatalf("owner members status=%d body=%s", code, raw)
	}
	if code, raw := clientAdmin.do("GET", "/api/classes/"+classB.ID+"/members", nil); code != http.StatusOK {
		t.Fatalf("admin members status=%d body=%s", code, raw)
	}

	// Flow guru yang sah tidak rusak: sesi mendatangnya tetap terlihat.
	code, raw := clientA.do("GET", "/api/lessons?status=SCHEDULED", nil)
	if code != http.StatusOK {
		t.Fatalf("teacherA lessons status=%d body=%s", code, raw)
	}
	var lessons []store.Lesson
	if err := json.Unmarshal(raw, &lessons); err != nil {
		t.Fatalf("decode lessons: %v", err)
	}
	foundSub := false
	for _, l := range lessons {
		if l.ID == "lesson-sub-a" {
			foundSub = true
		}
		if l.TeacherID != teacherA.ID {
			t.Fatalf("teacherA saw another teacher's lesson: %+v", l)
		}
	}
	if !foundSub {
		t.Fatalf("teacherA scheduled substitute lesson missing: %+v", lessons)
	}
}

// TestTeacherStudentAndReportScope memastikan daftar Siswa guru hanya siswa
// yang dia ajar (kelas/pilihan jamnya, privatnya, sesi pengganti mendatang),
// detail siswa orang lain ditolak 403, dan Laporan guru hanya miliknya
// (author atau guru sesi). Owner/Admin melihat semua.
func TestTeacherStudentAndReportScope(t *testing.T) {
	t.Setenv("OWNER_PASSWORD", "owner-password-123")
	t.Setenv("PARENT_LINK_SECRET", "test-parent-link-secret-0123456789")
	st, err := store.NewSQLiteStore(filepath.Join(t.TempDir(), "student_report_scope_test.db"))
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	defer st.Close()
	srv := httptest.NewServer(NewRouter(st))
	defer srv.Close()

	owner := newClient(t, srv.URL)
	if code, _ := owner.do("POST", "/api/auth/login", map[string]string{
		"email": "owner@bimbel.local", "password": "owner-password-123",
	}); code != http.StatusOK {
		t.Fatalf("owner login status=%d", code)
	}
	mkUser := func(name, email, role string) store.User {
		t.Helper()
		code, raw := owner.do("POST", "/api/users", map[string]string{
			"name": name, "email": email, "password": "password123456", "role": role,
		})
		if code != http.StatusCreated && code != http.StatusOK {
			t.Fatalf("create user %s status=%d body=%s", email, code, raw)
		}
		var u store.User
		if err := json.Unmarshal(raw, &u); err != nil || u.ID == "" {
			t.Fatalf("create user %s: %v body=%s", email, err, raw)
		}
		return u
	}
	teacherA := mkUser("Guru A", "a@bimbel.test", "TEACHER")
	teacherB := mkUser("Guru B", "b@bimbel.test", "TEACHER")
	mkUser("Admin Uji", "admin@bimbel.test", "ADMIN")

	now := time.Now().UTC()
	db := st.DB()
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := db.Exec(query, args...); err != nil {
			t.Fatalf("exec %s: %v", query, err)
		}
	}
	// Kelas A (Pilihan Jam Guru A) dan Kelas B (Pilihan Jam Guru B).
	for _, c := range []struct{ id, name, teacher string }{
		{"cls-a", "Kelas A", teacherA.ID},
		{"cls-b", "Kelas B", teacherB.ID},
	} {
		exec(`INSERT INTO class_groups (id, name, subject, service, location, active)
		      VALUES (?, ?, 'Matematika', 'GROUP', 'R1', 1)`, c.id, c.name)
		exec(`INSERT INTO class_schedules (id, class_id, label, teacher_id, days_of_week, start_time, duration_minutes, capacity, active, created_at)
		      VALUES (?, ?, 'Sore', ?, '1,3', '15:00', 60, 10, 1, ?)`,
			"sch-"+c.id, c.id, c.teacher, now.Format(time.RFC3339Nano))
	}
	// Siswa: kelas A, kelas B, privat A, privat B, pengganti (sesi mendatang
	// Guru A di Kelas B), lama (hanya sesi selesai Guru A), nonaktif milik A.
	students := []struct {
		id, name string
		active   int
	}{
		{"stu-a", "Siswa Kelas A", 1},
		{"stu-b", "Siswa Kelas B", 1},
		{"stu-priv-a", "Siswa Privat A", 1},
		{"stu-priv-b", "Siswa Privat B", 1},
		{"stu-sub", "Siswa Pengganti", 1},
		{"stu-old", "Siswa Lama", 1},
		{"stu-inactive", "Siswa Nonaktif A", 0},
	}
	for _, s := range students {
		exec(`INSERT INTO students (id, name, level, guardian_name, guardian_phone, active, created_at)
		      VALUES (?, ?, 'SD 5', 'Wali', '0800', ?, ?)`,
			s.id, s.name, s.active, now.Format(time.RFC3339Nano))
	}
	member := func(id, classID, scheduleID, studentID string) {
		exec(`INSERT INTO memberships (id, class_id, schedule_id, student_id, status, active)
		      VALUES (?, ?, ?, ?, 'ACTIVE', 1)`, id, classID, scheduleID, studentID)
	}
	member("mem-a", "cls-a", "sch-cls-a", "stu-a")
	member("mem-b", "cls-b", "sch-cls-b", "stu-b")
	member("mem-sub", "cls-b", "sch-cls-b", "stu-sub")
	member("mem-inactive", "cls-a", "sch-cls-a", "stu-inactive")

	cycle := func(id, studentID, teacherID, service, status string, classID any) {
		exec(`INSERT INTO cycles (id, student_id, name, service, price, total, teacher_percent, fee_per_session,
		                          max_makeups, min_notice_hours, makeup_absence_policy, starts_at, created_at,
		                          class_id, teacher_id, status)
		      VALUES (?, ?, 'Paket Uji', ?, 200000, 4, 0, 0, 2, 3, 'REOPEN', ?, ?, ?, ?, ?)`,
			id, studentID, service, now.Format(time.RFC3339Nano), now.Format(time.RFC3339Nano),
			classID, teacherID, status)
	}
	cycle("cyc-a", "stu-a", teacherA.ID, "GROUP", "ACTIVE", "cls-a")
	cycle("cyc-b", "stu-b", teacherB.ID, "GROUP", "ACTIVE", "cls-b")
	cycle("cyc-priv-a", "stu-priv-a", teacherA.ID, "PRIVATE", "ACTIVE", nil)
	cycle("cyc-priv-b", "stu-priv-b", teacherB.ID, "PRIVATE", "ACTIVE", nil)
	cycle("cyc-sub", "stu-sub", teacherB.ID, "GROUP", "ACTIVE", "cls-b")
	cycle("cyc-old", "stu-old", teacherA.ID, "PRIVATE", "STOPPED", nil)

	lesson := func(id, classID any, teacherID, status string, start time.Time) {
		exec(`INSERT INTO lessons (id, title, class_id, teacher_id, starts_at, ends_at, location, status, version, created_at)
		      VALUES (?, 'Sesi Uji', ?, ?, ?, ?, 'R1', ?, 0, ?)`,
			id, classID, teacherID, start.Format(time.RFC3339Nano),
			start.Add(time.Hour).Format(time.RFC3339Nano), status, now.Format(time.RFC3339Nano))
	}
	part := func(id, lessonID, cycleID, attendance any) {
		exec(`INSERT INTO participations (id, lesson_id, cycle_id, attendance)
		      VALUES (?, ?, ?, ?)`,
			id, lessonID, cycleID, attendance)
	}
	// Sesi pengganti mendatang Guru A untuk Siswa Pengganti (Kelas B).
	lesson("les-sub", "cls-b", teacherA.ID, "SCHEDULED", now.Add(24*time.Hour))
	part("part-sub", "les-sub", "cyc-sub", nil)
	// Sesi selesai lama Guru A untuk Siswa Lama.
	lesson("les-old", nil, teacherA.ID, "COMPLETED", now.Add(-7*24*time.Hour))
	part("part-old", "les-old", "cyc-old", "PRESENT")
	// Sesi selesai Guru A (Siswa Kelas A) dan Guru B (Siswa Kelas B) untuk laporan.
	lesson("les-a", "cls-a", teacherA.ID, "COMPLETED", now.Add(-2*time.Hour))
	part("part-a", "les-a", "cyc-a", "PRESENT")
	lesson("les-b", "cls-b", teacherB.ID, "COMPLETED", now.Add(-2*time.Hour))
	part("part-b", "les-b", "cyc-b", "PRESENT")
	// Laporan: milik A (author A), milik B (author B), dan laporan author A
	// pada sesi yang gurunya kini B (author tetap pemiliknya).
	report := func(id, partID, authorID, topic string) {
		exec(`INSERT INTO reports (id, participation_id, author_id, version, status, topic, understanding,
		                           progress, difficulty, next_steps, review_note, created_at, updated_at)
		      VALUES (?, ?, ?, 1, 'DRAFT', ?, 'Baik', 'Berkembang', '', '', '', ?, ?)`,
			id, partID, authorID, topic, now.Format(time.RFC3339Nano), now.Format(time.RFC3339Nano))
	}
	report("rep-a", "part-a", teacherA.ID, "Materi A")
	report("rep-b", "part-b", teacherB.ID, "Materi B")
	report("rep-author-a", "part-old", teacherA.ID, "Materi Lama A")

	login := func(email string) *apiClient {
		t.Helper()
		c := newClient(t, srv.URL)
		if code, raw := c.do("POST", "/api/auth/login", map[string]string{
			"email": email, "password": "password123456",
		}); code != http.StatusOK {
			t.Fatalf("login %s status=%d body=%s", email, code, raw)
		}
		return c
	}
	clientA := login("a@bimbel.test")
	clientB := login("b@bimbel.test")
	clientAdmin := login("admin@bimbel.test")

	studentNames := func(c *apiClient) []string {
		t.Helper()
		code, raw := c.do("GET", "/api/students", nil)
		if code != http.StatusOK {
			t.Fatalf("GET /api/students status=%d body=%s", code, raw)
		}
		var list []store.Student
		if err := json.Unmarshal(raw, &list); err != nil {
			t.Fatalf("decode students: %v", err)
		}
		names := []string{}
		for _, s := range list {
			names = append(names, s.Name)
		}
		sort.Strings(names)
		return names
	}
	assertNames := func(who string, got, want []string) {
		t.Helper()
		sort.Strings(want)
		if len(got) != len(want) {
			t.Fatalf("%s students=%v, want %v", who, got, want)
		}
		for i := range want {
			if got[i] != want[i] {
				t.Fatalf("%s students=%v, want %v", who, got, want)
			}
		}
	}
	// Guru A: kelasnya + privatnya + siswa pengganti mendatang. Bukan siswa
	// B, bukan siswa lama, bukan siswa nonaktif.
	assertNames("teacherA", studentNames(clientA),
		[]string{"Siswa Kelas A", "Siswa Pengganti", "Siswa Privat A"})
	// Guru B: kelasnya (termasuk siswa pengganti, anggota kelasnya) + privatnya.
	assertNames("teacherB", studentNames(clientB),
		[]string{"Siswa Kelas B", "Siswa Pengganti", "Siswa Privat B"})
	allStudents := []string{"Siswa Kelas A", "Siswa Kelas B", "Siswa Lama", "Siswa Nonaktif A",
		"Siswa Pengganti", "Siswa Privat A", "Siswa Privat B"}
	assertNames("owner", studentNames(owner), append([]string{}, allStudents...))
	assertNames("admin", studentNames(clientAdmin), append([]string{}, allStudents...))

	// Detail siswa: miliknya boleh, orang lain/lama/nonaktif/tidak ada 403.
	for _, id := range []string{"stu-a", "stu-priv-a", "stu-sub"} {
		if code, raw := clientA.do("GET", "/api/students/"+id, nil); code != http.StatusOK {
			t.Fatalf("teacherA student detail %s status=%d body=%s", id, code, raw)
		}
	}
	for _, id := range []string{"stu-b", "stu-priv-b", "stu-old", "stu-inactive", "siswa-tidak-ada"} {
		if code, raw := clientA.do("GET", "/api/students/"+id, nil); code != http.StatusForbidden {
			t.Fatalf("teacherA student detail %s status=%d, want 403 body=%s", id, code, raw)
		}
	}
	if code, _ := owner.do("GET", "/api/students/stu-b", nil); code != http.StatusOK {
		t.Fatalf("owner student detail status=%d", code)
	}
	if code, _ := clientAdmin.do("GET", "/api/students/stu-b", nil); code != http.StatusOK {
		t.Fatalf("admin student detail status=%d", code)
	}

	// Siklus guru hanya siklusnya / sesi pengganti mendatangnya.
	code, raw := clientA.do("GET", "/api/cycles", nil)
	if code != http.StatusOK {
		t.Fatalf("teacherA cycles status=%d body=%s", code, raw)
	}
	var cycles []store.Cycle
	if err := json.Unmarshal(raw, &cycles); err != nil {
		t.Fatalf("decode cycles: %v", err)
	}
	for _, c := range cycles {
		if c.StudentID == "stu-b" || c.StudentID == "stu-priv-b" {
			t.Fatalf("teacherA saw another teacher's cycle: %+v", c)
		}
	}

	// Laporan: guru hanya miliknya (author atau guru sesi).
	reportTopics := func(c *apiClient) []string {
		t.Helper()
		code, raw := c.do("GET", "/api/reports", nil)
		if code != http.StatusOK {
			t.Fatalf("GET /api/reports status=%d body=%s", code, raw)
		}
		var list []store.Report
		if err := json.Unmarshal(raw, &list); err != nil {
			t.Fatalf("decode reports: %v", err)
		}
		topics := []string{}
		for _, r := range list {
			topics = append(topics, r.Topic)
		}
		sort.Strings(topics)
		return topics
	}
	assertNames("teacherA reports", reportTopics(clientA), []string{"Materi A", "Materi Lama A"})
	assertNames("teacherB reports", reportTopics(clientB), []string{"Materi B"})
	assertNames("owner reports", reportTopics(owner), []string{"Materi A", "Materi B", "Materi Lama A"})
	assertNames("admin reports", reportTopics(clientAdmin), []string{"Materi A", "Materi B", "Materi Lama A"})

	// Detail laporan lewat detail sesi: sesi guru lain ditolak 403.
	if code, raw := clientA.do("GET", "/api/lessons/les-b", nil); code != http.StatusForbidden {
		t.Fatalf("teacherA lesson detail of B status=%d, want 403 body=%s", code, raw)
	}
	if code, raw := clientA.do("GET", "/api/lessons/les-a", nil); code != http.StatusOK {
		t.Fatalf("teacherA own lesson detail status=%d body=%s", code, raw)
	}

	// Guru tidak bisa membuat/mengajukan laporan guru lain.
	if code, raw := clientA.do("POST", "/api/reports", map[string]string{
		"participationId": "part-b", "topic": "Bajakan", "understanding": "Baik", "progress": "x",
	}); code != http.StatusForbidden {
		t.Fatalf("teacherA save report for B status=%d, want 403 body=%s", code, raw)
	}
	if code, raw := clientA.do("POST", "/api/reports/rep-b/submit", nil); code != http.StatusForbidden {
		t.Fatalf("teacherA submit report of B status=%d, want 403 body=%s", code, raw)
	}
	// Flow sah: guru mengedit + mengajukan laporannya sendiri, admin review.
	if code, raw := clientA.do("POST", "/api/reports", map[string]string{
		"participationId": "part-a", "topic": "Materi A Revisi", "understanding": "Baik", "progress": "Maju",
	}); code != http.StatusOK && code != http.StatusCreated {
		t.Fatalf("teacherA save own report status=%d body=%s", code, raw)
	}
	if code, raw := clientA.do("POST", "/api/reports/rep-a/submit", nil); code != http.StatusOK {
		t.Fatalf("teacherA submit own report status=%d body=%s", code, raw)
	}
	if code, raw := clientAdmin.do("POST", "/api/reports/rep-a/review", map[string]string{
		"decision": "APPROVED", "note": "OK",
	}); code != http.StatusOK {
		t.Fatalf("admin review report status=%d body=%s", code, raw)
	}
	// Author tetap bisa mengajukan draft lamanya walau bukan guru sesi lagi:
	// pindahkan guru sesi lama ke B, lalu A mengajukan rep-author-a.
	exec(`UPDATE lessons SET teacher_id = ? WHERE id = 'les-old'`, teacherB.ID)
	if code, raw := clientA.do("POST", "/api/reports/rep-author-a/submit", nil); code != http.StatusOK {
		t.Fatalf("author submit own report after lesson reassigned status=%d body=%s", code, raw)
	}
}
