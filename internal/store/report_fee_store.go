package store

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"bimbel/internal/domain"
)

// --- Reports ---

func (s *SQLiteStore) ListReports(ctx context.Context, teacherID, status string) ([]Report, error) {
	query := `
		SELECT r.id, r.participation_id, r.author_id, u.name, st.name, l.title, l.starts_at,
		       r.version, r.status, r.topic, r.understanding, r.progress, r.difficulty,
		       r.next_steps, r.review_note, r.reviewed_by, r.approved_at, r.created_at, r.updated_at
		FROM reports r
		JOIN participations p ON p.id = r.participation_id
		JOIN lessons l ON l.id = p.lesson_id
		JOIN cycles c ON c.id = p.cycle_id
		JOIN students st ON st.id = c.student_id
		JOIN users u ON u.id = r.author_id
		WHERE 1=1
	`
	var args []any
	if teacherID != "" {
		query += ` AND (r.author_id = ? OR l.teacher_id = ?)`
		args = append(args, teacherID, teacherID)
	}
	if status != "" {
		query += ` AND r.status = ?`
		args = append(args, status)
	}
	query += ` ORDER BY r.updated_at DESC`

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Report
	for rows.Next() {
		var r Report
		if err := rows.Scan(&r.ID, &r.ParticipationID, &r.AuthorID, &r.AuthorName, &r.StudentName,
			&r.LessonTitle, &r.LessonStartsAt, &r.Version, &r.Status, &r.Topic, &r.Understanding,
			&r.Progress, &r.Difficulty, &r.NextSteps, &r.ReviewNote, &r.ReviewedBy, &r.ApprovedAt,
			&r.CreatedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

type SaveReportInput struct {
	ParticipationID string `json:"participationId"`
	Topic           string `json:"topic"`
	Understanding   string `json:"understanding"`
	Progress        string `json:"progress"`
	Difficulty      string `json:"difficulty"`
	NextSteps       string `json:"nextSteps"`
}

func (s *SQLiteStore) SaveReport(ctx context.Context, actorID string, in SaveReportInput) (Report, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return Report{}, err
	}
	defer func() { _ = tx.Rollback() }()
	rep, err := saveReportTx(ctx, tx, actorID, in)
	if err != nil {
		return Report{}, err
	}
	if err := tx.Commit(); err != nil {
		return Report{}, err
	}
	return rep, nil
}

func saveReportTx(ctx context.Context, tx *sql.Tx, actorID string, in SaveReportInput) (Report, error) {
	if in.ParticipationID == "" {
		return Report{}, domain.NewBusinessError("Partisipasi sesi wajib dipilih.")
	}
	in.Topic = strings.TrimSpace(in.Topic)
	in.Progress = strings.TrimSpace(in.Progress)
	in.Understanding = strings.TrimSpace(in.Understanding)
	if in.Topic == "" || in.Progress == "" {
		return Report{}, domain.NewBusinessError("Materi dan perkembangan anak wajib diisi.")
	}
	if !validUnderstanding[in.Understanding] {
		return Report{}, domain.NewBusinessError("Tingkat pemahaman harus Sangat Baik, Baik, atau Cukup.")
	}

	var attendance sql.NullString
	var lessonTeacherID, lessonID string
	if err := tx.QueryRowContext(ctx, `
		SELECT p.attendance, l.teacher_id, l.id
		FROM participations p
		JOIN lessons l ON l.id = p.lesson_id
		WHERE p.id = ?
	`, in.ParticipationID).Scan(&attendance, &lessonTeacherID, &lessonID); err != nil {
		return Report{}, domain.NewBusinessError("Data kehadiran peserta tidak ditemukan.")
	}
	if _, _, _, err := requireLessonActorTx(ctx, tx, actorID, lessonID); err != nil {
		// Penulis laporan yang sudah ada tetap boleh mengedit draft/revisinya
		// sendiri walau guru sesi kemudian berubah.
		var authorID string
		aerr := tx.QueryRowContext(ctx, `
			SELECT author_id FROM reports WHERE participation_id = ?
			ORDER BY version DESC LIMIT 1
		`, in.ParticipationID).Scan(&authorID)
		if aerr != nil || authorID != actorID {
			return Report{}, err
		}
	}
	if !attendance.Valid || attendance.String != "PRESENT" {
		return Report{}, domain.NewBusinessError("Laporan hanya dapat dibuat untuk peserta yang hadir.")
	}
	authorID := lessonTeacherID
	if authorID == "" {
		authorID = actorID
	}

	var existingID, existingStatus string
	var existingVer int
	err := tx.QueryRowContext(ctx, `
		SELECT id, status, version FROM reports
		WHERE participation_id = ?
		ORDER BY version DESC LIMIT 1
	`, in.ParticipationID).Scan(&existingID, &existingStatus, &existingVer)

	now := nowUTC()
	var reportID string
	var version int
	if err == nil && (existingStatus == "DRAFT" || existingStatus == "REVISION") {
		reportID = existingID
		version = existingVer
		if _, err := tx.ExecContext(ctx, `
			UPDATE reports
			SET topic = ?, understanding = ?, progress = ?, difficulty = ?, next_steps = ?, updated_at = ?
			WHERE id = ?
		`, in.Topic, strings.TrimSpace(in.Understanding), in.Progress,
			strings.TrimSpace(in.Difficulty), strings.TrimSpace(in.NextSteps), now, reportID); err != nil {
			return Report{}, err
		}
	} else {
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return Report{}, err
		}
		version = existingVer + 1
		if errors.Is(err, sql.ErrNoRows) {
			version = 1
		}
		reportID = newID()
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO reports (
				id, participation_id, author_id, version, status,
				topic, understanding, progress, difficulty, next_steps,
				review_note, created_at, updated_at
			) VALUES (?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?, ?, '', ?, ?)
		`, reportID, in.ParticipationID, authorID, version, in.Topic,
			strings.TrimSpace(in.Understanding), in.Progress,
			strings.TrimSpace(in.Difficulty), strings.TrimSpace(in.NextSteps), now, now); err != nil {
			return Report{}, err
		}
	}

	if err := logAudit(tx, actorID, "SAVE_REPORT", reportID, fmt.Sprintf("Menyimpan draft laporan v%d", version)); err != nil {
		return Report{}, err
	}
	return Report{
		ID: reportID, ParticipationID: in.ParticipationID, AuthorID: authorID,
		Version: version, Status: "DRAFT", Topic: in.Topic,
		Understanding: strings.TrimSpace(in.Understanding), Progress: in.Progress,
		Difficulty: strings.TrimSpace(in.Difficulty), NextSteps: strings.TrimSpace(in.NextSteps),
		CreatedAt: now, UpdatedAt: now,
	}, nil
}

func (s *SQLiteStore) SubmitReport(ctx context.Context, actorID, reportID string) error {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := submitReportTx(ctx, tx, actorID, reportID); err != nil {
		return err
	}
	return tx.Commit()
}

func submitReportTx(ctx context.Context, tx *sql.Tx, actorID, reportID string) error {
	var lessonID, topic, progress, status, authorID string
	err := tx.QueryRowContext(ctx, `
		SELECT p.lesson_id, r.topic, r.progress, r.status, r.author_id
		FROM reports r JOIN participations p ON p.id = r.participation_id
		WHERE r.id = ?
	`, reportID).Scan(&lessonID, &topic, &progress, &status, &authorID)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.NewBusinessError("Laporan tidak ditemukan.")
	}
	if err != nil {
		return err
	}
	// Laporan milik guru = yang dia buat (author) atau sesi yang dia ajar.
	if authorID != actorID {
		if _, _, _, err := requireLessonActorTx(ctx, tx, actorID, lessonID); err != nil {
			return err
		}
	}
	if status != "DRAFT" && status != "REVISION" {
		return domain.NewBusinessError("Laporan tidak bisa diajukan pada status ini.")
	}
	if strings.TrimSpace(topic) == "" || strings.TrimSpace(progress) == "" {
		return domain.NewBusinessError("Materi dan perkembangan anak wajib diisi sebelum laporan diajukan.")
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE reports SET status = 'SUBMITTED', updated_at = ?
		WHERE id = ? AND status IN ('DRAFT', 'REVISION')
	`, nowUTC(), reportID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewBusinessError("Laporan tidak ditemukan atau tidak bisa diajukan.")
	}
	if err := logAudit(tx, actorID, "SUBMIT_REPORT", reportID, "Mengajukan laporan untuk review"); err != nil {
		return err
	}
	return notifyReportSubmittedTx(ctx, tx, actorID, lessonID)
}

func (s *SQLiteStore) ReviewReport(ctx context.Context, actorID, reportID, decision, note string) error {
	if decision != "APPROVED" && decision != "REVISION" {
		return domain.NewBusinessError("Keputusan review harus APPROVED atau REVISION.")
	}
	note = strings.TrimSpace(note)
	if decision == "REVISION" && note == "" {
		return domain.NewBusinessError("Catatan revisi wajib diisi.")
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	now := nowUTC()
	var approvedAt *string
	if decision == "APPROVED" {
		approvedAt = &now
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE reports
		SET status = ?, review_note = ?, reviewed_by = ?, approved_at = ?, updated_at = ?
		WHERE id = ? AND status = 'SUBMITTED'
	`, decision, note, actorID, approvedAt, now, reportID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewBusinessError("Laporan tidak ditemukan atau belum diajukan.")
	}
	if err := logAudit(tx, actorID, "REVIEW_REPORT", reportID, "Review laporan: "+decision); err != nil {
		return err
	}
	var lessonID string
	if err := tx.QueryRowContext(ctx, `
		SELECT p.lesson_id FROM reports r JOIN participations p ON p.id = r.participation_id WHERE r.id = ?
	`, reportID).Scan(&lessonID); err != nil {
		return err
	}
	if err := notifyReportReviewedTx(ctx, tx, actorID, lessonID, decision, note); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *SQLiteStore) ApproveSubmittedReports(ctx context.Context, actorID, lessonID string) (int, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return 0, err
	}
	now := nowUTC()
	lessonID = strings.TrimSpace(lessonID)
	// Sesi yang laporannya akan disetujui, untuk memberi tahu gurunya masing-masing.
	lrows, err := tx.QueryContext(ctx, `
		SELECT DISTINCT p.lesson_id FROM reports r JOIN participations p ON p.id = r.participation_id
		WHERE r.status = 'SUBMITTED' AND (? = '' OR p.lesson_id = ?)
	`, lessonID, lessonID)
	if err != nil {
		return 0, err
	}
	var lessonIDs []string
	for lrows.Next() {
		var id string
		if err := lrows.Scan(&id); err != nil {
			lrows.Close()
			return 0, err
		}
		lessonIDs = append(lessonIDs, id)
	}
	lrows.Close()
	var res sql.Result
	if lessonID == "" {
		res, err = tx.ExecContext(ctx, `
			UPDATE reports
			SET status = 'APPROVED', review_note = 'Disetujui massal', reviewed_by = ?, approved_at = ?, updated_at = ?
			WHERE status = 'SUBMITTED'
		`, actorID, now, now)
	} else {
		res, err = tx.ExecContext(ctx, `
			UPDATE reports
			SET status = 'APPROVED', review_note = 'Disetujui massal', reviewed_by = ?, approved_at = ?, updated_at = ?
			WHERE status = 'SUBMITTED'
			  AND participation_id IN (SELECT id FROM participations WHERE lesson_id = ?)
		`, actorID, now, now, lessonID)
	}
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	if n > 0 {
		for _, lid := range lessonIDs {
			if err := notifyReportReviewedTx(ctx, tx, actorID, lid, "APPROVED", ""); err != nil {
				return 0, err
			}
		}
		if err := logAudit(tx, actorID, "APPROVE_REPORTS_BULK", lessonID, fmt.Sprintf("Menyetujui %d laporan sekaligus", n)); err != nil {
			return 0, err
		}
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return int(n), nil
}

func (s *SQLiteStore) CopyClassTopic(ctx context.Context, actorID, lessonID, topic string) (int, error) {
	topic = strings.TrimSpace(topic)
	if lessonID == "" || topic == "" {
		return 0, domain.NewBusinessError("Sesi dan materi bersama wajib diisi.")
	}
	tx, err := s.beginTx(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback() }()
	if _, _, _, err := requireLessonActorTx(ctx, tx, actorID, lessonID); err != nil {
		return 0, err
	}

	rows, err := tx.QueryContext(ctx, `
		SELECT p.id FROM participations p
		WHERE p.lesson_id = ? AND p.attendance = 'PRESENT'
		  AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.participation_id = p.id)
	`, lessonID)
	if err != nil {
		return 0, err
	}
	var partIDs []string
	for rows.Next() {
		var pid string
		if err := rows.Scan(&pid); err != nil {
			_ = rows.Close()
			return 0, err
		}
		partIDs = append(partIDs, pid)
	}
	_ = rows.Close()

	now := nowUTC()
	for _, pid := range partIDs {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO reports (
				id, participation_id, author_id, version, status,
				topic, understanding, progress, difficulty, next_steps,
				review_note, created_at, updated_at
			) VALUES (?, ?, ?, 1, 'DRAFT', ?, '', '', '', '', '', ?, ?)
		`, newID(), pid, actorID, topic, now, now); err != nil {
			return 0, err
		}
	}
	if err := logAudit(tx, actorID, "COPY_CLASS_TOPIC", lessonID, fmt.Sprintf("Menyalin materi kelas ke %d draft laporan", len(partIDs))); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return len(partIDs), nil
}

// --- Fees & Payouts ---

func (s *SQLiteStore) ListFees(ctx context.Context, teacherID string) ([]Fee, error) {
	query := `
		SELECT f.id, f.slot_id, f.participation_id, f.teacher_id, u.name,
		       st.name, l.title, c.id, c.name,
		       CASE WHEN (SELECT COUNT(*) FROM slots sl WHERE sl.cycle_id = c.id AND sl.consumed_at IS NULL) = 0 THEN 1 ELSE 0 END,
		       f.amount, f.earned_at, f.payout_id
		FROM fees f
		JOIN users u ON u.id = f.teacher_id
		JOIN participations p ON p.id = f.participation_id
		JOIN lessons l ON l.id = p.lesson_id
		JOIN cycles c ON c.id = p.cycle_id
		JOIN students st ON st.id = c.student_id
		WHERE 1=1
	`
	var args []any
	if teacherID != "" {
		query += ` AND f.teacher_id = ?`
		args = append(args, teacherID)
	}
	query += ` ORDER BY f.earned_at DESC`

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Fee
	for rows.Next() {
		var f Fee
		var compInt int
		if err := rows.Scan(&f.ID, &f.SlotID, &f.ParticipationID, &f.TeacherID, &f.TeacherName,
			&f.StudentName, &f.LessonTitle, &f.CycleID, &f.CycleName, &compInt, &f.Amount, &f.EarnedAt, &f.PayoutID); err != nil {
			return nil, err
		}
		f.CycleCompleted = compInt == 1
		out = append(out, f)
	}
	return out, rows.Err()
}

func (s *SQLiteStore) ListPayouts(ctx context.Context, teacherID string) ([]Payout, error) {
	query := `
		SELECT po.id, po.teacher_id, u.name, po.amount, po.paid_at, po.reference,
		       (SELECT COUNT(*) FROM fees f WHERE f.payout_id = po.id) AS fee_count
		FROM payouts po
		JOIN users u ON u.id = po.teacher_id
		WHERE 1=1
	`
	var args []any
	if teacherID != "" {
		query += ` AND po.teacher_id = ?`
		args = append(args, teacherID)
	}
	query += ` ORDER BY po.paid_at DESC`

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Payout
	for rows.Next() {
		var p Payout
		if err := rows.Scan(&p.ID, &p.TeacherID, &p.TeacherName, &p.Amount, &p.PaidAt, &p.Reference, &p.FeeCount); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *SQLiteStore) CreatePayout(ctx context.Context, actorID, teacherID, reference string, feeIDs []string) (Payout, error) {
	if teacherID == "" {
		return Payout{}, domain.NewBusinessError("Guru wajib dipilih.")
	}
	reference = strings.TrimSpace(reference)
	if reference == "" {
		reference = "Transfer Fee"
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return Payout{}, err
	}
	defer func() { _ = tx.Rollback() }()

	// Dedupe feeIds; every requested id must belong to this teacher and
	// still be unpaid, otherwise reject the whole payout (atomic).
	seen := map[string]bool{}
	uniqFeeIDs := feeIDs[:0]
	for _, fid := range feeIDs {
		if fid != "" && !seen[fid] {
			seen[fid] = true
			uniqFeeIDs = append(uniqFeeIDs, fid)
		}
	}
	feeIDs = uniqFeeIDs
	where := `teacher_id = ? AND payout_id IS NULL`
	args := []any{teacherID}
	if len(feeIDs) > 0 {
		placeholders := make([]string, len(feeIDs))
		for i, fid := range feeIDs {
			placeholders[i] = "?"
			args = append(args, fid)
		}
		where += ` AND id IN (` + strings.Join(placeholders, ",") + `)`
	}

	var totalAmount, feeCount int
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount), 0), COUNT(*) FROM fees WHERE `+where, args...).Scan(&totalAmount, &feeCount); err != nil {
		return Payout{}, err
	}
	if feeCount == 0 {
		return Payout{}, domain.NewBusinessError("Tidak ada fee belum dibayar yang dipilih untuk guru ini.")
	}
	if len(feeIDs) > 0 && feeCount != len(feeIDs) {
		return Payout{}, domain.NewBusinessError("Sebagian fee terpilih tidak ditemukan, bukan milik guru ini, atau sudah dibayar.")
	}

	id := newID()
	now := nowUTC()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO payouts (id, teacher_id, amount, paid_at, reference)
		VALUES (?, ?, ?, ?, ?)
	`, id, teacherID, totalAmount, now, reference); err != nil {
		return Payout{}, err
	}
	updateArgs := append([]any{id}, args...)
	if _, err := tx.ExecContext(ctx, `UPDATE fees SET payout_id = ? WHERE `+where, updateArgs...); err != nil {
		return Payout{}, err
	}
	if err := logAudit(tx, actorID, "CREATE_PAYOUT", id, fmt.Sprintf("Membayar fee guru Rp %s (%d sesi)", formatIntDots(totalAmount), feeCount)); err != nil {
		return Payout{}, err
	}
	if err := notifyPayoutTx(ctx, tx, actorID, teacherID, totalAmount, feeCount); err != nil {
		return Payout{}, err
	}
	if err := tx.Commit(); err != nil {
		return Payout{}, err
	}
	return Payout{ID: id, TeacherID: teacherID, Amount: totalAmount, PaidAt: now, Reference: reference, FeeCount: feeCount}, nil
}

// --- Parent Links & Portal ---

func hashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func (s *SQLiteStore) CreateParentLink(ctx context.Context, actorID, studentID string) (string, ParentLink, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return "", ParentLink{}, err
	}
	defer func() { _ = tx.Rollback() }()
	raw, link, err := createParentLinkTx(ctx, tx, actorID, studentID)
	if err != nil {
		return "", ParentLink{}, err
	}
	if err := tx.Commit(); err != nil {
		return "", ParentLink{}, err
	}
	return raw, link, nil
}

// --- Permanent parent links ---
//
// Token format: <studentID>.<version>.<base64url(HMAC-SHA256(secret,
// "parent-link:"+studentID+":"+version)[:32])>. The secret comes from the
// PARENT_LINK_SECRET environment variable and is never stored in the DB or
// git, so the same token can be recomputed on demand (get-or-create) without
// persisting the raw token. Rotating bumps the version, which kills the old
// token. Legacy random-hash links (pre-permanent) keep working via the
// token_hash fallback in GetParentPortalByToken until they expire or are
// revoked; they are distinguished from permanent rows because their stored
// hash does not match the recomputed HMAC token for their version.

func parentLinkSecret() (string, error) {
	secret := strings.TrimSpace(os.Getenv("PARENT_LINK_SECRET"))
	if secret == "" {
		return "", domain.NewBusinessError("PARENT_LINK_SECRET belum diatur di server; tautan wali tidak bisa dibuat/dibuka. Atur env tersebut lalu restart aplikasi.")
	}
	return secret, nil
}

func permanentParentToken(secret, studentID string, version int) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte("parent-link:" + studentID + ":" + strconv.Itoa(version)))
	sum := mac.Sum(nil)[:32]
	return studentID + "." + strconv.Itoa(version) + "." + base64.RawURLEncoding.EncodeToString(sum)
}

// parsePermanentParentToken returns studentID/version when the token has the
// permanent format AND a valid HMAC signature.
func parsePermanentParentToken(secret, raw string) (string, int, bool) {
	parts := strings.Split(raw, ".")
	if len(parts) != 3 || parts[0] == "" {
		return "", 0, false
	}
	version, err := strconv.Atoi(parts[1])
	if err != nil || version < 1 {
		return "", 0, false
	}
	expected := permanentParentToken(secret, parts[0], version)
	if subtle.ConstantTimeCompare([]byte(expected), []byte(raw)) != 1 {
		return "", 0, false
	}
	return parts[0], version, true
}

func parentLinkDaysTx(ctx context.Context, tx *sql.Tx) (int, error) {
	st, err := getSettingsTx(ctx, tx)
	if err != nil {
		return 0, err
	}
	if st.LinkDays != nil && *st.LinkDays >= 0 {
		return *st.LinkDays, nil
	}
	return 7, nil
}

// parentLinkExpiry: 0 hari berarti tautan tidak kedaluwarsa; akses tetap bisa
// dihentikan dengan mencabut atau mengganti tautan.
func parentLinkExpiry(now time.Time, days int) string {
	if days == 0 {
		return "9999-12-31T00:00:00Z"
	}
	return now.Add(time.Duration(days*24) * time.Hour).Format(time.RFC3339Nano)
}

func ensureStudentExistsTx(ctx context.Context, tx *sql.Tx, studentID string) error {
	if studentID == "" {
		return domain.NewBusinessError("Siswa wajib dipilih.")
	}
	var exists int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM students WHERE id = ?`, studentID).Scan(&exists); err != nil {
		return err
	}
	if exists == 0 {
		return domain.NewBusinessError("Siswa tidak ditemukan.")
	}
	return nil
}

// insertPermanentParentLinkTx creates a new permanent row at max(version)+1.
// Caller is responsible for revoking previous rows when rotating; plain
// get-or-create deliberately leaves legacy links alive until expiry/revoke.
func insertPermanentParentLinkTx(ctx context.Context, tx *sql.Tx, secret, studentID string, days int) (string, ParentLink, error) {
	var maxVersion int
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(version),0) FROM parent_links WHERE student_id = ?`, studentID).Scan(&maxVersion); err != nil {
		return "", ParentLink{}, err
	}
	version := maxVersion + 1
	rawToken := permanentParentToken(secret, studentID, version)
	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339Nano)
	expStr := parentLinkExpiry(now, days)
	id := newID()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO parent_links (id, student_id, token_hash, token_raw, version, expires_at, created_at)
		VALUES (?, ?, ?, '', ?, ?, ?)
	`, id, studentID, hashToken(rawToken), version, expStr, nowStr); err != nil {
		return "", ParentLink{}, err
	}
	return rawToken, ParentLink{ID: id, StudentID: studentID, Token: rawToken, Version: version, ExpiresAt: expStr, CreatedAt: nowStr}, nil
}

// createParentLinkTx is get-or-create: if an active permanent link exists for
// the student, the SAME token is recomputed and returned (no new row, no
// revoke, no audit entry) and its expiry is extended by linkDays so the
// permanent link does not silently die. Otherwise a new permanent row is
// created (legacy active links stay valid until expiry/revoke).
func createParentLinkTx(ctx context.Context, tx *sql.Tx, actorID, studentID string) (string, ParentLink, error) {
	if err := ensureStudentExistsTx(ctx, tx, studentID); err != nil {
		return "", ParentLink{}, err
	}
	secret, err := parentLinkSecret()
	if err != nil {
		return "", ParentLink{}, err
	}
	days, err := parentLinkDaysTx(ctx, tx)
	if err != nil {
		return "", ParentLink{}, err
	}

	rows, err := tx.QueryContext(ctx, `
		SELECT id, token_hash, version, expires_at, created_at FROM parent_links
		WHERE student_id = ? AND revoked_at IS NULL ORDER BY version DESC
	`, studentID)
	if err != nil {
		return "", ParentLink{}, err
	}
	type candidate struct {
		id, hash, expiresAt, createdAt string
		version                        int
	}
	var candidates []candidate
	for rows.Next() {
		var c candidate
		if err := rows.Scan(&c.id, &c.hash, &c.version, &c.expiresAt, &c.createdAt); err != nil {
			_ = rows.Close()
			return "", ParentLink{}, err
		}
		candidates = append(candidates, c)
	}
	_ = rows.Close()
	if err := rows.Err(); err != nil {
		return "", ParentLink{}, err
	}
	for _, c := range candidates {
		rawToken := permanentParentToken(secret, studentID, c.version)
		if subtle.ConstantTimeCompare([]byte(hashToken(rawToken)), []byte(c.hash)) != 1 {
			continue // legacy random-hash link, not permanent
		}
		expStr := parentLinkExpiry(time.Now().UTC(), days)
		if _, err := tx.ExecContext(ctx, `UPDATE parent_links SET expires_at = ? WHERE id = ?`, expStr, c.id); err != nil {
			return "", ParentLink{}, err
		}
		return rawToken, ParentLink{ID: c.id, StudentID: studentID, Token: rawToken, Version: c.version, ExpiresAt: expStr, CreatedAt: c.createdAt}, nil
	}

	rawToken, link, err := insertPermanentParentLinkTx(ctx, tx, secret, studentID, days)
	if err != nil {
		return "", ParentLink{}, err
	}
	if err := logAudit(tx, actorID, "CREATE_PARENT_LINK", link.ID, "Membuat tautan orang tua untuk siswa "+studentName(tx, studentID)); err != nil {
		return "", ParentLink{}, err
	}
	return rawToken, link, nil
}

// RotateParentLink revokes all active links for the student and creates a new
// permanent version, so the previously shared token stops working.
func (s *SQLiteStore) RotateParentLink(ctx context.Context, actorID, studentID string) (string, ParentLink, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return "", ParentLink{}, err
	}
	defer func() { _ = tx.Rollback() }()
	if err := ensureStudentExistsTx(ctx, tx, studentID); err != nil {
		return "", ParentLink{}, err
	}
	secret, err := parentLinkSecret()
	if err != nil {
		return "", ParentLink{}, err
	}
	days, err := parentLinkDaysTx(ctx, tx)
	if err != nil {
		return "", ParentLink{}, err
	}
	nowStr := time.Now().UTC().Format(time.RFC3339Nano)
	if _, err := tx.ExecContext(ctx, `
		UPDATE parent_links SET revoked_at = ?, token_raw = ''
		WHERE student_id = ? AND revoked_at IS NULL
	`, nowStr, studentID); err != nil {
		return "", ParentLink{}, err
	}
	rawToken, link, err := insertPermanentParentLinkTx(ctx, tx, secret, studentID, days)
	if err != nil {
		return "", ParentLink{}, err
	}
	if err := logAudit(tx, actorID, "ROTATE_PARENT_LINK", link.ID, "Mengganti tautan orang tua untuk siswa "+studentName(tx, studentID)); err != nil {
		return "", ParentLink{}, err
	}
	if err := tx.Commit(); err != nil {
		return "", ParentLink{}, err
	}
	return rawToken, link, nil
}

func (s *SQLiteStore) ListParentLinks(ctx context.Context) ([]ParentLink, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT pl.id, pl.student_id, st.name, st.guardian_name, pl.version, pl.expires_at, pl.revoked_at, pl.created_at
		FROM parent_links pl
		JOIN students st ON st.id = pl.student_id
		ORDER BY pl.revoked_at IS NOT NULL ASC, pl.created_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ParentLink
	for rows.Next() {
		var l ParentLink
		if err := rows.Scan(&l.ID, &l.StudentID, &l.StudentName, &l.GuardianName, &l.Version, &l.ExpiresAt, &l.RevokedAt, &l.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

func (s *SQLiteStore) RevokeParentLink(ctx context.Context, actorID, linkID string) error {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.ExecContext(ctx, `
		UPDATE parent_links SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL
	`, nowUTC(), linkID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewBusinessError("Tautan tidak ditemukan atau sudah dicabut.")
	}
	if err := logAudit(tx, actorID, "REVOKE_PARENT_LINK", linkID, "Mencabut tautan orang tua"); err != nil {
		return err
	}
	return tx.Commit()
}

func formatIntDots(n int) string {
	s := fmt.Sprintf("%d", n)
	var parts []string
	for len(s) > 3 {
		parts = append([]string{s[len(s)-3:]}, parts...)
		s = s[:len(s)-3]
	}
	parts = append([]string{s}, parts...)
	return strings.Join(parts, ".")
}

type ParentPortalData struct {
	BimbelName      string              `json:"bimbelName"`
	AdminWhatsapp   string              `json:"adminWhatsapp,omitempty"`
	Student         Student             `json:"student"`
	Cycles          []Cycle             `json:"cycles"`
	UpcomingLessons []Lesson            `json:"upcomingLessons"`
	Invoices        []Invoice           `json:"invoices"`
	Reports         []Report            `json:"reports"`
	Announcements   []Announcement      `json:"announcements"`
	ExamScores      []ExamScore         `json:"examScores"`
	Siblings        []SiblingPortalLink `json:"siblings,omitempty"`
	ExpiresAt       string              `json:"expiresAt"`
}

func (s *SQLiteStore) GetParentPortalByToken(ctx context.Context, rawToken string) (ParentPortalData, error) {
	if strings.TrimSpace(rawToken) == "" {
		return ParentPortalData{}, domain.NewBusinessError("Tautan tidak valid.")
	}
	var studentID, expiresAtStr string
	var revokedAt sql.NullString
	var err error
	parts := strings.Split(rawToken, ".")
	_, versionErr := strconv.Atoi(parts[min(1, len(parts)-1)])
	if len(parts) == 3 && parts[0] != "" && versionErr == nil {
		// Permanent-format token: secret is required to validate it.
		secret, serr := parentLinkSecret()
		if serr != nil {
			return ParentPortalData{}, serr
		}
		sid, version, ok := parsePermanentParentToken(secret, rawToken)
		if !ok {
			return ParentPortalData{}, domain.NewBusinessError("Tautan tidak ditemukan.")
		}
		err = s.db.QueryRowContext(ctx, `
			SELECT student_id, expires_at, revoked_at FROM parent_links
			WHERE student_id = ? AND version = ? AND token_hash = ?
		`, sid, version, hashToken(rawToken)).Scan(&studentID, &expiresAtStr, &revokedAt)
	} else {
		// Legacy random token fallback: hash lookup as before.
		err = s.db.QueryRowContext(ctx, `
			SELECT student_id, expires_at, revoked_at FROM parent_links WHERE token_hash = ?
		`, hashToken(rawToken)).Scan(&studentID, &expiresAtStr, &revokedAt)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return ParentPortalData{}, domain.NewBusinessError("Tautan tidak ditemukan.")
	}
	if err != nil {
		return ParentPortalData{}, err
	}
	if revokedAt.Valid {
		return ParentPortalData{}, domain.NewBusinessError("Tautan ini telah dicabut oleh bimbel.")
	}
	exp, err := parseTimeRFC3339(expiresAtStr)
	if err != nil || time.Now().UTC().After(exp) {
		return ParentPortalData{}, domain.NewBusinessError("Tautan ini sudah kedaluwarsa.")
	}

	st, err := s.GetSettings(ctx)
	if err != nil {
		return ParentPortalData{}, err
	}
	detail, err := s.getStudentDetailInternal(ctx, studentID)
	if err != nil {
		return ParentPortalData{}, err
	}

	rRows, err := s.db.QueryContext(ctx, `
		SELECT r.id, r.participation_id, r.author_id, u.name, st.name, l.title, l.starts_at,
		       r.version, r.status, r.topic, r.understanding, r.progress, r.difficulty,
		       r.next_steps, r.review_note, r.reviewed_by, r.approved_at, r.created_at, r.updated_at
		FROM reports r
		JOIN participations p ON p.id = r.participation_id
		JOIN lessons l ON l.id = p.lesson_id
		JOIN cycles c ON c.id = p.cycle_id
		JOIN students st ON st.id = c.student_id
		JOIN users u ON u.id = r.author_id
		WHERE c.student_id = ? AND r.status = 'APPROVED'
		ORDER BY l.starts_at DESC, r.version DESC
	`, studentID)
	if err != nil {
		return ParentPortalData{}, err
	}
	defer rRows.Close()
	var reports []Report
	for rRows.Next() {
		var r Report
		if err := rRows.Scan(&r.ID, &r.ParticipationID, &r.AuthorID, &r.AuthorName, &r.StudentName,
			&r.LessonTitle, &r.LessonStartsAt, &r.Version, &r.Status, &r.Topic, &r.Understanding,
			&r.Progress, &r.Difficulty, &r.NextSteps, &r.ReviewNote, &r.ReviewedBy, &r.ApprovedAt,
			&r.CreatedAt, &r.UpdatedAt); err != nil {
			return ParentPortalData{}, err
		}
		reports = append(reports, r)
	}

	iRows, err := s.db.QueryContext(ctx, `
		SELECT inv.id, inv.invoice_no, inv.cycle_id, c.name, inv.student_id,
		       inv.amount, inv.due_date, inv.status, inv.payment_info, inv.notes, inv.paid_at, inv.proof_uploaded_at, inv.created_at
		FROM invoices inv
		JOIN cycles c ON c.id = inv.cycle_id
		WHERE inv.student_id = ? AND inv.status != 'CANCELLED'
		ORDER BY inv.created_at DESC, inv.due_date DESC
	`, studentID)
	if err != nil {
		return ParentPortalData{}, err
	}
	defer iRows.Close()
	var invoices []Invoice
	for iRows.Next() {
		var inv Invoice
		if err := iRows.Scan(&inv.ID, &inv.InvoiceNo, &inv.CycleID, &inv.CycleName, &inv.StudentID,
			&inv.Amount, &inv.DueDate, &inv.Status, &inv.PaymentInfo, &inv.Notes, &inv.PaidAt, &inv.ProofUploadedAt, &inv.CreatedAt); err != nil {
			return ParentPortalData{}, err
		}
		invoices = append(invoices, inv)
	}

	lRows, err := s.db.QueryContext(ctx, `
		SELECT l.id, l.title, u.name, l.starts_at, l.ends_at, l.location, l.status
		FROM lessons l
		JOIN participations p ON p.lesson_id = l.id
		JOIN cycles c ON c.id = p.cycle_id
		JOIN users u ON u.id = l.teacher_id
		WHERE c.student_id = ? AND l.status = 'SCHEDULED' AND datetime(l.starts_at) >= datetime(?)
		GROUP BY l.id
		ORDER BY l.starts_at ASC
		LIMIT 5
	`, studentID, time.Now().UTC().Format(time.RFC3339))
	if err != nil {
		return ParentPortalData{}, err
	}
	defer lRows.Close()
	var upcomingLessons []Lesson
	for lRows.Next() {
		var l Lesson
		if err := lRows.Scan(&l.ID, &l.Title, &l.TeacherName, &l.StartsAt, &l.EndsAt, &l.Location, &l.Status); err != nil {
			return ParentPortalData{}, err
		}
		upcomingLessons = append(upcomingLessons, l)
	}

	// Minimize public portal data: no address, notes, guardian phone, or
	// payment references; reports without review internals.
	student := detail.Student
	student.Address = ""
	student.Notes = ""
	student.GuardianPhone = ""
	cycles := detail.Cycles
	for i := range cycles {
		cycles[i].RemainingSlots = cycles[i].Total - cycles[i].UsedSlots
		if cycles[i].RemainingSlots < 0 {
			cycles[i].RemainingSlots = 0
		}
		cycles[i].PaymentMethod = ""
		cycles[i].PaymentReference = ""
		cycles[i].TeacherPercent = 0
		cycles[i].FeePerSession = 0
	}
	for i := range reports {
		reports[i].ReviewNote = ""
		reports[i].ReviewedBy = nil
		reports[i].AuthorID = ""
		reports[i].ParticipationID = ""
	}
	announcements, err := s.ListAnnouncements(ctx, true)
	if err != nil {
		return ParentPortalData{}, err
	}
	examScores, err := s.ListApprovedExamScores(ctx, studentID)
	if err != nil {
		return ParentPortalData{}, err
	}
	var siblings []SiblingPortalLink
	if detail.Student.GuardianPhone != "" {
		if secret, serr := parentLinkSecret(); serr == nil {
			sRows, serr := s.db.QueryContext(ctx, `
				SELECT st.id, st.name, st.level, COALESCE(MAX(pl.version), 0)
				FROM students st
				JOIN parent_links pl ON pl.student_id = st.id AND pl.revoked_at IS NULL AND pl.expires_at > ?
				WHERE st.guardian_phone = ? AND st.id != ? AND st.active = 1
				GROUP BY st.id
				ORDER BY st.name ASC
			`, nowUTC(), detail.Student.GuardianPhone, studentID)
			if serr == nil {
				for sRows.Next() {
					var sib SiblingPortalLink
					var ver int
					if err := sRows.Scan(&sib.StudentID, &sib.StudentName, &sib.Level, &ver); err == nil && ver > 0 {
						sib.Token = permanentParentToken(secret, sib.StudentID, ver)
						siblings = append(siblings, sib)
					}
				}
				_ = sRows.Close()
			}
		}
	}
	return ParentPortalData{
		BimbelName:      st.Name,
		AdminWhatsapp:   st.AdminWhatsapp,
		Student:         student,
		Cycles:          cycles,
		UpcomingLessons: upcomingLessons,
		Invoices:        invoices,
		Reports:         reports,
		Announcements:   announcements,
		ExamScores:      examScores,
		Siblings:        siblings,
		ExpiresAt:       expiresAtStr,
	}, nil
}

// --- Audit & Dashboard ---

func (s *SQLiteStore) ListAuditEvents(ctx context.Context, limit int) ([]AuditEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT a.id, a.actor_id, COALESCE(u.name, 'System'), a.action, a.entity_id, a.detail, a.created_at
		FROM audit_events a
		LEFT JOIN users u ON u.id = a.actor_id
		ORDER BY a.created_at DESC LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AuditEvent
	for rows.Next() {
		var e AuditEvent
		if err := rows.Scan(&e.ID, &e.ActorID, &e.ActorName, &e.Action, &e.EntityID, &e.Detail, &e.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

type DashboardSummary struct {
	ActiveStudents   int `json:"activeStudents"`
	ActiveTeachers   int `json:"activeTeachers"`
	ScheduledLessons int `json:"scheduledLessons"`
	PendingReports   int `json:"pendingReports"`
	UnpaidFees       int `json:"unpaidFees"`
	OpenMakeups      int `json:"openMakeups"`
}

func (s *SQLiteStore) GetDashboardSummary(ctx context.Context, teacherID string) (DashboardSummary, error) {
	var d DashboardSummary
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM users WHERE role = 'TEACHER' AND active = 1`).Scan(&d.ActiveTeachers)

	if teacherID != "" {
		_ = s.db.QueryRowContext(ctx,
			`SELECT COUNT(*) FROM students st WHERE st.active = 1 AND `+
				teacherTeachesStudentCondition("st.id"),
			teacherTeachesStudentArgs(teacherID)...).Scan(&d.ActiveStudents)
		_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM lessons WHERE status = 'SCHEDULED' AND teacher_id = ?`, teacherID).Scan(&d.ScheduledLessons)
		_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM reports WHERE status = 'SUBMITTED' AND author_id = ?`, teacherID).Scan(&d.PendingReports)
		_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount), 0) FROM fees WHERE payout_id IS NULL AND teacher_id = ?`, teacherID).Scan(&d.UnpaidFees)
	} else {
		_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM students WHERE active = 1`).Scan(&d.ActiveStudents)
		_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM lessons WHERE status = 'SCHEDULED'`).Scan(&d.ScheduledLessons)
		_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM reports WHERE status = 'SUBMITTED'`).Scan(&d.PendingReports)
		_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount), 0) FROM fees WHERE payout_id IS NULL`).Scan(&d.UnpaidFees)
	}
	if teacherID == "" {
		makeups, err := s.ListOpenMakeups(ctx)
		if err != nil {
			return d, err
		}
		d.OpenMakeups = len(makeups)
	}
	return d, nil
}
