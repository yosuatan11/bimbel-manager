package store

import (
	"context"
	"database/sql"
	"errors"

	"bimbel/internal/domain"
)

// actorRoleTx returns the role of actorID inside tx.
func actorRoleTx(ctx context.Context, tx *sql.Tx, actorID string) (string, error) {
	var role string
	var active int
	err := tx.QueryRowContext(ctx, `SELECT role, active FROM users WHERE id = ?`, actorID).Scan(&role, &active)
	if errors.Is(err, sql.ErrNoRows) {
		return "", domain.NewForbiddenError("Akun tidak ditemukan.")
	}
	if err != nil {
		return "", err
	}
	if active != 1 {
		return "", domain.NewForbiddenError("Akun dinonaktifkan.")
	}
	return role, nil
}

// requireOwnerTx ensures actor is OWNER (lesson management is owner-only;
// teachers only finalize attendance/reports for their own lessons and set
// their own availability).
func requireOwnerTx(ctx context.Context, tx *sql.Tx, actorID string) error {
	role, err := actorRoleTx(ctx, tx, actorID)
	if err != nil {
		return err
	}
	if role != "OWNER" {
		return domain.NewForbiddenError("Akses hanya untuk pemilik bimbel.")
	}
	return nil
}

// requireStaffTx ensures actor is OWNER or ADMIN (operational access).
func requireStaffTx(ctx context.Context, tx *sql.Tx, actorID string) error {
	role, err := actorRoleTx(ctx, tx, actorID)
	if err != nil {
		return err
	}
	if role != "OWNER" && role != "ADMIN" {
		return domain.NewForbiddenError("Akses hanya untuk pemilik atau admin.")
	}
	return nil
}

// requireLessonActorTx ensures actor is OWNER or the lesson's teacher.
// Returns lesson teacher ID, status, and starts_at.
func requireLessonActorTx(ctx context.Context, tx *sql.Tx, actorID, lessonID string) (teacherID, status, startsAt string, err error) {
	role, err := actorRoleTx(ctx, tx, actorID)
	if err != nil {
		return "", "", "", err
	}
	err = tx.QueryRowContext(ctx, `SELECT teacher_id, status, starts_at FROM lessons WHERE id = ?`, lessonID).
		Scan(&teacherID, &status, &startsAt)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", "", domain.NewBusinessError("Sesi tidak ditemukan.")
	}
	if err != nil {
		return "", "", "", err
	}
	if role != "OWNER" && role != "ADMIN" && teacherID != actorID {
		return "", "", "", domain.NewForbiddenError("Akses sesi hanya untuk pemilik atau guru pengampu.")
	}
	return teacherID, status, startsAt, nil
}

// teacherTeachesStudent reports whether teacher has any lesson participation
// with a cycle belonging to studentID.
func (s *SQLiteStore) teacherTeachesStudent(ctx context.Context, teacherID, studentID string) (bool, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM cycles c
		JOIN participations p ON p.cycle_id = c.id
		JOIN lessons l ON l.id = p.lesson_id
		WHERE c.student_id = ? AND l.teacher_id = ?
	`, studentID, teacherID).Scan(&n)
	return n > 0, err
}

func validatePriceTotal(price, total int) error {
	if price < 0 || price > 100_000_000 {
		return domain.NewBusinessError("Harga harus antara 0 sampai 100.000.000.")
	}
	if total < 1 || total > 100 {
		return domain.NewBusinessError("Jumlah pertemuan harus antara 1 sampai 100.")
	}
	return nil
}

var validUnderstanding = map[string]bool{
	"":            true,
	"Sangat Baik": true,
	"Baik":        true,
	"Cukup":       true,
}
