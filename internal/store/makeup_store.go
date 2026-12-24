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

// OpenMakeup adalah hak pengganti yang belum punya sesi terjadwal.
type OpenMakeup struct {
	ID              string  `json:"id"`
	CycleID         string  `json:"cycleId"`
	StudentName     string  `json:"studentName"`
	CycleName       string  `json:"cycleName"`
	TeacherID       *string `json:"teacherId"`
	DurationMinutes int     `json:"durationMinutes"`
	Location        string  `json:"location"`
	GrantedAt       string  `json:"grantedAt"`
}

// ListOpenMakeups mengembalikan hak pengganti yang siap dijadwalkan. Siklus
// cuti/berhenti tidak ikut; haknya muncul lagi setelah siklus diaktifkan.
func (s *SQLiteStore) ListOpenMakeups(ctx context.Context) ([]OpenMakeup, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT m.id, c.id, st.name, c.name, c.teacher_id, c.duration_minutes, c.location, m.granted_at
		FROM makeups m
		JOIN slots sl ON sl.id = m.slot_id
		JOIN cycles c ON c.id = sl.cycle_id
		JOIN students st ON st.id = c.student_id
		WHERE m.status = 'OPEN' AND COALESCE(c.status, 'ACTIVE') NOT IN ('PAUSED', 'STOPPED')
		  AND NOT EXISTS (
			SELECT 1 FROM participations p JOIN lessons l ON l.id = p.lesson_id
			WHERE p.makeup_id = m.id AND p.attendance IS NULL AND l.status != 'CANCELLED'
		  )
		ORDER BY m.granted_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []OpenMakeup{}
	for rows.Next() {
		var m OpenMakeup
		if err := rows.Scan(&m.ID, &m.CycleID, &m.StudentName, &m.CycleName, &m.TeacherID,
			&m.DurationMinutes, &m.Location, &m.GrantedAt); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// releaseMakeupTx melepas hak pengganti dari sesi yang dibatalkan atau tidak
// dihadiri, sehingga hak yang masih OPEN bisa dijadwalkan ulang.
func releaseMakeupTx(ctx context.Context, tx *sql.Tx, makeupID string) error {
	_, err := tx.ExecContext(ctx, `
		UPDATE participations SET makeup_id = NULL
		WHERE makeup_id = ? AND (attendance = 'ABSENT'
			OR lesson_id IN (SELECT id FROM lessons WHERE status = 'CANCELLED'))
	`, makeupID)
	return err
}

type ScheduleMakeupInput struct {
	TeacherID       string `json:"teacherId"`
	StartsAt        string `json:"startsAt"` // "YYYY-MM-DDTHH:MM" (WIB)
	DurationMinutes int    `json:"durationMinutes"`
	Location        string `json:"location"`
}

type ScheduleMakeupResult struct {
	Lesson   Lesson   `json:"lesson"`
	Warnings []string `json:"warnings"`
}

// ScheduleMakeup membuat sesi pengganti untuk satu hak pengganti.
func (s *SQLiteStore) ScheduleMakeup(ctx context.Context, actorID, makeupID string, in ScheduleMakeupInput) (ScheduleMakeupResult, error) {
	start, err := domain.ParseJakartaDateTime(strings.TrimSpace(in.StartsAt))
	if err != nil {
		return ScheduleMakeupResult{}, err
	}
	if in.DurationMinutes == 0 {
		in.DurationMinutes = 60
	}
	if in.DurationMinutes < 15 || in.DurationMinutes > 480 {
		return ScheduleMakeupResult{}, domain.NewBusinessError("Durasi sesi harus antara 15 sampai 480 menit.")
	}
	in.TeacherID = strings.TrimSpace(in.TeacherID)
	in.Location = strings.TrimSpace(in.Location)
	if in.Location == "" {
		in.Location = "Bimbel Agape"
	}
	tx, err := s.beginTx(ctx)
	if err != nil {
		return ScheduleMakeupResult{}, err
	}
	defer func() { _ = tx.Rollback() }()
	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return ScheduleMakeupResult{}, err
	}
	if err := validateTeacherTx(ctx, tx, in.TeacherID); err != nil {
		return ScheduleMakeupResult{}, err
	}
	var status, cycleID, studentID, cycleName, cycleStatus, student string
	err = tx.QueryRowContext(ctx, `
		SELECT m.status, c.id, c.student_id, c.name, COALESCE(c.status, 'ACTIVE'), st.name
		FROM makeups m JOIN slots sl ON sl.id = m.slot_id
		JOIN cycles c ON c.id = sl.cycle_id JOIN students st ON st.id = c.student_id
		WHERE m.id = ?
	`, makeupID).Scan(&status, &cycleID, &studentID, &cycleName, &cycleStatus, &student)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && status != "OPEN") {
		return ScheduleMakeupResult{}, domain.NewBusinessError("Hak pengganti tidak ditemukan atau sudah digunakan.")
	}
	if err != nil {
		return ScheduleMakeupResult{}, err
	}
	if cycleStatus == "PAUSED" || cycleStatus == "STOPPED" {
		return ScheduleMakeupResult{}, domain.NewBusinessError("Siswa sedang cuti atau berhenti. Aktifkan dulu sebelum menjadwalkan pengganti.")
	}
	if err := releaseMakeupTx(ctx, tx, makeupID); err != nil {
		return ScheduleMakeupResult{}, err
	}
	var used int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM participations WHERE makeup_id = ?`, makeupID).Scan(&used); err != nil {
		return ScheduleMakeupResult{}, err
	}
	if used > 0 {
		return ScheduleMakeupResult{}, domain.NewBusinessError("Hak pengganti sudah dipasang ke sesi lain.")
	}
	sISO := start.Format(time.RFC3339Nano)
	eISO := start.Add(time.Duration(in.DurationMinutes) * time.Minute).Format(time.RFC3339Nano)
	busy, err := teacherBusyTx(ctx, tx, in.TeacherID, sISO, eISO)
	if err != nil {
		return ScheduleMakeupResult{}, err
	}
	if busy {
		return ScheduleMakeupResult{}, domain.NewBusinessError("Jadwal bentrok dengan sesi lain untuk guru tersebut.")
	}
	var studentConflictTitle string
	err = tx.QueryRowContext(ctx, `
		SELECT l.title FROM lessons l
		JOIN participations p ON p.lesson_id = l.id
		JOIN cycles c ON c.id = p.cycle_id
		WHERE c.student_id = ? AND l.status = 'SCHEDULED' AND l.starts_at < ? AND l.ends_at > ?
		LIMIT 1
	`, studentID, eISO, sISO).Scan(&studentConflictTitle)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return ScheduleMakeupResult{}, err
	}
	lesson := Lesson{
		ID: newID(), Title: "Pengganti — " + cycleName, TeacherID: in.TeacherID, StartsAt: sISO, EndsAt: eISO,
		Location: in.Location, Status: "SCHEDULED", CreatedAt: nowUTC(), ParticipantCount: 1,
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO lessons (id, title, teacher_id, starts_at, ends_at, location, status, version, created_at)
		VALUES (?, ?, ?, ?, ?, ?, 'SCHEDULED', 1, ?)
	`, lesson.ID, lesson.Title, lesson.TeacherID, sISO, eISO, lesson.Location, lesson.CreatedAt); err != nil {
		return ScheduleMakeupResult{}, err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO participations (id, lesson_id, cycle_id, makeup_id) VALUES (?, ?, ?, ?)
	`, newID(), lesson.ID, cycleID, makeupID); err != nil {
		return ScheduleMakeupResult{}, err
	}
	warnings, err := availabilityWarningsTx(ctx, tx, in.TeacherID, []time.Time{start}, in.DurationMinutes)
	if err != nil {
		return ScheduleMakeupResult{}, err
	}
	if studentConflictTitle != "" {
		warnings = append(warnings, fmt.Sprintf("Jadwal bentrok dengan sesi lain siswa (%s) pada waktu yang sama.", studentConflictTitle))
	}
	if err := logAudit(tx, actorID, "SCHEDULE_MAKEUP", lesson.ID, "Menjadwalkan sesi pengganti "+student); err != nil {
		return ScheduleMakeupResult{}, err
	}
	if err := notifyLessonsScheduledTx(ctx, tx, actorID, in.TeacherID, Lesson{ID: lesson.ID, Title: lesson.Title, StartsAt: sISO}, 1, "menjadwalkan sesi pengganti "+student); err != nil {
		return ScheduleMakeupResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return ScheduleMakeupResult{}, err
	}
	return ScheduleMakeupResult{Lesson: lesson, Warnings: warnings}, nil
}
