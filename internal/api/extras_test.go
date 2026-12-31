package api

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"bimbel/internal/store"
)

func TestAnnouncementsAndExamScores(t *testing.T) {
	t.Setenv("OWNER_PASSWORD", "owner-password-123")
	t.Setenv("PARENT_LINK_SECRET", "test-parent-link-secret-0123456789")
	dbPath := filepath.Join(t.TempDir(), "extras_test.db")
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

	_, rawT := owner.do("POST", "/api/users", map[string]string{
		"name": "Pak Dani", "email": "dani@bimbel.test", "password": "password123456", "subjects": "Matematika",
	})
	var teacher store.User
	_ = json.Unmarshal(rawT, &teacher)

	teacherClient := newClient(t, srv.URL)
	if code, _ := teacherClient.do("POST", "/api/auth/login", map[string]string{
		"email": "dani@bimbel.test", "password": "password123456",
	}); code != http.StatusOK {
		t.Fatalf("teacher login failed: %d", code)
	}

	_, rawStu := owner.do("POST", "/api/students", map[string]string{
		"name": "Dina", "level": "SMP 7", "guardianName": "Ibu Sari", "guardianPhone": "08123",
	})
	var stu store.Student
	_ = json.Unmarshal(rawStu, &stu)

	_, rawLink := owner.do("POST", "/api/students/"+stu.ID+"/parent-links", nil)
	var linkRes struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rawLink, &linkRes)

	// Dina adalah siswa privat Pak Dani (guru hanya mencatat nilai siswanya).
	if code, rawEnr := owner.do("POST", "/api/enrollments", map[string]any{
		"studentId": stu.ID, "teacherId": teacher.ID, "name": "Privat Matematika",
		"price": 600000, "total": 4, "daysOfWeek": []int{1, 3}, "startTime": "15:00",
	}); code != http.StatusCreated && code != http.StatusOK {
		t.Fatalf("enroll private failed: %d %s", code, string(rawEnr))
	}

	// 1. Pengumuman: Teacher dilarang buat (403); Owner buat -> tampil di portal wali
	if code, _ := teacherClient.do("POST", "/api/announcements", map[string]string{
		"title": "Test", "body": "Isi",
	}); code != http.StatusForbidden {
		t.Fatalf("expected 403 for teacher announcement, got %d", code)
	}
	code, rawAnn := owner.do("POST", "/api/announcements", map[string]string{
		"title": "Libur Akhir Tahun", "body": "Bimbel libur tanggal 31 Desember.",
	})
	if code != http.StatusCreated {
		t.Fatalf("create announcement failed: %d %s", code, string(rawAnn))
	}

	// 2. Nilai Ujian: Teacher input -> PENDING (tidak muncul di portal wali); Owner approve -> APPROVED (muncul)
	code, rawScore := teacherClient.do("POST", "/api/exam-scores", map[string]any{
		"studentId": stu.ID, "examType": "UTS", "subject": "Matematika", "score": 88, "examDate": "2026-12-20", "note": "Bagus",
	})
	if code != http.StatusCreated {
		t.Fatalf("teacher create exam score failed: %d %s", code, string(rawScore))
	}
	var sc store.ExamScore
	_ = json.Unmarshal(rawScore, &sc)
	if sc.Status != "PENDING" {
		t.Fatalf("expected PENDING status for teacher score, got %s", sc.Status)
	}

	// Portal sebelum approve: ada pengumuman, belum ada nilai UTS 88
	_, htmlBefore := owner.do("GET", "/p/"+linkRes.Token, nil)
	if !strings.Contains(string(htmlBefore), "Libur Akhir Tahun") {
		t.Fatalf("expected announcement on parent portal")
	}
	// Cek label nilainya, bukan angka "88" yang bisa muncul di token/nomor lain.
	if strings.Contains(string(htmlBefore), "Matematika (UTS)") {
		t.Fatalf("pending exam score must not appear on parent portal")
	}

	// Owner approve -> tampil di portal wali
	if code, _ := owner.do("POST", "/api/exam-scores/"+sc.ID+"/approve", nil); code != http.StatusOK {
		t.Fatalf("approve exam score failed: %d", code)
	}
	_, htmlAfter := owner.do("GET", "/p/"+linkRes.Token, nil)
	if !strings.Contains(string(htmlAfter), "Matematika (UTS)") || !strings.Contains(string(htmlAfter), "88") {
		t.Fatalf("expected approved exam score on parent portal")
	}

	// Owner buat nilai -> otomatis APPROVED
	code, rawOwnerScore := owner.do("POST", "/api/exam-scores", map[string]any{
		"studentId": stu.ID, "examType": "TRY_OUT", "subject": "IPA", "score": 92, "examDate": "2026-12-22",
	})
	if code != http.StatusCreated {
		t.Fatalf("owner create exam score failed: %d", code)
	}
	var sc2 store.ExamScore
	_ = json.Unmarshal(rawOwnerScore, &sc2)
	if sc2.Status != "APPROVED" {
		t.Fatalf("expected APPROVED for owner score, got %s", sc2.Status)
	}
}

func TestInvoiceProofAndCurriculum(t *testing.T) {
	t.Setenv("OWNER_PASSWORD", "owner-password-123")
	t.Setenv("PARENT_LINK_SECRET", "test-parent-link-secret-0123456789")
	dbPath := filepath.Join(t.TempDir(), "proof_cur_test.db")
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

	owner.do("POST", "/api/users", map[string]string{
		"name": "Bu Lia", "email": "lia@bimbel.test", "password": "password123456",
	})
	teacherClient := newClient(t, srv.URL)
	teacherClient.do("POST", "/api/auth/login", map[string]string{
		"email": "lia@bimbel.test", "password": "password123456",
	})

	// 1. Kelas INTERNASIONAL & Siswa NASIONAL
	code, rawCls := owner.do("POST", "/api/classes", map[string]string{
		"name": "English Cambridge", "subject": "English", "service": "GROUP", "location": "Ruang A", "curriculum": "INTERNASIONAL",
	})
	if code != http.StatusCreated {
		t.Fatalf("create class failed: %d %s", code, string(rawCls))
	}
	var cls store.ClassGroup
	_ = json.Unmarshal(rawCls, &cls)
	if cls.Curriculum != "INTERNASIONAL" {
		t.Fatalf("expected INTERNASIONAL curriculum, got %s", cls.Curriculum)
	}

	_, rawStu := owner.do("POST", "/api/students", map[string]string{
		"name": "Riko", "level": "SMP 8", "guardianName": "Pak Rudi", "guardianPhone": "081234", "curriculum": "NASIONAL",
	})
	var stu store.Student
	_ = json.Unmarshal(rawStu, &stu)
	if stu.Curriculum != "NASIONAL" {
		t.Fatalf("expected NASIONAL curriculum, got %s", stu.Curriculum)
	}

	// 2. Buat siklus + tagihan + tautan wali, lalu unggah bukti PNG via portal wali
	_, rawCyc := owner.do("POST", "/api/cycles", map[string]any{
		"studentId": stu.ID, "name": "English 4x", "service": "GROUP", "price": 500000, "total": 4,
	})
	var cyc store.Cycle
	_ = json.Unmarshal(rawCyc, &cyc)
	_, rawInv := owner.do("POST", "/api/invoices", map[string]string{"cycleId": cyc.ID})
	var inv store.Invoice
	_ = json.Unmarshal(rawInv, &inv)

	_, rawLink := owner.do("POST", "/api/students/"+stu.ID+"/parent-links", nil)
	var linkRes struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rawLink, &linkRes)

	// Minimal valid PNG header (8-byte signature + IHDR chunk)
	pngBytes := []byte{
		0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
		0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
		0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
		0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xDE,
	}
	var mp bytes.Buffer
	mw := multipart.NewWriter(&mp)
	fw, _ := mw.CreateFormFile("proof", "bukti.png")
	_, _ = fw.Write(pngBytes)
	_ = mw.Close()

	req, _ := http.NewRequest("POST", srv.URL+"/p/"+linkRes.Token+"/invoices/"+inv.ID+"/proof", &mp)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("Accept", "application/json")
	resp, err := (&http.Client{}).Do(req)
	if err != nil {
		t.Fatalf("upload proof error: %v", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 uploading proof, got %d", resp.StatusCode)
	}

	// Teacher dilarang lihat bukti (403); Owner bisa lihat (200 image/png)
	if c, _ := teacherClient.do("GET", "/api/invoices/"+inv.ID+"/proof", nil); c != http.StatusForbidden {
		t.Fatalf("expected 403 for teacher invoice proof, got %d", c)
	}
	if c, gotBytes := owner.do("GET", "/api/invoices/"+inv.ID+"/proof", nil); c != http.StatusOK || !bytes.Equal(gotBytes, pngBytes) {
		t.Fatalf("owner get proof failed: code=%d len=%d", c, len(gotBytes))
	}

	_, rawInvs := owner.do("GET", "/api/invoices", nil)
	var invs []store.Invoice
	_ = json.Unmarshal(rawInvs, &invs)
	if len(invs) != 1 || invs[0].ProofUploadedAt == nil {
		t.Fatalf("expected proofUploadedAt populated on invoice, got %+v", invs)
	}
}
