package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"bimbel/internal/domain"
)

func (s *SQLiteStore) ListLessons(ctx context.Context, teacherID, status string) ([]Lesson, error) {
	query := `
		SELECT l.id, l.title, l.class_id, COALESCE(cg.name, ''), l.teacher_id, u.name,
		       l.starts_at, l.ends_at, l.location, l.series_id, l.status, l.cancellation_reason,
		       l.version, l.created_at,
		       (SELECT COUNT(*) FROM participations p WHERE p.lesson_id = l.id) AS participant_count,
		       (SELECT COUNT(*) FROM participations p JOIN cycles c ON c.id = p.cycle_id
		        WHERE p.lesson_id = l.id AND l.status = 'COMPLETED' AND p.attendance IS NULL
		          AND c.paid_at IS NOT NULL AND COALESCE(c.status, 'ACTIVE') != 'STOPPED') AS held_count
		FROM lessons l
		LEFT JOIN class_groups cg ON cg.id = l.class_id
		JOIN users u ON u.id = l.teacher_id
		WHERE 1=1
	`
	var args []any
	if teacherID != "" {
		query += ` AND l.teacher_id = ?`
		args = append(args, teacherID)
	}
	if status != "" {
		query += ` AND l.status = ?`
		args = append(args, status)
	}
	query += ` ORDER BY l.starts_at DESC`

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Lesson
	for rows.Next() {
		var l Lesson
		if err := rows.Scan(&l.ID, &l.Title, &l.ClassID, &l.ClassName, &l.TeacherID, &l.TeacherName,
			&l.StartsAt, &l.EndsAt, &l.Location, &l.SeriesID, &l.Status, &l.CancellationReason,
			&l.Version, &l.CreatedAt, &l.ParticipantCount, &l.HeldCount); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

type LessonDetail struct {
	Lesson       Lesson          `json:"lesson"`
	Participants []Participation `json:"participants"`
	Reports      []Report        `json:"reports"`
}

func (s *SQLiteStore) GetLessonDetail(ctx context.Context, lessonID string) (LessonDetail, error) {
	var l Lesson
	err := s.db.QueryRowContext(ctx, `
		SELECT l.id, l.title, l.class_id, COALESCE(cg.name, ''), l.teacher_id, u.name,
		       l.starts_at, l.ends_at, l.location, l.series_id, l.status, l.cancellation_reason,
		       l.version, l.created_at
		FROM lessons l
		LEFT JOIN class_groups cg ON cg.id = l.class_id
		JOIN users u ON u.id = l.teacher_id
		WHERE l.id = ?
	`, lessonID).Scan(&l.ID, &l.Title, &l.ClassID, &l.ClassName, &l.TeacherID, &l.TeacherName,
		&l.StartsAt, &l.EndsAt, &l.Location, &l.SeriesID, &l.Status, &l.CancellationReason,
		&l.Version, &l.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return LessonDetail{}, domain.NewBusinessError("Jadwal sesi tidak ditemukan.")
	}
	if err != nil {
		return LessonDetail{}, err
	}

	pRows, err := s.db.QueryContext(ctx, `
		SELECT p.id, p.lesson_id, p.cycle_id, c.student_id, st.name, st.guardian_phone, c.name,
		       p.attendance, p.notified_at, p.absence_reason, p.origin_slot_id, p.makeup_id,
		       c.paid_at IS NOT NULL, c.service, c.min_notice_hours
		FROM participations p
		JOIN cycles c ON c.id = p.cycle_id
		JOIN students st ON st.id = c.student_id
		WHERE p.lesson_id = ?
		ORDER BY st.name ASC
	`, lessonID)
	if err != nil {
		return LessonDetail{}, err
	}
	defer pRows.Close()
	var parts []Participation
	for pRows.Next() {
		var p Participation
		var paid bool
		if err := pRows.Scan(&p.ID, &p.LessonID, &p.CycleID, &p.StudentID, &p.StudentName, &p.GuardianPhone, &p.CycleName,
			&p.Attendance, &p.NotifiedAt, &p.AbsenceReason, &p.OriginSlotID, &p.MakeupID,
			&paid, &p.Service, &p.MinNoticeHours); err != nil {
			return LessonDetail{}, err
		}
		p.Paid = &paid
		p.AttendanceLocked = !paid
		parts = append(parts, p)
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
		WHERE p.lesson_id = ?
		ORDER BY st.name ASC, r.version DESC
	`, lessonID)
	if err != nil {
		return LessonDetail{}, err
	}
	defer rRows.Close()
	var reports []Report
	for rRows.Next() {
		var r Report
		if err := rRows.Scan(&r.ID, &r.ParticipationID, &r.AuthorID, &r.AuthorName, &r.StudentName,
			&r.LessonTitle, &r.LessonStartsAt, &r.Version, &r.Status, &r.Topic, &r.Understanding,
			&r.Progress, &r.Difficulty, &r.NextSteps, &r.ReviewNote, &r.ReviewedBy, &r.ApprovedAt,
			&r.CreatedAt, &r.UpdatedAt); err != nil {
			return LessonDetail{}, err
		}
		reports = append(reports, r)
	}

	return LessonDetail{Lesson: l, Participants: parts, Reports: reports}, nil
}

func validateTeacherTx(ctx context.Context, tx *sql.Tx, teacherID string) error {
	var active int
	err := tx.QueryRowContext(ctx, `SELECT active FROM users WHERE id = ?`, teacherID).Scan(&active)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.NewBusinessError("Guru tidak ditemukan.")
	}
	if err != nil {
		return err
	}
	if active != 1 {
		return domain.NewBusinessError("Guru sudah tidak aktif.")
	}
	return nil
}

type CreateLessonInput struct {
	Title           string   `json:"title"`
	ClassID         string   `json:"classId"`
	TeacherID       string   `json:"teacherId"`
	StartsAt        string   `json:"startsAt"`
	DurationMinutes int      `json:"durationMinutes"`
	Location        string   `json:"location"`
	Weeks           int      `json:"weeks"`
	DaysOfWeek      []int    `json:"daysOfWeek"`
	CycleIDs        []string `json:"cycleIds"`
}

// lessonOccurrences expands a start time into occurrence start times (UTC).
// Without daysOfWeek it repeats weekly on the same weekday. With daysOfWeek
// (0=Minggu..6=Sabtu, Asia/Jakarta) it creates a session on each selected
// weekday of every calendar week for `weeks` weeks, skipping selected days
// that fall before startsAt in the first week. Time of day is preserved.
func lessonOccurrences(baseStart time.Time, weeks int, daysOfWeek []int) ([]time.Time, error) {
	if len(daysOfWeek) == 0 {
		out := make([]time.Time, 0, weeks)
		for w := 0; w < weeks; w++ {
			out = append(out, baseStart.Add(time.Duration(w*7*24)*time.Hour))
		}
		return out, nil
	}
	if len(daysOfWeek) > 7 {
		return nil, domain.NewBusinessError("Hari dalam seminggu maksimal 7.")
	}
	seen := map[int]bool{}
	days := make([]int, 0, len(daysOfWeek))
	for _, d := range daysOfWeek {
		if d < 0 || d > 6 {
			return nil, domain.NewBusinessError("Hari harus antara 0 (Minggu) sampai 6 (Sabtu).")
		}
		if seen[d] {
			return nil, domain.NewBusinessError("Hari yang dipilih tidak boleh duplikat.")
		}
		seen[d] = true
		days = append(days, d)
	}
	if weeks*len(days) > 168 {
		return nil, domain.NewBusinessError("Total sesi dalam satu seri maksimal 168.")
	}
	sort.Ints(days)
	wib := time.FixedZone("WIB", 7*3600)
	local := baseStart.In(wib)
	// Sunday of the calendar week containing startsAt, same time of day.
	sunday := local.AddDate(0, 0, -int(local.Weekday()))
	var out []time.Time
	for w := 0; w < weeks; w++ {
		for _, d := range days {
			cand := sunday.AddDate(0, 0, w*7+d)
			if cand.Before(local) {
				continue
			}
			out = append(out, cand.UTC())
		}
	}
	if len(out) == 0 {
		return nil, domain.NewBusinessError("Tidak ada tanggal sesi dari hari yang dipilih.")
	}
	return out, nil
}

type CreateLessonResult struct {
	Lessons  []Lesson `json:"lessons"`
	Warnings []string `json:"warnings"`
}

// CreateLesson is owner-only. Sessions outside the teacher's submitted
// availability are still created, but reported in Warnings.
func (s *SQLiteStore) CreateLesson(ctx context.Context, actorID string, in CreateLessonInput) (CreateLessonResult, error) {
	in.Title = strings.TrimSpace(in.Title)
	in.Location = strings.TrimSpace(in.Location)
	if in.StartsAt == "" {
		return CreateLessonResult{}, domain.NewBusinessError("Waktu mulai wajib diisi.")
	}
	if in.Title == "" {
		in.Title = "Sesi Belajar"
	}
	if in.Location == "" {
		in.Location = "Bimbel Agape"
	}
	if in.DurationMinutes == 0 {
		st, err := s.GetSettings(ctx)
		if err == nil && st.DurationMinutes != nil && *st.DurationMinutes >= 15 && *st.DurationMinutes <= 480 {
			in.DurationMinutes = *st.DurationMinutes
		} else {
			in.DurationMinutes = 60
		}
	}
	if in.DurationMinutes < 15 || in.DurationMinutes > 480 {
		return CreateLessonResult{}, domain.NewBusinessError("Durasi sesi harus antara 15 sampai 480 menit.")
	}
	if in.Weeks == 0 {
		in.Weeks = 1
	}
	if in.Weeks < 1 || in.Weeks > 24 {
		return CreateLessonResult{}, domain.NewBusinessError("Pengulangan mingguan harus antara 1 sampai 24 minggu.")
	}

	baseStart, err := domain.ParseJakartaDateTime(strings.TrimSpace(in.StartsAt))
	if err != nil {
		return CreateLessonResult{}, err
	}
	occurrences, err := lessonOccurrences(baseStart, in.Weeks, in.DaysOfWeek)
	if err != nil {
		return CreateLessonResult{}, err
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return CreateLessonResult{}, err
	}
	defer func() { _ = tx.Rollback() }()
	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return CreateLessonResult{}, err
	}
	if in.TeacherID == "" {
		return CreateLessonResult{}, domain.NewBusinessError("Guru wajib dipilih.")
	}
	if err := validateTeacherTx(ctx, tx, in.TeacherID); err != nil {
		return CreateLessonResult{}, err
	}

	// Auto-collect active cycles from class members if classId is given and cycleIds is empty
	cycleIDs := append([]string{}, in.CycleIDs...)
	var classIDPtr *string
	if strings.TrimSpace(in.ClassID) != "" {
		cid := strings.TrimSpace(in.ClassID)
		classIDPtr = &cid
		if len(cycleIDs) == 0 {
			rows, err := tx.QueryContext(ctx, `
				SELECT c.id
				FROM memberships m
				JOIN cycles c ON c.student_id = m.student_id
				WHERE m.class_id = ? AND m.active = 1
				  AND EXISTS (SELECT 1 FROM slots sl WHERE sl.cycle_id = c.id AND sl.consumed_at IS NULL)
				GROUP BY m.student_id
			`, cid)
			if err != nil {
				return CreateLessonResult{}, err
			}
			for rows.Next() {
				var cID string
				if err := rows.Scan(&cID); err != nil {
					_ = rows.Close()
					return CreateLessonResult{}, err
				}
				cycleIDs = append(cycleIDs, cID)
			}
			_ = rows.Close()
		}
	}

	var seriesIDPtr *string
	if len(occurrences) > 1 {
		sid := newID()
		seriesIDPtr = &sid
	}

	// Fetch existing scheduled lessons for teacher to check overlaps
	existingRows, err := tx.QueryContext(ctx, `
		SELECT starts_at, ends_at FROM lessons
		WHERE teacher_id = ? AND status != 'CANCELLED'
	`, in.TeacherID)
	if err != nil {
		return CreateLessonResult{}, err
	}
	type interval struct{ s, e time.Time }
	var existing []interval
	for existingRows.Next() {
		var sStr, eStr string
		if err := existingRows.Scan(&sStr, &eStr); err != nil {
			_ = existingRows.Close()
			return CreateLessonResult{}, err
		}
		st, err1 := parseTimeRFC3339(sStr)
		et, err2 := parseTimeRFC3339(eStr)
		if err1 == nil && err2 == nil {
			existing = append(existing, interval{st, et})
		}
	}
	_ = existingRows.Close()

	// Check every occurrence against existing lessons (and each other)
	// before inserting anything, so a conflict fails the whole series.
	for i, st := range occurrences {
		et := st.Add(time.Duration(in.DurationMinutes) * time.Minute)
		for _, ex := range existing {
			if domain.Overlaps(st, et, ex.s, ex.e) {
				return CreateLessonResult{}, domain.NewBusinessError(fmt.Sprintf("Jadwal bentrok untuk guru pada %s.", st.In(time.FixedZone("WIB", 7*3600)).Format("02 Jan 2006 15:04")))
			}
		}
		for _, other := range occurrences[:i] {
			if domain.Overlaps(st, et, other, other.Add(time.Duration(in.DurationMinutes)*time.Minute)) {
				return CreateLessonResult{}, domain.NewBusinessError("Hari yang dipilih menghasilkan jadwal yang bentrok satu sama lain.")
			}
		}
	}

	var created []Lesson
	now := nowUTC()
	for _, st := range occurrences {
		et := st.Add(time.Duration(in.DurationMinutes) * time.Minute)

		lid := newID()
		sISO := st.Format(time.RFC3339Nano)
		eISO := et.Format(time.RFC3339Nano)
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO lessons (id, title, class_id, teacher_id, starts_at, ends_at, location, series_id, status, version, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED', 0, ?)
		`, lid, in.Title, classIDPtr, in.TeacherID, sISO, eISO, in.Location, seriesIDPtr, now); err != nil {
			return CreateLessonResult{}, err
		}
		for _, cid := range cycleIDs {
			if _, err := tx.ExecContext(ctx, `
				INSERT OR IGNORE INTO participations (id, lesson_id, cycle_id) VALUES (?, ?, ?)
			`, newID(), lid, cid); err != nil {
				return CreateLessonResult{}, err
			}
		}
		created = append(created, Lesson{
			ID: lid, Title: in.Title, ClassID: classIDPtr, TeacherID: in.TeacherID,
			StartsAt: sISO, EndsAt: eISO, Location: in.Location, SeriesID: seriesIDPtr,
			Status: "SCHEDULED", CreatedAt: now,
		})
	}

	warnings, err := availabilityWarningsTx(ctx, tx, in.TeacherID, occurrences, in.DurationMinutes)
	if err != nil {
		return CreateLessonResult{}, err
	}
	if err := logAudit(tx, actorID, "CREATE_LESSON", created[0].ID, fmt.Sprintf("Membuat %d jadwal sesi %s", len(created), in.Title)); err != nil {
		return CreateLessonResult{}, err
	}
	if err := notifyLessonsScheduledTx(ctx, tx, actorID, in.TeacherID, created[0], len(created), "menjadwalkan sesi"); err != nil {
		return CreateLessonResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return CreateLessonResult{}, err
	}
	return CreateLessonResult{Lessons: created, Warnings: warnings}, nil
}

func (s *SQLiteStore) CancelLesson(ctx context.Context, actorID, lessonID, reason string) error {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		reason = "Dibatalkan"
	}
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE lessons SET status = 'CANCELLED', cancellation_reason = ?, version = version + 1
		WHERE id = ? AND status = 'SCHEDULED'
	`, reason, lessonID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewBusinessError("Hanya jadwal berstatus SCHEDULED yang dapat dibatalkan.")
	}
	if err := logAudit(tx, actorID, "CANCEL_LESSON", lessonID, "Membatalkan sesi: "+reason); err != nil {
		return err
	}
	if err := notifyLessonCancelledTx(ctx, tx, actorID, lessonID, reason); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *SQLiteStore) DeleteLesson(ctx context.Context, actorID, lessonID string) error {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return err
	}

	var title, status string
	err = tx.QueryRowContext(ctx, `SELECT title, status FROM lessons WHERE id = ?`, lessonID).Scan(&title, &status)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.NewBusinessError("Jadwal tidak ditemukan.")
	}
	if err != nil {
		return err
	}
	if status == "COMPLETED" {
		return domain.NewBusinessError("Jadwal yang sudah selesai tidak dapat dihapus.")
	}

	var impacted int
	if err := tx.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM participations p
		WHERE p.lesson_id = ?
		  AND (
		    p.attendance IS NOT NULL
		    OR p.origin_slot_id IS NOT NULL
		    OR p.makeup_id IS NOT NULL
		    OR EXISTS (SELECT 1 FROM reports r WHERE r.participation_id = p.id)
		    OR EXISTS (SELECT 1 FROM fees f WHERE f.participation_id = p.id)
		  )
	`, lessonID).Scan(&impacted); err != nil {
		return err
	}
	if impacted > 0 {
		return domain.NewBusinessError("Jadwal yang sudah memiliki absensi, laporan, fee, atau pengganti tidak dapat dihapus.")
	}

	if _, err := tx.ExecContext(ctx, `DELETE FROM lessons WHERE id = ?`, lessonID); err != nil {
		return err
	}
	if err := logAudit(tx, actorID, "DELETE_LESSON", lessonID, "Menghapus sesi: "+title); err != nil {
		return err
	}
	return tx.Commit()
}

type HolidayCancelInput struct {
	StartDate string `json:"startDate"`
	EndDate   string `json:"endDate"`
	ClassID   string `json:"classId"`
	Reason    string `json:"reason"`
}

type HolidayCancelResult struct {
	Cancelled int `json:"cancelled"`
	// Rescheduled: sesi susulan yang dibuat di ujung jadwal rutin.
	Rescheduled int      `json:"rescheduled"`
	Warnings    []string `json:"warnings"`
}

// CancelLessonsByDateRange meliburkan sesi pada rentang tanggal WIB, lalu
// memberi tiap siklus aktif sesi susulan supaya jadwalnya tetap sebanyak sisa kuota.
func (s *SQLiteStore) CancelLessonsByDateRange(ctx context.Context, actorID string, in HolidayCancelInput) (HolidayCancelResult, error) {
	in.StartDate = strings.TrimSpace(in.StartDate)
	in.EndDate = strings.TrimSpace(in.EndDate)
	if in.StartDate == "" {
		return HolidayCancelResult{}, domain.NewBusinessError("Tanggal mulai libur wajib diisi.")
	}
	if in.EndDate == "" {
		in.EndDate = in.StartDate
	}
	wib := time.FixedZone("WIB", 7*3600)
	startDay, err := time.ParseInLocation("2006-01-02", in.StartDate, wib)
	if err != nil {
		return HolidayCancelResult{}, domain.NewBusinessError("Format tanggal mulai libur tidak valid (YYYY-MM-DD).")
	}
	endDay, err := time.ParseInLocation("2006-01-02", in.EndDate, wib)
	if err != nil {
		return HolidayCancelResult{}, domain.NewBusinessError("Format tanggal selesai libur tidak valid (YYYY-MM-DD).")
	}
	if endDay.Before(startDay) {
		return HolidayCancelResult{}, domain.NewBusinessError("Tanggal selesai tidak boleh lebih awal dari tanggal mulai.")
	}
	fromUTC := startDay.UTC().Format(time.RFC3339Nano)
	toUTC := endDay.AddDate(0, 0, 1).UTC().Format(time.RFC3339Nano)

	reason := strings.TrimSpace(in.Reason)
	if reason == "" {
		reason = "Diliburkan"
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return HolidayCancelResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return HolidayCancelResult{}, err
	}

	classID := strings.TrimSpace(in.ClassID)
	filter := `l.status = 'SCHEDULED' AND l.starts_at >= ? AND l.starts_at < ? AND (? = '' OR l.class_id = ?)`
	args := []any{fromUTC, toUTC, classID, classID}
	rows, err := tx.QueryContext(ctx, `
		SELECT DISTINCT c.id, st.name, c.total - (SELECT COUNT(*) FROM slots sl WHERE sl.cycle_id = c.id AND sl.consumed_at IS NOT NULL)
		FROM lessons l
		JOIN participations p ON p.lesson_id = l.id AND p.attendance IS NULL AND p.makeup_id IS NULL
		JOIN cycles c ON c.id = p.cycle_id AND COALESCE(c.status, 'ACTIVE') = 'ACTIVE'
		JOIN students st ON st.id = c.student_id
		WHERE `+filter+` ORDER BY c.created_at`, args...)
	if err != nil {
		return HolidayCancelResult{}, err
	}
	type affected struct {
		id, student string
		remaining   int
	}
	var cycles []affected
	for rows.Next() {
		var a affected
		if err := rows.Scan(&a.id, &a.student, &a.remaining); err != nil {
			_ = rows.Close()
			return HolidayCancelResult{}, err
		}
		cycles = append(cycles, a)
	}
	_ = rows.Close()
	if err := rows.Err(); err != nil {
		return HolidayCancelResult{}, err
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE lessons AS l SET status = 'CANCELLED', cancellation_reason = ?, version = version + 1
		WHERE `+filter, append([]any{reason}, args...)...)
	if err != nil {
		return HolidayCancelResult{}, err
	}
	n, _ := res.RowsAffected()

	out := HolidayCancelResult{Cancelled: int(n)}
	const countScheduled = `SELECT COUNT(*) FROM lessons WHERE status = 'SCHEDULED'`
	var before, after int
	if err := tx.QueryRowContext(ctx, countScheduled).Scan(&before); err != nil {
		return HolidayCancelResult{}, err
	}
	now := nowUTC()
	for _, c := range cycles {
		last, err := afterLastLessonTx(ctx, tx, c.id, now)
		if err != nil {
			return HolidayCancelResult{}, err
		}
		_, warnings, err := restoreRoutineLessonsTx(ctx, tx, c.id, c.remaining, now,
			routineWindow{After: last, SkipFrom: fromUTC, SkipTo: toUTC})
		if err != nil {
			return HolidayCancelResult{}, err
		}
		for _, w := range warnings {
			out.Warnings = append(out.Warnings, c.student+": "+w)
		}
	}
	if err := tx.QueryRowContext(ctx, countScheduled).Scan(&after); err != nil {
		return HolidayCancelResult{}, err
	}
	out.Rescheduled = after - before
	if n > 0 {
		note := fmt.Sprintf("Meliburkan %d sesi (%s s.d. %s): %s", n, in.StartDate, in.EndDate, reason)
		if err := logAudit(tx, actorID, "HOLIDAY_CANCEL", classID, note); err != nil {
			return HolidayCancelResult{}, err
		}
	}
	if err := tx.Commit(); err != nil {
		return HolidayCancelResult{}, err
	}
	return out, nil
}

type TransferLessonsInput struct {
	ToTeacherID string `json:"toTeacherId"`
	Deactivate  bool   `json:"deactivate"`
}

func (s *SQLiteStore) TransferTeacherLessons(ctx context.Context, actorID, fromTeacherID string, in TransferLessonsInput) (int, error) {
	fromTeacherID = strings.TrimSpace(fromTeacherID)
	in.ToTeacherID = strings.TrimSpace(in.ToTeacherID)
	if fromTeacherID == "" || in.ToTeacherID == "" {
		return 0, domain.NewBusinessError("Guru asal dan guru tujuan wajib dipilih.")
	}
	if fromTeacherID == in.ToTeacherID {
		return 0, domain.NewBusinessError("Guru tujuan harus berbeda dengan guru asal.")
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return 0, err
	}
	if err := validateTeacherTx(ctx, tx, in.ToTeacherID); err != nil {
		return 0, err
	}

	type slotSpan struct {
		title string
		start time.Time
		end   time.Time
	}
	fromRows, err := tx.QueryContext(ctx, `
		SELECT title, starts_at, ends_at FROM lessons
		WHERE teacher_id = ? AND status = 'SCHEDULED'
		  AND (schedule_id IS NOT NULL OR EXISTS (SELECT 1 FROM participations p WHERE p.lesson_id = lessons.id AND p.attendance IS NULL))
	`, fromTeacherID)
	if err != nil {
		return 0, err
	}
	var toMove []slotSpan
	for fromRows.Next() {
		var title, sStr, eStr string
		if err := fromRows.Scan(&title, &sStr, &eStr); err != nil {
			_ = fromRows.Close()
			return 0, err
		}
		st, err1 := parseTimeRFC3339(sStr)
		et, err2 := parseTimeRFC3339(eStr)
		if err1 == nil && err2 == nil {
			toMove = append(toMove, slotSpan{title: title, start: st, end: et})
		}
	}
	_ = fromRows.Close()
	if err := fromRows.Err(); err != nil {
		return 0, err
	}

	targetRows, err := tx.QueryContext(ctx, `
		SELECT starts_at, ends_at FROM lessons
		WHERE teacher_id = ? AND status = 'SCHEDULED'
	`, in.ToTeacherID)
	if err != nil {
		return 0, err
	}
	var targetBusy []slotSpan
	for targetRows.Next() {
		var sStr, eStr string
		if err := targetRows.Scan(&sStr, &eStr); err != nil {
			_ = targetRows.Close()
			return 0, err
		}
		st, err1 := parseTimeRFC3339(sStr)
		et, err2 := parseTimeRFC3339(eStr)
		if err1 == nil && err2 == nil {
			targetBusy = append(targetBusy, slotSpan{start: st, end: et})
		}
	}
	_ = targetRows.Close()
	if err := targetRows.Err(); err != nil {
		return 0, err
	}

	for _, mv := range toMove {
		for _, bz := range targetBusy {
			if domain.Overlaps(mv.start, mv.end, bz.start, bz.end) {
				return 0, domain.NewBusinessError(fmt.Sprintf("Jadwal guru tujuan bentrok dengan sesi %q.", mv.title))
			}
		}
	}

	res, err := tx.ExecContext(ctx, `
		UPDATE lessons SET teacher_id = ?, version = version + 1
		WHERE teacher_id = ? AND status = 'SCHEDULED'
		  AND (schedule_id IS NOT NULL OR EXISTS (SELECT 1 FROM participations p WHERE p.lesson_id = lessons.id AND p.attendance IS NULL))
	`, in.ToTeacherID, fromTeacherID)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	// Pilihan jam dan rutinitas siswa ikut pindah agar pendaftaran, perpanjangan,
	// dan sesi susulan berikutnya tidak kembali ke guru lama.
	if _, err := tx.ExecContext(ctx, `UPDATE class_schedules SET teacher_id = ? WHERE teacher_id = ? AND active = 1`, in.ToTeacherID, fromTeacherID); err != nil {
		return 0, err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE cycles SET teacher_id = ? WHERE teacher_id = ? AND COALESCE(status, 'ACTIVE') != 'COMPLETED'
	`, in.ToTeacherID, fromTeacherID); err != nil {
		return 0, err
	}

	if in.Deactivate {
		if _, err := tx.ExecContext(ctx, `
			UPDATE users SET active = 0, updated_at = ? WHERE id = ? AND role = 'TEACHER'
		`, nowUTC(), fromTeacherID); err != nil {
			return 0, err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM auth_sessions WHERE user_id = ?`, fromTeacherID); err != nil {
			return 0, err
		}
	}

	if err := logAudit(tx, actorID, "TRANSFER_TEACHER_LESSONS", fromTeacherID,
		fmt.Sprintf("Memindahkan %d sesi terjadwal ke guru %s", n, in.ToTeacherID)); err != nil {
		return 0, err
	}
	if n > 0 {
		if err := notifyTx(ctx, tx, otherUser(in.ToTeacherID, actorID), notice{
			Kind: "LESSONS_TRANSFERRED", Actor: userNameTx(ctx, tx, actorID), Verb: fmt.Sprintf("memindahkan %d sesi", n),
			Subject: userNameTx(ctx, tx, fromTeacherID), Extra: "ke jadwalmu", Link: "lessons",
		}); err != nil {
			return 0, err
		}
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return int(n), nil
}

type UpdateLessonInput struct {
	Title           string `json:"title"`
	TeacherID       string `json:"teacherId"`
	StartsAt        string `json:"startsAt"`
	DurationMinutes int    `json:"durationMinutes"`
	Location        string `json:"location"`
}

// UpdateLesson is owner-only; returns availability warnings (non-blocking).
func (s *SQLiteStore) UpdateLesson(ctx context.Context, actorID, lessonID string, in UpdateLessonInput) ([]string, error) {
	in.Title = strings.TrimSpace(in.Title)
	in.Location = strings.TrimSpace(in.Location)
	if in.StartsAt == "" {
		return nil, domain.NewBusinessError("Waktu mulai wajib diisi.")
	}
	if in.Title == "" {
		in.Title = "Sesi Belajar"
	}
	if in.Location == "" {
		in.Location = "Bimbel Agape"
	}
	if in.DurationMinutes == 0 {
		in.DurationMinutes = 60
	}
	if in.DurationMinutes < 15 || in.DurationMinutes > 480 {
		return nil, domain.NewBusinessError("Durasi sesi harus antara 15 sampai 480 menit.")
	}
	start, err := domain.ParseJakartaDateTime(strings.TrimSpace(in.StartsAt))
	if err != nil {
		return nil, err
	}
	end := start.Add(time.Duration(in.DurationMinutes) * time.Minute)

	tx, err := s.beginTx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return nil, err
	}
	var status, currentTeacherID string
	if err := tx.QueryRowContext(ctx, `SELECT status, teacher_id FROM lessons WHERE id = ?`, lessonID).Scan(&status, &currentTeacherID); err != nil {
		return nil, domain.NewBusinessError("Sesi tidak ditemukan.")
	}
	if in.TeacherID == "" {
		in.TeacherID = currentTeacherID
	}
	if err := validateTeacherTx(ctx, tx, in.TeacherID); err != nil {
		return nil, err
	}
	if status != "SCHEDULED" {
		return nil, domain.NewBusinessError("Hanya jadwal yang belum berjalan yang dapat diubah.")
	}
	rows, err := tx.QueryContext(ctx, `
		SELECT starts_at, ends_at FROM lessons
		WHERE teacher_id = ? AND status != 'CANCELLED' AND id != ?
	`, in.TeacherID, lessonID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var sStr, eStr string
		if err := rows.Scan(&sStr, &eStr); err != nil {
			_ = rows.Close()
			return nil, err
		}
		st, err1 := parseTimeRFC3339(sStr)
		et, err2 := parseTimeRFC3339(eStr)
		if err1 == nil && err2 == nil && domain.Overlaps(start, end, st, et) {
			_ = rows.Close()
			return nil, domain.NewBusinessError("Jadwal bentrok dengan sesi lain untuk guru tersebut.")
		}
	}
	_ = rows.Close()

	if _, err := tx.ExecContext(ctx, `
		UPDATE lessons SET title = ?, teacher_id = ?, starts_at = ?, ends_at = ?, location = ?, version = version + 1
		WHERE id = ? AND status = 'SCHEDULED'
	`, in.Title, in.TeacherID, start.Format(time.RFC3339Nano), end.Format(time.RFC3339Nano), in.Location, lessonID); err != nil {
		return nil, err
	}
	warnings, err := availabilityWarningsTx(ctx, tx, in.TeacherID, []time.Time{start}, in.DurationMinutes)
	if err != nil {
		return nil, err
	}
	if err := logAudit(tx, actorID, "UPDATE_LESSON", lessonID, "Mengubah jadwal sesi "+in.Title); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return warnings, nil
}

func (s *SQLiteStore) AddParticipant(ctx context.Context, actorID, lessonID, cycleID string, makeupID *string) error {
	if lessonID == "" || cycleID == "" {
		return domain.NewBusinessError("Sesi dan siklus siswa wajib dipilih.")
	}
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return err
	}
	var status string
	if err := tx.QueryRowContext(ctx, `SELECT status FROM lessons WHERE id = ?`, lessonID).Scan(&status); err != nil {
		return domain.NewBusinessError("Sesi tidak ditemukan.")
	}
	if status != "SCHEDULED" {
		return domain.NewBusinessError("Peserta hanya bisa ditambah pada sesi SCHEDULED.")
	}
	var cycleService string
	err = tx.QueryRowContext(ctx, `SELECT service FROM cycles WHERE id = ?`, cycleID).Scan(&cycleService)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.NewBusinessError("Siklus siswa tidak ditemukan.")
	}
	if err != nil {
		return err
	}
	if makeupID != nil && *makeupID != "" {
		if cycleService != "PRIVATE" {
			return domain.NewBusinessError("Sesi pengganti hanya berlaku untuk paket privat.")
		}
		var mStatus, makeupCycleID string
		err := tx.QueryRowContext(ctx, `
			SELECT m.status, sl.cycle_id FROM makeups m
			JOIN slots sl ON sl.id = m.slot_id WHERE m.id = ?
		`, *makeupID).Scan(&mStatus, &makeupCycleID)
		if err != nil || mStatus != "OPEN" {
			return domain.NewBusinessError("Hak pengganti tidak ditemukan atau sudah digunakan.")
		}
		if makeupCycleID != cycleID {
			return domain.NewBusinessError("Hak pengganti bukan milik siklus siswa ini.")
		}
		if err := releaseMakeupTx(ctx, tx, *makeupID); err != nil {
			return err
		}
		var used int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM participations WHERE makeup_id = ?`, *makeupID).Scan(&used); err != nil {
			return err
		}
		if used > 0 {
			return domain.NewBusinessError("Hak pengganti sudah dipasang ke sesi lain.")
		}
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO participations (id, lesson_id, cycle_id, makeup_id) VALUES (?, ?, ?, ?)
	`, newID(), lessonID, cycleID, makeupID); err != nil {
		return domain.NewBusinessError("Siswa sudah terdaftar pada sesi ini atau hak pengganti sudah dipakai.")
	}
	var stuName string
	_ = tx.QueryRowContext(ctx, `SELECT st.name FROM cycles c JOIN students st ON st.id = c.student_id WHERE c.id = ?`, cycleID).Scan(&stuName)
	if stuName == "" {
		stuName = cycleID
	}
	if err := logAudit(tx, actorID, "ADD_PARTICIPANT", lessonID, "Menambah peserta "+stuName); err != nil {
		return err
	}
	return tx.Commit()
}

// DuplicateLesson copies a lesson (title, teacher, duration, location, class,
// and participants with the same cycles) to a new start time as SCHEDULED.
// Participants are copied as-is even if their cycle slots are exhausted;
// attendance finalization remains the point that validates remaining slots.
// Duplicate is owner-only. Availability problems are reported in Warnings,
// not blocked.
type DuplicateLessonResult struct {
	Lesson   Lesson   `json:"lesson"`
	Warnings []string `json:"warnings"`
}

func (s *SQLiteStore) DuplicateLesson(ctx context.Context, actorID, lessonID, startsAt string) (DuplicateLessonResult, error) {
	if strings.TrimSpace(startsAt) == "" {
		return DuplicateLessonResult{}, domain.NewBusinessError("Waktu mulai sesi duplikat wajib diisi.")
	}
	newStart, err := domain.ParseJakartaDateTime(strings.TrimSpace(startsAt))
	if err != nil {
		return DuplicateLessonResult{}, err
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return DuplicateLessonResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return DuplicateLessonResult{}, err
	}
	var title, teacherID, srcStartsAt, srcEndsAt, location string
	var classID sql.NullString
	if err := tx.QueryRowContext(ctx, `
		SELECT title, class_id, teacher_id, starts_at, ends_at, location
		FROM lessons WHERE id = ?
	`, lessonID).Scan(&title, &classID, &teacherID, &srcStartsAt, &srcEndsAt, &location); err != nil {
		return DuplicateLessonResult{}, domain.NewBusinessError("Sesi tidak ditemukan.")
	}
	srcStart, err := parseTimeRFC3339(srcStartsAt)
	if err != nil {
		return DuplicateLessonResult{}, err
	}
	srcEnd, err := parseTimeRFC3339(srcEndsAt)
	if err != nil {
		return DuplicateLessonResult{}, err
	}
	duration := srcEnd.Sub(srcStart)
	if duration <= 0 {
		duration = time.Hour
	}
	newEnd := newStart.Add(duration)

	rows, err := tx.QueryContext(ctx, `
		SELECT starts_at, ends_at FROM lessons
		WHERE teacher_id = ? AND status != 'CANCELLED'
	`, teacherID)
	if err != nil {
		return DuplicateLessonResult{}, err
	}
	for rows.Next() {
		var sStr, eStr string
		if err := rows.Scan(&sStr, &eStr); err != nil {
			_ = rows.Close()
			return DuplicateLessonResult{}, err
		}
		st, err1 := parseTimeRFC3339(sStr)
		et, err2 := parseTimeRFC3339(eStr)
		if err1 == nil && err2 == nil && domain.Overlaps(newStart, newEnd, st, et) {
			_ = rows.Close()
			return DuplicateLessonResult{}, domain.NewBusinessError(fmt.Sprintf("Jadwal bentrok untuk guru pada %s.", newStart.In(time.FixedZone("WIB", 7*3600)).Format("02 Jan 2006 15:04")))
		}
	}
	_ = rows.Close()

	var classIDPtr *string
	if classID.Valid && classID.String != "" {
		cid := classID.String
		classIDPtr = &cid
	}
	lid := newID()
	now := nowUTC()
	sISO := newStart.Format(time.RFC3339Nano)
	eISO := newEnd.Format(time.RFC3339Nano)
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO lessons (id, title, class_id, teacher_id, starts_at, ends_at, location, series_id, status, version, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'SCHEDULED', 0, ?)
	`, lid, title, classIDPtr, teacherID, sISO, eISO, location, now); err != nil {
		return DuplicateLessonResult{}, err
	}
	pRows, err := tx.QueryContext(ctx, `SELECT cycle_id FROM participations WHERE lesson_id = ?`, lessonID)
	if err != nil {
		return DuplicateLessonResult{}, err
	}
	var cycleIDs []string
	for pRows.Next() {
		var cid string
		if err := pRows.Scan(&cid); err != nil {
			_ = pRows.Close()
			return DuplicateLessonResult{}, err
		}
		cycleIDs = append(cycleIDs, cid)
	}
	_ = pRows.Close()
	if err := pRows.Err(); err != nil {
		return DuplicateLessonResult{}, err
	}
	for _, cid := range cycleIDs {
		if _, err := tx.ExecContext(ctx, `
			INSERT OR IGNORE INTO participations (id, lesson_id, cycle_id) VALUES (?, ?, ?)
		`, newID(), lid, cid); err != nil {
			return DuplicateLessonResult{}, err
		}
	}
	warnings, err := availabilityWarningsTx(ctx, tx, teacherID, []time.Time{newStart}, int(duration/time.Minute))
	if err != nil {
		return DuplicateLessonResult{}, err
	}
	if err := logAudit(tx, actorID, "DUPLICATE_LESSON", lid, fmt.Sprintf("Menduplikat sesi %s (%d peserta)", title, len(cycleIDs))); err != nil {
		return DuplicateLessonResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return DuplicateLessonResult{}, err
	}
	return DuplicateLessonResult{
		Lesson: Lesson{
			ID: lid, Title: title, ClassID: classIDPtr, TeacherID: teacherID,
			StartsAt: sISO, EndsAt: eISO, Location: location,
			Status: "SCHEDULED", CreatedAt: now, ParticipantCount: len(cycleIDs),
		},
		Warnings: warnings,
	}, nil
}

type AttendanceEntry struct {
	ParticipationID string  `json:"participationId"`
	Attendance      string  `json:"attendance"` // PRESENT | ABSENT
	NotifiedAt      *string `json:"notifiedAt"` // optional "YYYY-MM-DDTHH:MM" or RFC3339
	AbsenceReason   string  `json:"absenceReason"`
}

func (s *SQLiteStore) FinalizeAttendance(ctx context.Context, actorID, lessonID string, entries []AttendanceEntry, actualTeacherID ...string) error {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	actual := ""
	if len(actualTeacherID) > 0 {
		actual = actualTeacherID[0]
	}
	if err := finalizeAttendanceTx(ctx, tx, actorID, lessonID, entries, actual); err != nil {
		return err
	}
	return tx.Commit()
}

func finalizeAttendanceTx(ctx context.Context, tx *sql.Tx, actorID, lessonID string, entries []AttendanceEntry, actualTeacherID string) error {
	if len(entries) == 0 {
		return domain.NewBusinessError("Semua peserta harus diisi kehadirannya.")
	}
	teacherID, lessonStatus, startsAtStr, err := requireLessonActorTx(ctx, tx, actorID, lessonID)
	if err != nil {
		return err
	}
	feeTeacherID := teacherID
	if actual := strings.TrimSpace(actualTeacherID); actual != "" && actual != teacherID {
		if err := validateTeacherTx(ctx, tx, actual); err != nil {
			return err
		}
		feeTeacherID = actual
	}
	// Sesi selesai masih bisa dilengkapi untuk peserta yang absennya ditahan
	// karena belum lunas saat sesi difinalisasi.
	var pending int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM participations WHERE lesson_id = ? AND attendance IS NULL`, lessonID).Scan(&pending); err != nil {
		return err
	}
	completing := lessonStatus == "COMPLETED" && pending > 0
	if lessonStatus != "SCHEDULED" && !completing {
		return domain.NewBusinessError("Kehadiran sesi ini sudah difinalisasi atau dibatalkan.")
	}
	if completing {
		feeTeacherID = teacherID
	}
	lessonStartsAt, err := parseTimeRFC3339(startsAtStr)
	if err != nil {
		return err
	}
	if lessonStartsAt.After(time.Now().UTC()) {
		return domain.NewBusinessError("Sesi belum dimulai, kehadiran belum dapat difinalisasi.")
	}

	// Entries must cover every paid participant exactly once. Unpaid ones may be
	// left out: their attendance stays empty until the package is paid.
	pRows, err := tx.QueryContext(ctx, `
		SELECT p.id, c.paid_at IS NOT NULL FROM participations p JOIN cycles c ON c.id = p.cycle_id
		WHERE p.lesson_id = ? AND p.attendance IS NULL
	`, lessonID)
	if err != nil {
		return err
	}
	participantIDs := map[string]bool{}
	for pRows.Next() {
		var pid string
		var paid bool
		if err := pRows.Scan(&pid, &paid); err != nil {
			_ = pRows.Close()
			return err
		}
		participantIDs[pid] = paid
	}
	_ = pRows.Close()
	if err := pRows.Err(); err != nil {
		return err
	}
	if len(participantIDs) == 0 {
		return domain.NewBusinessError("Sesi ini belum memiliki peserta.")
	}
	seen := map[string]bool{}
	for _, e := range entries {
		if seen[e.ParticipationID] {
			return domain.NewBusinessError("Data kehadiran peserta duplikat.")
		}
		seen[e.ParticipationID] = true
		if _, ok := participantIDs[e.ParticipationID]; !ok {
			return domain.NewBusinessError("Peserta tidak ditemukan pada sesi ini.")
		}
	}
	for pid, paid := range participantIDs {
		if paid && !seen[pid] {
			return domain.NewBusinessError("Kehadiran semua peserta wajib diisi sebelum sesi diselesaikan.")
		}
	}
	held := len(participantIDs) - len(seen)

	now := nowUTC()
	for _, entry := range entries {
		if entry.Attendance != "PRESENT" && entry.Attendance != "ABSENT" {
			return domain.NewBusinessError("Status kehadiran harus PRESENT atau ABSENT.")
		}

		var cycleID string
		var makeupID sql.NullString
		err := tx.QueryRowContext(ctx, `
			SELECT cycle_id, makeup_id FROM participations WHERE id = ? AND lesson_id = ?
		`, entry.ParticipationID, lessonID).Scan(&cycleID, &makeupID)
		if errors.Is(err, sql.ErrNoRows) {
			return domain.NewBusinessError("Peserta tidak ditemukan pada sesi ini.")
		}
		if err != nil {
			return err
		}

		var cycleService string
		var paidAt sql.NullString
		var maxMakeups, minNoticeHours int
		var makeupPolicy string
		if err := tx.QueryRowContext(ctx, `
			SELECT service, paid_at, max_makeups, min_notice_hours, makeup_absence_policy
			FROM cycles WHERE id = ?
		`, cycleID).Scan(&cycleService, &paidAt, &maxMakeups, &minNoticeHours, &makeupPolicy); err != nil {
			return err
		}
		if !paidAt.Valid {
			return domain.NewBusinessError("Absen peserta ini belum dapat difinalisasi. Hubungi pemilik atau admin bimbel.")
		}

		var notifiedAtPtr *time.Time
		var notifiedAtStr *string
		if entry.NotifiedAt != nil && strings.TrimSpace(*entry.NotifiedAt) != "" {
			raw := strings.TrimSpace(*entry.NotifiedAt)
			var parsed time.Time
			if len(raw) == 16 {
				parsed, err = domain.ParseJakartaDateTime(raw)
			} else {
				parsed, err = parseTimeRFC3339(raw)
			}
			if err != nil {
				return err
			}
			notifiedAtPtr = &parsed
			iso := parsed.Format(time.RFC3339Nano)
			notifiedAtStr = &iso
		}

		if makeupID.Valid && makeupID.String != "" {
			// Makeup session attendance
			var slotID, mStatus string
			if err := tx.QueryRowContext(ctx, `
				SELECT slot_id, status FROM makeups WHERE id = ?
			`, makeupID.String).Scan(&slotID, &mStatus); err != nil {
				return domain.NewBusinessError("Data pengganti tidak ditemukan.")
			}
			if mStatus != "OPEN" {
				return domain.NewBusinessError("Hak pengganti sudah tidak terbuka.")
			}

			if entry.Attendance == "PRESENT" {
				var feeAmt int
				if err := tx.QueryRowContext(ctx, `SELECT fee_amount FROM slots WHERE id = ?`, slotID).Scan(&feeAmt); err != nil {
					return err
				}
				if _, err := tx.ExecContext(ctx, `UPDATE makeups SET status = 'COMPLETED' WHERE id = ?`, makeupID.String); err != nil {
					return err
				}
				if feeAmt > 0 {
					if _, err := tx.ExecContext(ctx, `
						INSERT INTO fees (id, slot_id, participation_id, teacher_id, amount, earned_at)
						VALUES (?, ?, ?, ?, ?, ?)
					`, newID(), slotID, entry.ParticipationID, feeTeacherID, feeAmt, now); err != nil {
						return fmt.Errorf("insert makeup fee: %w", err)
					}
				}
			} else if makeupPolicy == "FORFEIT" {
				if _, err := tx.ExecContext(ctx, `UPDATE makeups SET status = 'FORFEITED' WHERE id = ?`, makeupID.String); err != nil {
					return err
				}
			}

			if _, err := tx.ExecContext(ctx, `
				UPDATE participations SET attendance = ?, notified_at = ?, absence_reason = ?
				WHERE id = ?
			`, entry.Attendance, notifiedAtStr, strings.TrimSpace(entry.AbsenceReason), entry.ParticipationID); err != nil {
				return err
			}
		} else {
			// Regular session attendance: consume next unconsumed slot
			var slotID string
			var feeAmt int
			err := tx.QueryRowContext(ctx, `
				SELECT id, fee_amount FROM slots
				WHERE cycle_id = ? AND consumed_at IS NULL
				ORDER BY number ASC LIMIT 1
			`, cycleID).Scan(&slotID, &feeAmt)
			if errors.Is(err, sql.ErrNoRows) {
				return domain.NewBusinessError("Jatah pertemuan pada siklus ini sudah habis.")
			}
			if err != nil {
				return err
			}

			if _, err := tx.ExecContext(ctx, `UPDATE slots SET consumed_at = ? WHERE id = ?`, now, slotID); err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE participations SET attendance = ?, notified_at = ?, absence_reason = ?, origin_slot_id = ?
				WHERE id = ?
			`, entry.Attendance, notifiedAtStr, strings.TrimSpace(entry.AbsenceReason), slotID, entry.ParticipationID); err != nil {
				return err
			}

			if entry.Attendance == "PRESENT" {
				if feeAmt > 0 {
					if _, err := tx.ExecContext(ctx, `
						INSERT INTO fees (id, slot_id, participation_id, teacher_id, amount, earned_at)
						VALUES (?, ?, ?, ?, ?, ?)
					`, newID(), slotID, entry.ParticipationID, feeTeacherID, feeAmt, now); err != nil {
						return fmt.Errorf("insert regular fee: %w", err)
					}
				}
			} else if cycleService == "PRIVATE" {
				var grantedCount int
				if err := tx.QueryRowContext(ctx, `
					SELECT COUNT(*) FROM makeups m
					JOIN slots sl ON sl.id = m.slot_id
					WHERE sl.cycle_id = ?
				`, cycleID).Scan(&grantedCount); err != nil {
					return err
				}
				if domain.QualifiesForMakeup(lessonStartsAt, notifiedAtPtr, minNoticeHours, maxMakeups, grantedCount) {
					if _, err := tx.ExecContext(ctx, `
						INSERT INTO makeups (id, slot_id, status, granted_at) VALUES (?, ?, 'OPEN', ?)
					`, newID(), slotID, now); err != nil {
						return err
					}
				}
			}
		}
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE lessons SET status = 'COMPLETED', teacher_id = ?, version = version + 1 WHERE id = ?
	`, feeTeacherID, lessonID); err != nil {
		return err
	}
	// Kelas intensif sementara: otomatis arsip jika tidak ada lagi sisa slot aktif di kelas itu.
	var clsID sql.NullString
	if err := tx.QueryRowContext(ctx, `SELECT class_id FROM lessons WHERE id = ?`, lessonID).Scan(&clsID); err == nil && clsID.Valid && clsID.String != "" {
		var isIntensive int
		if err := tx.QueryRowContext(ctx, `SELECT COALESCE(is_intensive, 0) FROM class_groups WHERE id = ?`, clsID.String).Scan(&isIntensive); err == nil && isIntensive == 1 {
			var openSlots int
			_ = tx.QueryRowContext(ctx, `
				SELECT COUNT(*) FROM slots sl
				JOIN cycles c ON c.id = sl.cycle_id
				WHERE c.class_id = ? AND COALESCE(c.status, 'ACTIVE') = 'ACTIVE' AND sl.consumed_at IS NULL
			`, clsID.String).Scan(&openSlots)
			if openSlots == 0 {
				_, _ = tx.ExecContext(ctx, `UPDATE class_groups SET archived = 1 WHERE id = ?`, clsID.String)
			}
		}
	}
	auditNote := fmt.Sprintf("Finalisasi kehadiran (%d peserta)", len(entries))
	if feeTeacherID != teacherID {
		auditNote += " (guru pengganti)"
	}
	if held > 0 {
		auditNote += fmt.Sprintf(" (%d ditahan, belum lunas)", held)
	}
	if err := logAudit(tx, actorID, "FINALIZE_ATTENDANCE", lessonID, auditNote); err != nil {
		return err
	}
	return nil
}
