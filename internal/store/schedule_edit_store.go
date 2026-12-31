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

type UpdateClassScheduleResult struct {
	Schedule     ClassSchedule `json:"schedule"`
	Warnings     []string      `json:"warnings"`
	LessonsMoved int           `json:"lessonsMoved"`
}

// UpdateClassSchedule mengubah Pilihan Jam (label, guru, hari, jam mulai,
// durasi, kapasitas, override harga/honor) dengan validasi yang sama seperti
// menambah pilihan jam. Sesi mendatang SCHEDULED yang belum mulai milik siswa
// aktif digeser mengikuti pola hari/jam/guru baru dengan jumlah sesi tetap;
// sesi selesai/berlangsung dan sesi yang absensinya sudah tercatat tidak
// diubah. Bentrok guru/siswa diperingatkan, tidak memblokir.
//
// preserveFeeOverride dipakai untuk Admin yang tidak melihat honor: override
// honor lama dipertahankan apa pun isi body. Override harga/honor hanya
// berlaku untuk pendaftaran baru; siklus dan tagihan yang sudah ada mengikuti
// snapshot saat pendaftaran, sama seperti perubahan harga kelas.
func (s *SQLiteStore) UpdateClassSchedule(ctx context.Context, actorID, classID, scheduleID string, in CreateClassScheduleInput, preserveFeeOverride bool) (UpdateClassScheduleResult, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return UpdateClassScheduleResult{}, err
	}
	defer func() { _ = tx.Rollback() }()
	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return UpdateClassScheduleResult{}, err
	}
	res, err := updateClassScheduleTx(ctx, tx, actorID, classID, scheduleID, in, preserveFeeOverride)
	if err != nil {
		return UpdateClassScheduleResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return UpdateClassScheduleResult{}, err
	}
	return res, nil
}

func updateClassScheduleTx(ctx context.Context, tx *sql.Tx, actorID, classID, scheduleID string, in CreateClassScheduleInput, preserveFeeOverride bool) (UpdateClassScheduleResult, error) {
	in.Label = strings.TrimSpace(in.Label)
	in.StartTime = strings.TrimSpace(in.StartTime)
	if in.Label == "" {
		in.Label = "Reguler"
	}
	if in.DurationMinutes == 0 {
		in.DurationMinutes = 60
	}
	if in.DurationMinutes < 15 || in.DurationMinutes > 480 {
		return UpdateClassScheduleResult{}, domain.NewBusinessError("Durasi harus antara 15 sampai 480 menit.")
	}
	if in.Capacity <= 0 {
		in.Capacity = 10
	}
	if in.PriceOverride != nil && *in.PriceOverride < 0 {
		return UpdateClassScheduleResult{}, domain.NewBusinessError("Harga khusus tidak boleh negatif.")
	}
	if in.FeeOverride != nil && *in.FeeOverride < 0 {
		return UpdateClassScheduleResult{}, domain.NewBusinessError("Honor khusus tidak boleh negatif.")
	}
	startMin, err := parseHHMMMinutes(in.StartTime)
	if err != nil {
		return UpdateClassScheduleResult{}, err
	}
	daysCSV := formatDaysCSV(in.DaysOfWeek)
	if daysCSV == "" {
		return UpdateClassScheduleResult{}, domain.NewBusinessError("Pilih minimal satu hari rutin.")
	}
	if err := validateTeacherTx(ctx, tx, in.TeacherID); err != nil {
		return UpdateClassScheduleResult{}, err
	}

	var className string
	if err := tx.QueryRowContext(ctx, `SELECT name FROM class_groups WHERE id = ?`, classID).Scan(&className); err != nil {
		return UpdateClassScheduleResult{}, domain.NewBusinessError("Kelas tidak ditemukan.")
	}
	var oldLabel, oldTeacherID, oldDaysCSV, oldStartTime string
	var oldDuration, oldCapacity int
	var oldFeeOv sql.NullInt64
	err = tx.QueryRowContext(ctx, `
		SELECT label, teacher_id, days_of_week, start_time, duration_minutes, capacity, price_override, fee_override
		FROM class_schedules WHERE id = ? AND class_id = ? AND active = 1
	`, scheduleID, classID).Scan(&oldLabel, &oldTeacherID, &oldDaysCSV, &oldStartTime, &oldDuration, &oldCapacity, new(sql.NullInt64), &oldFeeOv)
	if errors.Is(err, sql.ErrNoRows) {
		return UpdateClassScheduleResult{}, domain.NewBusinessError("Pilihan jam tidak ditemukan.")
	}
	if err != nil {
		return UpdateClassScheduleResult{}, err
	}
	if preserveFeeOverride {
		in.FeeOverride = nil
		if oldFeeOv.Valid {
			v := int(oldFeeOv.Int64)
			in.FeeOverride = &v
		}
	}

	// Kapasitas tidak boleh di bawah jumlah siswa aktif saat ini.
	var activeMembers int
	if err := tx.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM memberships WHERE schedule_id = ? AND active = 1
	`, scheduleID).Scan(&activeMembers); err != nil {
		return UpdateClassScheduleResult{}, err
	}
	if in.Capacity < activeMembers {
		return UpdateClassScheduleResult{}, domain.NewBusinessError(fmt.Sprintf(
			"Kapasitas tidak boleh di bawah jumlah siswa aktif saat ini (%d siswa).", activeMembers))
	}

	// Tidak boleh ada dua Pilihan Jam identik (guru, hari, jam, durasi sama)
	// di kelas yang sama.
	var dupLabel string
	err = tx.QueryRowContext(ctx, `
		SELECT label FROM class_schedules
		WHERE class_id = ? AND id != ? AND active = 1
		  AND teacher_id = ? AND days_of_week = ? AND start_time = ? AND duration_minutes = ?
		LIMIT 1
	`, classID, scheduleID, in.TeacherID, daysCSV, in.StartTime, in.DurationMinutes).Scan(&dupLabel)
	if err == nil {
		return UpdateClassScheduleResult{}, domain.NewBusinessError(fmt.Sprintf(
			"Sudah ada pilihan jam identik di kelas ini (%s, guru dan jam yang sama). Ubah hari, jam, atau gurunya.", dupLabel))
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return UpdateClassScheduleResult{}, err
	}

	days := parseDaysCSV(daysCSV)
	daySet := map[int]bool{}
	for _, d := range days {
		daySet[d] = true
	}
	endMin := startMin + in.DurationMinutes
	var warnings []string

	// Peringatan bentrok guru dengan pilihan jam lain (non-blocking, pola
	// yang sama seperti menambah pilihan jam), di luar pilihan jam ini.
	cRows, err := tx.QueryContext(ctx, `
		SELECT cg.name, cs.label, cs.days_of_week, cs.start_time, cs.duration_minutes
		FROM class_schedules cs
		JOIN class_groups cg ON cg.id = cs.class_id
		WHERE cs.teacher_id = ? AND cs.active = 1 AND cs.id != ?
	`, in.TeacherID, scheduleID)
	if err != nil {
		return UpdateClassScheduleResult{}, err
	}
	for cRows.Next() {
		var oClass, oLabel, oDaysCSV, oTime string
		var oDur int
		if err := cRows.Scan(&oClass, &oLabel, &oDaysCSV, &oTime, &oDur); err != nil {
			_ = cRows.Close()
			return UpdateClassScheduleResult{}, err
		}
		oStart, err := parseHHMMMinutes(oTime)
		if err != nil || !(startMin < oStart+oDur && oStart < endMin) {
			continue
		}
		for _, od := range parseDaysCSV(oDaysCSV) {
			if daySet[od] {
				warnings = append(warnings, fmt.Sprintf("Peringatan: jam ini tumpang tindih dengan %s (%s %s).", oClass, oLabel, oTime))
				break
			}
		}
	}
	_ = cRows.Close()
	if err := cRows.Err(); err != nil {
		return UpdateClassScheduleResult{}, err
	}

	// Peringatan bentrok siswa aktif dengan keikutsertaan aktif mereka yang
	// lain (non-blocking, pola yang sama seperti pendaftaran).
	sRows, err := tx.QueryContext(ctx, `
		SELECT DISTINCT st.id, st.name FROM memberships m
		JOIN students st ON st.id = m.student_id
		WHERE m.schedule_id = ? AND m.active = 1
	`, scheduleID)
	if err != nil {
		return UpdateClassScheduleResult{}, err
	}
	type member struct{ id, name string }
	var members []member
	for sRows.Next() {
		var m member
		if err := sRows.Scan(&m.id, &m.name); err != nil {
			_ = sRows.Close()
			return UpdateClassScheduleResult{}, err
		}
		members = append(members, m)
	}
	_ = sRows.Close()
	if err := sRows.Err(); err != nil {
		return UpdateClassScheduleResult{}, err
	}
	newCycleName := fmt.Sprintf("%s — %s", className, in.Label)
	for _, m := range members {
		oRows, err := tx.QueryContext(ctx, `
			SELECT c.name, c.days_of_week, c.start_time, COALESCE(cs.duration_minutes, c.duration_minutes, 60)
			FROM cycles c
			LEFT JOIN class_schedules cs ON cs.id = c.schedule_id
			WHERE c.student_id = ? AND COALESCE(c.status, 'ACTIVE') = 'ACTIVE'
			  AND (c.schedule_id IS NULL OR c.schedule_id != ?)
			  AND c.days_of_week != '' AND c.start_time != ''
		`, m.id, scheduleID)
		if err != nil {
			return UpdateClassScheduleResult{}, err
		}
		for oRows.Next() {
			var oName, oDays, oTime string
			var oDur int
			if err := oRows.Scan(&oName, &oDays, &oTime, &oDur); err != nil {
				continue
			}
			oStart, err := parseHHMMMinutes(oTime)
			if err != nil || !(startMin < oStart+oDur && oStart < endMin) {
				continue
			}
			for _, od := range parseDaysCSV(oDays) {
				if daySet[od] {
					warnings = append(warnings, fmt.Sprintf(
						"Bentrok jadwal siswa: %s — %s tumpang tindih dengan %s (%s).", m.name, newCycleName, oName, oTime))
					break
				}
			}
		}
		_ = oRows.Close()
		if err := oRows.Err(); err != nil {
			return UpdateClassScheduleResult{}, err
		}
	}

	// Sesi mendatang yang digeser: SCHEDULED, belum mulai, ada peserta dari
	// siklus aktif pilihan jam ini yang belum diabsen, dan belum ada absensi
	// atau makeup yang tercatat di sesi itu. Sesi lain tidak diubah.
	now := nowUTC()
	movable, err := queryLessonIDs(ctx, tx, `
		SELECT l.id, l.starts_at FROM lessons l
		WHERE l.schedule_id = ? AND l.status = 'SCHEDULED' AND l.starts_at > ?
		  AND EXISTS (
			SELECT 1 FROM participations p JOIN cycles c ON c.id = p.cycle_id
			WHERE p.lesson_id = l.id AND p.attendance IS NULL AND p.makeup_id IS NULL
			  AND c.status = 'ACTIVE' AND c.schedule_id = l.schedule_id)
		  AND NOT EXISTS (
			SELECT 1 FROM participations p
			WHERE p.lesson_id = l.id AND (p.attendance IS NOT NULL OR p.makeup_id IS NOT NULL))
		ORDER BY l.starts_at
	`, scheduleID, now)
	if err != nil {
		return UpdateClassScheduleResult{}, err
	}
	// Tanggal sesi mendatang yang tidak digeser dilewati agar tidak ada dua
	// sesi pilihan jam ini di hari yang sama.
	unmoved, err := queryLessonIDs(ctx, tx, `
		SELECT l.id, l.starts_at FROM lessons l
		WHERE l.schedule_id = ? AND l.status = 'SCHEDULED' AND l.starts_at > ?
	`, scheduleID, now)
	if err != nil {
		return UpdateClassScheduleResult{}, err
	}
	movableSet := map[string]bool{}
	for _, l := range movable {
		movableSet[l.id] = true
	}
	wib := time.FixedZone("WIB", 7*3600)
	skipDates := map[string]bool{}
	for _, l := range unmoved {
		if movableSet[l.id] {
			continue
		}
		if t, err := time.Parse(time.RFC3339Nano, l.startsAt); err == nil {
			skipDates[t.In(wib).Format("2006-01-02")] = true
		}
	}

	lessonsMoved := 0
	if len(movable) > 0 {
		starts, err := shiftedRoutineStarts(movable[0].startsAt, in.StartTime, days, len(movable), skipDates)
		if err != nil {
			return UpdateClassScheduleResult{}, err
		}
		oldTitle := fmt.Sprintf("%s — %s", className, oldLabel)
		conflicts := 0
		for i, l := range movable {
			sUTC := starts[i]
			sISO := sUTC.Format(time.RFC3339Nano)
			eISO := sUTC.Add(time.Duration(in.DurationMinutes) * time.Minute).Format(time.RFC3339Nano)
			var busy int
			if err := tx.QueryRowContext(ctx, `
				SELECT COUNT(*) FROM lessons
				WHERE teacher_id = ? AND status = 'SCHEDULED'
				  AND (schedule_id IS NULL OR schedule_id != ?)
				  AND starts_at < ? AND ends_at > ?
			`, in.TeacherID, scheduleID, eISO, sISO).Scan(&busy); err != nil {
				return UpdateClassScheduleResult{}, err
			}
			if busy > 0 {
				conflicts++
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE lessons
				SET starts_at = ?, ends_at = ?, teacher_id = ?,
				    title = CASE WHEN title = ? THEN ? ELSE title END,
				    version = version + 1
				WHERE id = ?
			`, sISO, eISO, in.TeacherID, oldTitle, newCycleName, l.id); err != nil {
				return UpdateClassScheduleResult{}, err
			}
			lessonsMoved++
		}
		if conflicts > 0 {
			warnings = append(warnings, teacherConflictWarning(conflicts))
		}
	}

	// Snapshot siklus aktif siswa aktif mengikuti pola baru. Harga dan honor
	// siklus tidak diubah (snapshot pendaftaran).
	oldCycleName := fmt.Sprintf("%s — %s", className, oldLabel)
	if _, err := tx.ExecContext(ctx, `
		UPDATE cycles
		SET teacher_id = ?, days_of_week = ?, start_time = ?, duration_minutes = ?,
		    name = CASE WHEN name = ? THEN ? ELSE name END
		WHERE schedule_id = ? AND status = 'ACTIVE'
		  AND student_id IN (SELECT student_id FROM memberships WHERE schedule_id = ? AND active = 1)
	`, in.TeacherID, daysCSV, in.StartTime, in.DurationMinutes, oldCycleName, newCycleName, scheduleID, scheduleID); err != nil {
		return UpdateClassScheduleResult{}, err
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE class_schedules
		SET label = ?, teacher_id = ?, days_of_week = ?, start_time = ?,
		    duration_minutes = ?, capacity = ?, price_override = ?, fee_override = ?
		WHERE id = ?
	`, in.Label, in.TeacherID, daysCSV, in.StartTime, in.DurationMinutes, in.Capacity,
		in.PriceOverride, in.FeeOverride, scheduleID); err != nil {
		return UpdateClassScheduleResult{}, err
	}

	var teacherName string
	_ = tx.QueryRowContext(ctx, `SELECT name FROM users WHERE id = ?`, in.TeacherID).Scan(&teacherName)
	detail := fmt.Sprintf("Mengubah pilihan jam %s pada kelas %s: %s %s (%dm, kapasitas %d) -> %s %s (%dm, kapasitas %d), %d sesi mendatang digeser",
		in.Label, className, oldDaysCSV, oldStartTime, oldDuration, oldCapacity, daysCSV, in.StartTime, in.DurationMinutes, in.Capacity, lessonsMoved)
	if oldTeacherID != in.TeacherID {
		detail += fmt.Sprintf(", guru diganti ke %s", teacherName)
	}
	if oldLabel != in.Label {
		detail += fmt.Sprintf(" (label lama %s)", oldLabel)
	}
	if err := logAudit(tx, actorID, "UPDATE_CLASS_SCHEDULE", scheduleID, detail); err != nil {
		return UpdateClassScheduleResult{}, err
	}
	if warnings == nil {
		warnings = []string{}
	}
	return UpdateClassScheduleResult{
		Schedule: ClassSchedule{
			ID: scheduleID, ClassID: classID, Label: in.Label, TeacherID: in.TeacherID,
			TeacherName: teacherName, DaysOfWeek: days, StartTime: in.StartTime,
			DurationMinutes: in.DurationMinutes, Capacity: in.Capacity,
			PriceOverride: in.PriceOverride, FeeOverride: in.FeeOverride,
			Active: true, MemberCount: activeMembers,
		},
		Warnings:     warnings,
		LessonsMoved: lessonsMoved,
	}, nil
}

type lessonRef struct {
	id, startsAt string
}

func queryLessonIDs(ctx context.Context, tx *sql.Tx, query string, args ...any) ([]lessonRef, error) {
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	var out []lessonRef
	for rows.Next() {
		var l lessonRef
		if err := rows.Scan(&l.id, &l.startsAt); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// shiftedRoutineStarts menghasilkan count tanggal sesi pola baru. Pencarian
// mulai dari 6 hari sebelum sesi mendatang pertama (tetapi tidak sebelum
// hari ini WIB dan hasilnya harus di masa depan), sehingga sesi bisa maju
// mengikuti hari baru dalam siklus mingguan yang sama tanpa menarik jadwal
// yang memang baru mulai jauh di depan menjadi besok. Tanggal pada
// skipDates (sesi yang tidak digeser) dilewati.
func shiftedRoutineStarts(firstStartsAt, startTimeHHMM string, days []int, count int, skipDates map[string]bool) ([]time.Time, error) {
	startMin, err := parseHHMMMinutes(startTimeHHMM)
	if err != nil {
		return nil, err
	}
	wib := time.FixedZone("WIB", 7*3600)
	nowWIB := time.Now().In(wib)
	searchDay := time.Date(nowWIB.Year(), nowWIB.Month(), nowWIB.Day(), 0, 0, 0, 0, wib)
	if first, err := time.Parse(time.RFC3339Nano, firstStartsAt); err == nil {
		f := first.In(wib)
		anchor := time.Date(f.Year(), f.Month(), f.Day(), 0, 0, 0, 0, wib).AddDate(0, 0, -6)
		if anchor.After(searchDay) {
			searchDay = anchor
		}
	}
	daySet := map[int]bool{}
	for _, d := range days {
		daySet[d] = true
	}
	out := make([]time.Time, 0, count)
	for offset := 0; len(out) < count && offset < 730; offset++ {
		day := searchDay.AddDate(0, 0, offset)
		if !daySet[int(day.Weekday())] || skipDates[day.Format("2006-01-02")] {
			continue
		}
		cand := time.Date(day.Year(), day.Month(), day.Day(), startMin/60, startMin%60, 0, 0, wib)
		if !cand.After(nowWIB) {
			continue
		}
		out = append(out, cand.UTC())
	}
	if len(out) < count {
		return nil, domain.NewBusinessError("Tidak bisa menyusun ulang tanggal sesi mendatang.")
	}
	return out, nil
}
