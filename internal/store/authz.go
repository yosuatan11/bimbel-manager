package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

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

// teacherTeachesStudentCondition is the SQL definition of "siswa yang diajar"
// for a teacher, given a student-id expression (e.g. "st.id"). An active
// student counts as taught by the teacher when any of these holds:
//
//   - the student is an active/paused member of a Pilihan Jam
//     (class_schedules) taught by the teacher, or an active/paused member
//     without a Pilihan Jam of a class the teacher teaches (see
//     teacherTeachesClassCondition), or
//   - the student has an active/paused enrollment cycle assigned to the
//     teacher (cycles.teacher_id) — this covers private (privat) students
//     as well as group enrollments, or
//   - the student participates in an upcoming/ongoing scheduled lesson
//     taught by the teacher (e.g. the teacher is the scheduled substitute).
//
// A student the teacher only taught in the past (completed lessons, stopped
// cycle/membership, nothing upcoming) does NOT count.
func teacherTeachesStudentCondition(studentIDExpr string) string {
	return fmt.Sprintf(`(
		EXISTS (SELECT 1 FROM memberships m
		        JOIN class_schedules cs ON cs.id = m.schedule_id
		        WHERE m.student_id = %[1]s AND m.active = 1
		          AND COALESCE(m.status, 'ACTIVE') IN ('ACTIVE', 'PAUSED')
		          AND cs.active = 1 AND cs.teacher_id = ?)
		OR EXISTS (SELECT 1 FROM memberships m
		           WHERE m.student_id = %[1]s AND m.active = 1
		             AND COALESCE(m.status, 'ACTIVE') IN ('ACTIVE', 'PAUSED')
		             AND m.schedule_id IS NULL
		             AND %[2]s)
		OR EXISTS (SELECT 1 FROM cycles cy
		           WHERE cy.student_id = %[1]s AND cy.teacher_id = ?
		             AND COALESCE(cy.status, 'ACTIVE') IN ('ACTIVE', 'PAUSED'))
		OR EXISTS (SELECT 1 FROM participations p
		           JOIN cycles cy2 ON cy2.id = p.cycle_id
		           JOIN lessons l ON l.id = p.lesson_id
		           WHERE cy2.student_id = %[1]s AND l.teacher_id = ?
		             AND l.status = 'SCHEDULED' AND l.ends_at >= ?)
	)`, studentIDExpr, teacherTeachesClassCondition("m.class_id"))
}

// teacherTeachesStudentArgs returns the bind arguments matching
// teacherTeachesStudentCondition, in order.
func teacherTeachesStudentArgs(teacherID string) []any {
	args := []any{teacherID}
	args = append(args, teacherTeachesClassArgs(teacherID)...)
	args = append(args, teacherID, teacherID, time.Now().UTC().Format(time.RFC3339Nano))
	return args
}

// teacherTeachesStudent reports whether the student is one the teacher
// currently teaches, per teacherTeachesStudentCondition. The student must
// also still be active.
func (s *SQLiteStore) teacherTeachesStudent(ctx context.Context, teacherID, studentID string) (bool, error) {
	var n int
	args := append([]any{studentID}, teacherTeachesStudentArgs(teacherID)...)
	err := s.db.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM students st WHERE st.id = ? AND st.active = 1 AND `+
			teacherTeachesStudentCondition("st.id"),
		args...).Scan(&n)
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

// teacherTeachesClassCondition is the SQL definition of "kelas yang diajar"
// for a teacher, given a class-id expression (e.g. "cg.id"). A class counts
// as taught by the teacher when any of these holds:
//
//   - the teacher is the teacher of an active Pilihan Jam (class_schedules)
//     of the class, or
//   - the teacher is assigned to an active/paused enrollment cycle in the
//     class (cycles.teacher_id), or
//   - the teacher teaches an upcoming/ongoing scheduled lesson in the class
//     (lessons.status = 'SCHEDULED' and not yet ended), which includes being
//     scheduled as a substitute teacher (guru pengganti) for that lesson.
//
// A class the teacher only taught in the past (completed/cancelled lessons,
// no active Pilihan Jam/cycle, no upcoming scheduled lesson) does NOT count.
func teacherTeachesClassCondition(classIDExpr string) string {
	return fmt.Sprintf(`(
		EXISTS (SELECT 1 FROM class_schedules cs
		        WHERE cs.class_id = %[1]s AND cs.teacher_id = ? AND cs.active = 1)
		OR EXISTS (SELECT 1 FROM cycles cy
		           WHERE cy.class_id = %[1]s AND cy.teacher_id = ?
		             AND COALESCE(cy.status, 'ACTIVE') IN ('ACTIVE', 'PAUSED'))
		OR EXISTS (SELECT 1 FROM lessons l
		           WHERE l.class_id = %[1]s AND l.teacher_id = ?
		             AND l.status = 'SCHEDULED' AND l.ends_at >= ?)
	)`, classIDExpr)
}

// teacherTeachesClassArgs returns the bind arguments matching
// teacherTeachesClassCondition, in order.
func teacherTeachesClassArgs(teacherID string) []any {
	return []any{teacherID, teacherID, teacherID, time.Now().UTC().Format(time.RFC3339Nano)}
}

// teacherTeachesClass reports whether the class is one the teacher teaches,
// per teacherTeachesClassCondition.
func (s *SQLiteStore) teacherTeachesClass(ctx context.Context, teacherID, classID string) (bool, error) {
	var n int
	args := append([]any{classID}, teacherTeachesClassArgs(teacherID)...)
	err := s.db.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM class_groups cg WHERE cg.id = ? AND `+teacherTeachesClassCondition("cg.id"),
		args...).Scan(&n)
	return n > 0, err
}
