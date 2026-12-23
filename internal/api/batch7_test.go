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

func TestAdminRoleIntensiveTransferAndSiblings(t *testing.T) {
	t.Setenv("OWNER_PASSWORD", "owner-password-123")
	t.Setenv("PARENT_LINK_SECRET", "test-parent-link-secret-0123456789")
	dbPath := filepath.Join(t.TempDir(), "batch7_test.db")
	st, err := store.NewSQLiteStore(dbPath)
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
		t.Fatalf("owner login failed: %d", code)
	}
	owner.do("PUT", "/api/settings", map[string]any{
		"name": "Bimbel Agape", "maxMakeups": 2, "minNoticeHours": 3,
		"linkDays": 7, "durationMinutes": 60, "makeupAbsencePolicy": "REOPEN",
	})

	// 1. Buat akun ADMIN dan TEACHER
	_, rawAdmin := owner.do("POST", "/api/users", map[string]string{
		"name": "Staf Admin", "email": "admin@bimbel.test", "password": "password123456", "role": "ADMIN",
	})
	var adminUser store.User
	_ = json.Unmarshal(rawAdmin, &adminUser)
	if adminUser.Role != "ADMIN" {
		t.Fatalf("expected ADMIN role, got %s", adminUser.Role)
	}

	_, rawT := owner.do("POST", "/api/users", map[string]string{
		"name": "Bu Ida", "email": "ida@bimbel.test", "password": "password123456",
	})
	var teacher store.User
	_ = json.Unmarshal(rawT, &teacher)

	adminClient := newClient(t, srv.URL)
	if code, _ := adminClient.do("POST", "/api/auth/login", map[string]string{
		"email": "admin@bimbel.test", "password": "password123456",
	}); code != http.StatusOK {
		t.Fatalf("admin login failed: %d", code)
	}

	// ADMIN ditolak untuk akses keuangan & pengaturan
	for _, p := range []string{"/api/invoices", "/api/fees", "/api/payouts", "/api/export/fees", "/api/audit"} {
		if code, _ := adminClient.do("GET", p, nil); code != http.StatusForbidden {
			t.Fatalf("expected 403 for ADMIN on %s, got %d", p, code)
		}
	}

	// 2. ADMIN bisa buat 2 siswa (kakak-beradik dengan guardianPhone sama) & tautan wali
	_, rawS1 := adminClient.do("POST", "/api/students", map[string]string{
		"name": "Kakak", "level": "SMP 8", "guardianName": "Ibu Rina", "guardianPhone": "0812345678",
	})
	var s1 store.Student
	_ = json.Unmarshal(rawS1, &s1)

	_, rawS2 := adminClient.do("POST", "/api/students", map[string]string{
		"name": "Adik", "level": "SD 5", "guardianName": "Ibu Rina", "guardianPhone": "0812345678",
	})
	var s2 store.Student
	_ = json.Unmarshal(rawS2, &s2)

	_, rawL1 := adminClient.do("POST", "/api/students/"+s1.ID+"/parent-links", nil)
	var l1 struct{ Token string `json:"token"` }
	_ = json.Unmarshal(rawL1, &l1)
	adminClient.do("POST", "/api/students/"+s2.ID+"/parent-links", nil)

	// Portal Kakak harus menampilkan Adik di Siblings (JSON + SSR)
	_, htmlPortal := owner.do("GET", "/p/"+l1.Token, nil)
	if !strings.Contains(string(htmlPortal), "Anak Lainnya") || !strings.Contains(string(htmlPortal), "Adik (SD 5)") {
		t.Fatalf("expected sibling link in parent portal HTML")
	}

	// 3. Buat kelas intensif (1 pertemuan) dan kelas reguler, lalu uji Pindah Kelas & Auto-Archive
	_, rawClsInt := adminClient.do("POST", "/api/classes", map[string]any{
		"name": "Intensif UN", "subject": "Matematika", "service": "GROUP", "location": "R1",
		"price": 200000, "totalSessions": 1, "isIntensive": true,
		"schedules": []map[string]any{
			{"label": "Pagi", "teacherId": teacher.ID, "daysOfWeek": []int{1, 2, 3, 4, 5, 6, 0}, "startTime": "10:00"},
		},
	})
	var clsInt store.ClassGroup
	_ = json.Unmarshal(rawClsInt, &clsInt)

	_, rawClsReg := adminClient.do("POST", "/api/classes", map[string]any{
		"name": "Reguler", "subject": "Matematika", "service": "GROUP", "location": "R2",
		"price": 200000, "totalSessions": 1,
		"schedules": []map[string]any{
			{"label": "Sore", "teacherId": teacher.ID, "daysOfWeek": []int{1, 2, 3, 4, 5, 6, 0}, "startTime": "15:00"},
		},
	})
	var clsReg store.ClassGroup
	_ = json.Unmarshal(rawClsReg, &clsReg)

	// Daftarkan Kakak ke Reguler, lalu pindahkan ke Intensif UN -> Reguler otomatis archived, Kakak masuk Intensif UN
	_, rawEnr := adminClient.do("POST", "/api/enrollments", map[string]any{
		"studentId": s1.ID, "classId": clsReg.ID, "scheduleId": clsReg.Schedules[0].ID, "startDate": "2026-12-01",
	})
	var enr store.EnrollResult
	_ = json.Unmarshal(rawEnr, &enr)

	if code, _ := adminClient.do("POST", "/api/cycles/"+enr.Cycle.ID+"/transfer-class", map[string]string{
		"toClassId": clsInt.ID, "toScheduleId": clsInt.Schedules[0].ID,
	}); code != http.StatusOK {
		t.Fatalf("transfer-class failed: %d", code)
	}

	// Lunasi & selesaikan sesi di Intensif UN -> kelas intensif otomatis archived=true
	owner.do("POST", "/api/invoices/"+enr.Invoice.ID+"/pay", map[string]string{"method": "Cash", "reference": "OK"})
	_, rawLessons := adminClient.do("GET", "/api/lessons?status=SCHEDULED", nil)
	var lessons []store.Lesson
	_ = json.Unmarshal(rawLessons, &lessons)
	var targetLID string
	for _, l := range lessons {
		if l.ClassID != nil && *l.ClassID == clsInt.ID {
			targetLID = l.ID
		}
	}
	// Geser waktu sesi ke 1 jam lalu agar bisa difinalisasi kehadirannya
	pastWIB := time.Now().Add(-time.Hour).In(time.FixedZone("WIB", 7*3600)).Format("2006-01-02T15:04")
	if code, _ := adminClient.do("PUT", "/api/lessons/"+targetLID, map[string]any{
		"title": "Intensif UN — Pagi", "teacherId": teacher.ID, "startsAt": pastWIB, "durationMinutes": 60, "location": "R1",
	}); code != http.StatusOK {
		t.Fatalf("update intensive lesson time failed: %d", code)
	}
	_, rawDet := adminClient.do("GET", "/api/lessons/"+targetLID, nil)
	var det struct {
		Participants []store.Participation `json:"participants"`
	}
	_ = json.Unmarshal(rawDet, &det)
	if code, _ := owner.do("POST", "/api/lessons/"+targetLID+"/attendance", map[string]any{
		"entries": []map[string]any{{"participationId": det.Participants[0].ID, "attendance": "PRESENT"}},
	}); code != http.StatusOK {
		t.Fatalf("finalize intensive attendance failed: %d", code)
	}

	_, rawClasses := adminClient.do("GET", "/api/classes", nil)
	var classes []store.ClassGroup
	_ = json.Unmarshal(rawClasses, &classes)
	for _, c := range classes {
		if !c.Archived {
			t.Fatalf("expected both Reguler (emptied by transfer) and Intensif (slots exhausted) to be archived, got %+v", c)
		}
	}
}
