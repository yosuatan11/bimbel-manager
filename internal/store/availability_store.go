package store

import (
	"context"
	"database/sql"
	"fmt"
	"sort"
	"strings"
	"time"

	"bimbel/internal/domain"
)

// TeacherAvailability is one weekly recurring free slot a teacher submits.
// DayOfWeek: 0=Minggu .. 6=Sabtu (Asia/Jakarta). Times are "HH:MM" WIB.
type TeacherAvailability struct {
	ID          string `json:"id"`
	TeacherID   string `json:"teacherId"`
	TeacherName string `json:"teacherName,omitempty"`
	DayOfWeek   int    `json:"dayOfWeek"`
	StartTime   string `json:"startTime"`
	EndTime     string `json:"endTime"`
	Note        string `json:"note"`
	CreatedAt   string `json:"createdAt,omitempty"`
	UpdatedAt   string `json:"updatedAt,omitempty"`
}

type AvailabilitySlotInput struct {
	DayOfWeek int    `json:"dayOfWeek"`
	StartTime string `json:"startTime"`
	EndTime   string `json:"endTime"`
	Note      string `json:"note"`
}

type SetAvailabilityInput struct {
	TeacherID string                  `json:"teacherId"`
	Slots     []AvailabilitySlotInput `json:"slots"`
}

func parseHHMM(v string) (int, error) {
	v = strings.TrimSpace(v)
	t, err := time.Parse("15:04", v)
	if err != nil || t.Format("15:04") != v {
		return 0, domain.NewBusinessError("Jam harus format HH:MM, contoh 15:00.")
	}
	return t.Hour()*60 + t.Minute(), nil
}

func validateAvailabilitySlots(slots []AvailabilitySlotInput) ([]AvailabilitySlotInput, error) {
	if len(slots) > 50 {
		return nil, domain.NewBusinessError("Jadwal kosong maksimal 50 slot.")
	}
	out := make([]AvailabilitySlotInput, 0, len(slots))
	type span struct{ day, start, end int }
	spans := make([]span, 0, len(slots))
	for _, sl := range slots {
		if sl.DayOfWeek < 0 || sl.DayOfWeek > 6 {
			return nil, domain.NewBusinessError("Hari harus antara 0 (Minggu) sampai 6 (Sabtu).")
		}
		start, err := parseHHMM(sl.StartTime)
		if err != nil {
			return nil, err
		}
		end, err := parseHHMM(sl.EndTime)
		if err != nil {
			return nil, err
		}
		if end <= start {
			return nil, domain.NewBusinessError("Jam selesai jadwal kosong harus setelah jam mulai.")
		}
		note := strings.TrimSpace(sl.Note)
		if len(note) > 200 {
			return nil, domain.NewBusinessError("Catatan jadwal kosong maksimal 200 karakter.")
		}
		out = append(out, AvailabilitySlotInput{
			DayOfWeek: sl.DayOfWeek,
			StartTime: strings.TrimSpace(sl.StartTime),
			EndTime:   strings.TrimSpace(sl.EndTime),
			Note:      note,
		})
		spans = append(spans, span{sl.DayOfWeek, start, end})
	}
	sort.Slice(spans, func(i, j int) bool {
		if spans[i].day != spans[j].day {
			return spans[i].day < spans[j].day
		}
		return spans[i].start < spans[j].start
	})
	for i := 1; i < len(spans); i++ {
		if spans[i].day == spans[i-1].day && spans[i].start < spans[i-1].end {
			return nil, domain.NewBusinessError("Slot jadwal kosong tumpang tindih di hari yang sama.")
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].DayOfWeek != out[j].DayOfWeek {
			return out[i].DayOfWeek < out[j].DayOfWeek
		}
		return out[i].StartTime < out[j].StartTime
	})
	return out, nil
}

// ListAvailability: owner sees every teacher, a teacher only their own.
func (s *SQLiteStore) ListAvailability(ctx context.Context, actor User) ([]TeacherAvailability, error) {
	query := `
		SELECT a.id, a.teacher_id, u.name, a.day_of_week, a.start_time, a.end_time,
		       a.note, a.created_at, a.updated_at
		FROM teacher_availability a
		JOIN users u ON u.id = a.teacher_id
	`
	var args []any
	if actor.Role != "OWNER" && actor.Role != "ADMIN" {
		query += ` WHERE a.teacher_id = ?`
		args = append(args, actor.ID)
	}
	query += ` ORDER BY u.name ASC, a.day_of_week ASC, a.start_time ASC`
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TeacherAvailability{}
	for rows.Next() {
		var a TeacherAvailability
		if err := rows.Scan(&a.ID, &a.TeacherID, &a.TeacherName, &a.DayOfWeek,
			&a.StartTime, &a.EndTime, &a.Note, &a.CreatedAt, &a.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// SetAvailability replaces a teacher's whole availability atomically.
// A teacher may only set their own; the owner may set any teacher's via
// in.TeacherID. An empty slots list clears the teacher's availability.
func (s *SQLiteStore) SetAvailability(ctx context.Context, actorID string, in SetAvailabilityInput) ([]TeacherAvailability, error) {
	slots, err := validateAvailabilitySlots(in.Slots)
	if err != nil {
		return nil, err
	}
	tx, err := s.beginTx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	role, err := actorRoleTx(ctx, tx, actorID)
	if err != nil {
		return nil, err
	}
	targetID := strings.TrimSpace(in.TeacherID)
	if role != "OWNER" {
		if targetID != "" && targetID != actorID {
			return nil, domain.NewForbiddenError("Guru hanya dapat mengatur jadwal kosongnya sendiri.")
		}
		targetID = actorID
	}
	if targetID == "" {
		return nil, domain.NewBusinessError("Guru wajib dipilih.")
	}
	if err := validateTeacherTx(ctx, tx, targetID); err != nil {
		return nil, err
	}
	var teacherName string
	_ = tx.QueryRowContext(ctx, `SELECT name FROM users WHERE id = ?`, targetID).Scan(&teacherName)

	if _, err := tx.ExecContext(ctx, `DELETE FROM teacher_availability WHERE teacher_id = ?`, targetID); err != nil {
		return nil, err
	}
	now := nowUTC()
	out := []TeacherAvailability{}
	for _, sl := range slots {
		id := newID()
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO teacher_availability
				(id, teacher_id, day_of_week, start_time, end_time, note, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		`, id, targetID, sl.DayOfWeek, sl.StartTime, sl.EndTime, sl.Note, now, now); err != nil {
			return nil, err
		}
		out = append(out, TeacherAvailability{
			ID: id, TeacherID: targetID, TeacherName: teacherName,
			DayOfWeek: sl.DayOfWeek, StartTime: sl.StartTime, EndTime: sl.EndTime,
			Note: sl.Note, CreatedAt: now, UpdatedAt: now,
		})
	}
	if err := logAudit(tx, actorID, "SET_AVAILABILITY", targetID,
		fmt.Sprintf("Mengatur jadwal kosong %s (%d slot)", teacherName, len(slots))); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return out, nil
}

// availabilityWarningsTx reports (without blocking) when scheduled sessions
// fall outside the teacher's submitted availability. Times are Asia/Jakarta.
func availabilityWarningsTx(ctx context.Context, tx *sql.Tx, teacherID string, starts []time.Time, durationMinutes int) ([]string, error) {
	warnings := []string{}
	var teacherName string
	_ = tx.QueryRowContext(ctx, `SELECT name FROM users WHERE id = ?`, teacherID).Scan(&teacherName)
	if teacherName == "" {
		teacherName = "Guru"
	}
	rows, err := tx.QueryContext(ctx, `
		SELECT day_of_week, start_time, end_time FROM teacher_availability WHERE teacher_id = ?
	`, teacherID)
	if err != nil {
		return nil, err
	}
	type slot struct{ day, start, end int }
	var slots []slot
	for rows.Next() {
		var day int
		var startStr, endStr string
		if err := rows.Scan(&day, &startStr, &endStr); err != nil {
			_ = rows.Close()
			return nil, err
		}
		start, err1 := parseHHMM(startStr)
		end, err2 := parseHHMM(endStr)
		if err1 == nil && err2 == nil {
			slots = append(slots, slot{day, start, end})
		}
	}
	_ = rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(slots) == 0 {
		return []string{fmt.Sprintf("%s belum setor jadwal kosong.", teacherName)}, nil
	}

	wib := time.FixedZone("WIB", 7*3600)
	outside := 0
	for _, st := range starts {
		local := st.In(wib)
		startMin := local.Hour()*60 + local.Minute()
		endMin := startMin + durationMinutes
		inside := false
		if endMin <= 24*60 {
			for _, sl := range slots {
				if sl.day == int(local.Weekday()) && sl.start <= startMin && endMin <= sl.end {
					inside = true
					break
				}
			}
		}
		if !inside {
			outside++
			if len(warnings) < 10 {
				warnings = append(warnings, fmt.Sprintf(
					"Sesi %s di luar jadwal kosong %s.",
					local.Format("02 Jan 2006 15:04"), teacherName))
			}
		}
	}
	if outside > 10 {
		warnings = append(warnings, fmt.Sprintf("...dan %d sesi lain di luar jadwal kosong %s.", outside-10, teacherName))
	}
	return warnings, nil
}
