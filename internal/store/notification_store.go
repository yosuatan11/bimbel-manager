package store

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"

	"bimbel/internal/domain"
)

// Notifikasi: kejadian yang dikerjakan orang lain dan perlu diketahui seorang pengguna
// (laporan diajukan, bukti bayar masuk, sesi dibatalkan, honor dibayar, ...). Berbeda dari
// daftar "perlu ditindak" yang dihitung dari keadaan data. Disimpan per penerima, lengkap
// dengan waktu dibaca, supaya status baca ikut di HP maupun laptop.

const notificationsSchema = `
CREATE TABLE IF NOT EXISTS notifications (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	kind TEXT NOT NULL,
	actor TEXT NOT NULL DEFAULT '',
	verb TEXT NOT NULL,
	subject TEXT NOT NULL DEFAULT '',
	extra TEXT NOT NULL DEFAULT '',
	link TEXT NOT NULL DEFAULT '',
	link_id TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at);
`

// Notification dibaca sebagai: [Actor] Verb [Subject] Extra, mis.
// "Rina Kusuma" "mengajukan laporan" "Fisika SMA 10 — Pagi" "· Sel, 23 Des".
type Notification struct {
	ID        string  `json:"id"`
	Kind      string  `json:"kind"`
	Actor     string  `json:"actor"`
	Verb      string  `json:"verb"`
	Subject   string  `json:"subject"`
	Extra     string  `json:"extra"`
	Link      string  `json:"link"`
	LinkID    string  `json:"linkId"`
	CreatedAt string  `json:"createdAt"`
	ReadAt    *string `json:"readAt"`
}

type NotificationList struct {
	Items  []Notification `json:"items"`
	Unread int            `json:"unread"`
}

type notice struct {
	Kind, Actor, Verb, Subject, Extra, Link, LinkID string
}

// notifyTx mencatat satu notifikasi untuk tiap penerima. Kejadian yang sama atas item yang
// sama (mis. laporan tiap siswa dari satu sesi) digabung ke notifikasi yang belum dibaca.
func notifyTx(ctx context.Context, tx *sql.Tx, recipients []string, n notice) error {
	seen := map[string]bool{}
	now := nowUTC()
	for _, uid := range recipients {
		if uid == "" || seen[uid] {
			continue
		}
		seen[uid] = true
		if n.LinkID != "" {
			res, err := tx.ExecContext(ctx, `
				UPDATE notifications SET actor = ?, verb = ?, subject = ?, extra = ?, created_at = ?
				WHERE user_id = ? AND kind = ? AND link_id = ? AND read_at IS NULL
			`, n.Actor, n.Verb, n.Subject, n.Extra, now, uid, n.Kind, n.LinkID)
			if err != nil {
				return fmt.Errorf("update notification: %w", err)
			}
			if k, _ := res.RowsAffected(); k > 0 {
				continue
			}
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO notifications (id, user_id, kind, actor, verb, subject, extra, link, link_id, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, newID(), uid, n.Kind, n.Actor, n.Verb, n.Subject, n.Extra, n.Link, n.LinkID, now); err != nil {
			return fmt.Errorf("insert notification: %w", err)
		}
	}
	return nil
}

// ownerRecipientsTx: pemilik aktif saja (untuk notifikasi khusus keuangan/bukti bayar).
func ownerRecipientsTx(ctx context.Context, tx *sql.Tx) ([]string, error) {
	rows, err := tx.QueryContext(ctx, `SELECT id FROM users WHERE role = 'OWNER' AND active = 1`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// staffRecipientsTx: pemilik dan admin aktif, kecuali yang melakukan kejadiannya.
func staffRecipientsTx(ctx context.Context, tx *sql.Tx, exceptID string) ([]string, error) {
	rows, err := tx.QueryContext(ctx, `
		SELECT id FROM users WHERE role IN ('OWNER', 'ADMIN') AND active = 1 AND id <> ?
	`, exceptID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// otherUser: penerima tunggal, kosong bila dia sendiri yang melakukannya.
func otherUser(uid, actorID string) []string {
	if uid == "" || uid == actorID {
		return nil
	}
	return []string{uid}
}

func userNameTx(ctx context.Context, tx *sql.Tx, id string) string {
	var name string
	_ = tx.QueryRowContext(ctx, `SELECT name FROM users WHERE id = ?`, id).Scan(&name)
	return name
}

type lessonBrief struct{ ID, Title, TeacherID, StartsAt string }

func lessonBriefTx(ctx context.Context, tx *sql.Tx, lessonID string) (lessonBrief, error) {
	l := lessonBrief{ID: lessonID}
	err := tx.QueryRowContext(ctx, `SELECT title, teacher_id, starts_at FROM lessons WHERE id = ?`, lessonID).
		Scan(&l.Title, &l.TeacherID, &l.StartsAt)
	return l, err
}

var (
	wibZone   = time.FixedZone("WIB", 7*3600)
	dayShort  = []string{"Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"}
	monthAbbr = []string{"Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"}
)

// whenWIB: "Sab, 27 Des 10.00" dari waktu ISO.
func whenWIB(iso string) string {
	t, err := time.Parse(time.RFC3339Nano, iso)
	if err != nil {
		return ""
	}
	t = t.In(wibZone)
	return fmt.Sprintf("%s, %d %s %02d.%02d", dayShort[t.Weekday()], t.Day(), monthAbbr[t.Month()-1], t.Hour(), t.Minute())
}

// --- Kejadian ---

func notifyReportSubmittedTx(ctx context.Context, tx *sql.Tx, actorID, lessonID string) error {
	l, err := lessonBriefTx(ctx, tx, lessonID)
	if err != nil {
		return err
	}
	to, err := staffRecipientsTx(ctx, tx, actorID)
	if err != nil {
		return err
	}
	return notifyTx(ctx, tx, to, notice{
		Kind: "REPORT_SUBMITTED", Actor: userNameTx(ctx, tx, actorID), Verb: "mengajukan laporan",
		Subject: l.Title, Extra: "· " + whenWIB(l.StartsAt), Link: "lesson", LinkID: lessonID,
	})
}

func notifyReportReviewedTx(ctx context.Context, tx *sql.Tx, actorID, lessonID, decision, note string) error {
	l, err := lessonBriefTx(ctx, tx, lessonID)
	if err != nil {
		return err
	}
	n := notice{
		Kind: "REPORT_APPROVED", Actor: userNameTx(ctx, tx, actorID), Verb: "menyetujui laporan",
		Subject: l.Title, Extra: "· " + whenWIB(l.StartsAt), Link: "lesson", LinkID: lessonID,
	}
	if decision == "REVISION" {
		n.Kind, n.Verb = "REPORT_REVISION", "meminta revisi laporan"
		if note != "" {
			n.Extra = "· " + note
		}
	}
	return notifyTx(ctx, tx, otherUser(l.TeacherID, actorID), n)
}

func notifyLessonCancelledTx(ctx context.Context, tx *sql.Tx, actorID, lessonID, reason string) error {
	l, err := lessonBriefTx(ctx, tx, lessonID)
	if err != nil {
		return err
	}
	extra := "· " + whenWIB(l.StartsAt)
	if reason != "" && reason != "Dibatalkan" {
		extra += " · " + reason
	}
	return notifyTx(ctx, tx, otherUser(l.TeacherID, actorID), notice{
		Kind: "LESSON_CANCELLED", Actor: userNameTx(ctx, tx, actorID), Verb: "membatalkan sesi",
		Subject: l.Title, Extra: extra, Link: "lesson", LinkID: lessonID,
	})
}

func notifyLessonsScheduledTx(ctx context.Context, tx *sql.Tx, actorID, teacherID string, first Lesson, count int, verb string) error {
	extra := "· " + whenWIB(first.StartsAt)
	if count > 1 {
		extra = fmt.Sprintf("· %d sesi, mulai %s", count, whenWIB(first.StartsAt))
	}
	return notifyTx(ctx, tx, otherUser(teacherID, actorID), notice{
		Kind: "LESSON_SCHEDULED", Actor: userNameTx(ctx, tx, actorID), Verb: verb,
		Subject: first.Title, Extra: extra, Link: "lesson", LinkID: first.ID,
	})
}

func notifyPayoutTx(ctx context.Context, tx *sql.Tx, actorID, teacherID string, amount, sessions int) error {
	return notifyTx(ctx, tx, otherUser(teacherID, actorID), notice{
		Kind: "PAYOUT", Actor: userNameTx(ctx, tx, actorID), Verb: "membayar honor",
		Subject: "Rp " + formatIntDots(amount), Extra: fmt.Sprintf("· %d sesi", sessions), Link: "honor",
	})
}

func notifyInvoiceProofTx(ctx context.Context, tx *sql.Tx, studentID, invoiceID, invNo string) error {
	to, err := ownerRecipientsTx(ctx, tx)
	if err != nil {
		return err
	}
	var stu string
	_ = tx.QueryRowContext(ctx, `SELECT name FROM students WHERE id = ?`, studentID).Scan(&stu)
	return notifyTx(ctx, tx, to, notice{
		Kind: "INVOICE_PROOF", Actor: "Wali " + stu, Verb: "mengunggah bukti bayar",
		Subject: invNo, Link: "invoice", LinkID: invoiceID,
	})
}

func notifyExamScoreTx(ctx context.Context, tx *sql.Tx, actorID, scoreID, student, examType, subject string) error {
	to, err := staffRecipientsTx(ctx, tx, actorID)
	if err != nil {
		return err
	}
	return notifyTx(ctx, tx, to, notice{
		Kind: "EXAM_SCORE", Actor: userNameTx(ctx, tx, actorID), Verb: "mencatat nilai",
		Subject: student, Extra: "· " + examLabel(examType) + " " + subject, Link: "scores", LinkID: scoreID,
	})
}

func notifyExamApprovedTx(ctx context.Context, tx *sql.Tx, actorID, scoreID string) error {
	var author, student, examType, subject string
	err := tx.QueryRowContext(ctx, `
		SELECT e.author_id, s.name, e.exam_type, e.subject FROM exam_scores e JOIN students s ON s.id = e.student_id WHERE e.id = ?
	`, scoreID).Scan(&author, &student, &examType, &subject)
	if err != nil {
		return err
	}
	return notifyTx(ctx, tx, otherUser(author, actorID), notice{
		Kind: "EXAM_APPROVED", Actor: userNameTx(ctx, tx, actorID), Verb: "menyetujui nilai",
		Subject: student, Extra: "· " + examLabel(examType) + " " + subject, Link: "scores", LinkID: scoreID,
	})
}

func notifyEnrollTx(ctx context.Context, tx *sql.Tx, actorID, studentID, student, cycle string) error {
	to, err := staffRecipientsTx(ctx, tx, actorID)
	if err != nil {
		return err
	}
	return notifyTx(ctx, tx, to, notice{
		Kind: "ENROLL", Actor: userNameTx(ctx, tx, actorID), Verb: "mendaftarkan",
		Subject: student, Extra: "ke " + cycle, Link: "student", LinkID: studentID,
	})
}

func examLabel(t string) string {
	switch t {
	case "ULANGAN":
		return "Ulangan"
	case "TRY_OUT":
		return "Try Out"
	}
	return t
}

// --- Baca ---

func (s *SQLiteStore) ListNotifications(ctx context.Context, userID string, limit int) (NotificationList, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	out := NotificationList{Items: []Notification{}}
	if err := s.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL
	`, userID).Scan(&out.Unread); err != nil {
		return out, err
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, kind, actor, verb, subject, extra, link, link_id, created_at, read_at
		FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?
	`, userID, limit)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var n Notification
		var readAt sql.NullString
		if err := rows.Scan(&n.ID, &n.Kind, &n.Actor, &n.Verb, &n.Subject, &n.Extra, &n.Link, &n.LinkID, &n.CreatedAt, &readAt); err != nil {
			return out, err
		}
		if readAt.Valid {
			n.ReadAt = &readAt.String
		}
		out.Items = append(out.Items, n)
	}
	return out, rows.Err()
}

// MarkNotificationsRead menandai notifikasi milik userID sudah dibaca; ids kosong = semuanya.
func (s *SQLiteStore) MarkNotificationsRead(ctx context.Context, userID string, ids []string) error {
	now := nowUTC()
	if len(ids) == 0 {
		_, err := s.db.ExecContext(ctx, `UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL`, now, userID)
		return err
	}
	if len(ids) > 200 {
		return domain.NewBusinessError("Terlalu banyak notifikasi.")
	}
	args := []any{now, userID}
	for _, id := range ids {
		args = append(args, id)
	}
	_, err := s.db.ExecContext(ctx, `
		UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL
		AND id IN (`+strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",")+`)
	`, args...)
	return err
}
