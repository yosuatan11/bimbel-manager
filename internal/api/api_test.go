package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"bimbel/internal/store"
)

type apiClient struct {
	t      *testing.T
	base   string
	client *http.Client
}

func newClient(t *testing.T, base string) *apiClient {
	t.Helper()
	jar, _ := cookiejar.New(nil)
	return &apiClient{t: t, base: base, client: &http.Client{Jar: jar}}
}

func (c *apiClient) do(method, path string, body any) (int, []byte) {
	c.t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			c.t.Fatalf("encode %s: %v", path, err)
		}
	}
	req, err := http.NewRequest(method, c.base+path, &buf)
	if err != nil {
		c.t.Fatalf("new req %s: %v", path, err)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.client.Do(req)
	if err != nil {
		c.t.Fatalf("do %s %s: %v", method, path, err)
	}
	defer resp.Body.Close()
	var out bytes.Buffer
	_, _ = out.ReadFrom(resp.Body)
	return resp.StatusCode, out.Bytes()
}

func TestEndToEndAPIAndAuthFlows(t *testing.T) {
	t.Setenv("OWNER_PASSWORD", "owner-password-123")
	t.Setenv("PARENT_LINK_SECRET", "test-parent-link-secret-0123456789")
	dbPath := filepath.Join(t.TempDir(), "api_test.db")
	st, err := store.NewSQLiteStore(dbPath)
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	defer st.Close()

	srv := httptest.NewServer(NewRouter(st))
	defer srv.Close()

	owner := newClient(t, srv.URL)
	teacherA := newClient(t, srv.URL)
	teacherB := newClient(t, srv.URL)

	// 1. Owner login & configure settings
	code, _ := owner.do("POST", "/api/auth/login", map[string]string{
		"email": "owner@bimbel.local", "password": "owner-password-123",
	})
	if code != http.StatusOK {
		t.Fatalf("owner login status=%d", code)
	}

	maxM, minN, lDays, dur := 2, 3, 7, 60
	pol := "REOPEN"
	code, _ = owner.do("PUT", "/api/settings", map[string]any{
		"name": "Bimbel Agape", "groupPercent": 30, "privatePercent": 70,
		"maxMakeups": maxM, "minNoticeHours": minN, "linkDays": lDays,
		"durationMinutes": dur, "makeupAbsencePolicy": pol,
		"bankInfo": "BCA 1234567890 a.n. Bimbel Agape",
	})
	if code != http.StatusOK {
		t.Fatalf("update settings status=%d", code)
	}

	// 2. Create 2 teachers & 1 student
	_, rawT1 := owner.do("POST", "/api/users", map[string]string{
		"name": "Bu Sari", "email": "sari@bimbel.test", "password": "password123456", "subjects": "Matematika",
	})
	var t1 store.User
	_ = json.Unmarshal(rawT1, &t1)

	_, rawT2 := owner.do("POST", "/api/users", map[string]string{
		"name": "Pak Budi", "email": "budi@bimbel.test", "password": "password123456", "subjects": "Inggris",
	})
	var t2 store.User
	_ = json.Unmarshal(rawT2, &t2)

	_, rawStu := owner.do("POST", "/api/students", map[string]string{
		"name": "Andi Pratama", "level": "SD 5", "guardianName": "Ibu Ani", "guardianPhone": "08123456789",
	})
	var stu store.Student
	_ = json.Unmarshal(rawStu, &stu)

	// 3. Create cycle + invoice + mark invoice paid
	_, rawCyc := owner.do("POST", "/api/cycles", map[string]any{
		"studentId": stu.ID, "name": "Privat 4x", "service": "PRIVATE", "price": 400000, "total": 4, "feePerSession": 50000,
	})
	var cyc store.Cycle
	_ = json.Unmarshal(rawCyc, &cyc)

	_, rawInv := owner.do("POST", "/api/invoices", map[string]string{
		"cycleId": cyc.ID, "dueDate": "2026-12-20",
	})
	var inv store.Invoice
	_ = json.Unmarshal(rawInv, &inv)
	if inv.Status != "UNPAID" || inv.Amount != 400000 {
		t.Fatalf("unexpected invoice: %+v", inv)
	}

	code, _ = owner.do("POST", "/api/invoices/"+inv.ID+"/pay", map[string]string{
		"method": "Transfer", "reference": "TRF-01",
	})
	if code != http.StatusOK {
		t.Fatalf("mark invoice paid status=%d", code)
	}

	// 4. Schedule 2 lessons (one for Bu Sari, one for Pak Budi)
	start1 := time.Now().Add(-time.Hour).In(time.FixedZone("WIB", 7*3600)).Format("2006-01-02T15:04")
	start2 := time.Now().Add(48 * time.Hour).In(time.FixedZone("WIB", 7*3600)).Format("2006-01-02T15:04")

	_, rawL1 := owner.do("POST", "/api/lessons", map[string]any{
		"title": "Matematika Pecahan", "teacherId": t1.ID, "startsAt": start1, "durationMinutes": 60,
		"location": "Ruang 1", "cycleIds": []string{cyc.ID},
	})
	var l1Res store.CreateLessonResult
	_ = json.Unmarshal(rawL1, &l1Res)
	if len(l1Res.Lessons) != 1 || len(l1Res.Warnings) != 1 {
		t.Fatalf("create lesson result: %+v", l1Res)
	}
	l1 := l1Res.Lessons[0]

	_, rawL2 := owner.do("POST", "/api/lessons", map[string]any{
		"title": "English Reading", "teacherId": t2.ID, "startsAt": start2, "durationMinutes": 60,
		"location": "Ruang 2", "cycleIds": []string{cyc.ID},
	})
	var l2Res store.CreateLessonResult
	_ = json.Unmarshal(rawL2, &l2Res)
	l2 := l2Res.Lessons[0]

	// 5. Teacher A (Bu Sari) login & authorization checks
	code, _ = teacherA.do("POST", "/api/auth/login", map[string]string{
		"email": "sari@bimbel.test", "password": "password123456",
	})
	if code != http.StatusOK {
		t.Fatalf("teacherA login status=%d", code)
	}

	// Cross-teacher lesson detail MUST return 403
	if c, _ := teacherA.do("GET", "/api/lessons/"+l2.ID, nil); c != http.StatusForbidden {
		t.Fatalf("expected 403 for cross-teacher lesson detail, got %d", c)
	}
	// Teacher MUST get 403 on owner-only endpoints
	for _, ep := range []string{"/api/invoices", "/api/audit", "/api/parent-links"} {
		if c, _ := teacherA.do("GET", ep, nil); c != http.StatusForbidden {
			t.Fatalf("expected 403 for teacher on %s, got %d", ep, c)
		}
	}

	// Teacher MUST NOT create lessons (owner-only) -> 403
	if c, _ := teacherA.do("POST", "/api/lessons", map[string]any{
		"title": "Sesi Sendiri", "teacherId": t1.ID, "startsAt": start2,
		"cycleIds": []string{cyc.ID},
	}); c != http.StatusForbidden {
		t.Fatalf("expected 403 teacher create lesson, got %d", c)
	}
	// Teacher sets own availability; overlapping slots rejected.
	if c, _ := teacherA.do("PUT", "/api/availability", map[string]any{
		"slots": []map[string]any{{"dayOfWeek": 1, "startTime": "13:00", "endTime": "17:00"}},
	}); c != http.StatusOK {
		t.Fatalf("set availability status=%d", c)
	}
	if c, _ := teacherA.do("PUT", "/api/availability", map[string]any{
		"slots": []map[string]any{
			{"dayOfWeek": 1, "startTime": "13:00", "endTime": "15:00"},
			{"dayOfWeek": 1, "startTime": "14:00", "endTime": "16:00"},
		},
	}); c != http.StatusBadRequest {
		t.Fatalf("expected 400 overlapping availability, got %d", c)
	}
	_, rawAvail := teacherA.do("GET", "/api/availability", nil)
	var avail []store.TeacherAvailability
	_ = json.Unmarshal(rawAvail, &avail)
	if len(avail) != 1 || avail[0].TeacherID != t1.ID {
		t.Fatalf("teacher availability list: %+v", avail)
	}

	// Teacher B login sanity
	if c, _ := teacherB.do("POST", "/api/auth/login", map[string]string{
		"email": "budi@bimbel.test", "password": "password123456",
	}); c != http.StatusOK {
		t.Fatalf("teacherB login status=%d", c)
	}

	// 6. Finalize attendance -> Save report (even by Owner) -> Revision -> Resubmit -> Approve
	_, rawDet := teacherA.do("GET", "/api/lessons/"+l1.ID, nil)
	var det store.LessonDetail
	_ = json.Unmarshal(rawDet, &det)
	partID := det.Participants[0].ID

	// Cross-teacher finalize + student detail MUST be 403
	if c, _ := teacherB.do("POST", "/api/lessons/"+l1.ID+"/attendance", map[string]any{
		"entries": []map[string]string{{"participationId": partID, "attendance": "PRESENT"}},
	}); c != http.StatusForbidden {
		t.Fatalf("expected 403 cross-teacher finalize, got %d", c)
	}
	// Partial finalize (missing participant entry) MUST be rejected:
	// use empty entries as the partial case for this 1-participant lesson.
	if c, _ := teacherA.do("POST", "/api/lessons/"+l1.ID+"/attendance", map[string]any{
		"entries": []map[string]string{},
	}); c != http.StatusBadRequest {
		t.Fatalf("expected 400 partial finalize, got %d", c)
	}

	if c, _ := teacherA.do("POST", "/api/lessons/"+l1.ID+"/attendance", map[string]any{
		"entries": []map[string]string{{"participationId": partID, "attendance": "PRESENT"}},
	}); c != http.StatusOK {
		t.Fatalf("finalize attendance status=%d", c)
	}

	// Owner saves report -> must still be attributed to Bu Sari (lesson teacher)
	_, rawRep := owner.do("POST", "/api/reports", map[string]string{
		"participationId": partID, "topic": "Pecahan", "progress": "Bagus",
	})
	var rep store.Report
	_ = json.Unmarshal(rawRep, &rep)
	if rep.AuthorID != t1.ID {
		t.Fatalf("expected report authorID %s (Bu Sari), got %s", t1.ID, rep.AuthorID)
	}

	owner.do("POST", "/api/reports/"+rep.ID+"/submit", nil)
	owner.do("POST", "/api/reports/"+rep.ID+"/review", map[string]string{"decision": "REVISION", "note": "Lengkapi contoh"})
	teacherA.do("POST", "/api/reports/"+rep.ID+"/submit", nil)
	owner.do("POST", "/api/reports/"+rep.ID+"/review", map[string]string{"decision": "APPROVED", "note": "OK"})

	// Teacher MUST see her own APPROVED report
	_, rawReps := teacherA.do("GET", "/api/reports", nil)
	var tReps []store.Report
	_ = json.Unmarshal(rawReps, &tReps)
	if len(tReps) != 1 || tReps[0].Status != "APPROVED" || tReps[0].AuthorName != "Bu Sari" {
		t.Fatalf("unexpected teacher reports: %+v", tReps)
	}

	// 7. Parent link permanen (get-or-create) + rotasi + SSR portal + revoke
	_, rawPL1 := owner.do("POST", "/api/students/"+stu.ID+"/parent-links", nil)
	_, rawPL2 := owner.do("POST", "/api/students/"+stu.ID+"/parent-links", nil)
	var pl1, pl2 struct {
		Token string           `json:"token"`
		Link  store.ParentLink `json:"link"`
	}
	_ = json.Unmarshal(rawPL1, &pl1)
	_ = json.Unmarshal(rawPL2, &pl2)
	if pl1.Token == "" || pl1.Token != pl2.Token {
		t.Fatalf("expected idempotent permanent token, got %q vs %q", pl1.Token, pl2.Token)
	}
	// Rotasi mengganti token; token lama 404.
	_, rawRot := owner.do("POST", "/api/students/"+stu.ID+"/parent-link/rotate", nil)
	var rot struct {
		Token string           `json:"token"`
		Link  store.ParentLink `json:"link"`
	}
	_ = json.Unmarshal(rawRot, &rot)
	if rot.Token == "" || rot.Token == pl1.Token {
		t.Fatalf("expected rotation to change token, got %q vs %q", rot.Token, pl1.Token)
	}
	if c, _ := owner.do("GET", "/p/"+pl1.Token, nil); c != http.StatusNotFound {
		t.Fatalf("expected old parent link revoked after rotation, got %d", c)
	}
	pl1.Token = rot.Token
	pl1.Link = rot.Link

	code, html := owner.do("GET", "/p/"+pl1.Token, nil)
	if code != http.StatusOK || !strings.Contains(string(html), "Jadwal Mendatang") || !strings.Contains(string(html), "Tagihan &amp; Pembayaran") {
		t.Fatalf("unexpected parent portal SSR status=%d", code)
	}

	owner.do("POST", "/api/parent-links/"+pl1.Link.ID+"/revoke", nil)
	if c, _ := owner.do("GET", "/p/"+pl1.Token, nil); c != http.StatusNotFound {
		t.Fatalf("expected 404 after revoke, got %d", c)
	}

	// 8. Selective fee payout
	_, rawFees := owner.do("GET", "/api/fees", nil)
	var fees []store.Fee
	_ = json.Unmarshal(rawFees, &fees)
	if len(fees) != 1 {
		t.Fatalf("expected 1 fee, got %d", len(fees))
	}
	code, _ = owner.do("POST", "/api/payouts", map[string]any{
		"teacherId": t1.ID, "reference": "PAY-01", "feeIds": []string{fees[0].ID},
	})
	if code != http.StatusCreated {
		t.Fatalf("create payout status=%d", code)
	}
}
