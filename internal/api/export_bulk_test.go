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

func TestBulkApproveAndCSVExport(t *testing.T) {
	t.Setenv("OWNER_PASSWORD", "owner-password-123")
	t.Setenv("PARENT_LINK_SECRET", "test-parent-link-secret-0123456789")
	dbPath := filepath.Join(t.TempDir(), "export_bulk_test.db")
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
	if code, _ := owner.do("PUT", "/api/settings", map[string]any{
		"name": "Bimbel Agape", "maxMakeups": 2, "minNoticeHours": 3,
		"linkDays": 7, "durationMinutes": 60, "makeupAbsencePolicy": "REOPEN",
	}); code != http.StatusOK {
		t.Fatalf("update settings failed: %d", code)
	}

	_, rawTeacher := owner.do("POST", "/api/users", map[string]string{
		"name": "Bu Rina", "email": "rina@bimbel.test", "password": "password123456", "subjects": "IPA",
	})
	var teacher store.User
	_ = json.Unmarshal(rawTeacher, &teacher)

	teacherClient := newClient(t, srv.URL)
	if code, _ := teacherClient.do("POST", "/api/auth/login", map[string]string{
		"email": "rina@bimbel.test", "password": "password123456",
	}); code != http.StatusOK {
		t.Fatalf("teacher login failed: %d", code)
	}

	// Buat 2 siswa + siklus lunas + 1 sesi selesai dengan 2 laporan SUBMITTED
	var cycIDs []string
	for _, nm := range []string{"=CobaFormula", "Siti"} {
		_, rawStu := owner.do("POST", "/api/students", map[string]string{
			"name": nm, "level": "SD 5", "guardianName": "Wali", "guardianPhone": "0812",
		})
		var stu store.Student
		_ = json.Unmarshal(rawStu, &stu)
		_, rawCyc := owner.do("POST", "/api/cycles", map[string]any{
			"studentId": stu.ID, "name": "Grup 4x", "service": "GROUP", "price": 300000, "total": 4, "feePerSession": 40000,
		})
		var cyc store.Cycle
		_ = json.Unmarshal(rawCyc, &cyc)
		owner.do("POST", "/api/invoices", map[string]string{"cycleId": cyc.ID})
		owner.do("POST", "/api/cycles/"+cyc.ID+"/pay", map[string]string{"method": "Cash", "reference": "OK"})
		cycIDs = append(cycIDs, cyc.ID)
	}

	start := time.Now().Add(-2 * time.Hour).In(time.FixedZone("WIB", 7*3600)).Format("2006-01-02T15:04")
	_, rawLes := owner.do("POST", "/api/lessons", map[string]any{
		"title": "IPA Terpadu", "teacherId": teacher.ID, "startsAt": start, "location": "Ruang 1", "cycleIds": cycIDs,
	})
	var lesRes struct {
		Lessons []store.Lesson `json:"lessons"`
	}
	_ = json.Unmarshal(rawLes, &lesRes)
	lid := lesRes.Lessons[0].ID

	_, rawDet := owner.do("GET", "/api/lessons/"+lid, nil)
	var det struct {
		Participants []store.Participation `json:"participants"`
	}
	_ = json.Unmarshal(rawDet, &det)

	var entries []map[string]any
	var reports []map[string]any
	for _, p := range det.Participants {
		entries = append(entries, map[string]any{"participationId": p.ID, "attendance": "PRESENT"})
		reports = append(reports, map[string]any{
			"participationId": p.ID, "topic": "Gaya", "progress": "Bagus", "understanding": "Baik",
		})
	}
	if code, _ := teacherClient.do("POST", "/api/lessons/"+lid+"/finish", map[string]any{
		"entries": entries, "reports": reports, "submit": true,
	}); code != http.StatusOK {
		t.Fatalf("finishLesson failed: %d", code)
	}

	// Teacher tidak boleh approve-all atau export CSV
	if code, _ := teacherClient.do("POST", "/api/reports/approve-all", nil); code != http.StatusForbidden {
		t.Fatalf("expected 403 for teacher approve-all, got %d", code)
	}
	for _, p := range []string{"/api/export/students", "/api/export/invoices", "/api/export/fees"} {
		if code, _ := teacherClient.do("GET", p, nil); code != http.StatusForbidden {
			t.Fatalf("expected 403 for teacher %s, got %d", p, code)
		}
	}

	// Owner approve-all menyetujui 2 laporan sekaligus
	code, body := owner.do("POST", "/api/reports/approve-all", map[string]string{})
	if code != http.StatusOK {
		t.Fatalf("owner approve-all failed: %d %s", code, string(body))
	}
	var appRes struct {
		Approved int `json:"approved"`
	}
	_ = json.Unmarshal(body, &appRes)
	if appRes.Approved != 2 {
		t.Fatalf("expected 2 approved reports, got %d", appRes.Approved)
	}

	// Owner export CSV students, invoices, fees
	code, csvStu := owner.do("GET", "/api/export/students", nil)
	if code != http.StatusOK || !strings.Contains(string(csvStu), "'=CobaFormula") || !strings.Contains(string(csvStu), "Siti") {
		t.Fatalf("unexpected students csv: code=%d body=%s", code, string(csvStu))
	}
	code, csvInv := owner.do("GET", "/api/export/invoices", nil)
	if code != http.StatusOK || !strings.Contains(string(csvInv), "No Tagihan") || !strings.Contains(string(csvInv), "300000") {
		t.Fatalf("unexpected invoices csv: code=%d body=%s", code, string(csvInv))
	}
	code, csvFee := owner.do("GET", "/api/export/fees", nil)
	if code != http.StatusOK || !strings.Contains(string(csvFee), "Bu Rina") || !strings.Contains(string(csvFee), "40000") {
		t.Fatalf("unexpected fees csv: code=%d body=%s", code, string(csvFee))
	}
}
