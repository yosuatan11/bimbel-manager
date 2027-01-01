package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"bimbel/internal/store"
)

// TestTeacherCannotSeePackagePriceOrPaymentStatus memastikan akun GURU tidak
// menerima harga paket (kelas, harga khusus pilihan jam, template paket,
// siklus siswa) maupun status pembayaran siswa (paidAt, diskon, refund,
// state "Menunggu pembayaran", paid peserta sesi) dari backend, sementara
// Owner/Admin tetap menerima harga dan status lunasnya. Sisa pertemuan dan
// flow absensi guru (peserta ditahan boleh ditinggal, pesan generik) tetap
// berjalan.
func TestTeacherCannotSeePackagePriceOrPaymentStatus(t *testing.T) {
	t.Setenv("OWNER_PASSWORD", "owner-password-123")
	t.Setenv("PARENT_LINK_SECRET", "test-parent-link-secret-0123456789")
	st, err := store.NewSQLiteStore(filepath.Join(t.TempDir(), "teacher_price_test.db"))
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	defer st.Close()
	srv := httptest.NewServer(NewRouter(st))
	defer srv.Close()

	owner := newClient(t, srv.URL)
	if code, raw := owner.do("POST", "/api/auth/login", map[string]string{
		"email": "owner@bimbel.local", "password": "owner-password-123",
	}); code != http.StatusOK {
		t.Fatalf("owner login status=%d body=%s", code, raw)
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
	teacher := mkUser("Guru Harga", "guru-harga@bimbel.test", "TEACHER")
	mkUser("Admin Harga", "admin-harga@bimbel.test", "ADMIN")

	code, raw := owner.do("POST", "/api/classes", map[string]any{
		"name": "Kelas Harga", "subject": "Matematika", "service": "GROUP", "location": "R1",
		"price": 777000, "totalSessions": 4,
		"schedules": []map[string]any{
			{"label": "Sore", "teacherId": teacher.ID, "daysOfWeek": []int{1, 3}, "startTime": "15:00", "priceOverride": 888000},
		},
	})
	if code != http.StatusCreated {
		t.Fatalf("create class status=%d body=%s", code, raw)
	}
	var cls store.ClassGroup
	if err := json.Unmarshal(raw, &cls); err != nil || cls.ID == "" {
		t.Fatalf("decode class: %v body=%s", err, raw)
	}
	if code, raw := owner.do("POST", "/api/packages", map[string]any{
		"name": "Paket Harga", "service": "GROUP", "price": 555000, "total": 4,
	}); code != http.StatusCreated {
		t.Fatalf("create package status=%d body=%s", code, raw)
	}

	now := time.Now().UTC()
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := st.DB().Exec(query, args...); err != nil {
			t.Fatalf("exec %s: %v", query, err)
		}
	}
	exec(`INSERT INTO students (id, name, level, guardian_name, guardian_phone, active, created_at)
	      VALUES ('stu-harga', 'Siswa Harga', 'SD 5', 'Wali', '0800', 1, ?)`, now.Format(time.RFC3339Nano))
	// Siklus belum lunas (dengan diskon & refund) dan siklus sudah lunas.
	exec(`INSERT INTO cycles (id, student_id, name, service, price, total, teacher_percent, fee_per_session,
	                          max_makeups, min_notice_hours, makeup_absence_policy, starts_at, created_at,
	                          class_id, teacher_id, status, discount, discount_note, refund_amount)
	      VALUES ('cyc-unpaid', 'stu-harga', 'Paket Belum', 'GROUP', 777000, 4, 0, 0,
	              2, 3, 'REOPEN', ?, ?, ?, ?, 'ACTIVE', 77000, 'promo', 123000)`,
		now.Format(time.RFC3339Nano), now.Format(time.RFC3339Nano), cls.ID, teacher.ID)
	exec(`INSERT INTO cycles (id, student_id, name, service, price, total, teacher_percent, fee_per_session,
	                          max_makeups, min_notice_hours, makeup_absence_policy, starts_at, created_at,
	                          class_id, teacher_id, status, paid_at, payment_method, payment_reference)
	      VALUES ('cyc-paid', 'stu-harga', 'Paket Lunas', 'GROUP', 777000, 4, 0, 0,
	              2, 3, 'REOPEN', ?, ?, ?, ?, 'ACTIVE', ?, 'Transfer', 'REF123')`,
		now.Format(time.RFC3339Nano), now.Format(time.RFC3339Nano), cls.ID, teacher.ID, now.Format(time.RFC3339Nano))
	// Sesi yang sudah mulai dengan peserta lunas + belum lunas.
	start := now.Add(-time.Hour)
	exec(`INSERT INTO lessons (id, title, class_id, teacher_id, starts_at, ends_at, location, status, version, created_at)
	      VALUES ('les-harga', 'Sesi Harga', ?, ?, ?, ?, 'R1', 'SCHEDULED', 0, ?)`,
		cls.ID, teacher.ID, start.Format(time.RFC3339Nano), start.Add(time.Hour).Format(time.RFC3339Nano), now.Format(time.RFC3339Nano))
	exec(`INSERT INTO participations (id, lesson_id, cycle_id) VALUES ('part-unpaid', 'les-harga', 'cyc-unpaid')`)
	exec(`INSERT INTO participations (id, lesson_id, cycle_id) VALUES ('part-paid', 'les-harga', 'cyc-paid')`)
	// Slot untuk peserta lunas agar absensinya bisa difinalisasi.
	exec(`INSERT INTO slots (id, cycle_id, number, fee_amount) VALUES ('slot-paid', 'cyc-paid', 1, 0)`)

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
	clientTeacher := login("guru-harga@bimbel.test")
	clientAdmin := login("admin-harga@bimbel.test")

	secrets := []string{"777000", "888000", "555000", "77000", "123000", "REF123", "Menunggu pembayaran"}
	assertNoSecrets := func(who, what string, raw []byte) {
		t.Helper()
		for _, s := range secrets {
			if strings.Contains(string(raw), s) {
				t.Fatalf("%s %s leaks %q: %s", who, what, s, raw)
			}
		}
	}

	// --- Guru: classes & packages tanpa harga ---
	code, raw = clientTeacher.do("GET", "/api/classes", nil)
	if code != http.StatusOK {
		t.Fatalf("teacher classes status=%d body=%s", code, raw)
	}
	assertNoSecrets("teacher", "classes", raw)
	var tClasses []store.ClassGroup
	if err := json.Unmarshal(raw, &tClasses); err != nil || len(tClasses) != 1 {
		t.Fatalf("teacher classes decode: %v body=%s", err, raw)
	}
	if tClasses[0].Price != 0 || len(tClasses[0].Schedules) != 1 || tClasses[0].Schedules[0].PriceOverride != nil {
		t.Fatalf("teacher class price not hidden: %+v", tClasses[0])
	}
	if tClasses[0].TotalSessions != 4 {
		t.Fatalf("teacher class totalSessions=%d, want 4 (kuota tetap tampil)", tClasses[0].TotalSessions)
	}
	code, raw = clientTeacher.do("GET", "/api/packages", nil)
	if code != http.StatusOK {
		t.Fatalf("teacher packages status=%d body=%s", code, raw)
	}
	assertNoSecrets("teacher", "packages", raw)
	var tPkgs []store.PackageTemplate
	if err := json.Unmarshal(raw, &tPkgs); err != nil || len(tPkgs) != 1 || tPkgs[0].Price != 0 {
		t.Fatalf("teacher packages price not hidden: %v body=%s", err, raw)
	}

	// --- Guru: cycles & detail siswa tanpa harga/status bayar ---
	checkTeacherCycles := func(what string, cycles []store.Cycle, raw []byte) {
		t.Helper()
		assertNoSecrets("teacher", what, raw)
		if len(cycles) != 2 {
			t.Fatalf("teacher %s cycles=%d, want 2 body=%s", what, len(cycles), raw)
		}
		for _, c := range cycles {
			if c.Price != 0 || c.Discount != 0 || c.DiscountNote != "" || c.PaidAt != nil ||
				c.PaymentMethod != "" || c.PaymentReference != "" || c.RefundAmount != 0 || c.RefundPaidAt != nil {
				t.Fatalf("teacher %s cycle leaks price/payment: %+v", what, c)
			}
			if c.State == "Menunggu pembayaran" || c.RemainingSlots != 4 {
				t.Fatalf("teacher %s cycle state/remaining=%q/%d, want kuota-based state & 4", what, c.State, c.RemainingSlots)
			}
		}
	}
	code, raw = clientTeacher.do("GET", "/api/cycles", nil)
	if code != http.StatusOK {
		t.Fatalf("teacher cycles status=%d body=%s", code, raw)
	}
	var tCycles []store.Cycle
	if err := json.Unmarshal(raw, &tCycles); err != nil {
		t.Fatalf("teacher cycles decode: %v", err)
	}
	checkTeacherCycles("cycles", tCycles, raw)

	code, raw = clientTeacher.do("GET", "/api/students/stu-harga", nil)
	if code != http.StatusOK {
		t.Fatalf("teacher student detail status=%d body=%s", code, raw)
	}
	var tDetail store.StudentDetail
	if err := json.Unmarshal(raw, &tDetail); err != nil {
		t.Fatalf("teacher student detail decode: %v", err)
	}
	checkTeacherCycles("student detail", tDetail.Cycles, raw)

	// --- Guru: detail sesi tanpa field paid, hanya attendanceLocked ---
	code, raw = clientTeacher.do("GET", "/api/lessons/les-harga", nil)
	if code != http.StatusOK {
		t.Fatalf("teacher lesson detail status=%d body=%s", code, raw)
	}
	if strings.Contains(string(raw), `"paid"`) {
		t.Fatalf("teacher lesson detail leaks paid field: %s", raw)
	}
	var tLesson store.LessonDetail
	if err := json.Unmarshal(raw, &tLesson); err != nil {
		t.Fatalf("teacher lesson decode: %v", err)
	}
	locked := map[string]bool{}
	for _, p := range tLesson.Participants {
		if p.Paid != nil {
			t.Fatalf("teacher participant %s Paid=%v, want nil", p.ID, *p.Paid)
		}
		locked[p.ID] = p.AttendanceLocked
	}
	if !locked["part-unpaid"] || locked["part-paid"] {
		t.Fatalf("teacher attendanceLocked=%v, want part-unpaid=true part-paid=false", locked)
	}

	// --- Guru: dashboard & invoices ---
	code, raw = clientTeacher.do("GET", "/api/dashboard", nil)
	if code != http.StatusOK {
		t.Fatalf("teacher dashboard status=%d body=%s", code, raw)
	}
	assertNoSecrets("teacher", "dashboard", raw)
	if code, _ := clientTeacher.do("GET", "/api/invoices", nil); code != http.StatusForbidden {
		t.Fatalf("teacher invoices status=%d, want 403", code)
	}

	// --- Owner/Admin: harga & status lunas tetap lengkap ---
	for who, client := range map[string]*apiClient{"owner": owner, "admin": clientAdmin} {
		code, raw = client.do("GET", "/api/classes", nil)
		if code != http.StatusOK {
			t.Fatalf("%s classes status=%d body=%s", who, code, raw)
		}
		var classes []store.ClassGroup
		if err := json.Unmarshal(raw, &classes); err != nil || len(classes) != 1 {
			t.Fatalf("%s classes decode: %v body=%s", who, err, raw)
		}
		if classes[0].Price != 777000 || len(classes[0].Schedules) != 1 ||
			classes[0].Schedules[0].PriceOverride == nil || *classes[0].Schedules[0].PriceOverride != 888000 {
			t.Fatalf("%s class price missing: %+v", who, classes[0])
		}
		code, raw = client.do("GET", "/api/packages", nil)
		var pkgs []store.PackageTemplate
		if code != http.StatusOK || json.Unmarshal(raw, &pkgs) != nil || len(pkgs) != 1 || pkgs[0].Price != 555000 {
			t.Fatalf("%s packages price missing: status=%d body=%s", who, code, raw)
		}
		code, raw = client.do("GET", "/api/cycles", nil)
		var cycles []store.Cycle
		if code != http.StatusOK || json.Unmarshal(raw, &cycles) != nil || len(cycles) != 2 {
			t.Fatalf("%s cycles: status=%d body=%s", who, code, raw)
		}
		byID := map[string]store.Cycle{}
		for _, c := range cycles {
			byID[c.ID] = c
		}
		if byID["cyc-unpaid"].Price != 777000 || byID["cyc-unpaid"].Discount != 77000 ||
			byID["cyc-unpaid"].PaidAt != nil || byID["cyc-unpaid"].State != "Menunggu pembayaran" {
			t.Fatalf("%s unpaid cycle incomplete: %+v", who, byID["cyc-unpaid"])
		}
		if byID["cyc-paid"].Price != 777000 || byID["cyc-paid"].PaidAt == nil {
			t.Fatalf("%s paid cycle incomplete: %+v", who, byID["cyc-paid"])
		}
		code, raw = client.do("GET", "/api/students/stu-harga", nil)
		var detail store.StudentDetail
		if code != http.StatusOK || json.Unmarshal(raw, &detail) != nil || len(detail.Cycles) != 2 {
			t.Fatalf("%s student detail: status=%d body=%s", who, code, raw)
		}
		for _, c := range detail.Cycles {
			if c.Price != 777000 {
				t.Fatalf("%s student detail cycle price=%d, want 777000", who, c.Price)
			}
		}
		code, raw = client.do("GET", "/api/lessons/les-harga", nil)
		var lesson store.LessonDetail
		if code != http.StatusOK || json.Unmarshal(raw, &lesson) != nil {
			t.Fatalf("%s lesson detail: status=%d body=%s", who, code, raw)
		}
		paid := map[string]*bool{}
		for _, p := range lesson.Participants {
			paid[p.ID] = p.Paid
		}
		if paid["part-unpaid"] == nil || *paid["part-unpaid"] || paid["part-paid"] == nil || !*paid["part-paid"] {
			t.Fatalf("%s participant paid=%v, want unpaid=false paid=true", who, paid)
		}
	}
	// Owner juga melihat referensi pembayaran siklus lunas.
	code, raw = owner.do("GET", "/api/cycles", nil)
	if code != http.StatusOK || !strings.Contains(string(raw), "REF123") {
		t.Fatalf("owner cycles missing payment reference: status=%d body=%s", code, raw)
	}

	// --- Flow absensi guru tidak rusak ---
	// Memaksa peserta ditahan ikut diabsen: ditolak dengan pesan umum,
	// tanpa menyebut status pembayaran.
	code, raw = clientTeacher.do("POST", "/api/lessons/les-harga/attendance", map[string]any{
		"entries": []map[string]any{
			{"participationId": "part-paid", "attendance": "PRESENT"},
			{"participationId": "part-unpaid", "attendance": "PRESENT"},
		},
	})
	if code != http.StatusBadRequest {
		t.Fatalf("teacher forced attendance status=%d, want 400 body=%s", code, raw)
	}
	if strings.Contains(strings.ToLower(string(raw)), "lunas") {
		t.Fatalf("teacher attendance error leaks payment status: %s", raw)
	}
	// Peserta ditahan ditinggal kosong: sesi tetap bisa diselesaikan guru.
	code, raw = clientTeacher.do("POST", "/api/lessons/les-harga/attendance", map[string]any{
		"entries": []map[string]any{
			{"participationId": "part-paid", "attendance": "PRESENT"},
		},
	})
	if code != http.StatusOK {
		t.Fatalf("teacher attendance status=%d body=%s", code, raw)
	}
	code, raw = clientTeacher.do("GET", "/api/lessons/les-harga", nil)
	if code != http.StatusOK {
		t.Fatalf("teacher lesson after attendance status=%d body=%s", code, raw)
	}
	var after store.LessonDetail
	if err := json.Unmarshal(raw, &after); err != nil {
		t.Fatalf("decode after: %v", err)
	}
	if after.Lesson.Status != "COMPLETED" {
		t.Fatalf("lesson status=%q, want COMPLETED", after.Lesson.Status)
	}
	for _, p := range after.Participants {
		if p.ID == "part-paid" && (p.Attendance == nil || *p.Attendance != "PRESENT") {
			t.Fatalf("paid participant attendance=%v, want PRESENT", p.Attendance)
		}
		if p.ID == "part-unpaid" && p.Attendance != nil {
			t.Fatalf("held participant attendance=%v, want nil (ditahan)", *p.Attendance)
		}
	}
}
