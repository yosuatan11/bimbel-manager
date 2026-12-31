package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"bimbel/internal/domain"
)

type Announcement struct {
	ID         string `json:"id"`
	Title      string `json:"title"`
	Body       string `json:"body"`
	Active     bool   `json:"active"`
	CreatedBy  string `json:"createdBy"`
	AuthorName string `json:"authorName,omitempty"`
	CreatedAt  string `json:"createdAt"`
}

type CreateAnnouncementInput struct {
	Title string `json:"title"`
	Body  string `json:"body"`
}

func (s *SQLiteStore) ListAnnouncements(ctx context.Context, activeOnly bool) ([]Announcement, error) {
	query := `
		SELECT a.id, a.title, a.body, a.active, a.created_by, COALESCE(u.name, ''), a.created_at
		FROM announcements a
		LEFT JOIN users u ON u.id = a.created_by
	`
	if activeOnly {
		query += ` WHERE a.active = 1`
	}
	query += ` ORDER BY a.created_at DESC`
	rows, err := s.db.QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Announcement{}
	for rows.Next() {
		var a Announcement
		var act int
		if err := rows.Scan(&a.ID, &a.Title, &a.Body, &act, &a.CreatedBy, &a.AuthorName, &a.CreatedAt); err != nil {
			return nil, err
		}
		a.Active = act == 1
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *SQLiteStore) CreateAnnouncement(ctx context.Context, actorID string, in CreateAnnouncementInput) (Announcement, error) {
	in.Title = strings.TrimSpace(in.Title)
	in.Body = strings.TrimSpace(in.Body)
	if in.Title == "" || in.Body == "" {
		return Announcement{}, domain.NewBusinessError("Judul dan isi pengumuman wajib diisi.")
	}
	tx, err := s.beginTx(ctx)
	if err != nil {
		return Announcement{}, err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return Announcement{}, err
	}
	id := newID()
	now := nowUTC()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO announcements (id, title, body, active, created_by, created_at)
		VALUES (?, ?, ?, 1, ?, ?)
	`, id, in.Title, in.Body, actorID, now); err != nil {
		return Announcement{}, err
	}
	if err := logAudit(tx, actorID, "CREATE_ANNOUNCEMENT", id, "Membuat pengumuman: "+in.Title); err != nil {
		return Announcement{}, err
	}
	if err := tx.Commit(); err != nil {
		return Announcement{}, err
	}
	return Announcement{
		ID: id, Title: in.Title, Body: in.Body, Active: true, CreatedBy: actorID, CreatedAt: now,
	}, nil
}

func (s *SQLiteStore) DeleteAnnouncement(ctx context.Context, actorID, id string) error {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `DELETE FROM announcements WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewBusinessError("Pengumuman tidak ditemukan.")
	}
	if err := logAudit(tx, actorID, "DELETE_ANNOUNCEMENT", id, "Menghapus pengumuman"); err != nil {
		return err
	}
	return tx.Commit()
}

type ExamScore struct {
	ID          string  `json:"id"`
	StudentID   string  `json:"studentId"`
	StudentName string  `json:"studentName,omitempty"`
	ExamType    string  `json:"examType"`
	Subject     string  `json:"subject"`
	Score       int     `json:"score"`
	ExamDate    string  `json:"examDate"`
	Note        string  `json:"note"`
	Status      string  `json:"status"`
	AuthorID    string  `json:"authorId"`
	AuthorName  string  `json:"authorName,omitempty"`
	ApprovedAt  *string `json:"approvedAt,omitempty"`
	CreatedAt   string  `json:"createdAt"`
}

type CreateExamScoreInput struct {
	StudentID string `json:"studentId"`
	ExamType  string `json:"examType"`
	Subject   string `json:"subject"`
	Score     int    `json:"score"`
	ExamDate  string `json:"examDate"`
	Note      string `json:"note"`
}

func (s *SQLiteStore) ListExamScores(ctx context.Context, u User, studentID string) ([]ExamScore, error) {
	query := `
		SELECT e.id, e.student_id, st.name, e.exam_type, e.subject, e.score, e.exam_date,
		       e.note, e.status, e.author_id, COALESCE(au.name, ''), e.approved_at, e.created_at
		FROM exam_scores e
		JOIN students st ON st.id = e.student_id
		LEFT JOIN users au ON au.id = e.author_id
		WHERE 1=1
	`
	var args []any
	if strings.TrimSpace(studentID) != "" {
		query += ` AND e.student_id = ?`
		args = append(args, strings.TrimSpace(studentID))
	}
	if u.Role != "OWNER" && u.Role != "ADMIN" {
		// Guru hanya melihat nilai yang dia catat sendiri atau nilai siswa
		// yang dia ajar.
		query += ` AND (e.author_id = ? OR EXISTS (
			SELECT 1 FROM students st
			WHERE st.id = e.student_id AND st.active = 1 AND ` +
			teacherTeachesStudentCondition("st.id") + `
		))`
		args = append(args, u.ID)
		args = append(args, teacherTeachesStudentArgs(u.ID)...)
	}
	query += ` ORDER BY e.exam_date DESC, e.created_at DESC`
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ExamScore{}
	for rows.Next() {
		var es ExamScore
		var app sql.NullString
		if err := rows.Scan(&es.ID, &es.StudentID, &es.StudentName, &es.ExamType, &es.Subject, &es.Score,
			&es.ExamDate, &es.Note, &es.Status, &es.AuthorID, &es.AuthorName, &app, &es.CreatedAt); err != nil {
			return nil, err
		}
		if app.Valid {
			es.ApprovedAt = &app.String
		}
		out = append(out, es)
	}
	return out, rows.Err()
}

func (s *SQLiteStore) ListApprovedExamScores(ctx context.Context, studentID string) ([]ExamScore, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT e.id, e.student_id, st.name, e.exam_type, e.subject, e.score, e.exam_date,
		       e.note, e.status, e.author_id, COALESCE(au.name, ''), e.approved_at, e.created_at
		FROM exam_scores e
		JOIN students st ON st.id = e.student_id
		LEFT JOIN users au ON au.id = e.author_id
		WHERE e.student_id = ? AND e.status = 'APPROVED'
		ORDER BY e.exam_date DESC, e.created_at DESC
	`, studentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ExamScore{}
	for rows.Next() {
		var es ExamScore
		var app sql.NullString
		if err := rows.Scan(&es.ID, &es.StudentID, &es.StudentName, &es.ExamType, &es.Subject, &es.Score,
			&es.ExamDate, &es.Note, &es.Status, &es.AuthorID, &es.AuthorName, &app, &es.CreatedAt); err != nil {
			return nil, err
		}
		if app.Valid {
			es.ApprovedAt = &app.String
		}
		out = append(out, es)
	}
	return out, rows.Err()
}

func (s *SQLiteStore) CreateExamScore(ctx context.Context, u User, in CreateExamScoreInput) (ExamScore, error) {
	in.StudentID = strings.TrimSpace(in.StudentID)
	in.Subject = strings.TrimSpace(in.Subject)
	in.ExamDate = strings.TrimSpace(in.ExamDate)
	in.Note = strings.TrimSpace(in.Note)
	if in.StudentID == "" || in.Subject == "" || in.ExamDate == "" {
		return ExamScore{}, domain.NewBusinessError("Siswa, mata pelajaran, dan tanggal ujian wajib diisi.")
	}
	switch in.ExamType {
	case "ULANGAN", "UTS", "UAS", "TRY_OUT":
	default:
		return ExamScore{}, domain.NewBusinessError("Jenis ujian harus ULANGAN, UTS, UAS, atau TRY_OUT.")
	}
	if in.Score < 0 || in.Score > 100 {
		return ExamScore{}, domain.NewBusinessError("Nilai harus antara 0 sampai 100.")
	}
	if _, err := time.Parse("2006-01-02", in.ExamDate); err != nil {
		return ExamScore{}, domain.NewBusinessError("Format tanggal ujian tidak valid (YYYY-MM-DD).")
	}

	if u.Role != "OWNER" && u.Role != "ADMIN" {
		// Guru hanya boleh mencatat nilai untuk siswa yang dia ajar. Dicek
		// sebelum transaksi dibuka (pool SQLite satu koneksi).
		ok, err := s.teacherTeachesStudent(ctx, u.ID, in.StudentID)
		if err != nil {
			return ExamScore{}, err
		}
		if !ok {
			return ExamScore{}, domain.NewForbiddenError("Akses siswa hanya untuk pemilik, admin, atau guru pengampu.")
		}
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return ExamScore{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var stuName string
	err = tx.QueryRowContext(ctx, `SELECT name FROM students WHERE id = ?`, in.StudentID).Scan(&stuName)
	if errors.Is(err, sql.ErrNoRows) {
		return ExamScore{}, domain.NewBusinessError("Siswa tidak ditemukan.")
	}
	if err != nil {
		return ExamScore{}, err
	}

	id := newID()
	now := nowUTC()
	status := "PENDING"
	var reviewedBy, approvedAt *string
	if u.Role == "OWNER" || u.Role == "ADMIN" {
		status = "APPROVED"
		reviewedBy = &u.ID
		approvedAt = &now
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO exam_scores (id, student_id, exam_type, subject, score, exam_date, note, status, author_id, reviewed_by, approved_at, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, id, in.StudentID, in.ExamType, in.Subject, in.Score, in.ExamDate, in.Note, status, u.ID, reviewedBy, approvedAt, now); err != nil {
		return ExamScore{}, err
	}
	if err := logAudit(tx, u.ID, "CREATE_EXAM_SCORE", id, fmt.Sprintf("Mencatat nilai %s %s (%d) untuk %s", in.ExamType, in.Subject, in.Score, stuName)); err != nil {
		return ExamScore{}, err
	}
	if status == "PENDING" {
		if err := notifyExamScoreTx(ctx, tx, u.ID, id, stuName, in.ExamType, in.Subject); err != nil {
			return ExamScore{}, err
		}
	}
	if err := tx.Commit(); err != nil {
		return ExamScore{}, err
	}
	return ExamScore{
		ID: id, StudentID: in.StudentID, StudentName: stuName, ExamType: in.ExamType, Subject: in.Subject,
		Score: in.Score, ExamDate: in.ExamDate, Note: in.Note, Status: status, AuthorID: u.ID,
		AuthorName: u.Name, ApprovedAt: approvedAt, CreatedAt: now,
	}, nil
}

func (s *SQLiteStore) ApproveExamScore(ctx context.Context, actorID, id string) error {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return err
	}
	now := nowUTC()
	res, err := tx.ExecContext(ctx, `
		UPDATE exam_scores SET status = 'APPROVED', reviewed_by = ?, approved_at = ?
		WHERE id = ? AND status = 'PENDING'
	`, actorID, now, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewBusinessError("Catatan nilai tidak ditemukan atau sudah disetujui.")
	}
	if err := logAudit(tx, actorID, "APPROVE_EXAM_SCORE", id, "Menyetujui catatan nilai ujian"); err != nil {
		return err
	}
	if err := notifyExamApprovedTx(ctx, tx, actorID, id); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *SQLiteStore) DeleteExamScore(ctx context.Context, actorID, id string) error {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `DELETE FROM exam_scores WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewBusinessError("Catatan nilai tidak ditemukan.")
	}
	if err := logAudit(tx, actorID, "DELETE_EXAM_SCORE", id, "Menghapus catatan nilai ujian"); err != nil {
		return err
	}
	return tx.Commit()
}
