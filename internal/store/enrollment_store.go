package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"bimbel/internal/domain"
)

func parseDaysCSV(csv string) []int {
	if strings.TrimSpace(csv) == "" {
		return nil
	}
	parts := strings.Split(csv, ",")
	out := make([]int, 0, len(parts))
	for _, p := range parts {
		if v, err := strconv.Atoi(strings.TrimSpace(p)); err == nil && v >= 0 && v <= 6 {
			out = append(out, v)
		}
	}
	return out
}

func formatDaysCSV(days []int) string {
	if len(days) == 0 {
		return ""
	}
	seen := map[int]bool{}
	sorted := make([]int, 0, len(days))
	for _, d := range days {
		if d >= 0 && d <= 6 && !seen[d] {
			seen[d] = true
			sorted = append(sorted, d)
		}
	}
	sort.Ints(sorted)
	parts := make([]string, len(sorted))
	for i, d := range sorted {
		parts[i] = strconv.Itoa(d)
	}
	return strings.Join(parts, ",")
}

func parseHHMMMinutes(hhmm string) (int, error) {
	parts := strings.Split(strings.TrimSpace(hhmm), ":")
	if len(parts) != 2 {
		return 0, domain.NewBusinessError("Format jam mulai harus HH:MM.")
	}
	h, err1 := strconv.Atoi(parts[0])
	m, err2 := strconv.Atoi(parts[1])
	if err1 != nil || err2 != nil || h < 0 || h > 23 || m < 0 || m > 59 {
		return 0, domain.NewBusinessError("Jam mulai tidak valid (00:00–23:59).")
	}
	return h*60 + m, nil
}

type CreateClassScheduleInput struct {
	Label           string `json:"label"`
	TeacherID       string `json:"teacherId"`
	DaysOfWeek      []int  `json:"daysOfWeek"`
	StartTime       string `json:"startTime"`
	DurationMinutes int    `json:"durationMinutes"`
	Capacity        int    `json:"capacity"`
	PriceOverride   *int   `json:"priceOverride"`
	FeeOverride     *int   `json:"feeOverride"`
}

func (s *SQLiteStore) AddClassSchedule(ctx context.Context, actorID, classID string, in CreateClassScheduleInput) (ClassSchedule, []string, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return ClassSchedule{}, nil, err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return ClassSchedule{}, nil, err
	}
	sch, warnings, err := createClassScheduleTx(ctx, tx, actorID, classID, in)
	if err != nil {
		return ClassSchedule{}, nil, err
	}
	if err := tx.Commit(); err != nil {
		return ClassSchedule{}, nil, err
	}
	return sch, warnings, nil
}

func createClassScheduleTx(ctx context.Context, tx *sql.Tx, actorID, classID string, in CreateClassScheduleInput) (ClassSchedule, []string, error) {
	in.Label = strings.TrimSpace(in.Label)
	in.StartTime = strings.TrimSpace(in.StartTime)
	if in.Label == "" {
		in.Label = "Reguler"
	}
	if in.DurationMinutes == 0 {
		in.DurationMinutes = 60
	}
	if in.DurationMinutes < 15 || in.DurationMinutes > 480 {
		return ClassSchedule{}, nil, domain.NewBusinessError("Durasi harus antara 15 sampai 480 menit.")
	}
	if in.Capacity <= 0 {
		in.Capacity = 10
	}
	startMin, err := parseHHMMMinutes(in.StartTime)
	if err != nil {
		return ClassSchedule{}, nil, err
	}
	daysCSV := formatDaysCSV(in.DaysOfWeek)
	if daysCSV == "" {
		return ClassSchedule{}, nil, domain.NewBusinessError("Pilih minimal satu hari rutin.")
	}
	if err := validateTeacherTx(ctx, tx, in.TeacherID); err != nil {
		return ClassSchedule{}, nil, err
	}
	var className string
	if err := tx.QueryRowContext(ctx, `SELECT name FROM class_groups WHERE id = ?`, classID).Scan(&className); err != nil {
		return ClassSchedule{}, nil, domain.NewBusinessError("Kelas tidak ditemukan.")
	}

	// Cek bentrok pilihan jam guru antar kelas (peringatan keras non-blocking)
	var warnings []string
	days := parseDaysCSV(daysCSV)
	daySet := map[int]bool{}
	for _, d := range days {
		daySet[d] = true
	}
	endMin := startMin + in.DurationMinutes
	cRows, err := tx.QueryContext(ctx, `
		SELECT cg.name, cs.label, cs.days_of_week, cs.start_time, cs.duration_minutes
		FROM class_schedules cs
		JOIN class_groups cg ON cg.id = cs.class_id
		WHERE cs.teacher_id = ? AND cs.active = 1
	`, in.TeacherID)
	if err != nil {
		return ClassSchedule{}, nil, err
	}
	for cRows.Next() {
		var oClass, oLabel, oDaysCSV, oTime string
		var oDur int
		if err := cRows.Scan(&oClass, &oLabel, &oDaysCSV, &oTime, &oDur); err != nil {
			_ = cRows.Close()
			return ClassSchedule{}, nil, err
		}
		oStart, err := parseHHMMMinutes(oTime)
		if err != nil {
			continue
		}
		oEnd := oStart + oDur
		if !(startMin < oEnd && oStart < endMin) {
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

	id := newID()
	now := nowUTC()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO class_schedules (id, class_id, label, teacher_id, days_of_week, start_time, duration_minutes, capacity, price_override, fee_override, active, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
	`, id, classID, in.Label, in.TeacherID, daysCSV, in.StartTime, in.DurationMinutes, in.Capacity, in.PriceOverride, in.FeeOverride, now); err != nil {
		return ClassSchedule{}, nil, err
	}
	if err := logAudit(tx, actorID, "ADD_CLASS_SCHEDULE", id, fmt.Sprintf("Menambah pilihan jam %s pada kelas %s", in.Label, className)); err != nil {
		return ClassSchedule{}, nil, err
	}
	return ClassSchedule{
		ID: id, ClassID: classID, Label: in.Label, TeacherID: in.TeacherID,
		DaysOfWeek: days, StartTime: in.StartTime, DurationMinutes: in.DurationMinutes,
		Capacity: in.Capacity, PriceOverride: in.PriceOverride, FeeOverride: in.FeeOverride, Active: true,
	}, warnings, nil
}

func (s *SQLiteStore) DeleteClassSchedule(ctx context.Context, actorID, scheduleID string) error {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `UPDATE class_schedules SET active = 0 WHERE id = ?`, scheduleID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewBusinessError("Pilihan jam tidak ditemukan.")
	}
	if err := logAudit(tx, actorID, "DELETE_CLASS_SCHEDULE", scheduleID, "Menonaktifkan pilihan jam kelas"); err != nil {
		return err
	}
	return tx.Commit()
}

type EnrollStudentInput struct {
	StudentID       string `json:"studentId"`
	ClassID         string `json:"classId"`
	ScheduleID      string `json:"scheduleId"`
	TeacherID       string `json:"teacherId"`
	Name            string `json:"name"`
	Price           int    `json:"price"`
	Total           int    `json:"total"`
	FeePerSession   *int   `json:"feePerSession"`
	DaysOfWeek      []int  `json:"daysOfWeek"`
	StartTime       string `json:"startTime"`
	DurationMinutes int    `json:"durationMinutes"`
	Location        string `json:"location"`
	StartDate       string `json:"startDate"` // YYYY-MM-DD (WIB), default besok
	Discount        int    `json:"discount"`
	DiscountNote    string `json:"discountNote"`
	CreateInvoice   *bool  `json:"createInvoice"`
}

type EnrollResult struct {
	Cycle          Cycle    `json:"cycle"`
	Invoice        *Invoice `json:"invoice,omitempty"`
	LessonsCreated int      `json:"lessonsCreated"`
	Warnings       []string `json:"warnings"`
}

func generateRoutineStarts(startDateYMD, startTimeHHMM string, days []int, count int) ([]time.Time, error) {
	if count <= 0 || len(days) == 0 {
		return nil, nil
	}
	startMin, err := parseHHMMMinutes(startTimeHHMM)
	if err != nil {
		return nil, err
	}
	wib := time.FixedZone("WIB", 7*3600)
	baseDay := time.Now().In(wib).AddDate(0, 0, 1)
	if strings.TrimSpace(startDateYMD) != "" {
		parsed, err := time.ParseInLocation("2006-01-02", strings.TrimSpace(startDateYMD), wib)
		if err != nil {
			return nil, domain.NewBusinessError("Format tanggal mulai harus YYYY-MM-DD.")
		}
		baseDay = parsed
	}
	baseDay = time.Date(baseDay.Year(), baseDay.Month(), baseDay.Day(), startMin/60, startMin%60, 0, 0, wib)

	daySet := map[int]bool{}
	for _, d := range days {
		daySet[d] = true
	}
	out := make([]time.Time, 0, count)
	for offset := 0; len(out) < count && offset < 365; offset++ {
		cand := baseDay.AddDate(0, 0, offset)
		if daySet[int(cand.Weekday())] {
			out = append(out, cand.UTC())
		}
	}
	return out, nil
}

func (s *SQLiteStore) EnrollStudent(ctx context.Context, actorID string, in EnrollStudentInput) (EnrollResult, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return EnrollResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return EnrollResult{}, err
	}
	res, err := enrollStudentTx(ctx, tx, actorID, in)
	if err != nil {
		return EnrollResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return EnrollResult{}, err
	}
	return res, nil
}

func enrollStudentTx(ctx context.Context, tx *sql.Tx, actorID string, in EnrollStudentInput) (EnrollResult, error) {
	in.StudentID = strings.TrimSpace(in.StudentID)
	in.ClassID = strings.TrimSpace(in.ClassID)
	in.ScheduleID = strings.TrimSpace(in.ScheduleID)
	if in.StudentID == "" {
		return EnrollResult{}, domain.NewBusinessError("Siswa wajib dipilih.")
	}
	var stuName, stuCur string
	err := tx.QueryRowContext(ctx, `SELECT name, curriculum FROM students WHERE id = ?`, in.StudentID).Scan(&stuName, &stuCur)
	if errors.Is(err, sql.ErrNoRows) {
		return EnrollResult{}, domain.NewBusinessError("Siswa tidak ditemukan.")
	}
	if err != nil {
		return EnrollResult{}, err
	}

	var st Settings
	if err := tx.QueryRowContext(ctx, `
		SELECT max_makeups, min_notice_hours, makeup_absence_policy, duration_minutes, group_fee, private_fee
		FROM settings WHERE id = 'main'
	`).Scan(&st.MaxMakeups, &st.MinNoticeHours, &st.MakeupAbsencePolicy, &st.DurationMinutes, &st.GroupFee, &st.PrivateFee); err != nil {
		return EnrollResult{}, err
	}
	maxMakeups, minNotice, policy := 2, 3, "REOPEN"
	if st.MaxMakeups != nil {
		maxMakeups = *st.MaxMakeups
	}
	if st.MinNoticeHours != nil {
		minNotice = *st.MinNoticeHours
	}
	if st.MakeupAbsencePolicy != nil && *st.MakeupAbsencePolicy != "" {
		policy = *st.MakeupAbsencePolicy
	}

	var warnings []string
	var cycName, service, location, daysCSV, startTime string
	var price, total, feePerSession, durationMin int
	var classIDPtr, scheduleIDPtr, teacherIDPtr *string

	if in.ClassID != "" {
		if in.ScheduleID == "" {
			return EnrollResult{}, domain.NewBusinessError("Pilihan jam kelas wajib dipilih.")
		}
		var clsName, clsCur string
		var clsPrice, clsTotal, clsFee int
		err := tx.QueryRowContext(ctx, `
			SELECT name, service, location, curriculum, price, total_sessions, fee_per_session
			FROM class_groups WHERE id = ? AND active = 1
		`, in.ClassID).Scan(&clsName, &service, &location, &clsCur, &clsPrice, &clsTotal, &clsFee)
		if errors.Is(err, sql.ErrNoRows) {
			return EnrollResult{}, domain.NewBusinessError("Kelas tidak ditemukan atau tidak aktif.")
		}
		if err != nil {
			return EnrollResult{}, err
		}

		var schLabel, schTeacherID string
		var schCap int
		var priceOv, feeOv sql.NullInt64
		err = tx.QueryRowContext(ctx, `
			SELECT label, teacher_id, days_of_week, start_time, duration_minutes, capacity, price_override, fee_override
			FROM class_schedules WHERE id = ? AND class_id = ? AND active = 1
		`, in.ScheduleID, in.ClassID).Scan(&schLabel, &schTeacherID, &daysCSV, &startTime, &durationMin, &schCap, &priceOv, &feeOv)
		if errors.Is(err, sql.ErrNoRows) {
			return EnrollResult{}, domain.NewBusinessError("Pilihan jam tidak ditemukan.")
		}
		if err != nil {
			return EnrollResult{}, err
		}

		// Cek apakah siswa sudah aktif di pilihan jam lain di kelas yang sama
		var existingSch sql.NullString
		err = tx.QueryRowContext(ctx, `
			SELECT schedule_id FROM memberships WHERE class_id = ? AND student_id = ? AND active = 1
		`, in.ClassID, in.StudentID).Scan(&existingSch)
		if err == nil && existingSch.String != "" && existingSch.String != in.ScheduleID {
			return EnrollResult{}, domain.NewBusinessError("Siswa sudah aktif di pilihan jam lain pada kelas ini.")
		}

		var activeCount int
		_ = tx.QueryRowContext(ctx, `
			SELECT COUNT(*) FROM memberships WHERE schedule_id = ? AND active = 1
		`, in.ScheduleID).Scan(&activeCount)
		if activeCount >= schCap {
			warnings = append(warnings, fmt.Sprintf("Kapasitas pilihan jam %s sudah penuh (%d/%d).", schLabel, activeCount, schCap))
		}
		if stuCur != "" && clsCur != "" && stuCur != clsCur {
			warnings = append(warnings, fmt.Sprintf("Kurikulum sekolah siswa (%s) berbeda dengan kurikulum kelas (%s).", stuCur, clsCur))
		}

		cycName = fmt.Sprintf("%s — %s", clsName, schLabel)
		price = clsPrice
		if priceOv.Valid {
			price = int(priceOv.Int64)
		}
		feePerSession = clsFee
		if feeOv.Valid {
			feePerSession = int(feeOv.Int64)
		}
		total = clsTotal
		if in.Total > 0 {
			total = in.Total
		}
		classIDPtr = &in.ClassID
		scheduleIDPtr = &in.ScheduleID
		teacherIDPtr = &schTeacherID

		// Upsert membership aktif + unarchive kelas
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO memberships (id, class_id, schedule_id, student_id, status, active)
			VALUES (?, ?, ?, ?, 'ACTIVE', 1)
			ON CONFLICT(class_id, student_id) DO UPDATE SET schedule_id = excluded.schedule_id, status = 'ACTIVE', active = 1, stopped_at = NULL, stop_quota_action = ''
		`, newID(), in.ClassID, in.ScheduleID, in.StudentID); err != nil {
			return EnrollResult{}, err
		}
		_, _ = tx.ExecContext(ctx, `UPDATE class_groups SET archived = 0 WHERE id = ?`, in.ClassID)
	} else {
		// Privat
		service = "PRIVATE"
		in.TeacherID = strings.TrimSpace(in.TeacherID)
		if in.TeacherID == "" {
			return EnrollResult{}, domain.NewBusinessError("Guru wajib dipilih untuk les privat.")
		}
		if err := validateTeacherTx(ctx, tx, in.TeacherID); err != nil {
			return EnrollResult{}, err
		}
		cycName = strings.TrimSpace(in.Name)
		if cycName == "" {
			cycName = "Privat " + stuName
		}
		price = in.Price
		total = in.Total
		if price <= 0 || total < 1 || total > 100 {
			return EnrollResult{}, domain.NewBusinessError("Harga privat (> 0) dan jumlah pertemuan (1–100) wajib diisi.")
		}
		feePerSession = st.PrivateFee
		if in.FeePerSession != nil {
			feePerSession = *in.FeePerSession
		}
		durationMin = in.DurationMinutes
		if durationMin == 0 {
			if st.DurationMinutes != nil && *st.DurationMinutes >= 15 {
				durationMin = *st.DurationMinutes
			} else {
				durationMin = 60
			}
		}
		location = strings.TrimSpace(in.Location)
		if location == "" {
			location = "Bimbel Agape"
		}
		daysCSV = formatDaysCSV(in.DaysOfWeek)
		startTime = strings.TrimSpace(in.StartTime)
		teacherIDPtr = &in.TeacherID
	}

	// Peringatan bentrok jadwal SISWA (non-blocking): bandingkan rutinitas baru
	// dengan keikutsertaan aktif siswa yang lain pada hari & jam tumpang tindih.
	if daysCSV != "" && startTime != "" {
		if newStart, err := parseHHMMMinutes(startTime); err == nil {
			newDur := durationMin
			if newDur <= 0 {
				newDur = 60
			}
			newDays := map[int]bool{}
			for _, d := range parseDaysCSV(daysCSV) {
				newDays[d] = true
			}
			oRows, qerr := tx.QueryContext(ctx, `
				SELECT c.name, c.days_of_week, c.start_time, COALESCE(cs.duration_minutes, 60)
				FROM cycles c
				LEFT JOIN class_schedules cs ON cs.id = c.schedule_id
				WHERE c.student_id = ? AND COALESCE(c.status, 'ACTIVE') = 'ACTIVE'
				  AND c.days_of_week != '' AND c.start_time != ''
			`, in.StudentID)
			if qerr == nil {
				for oRows.Next() {
					var oName, oDays, oTime string
					var oDur int
					if err := oRows.Scan(&oName, &oDays, &oTime, &oDur); err != nil {
						continue
					}
					oStart, err := parseHHMMMinutes(oTime)
					if err != nil {
						continue
					}
					if !(newStart < oStart+oDur && oStart < newStart+newDur) {
						continue
					}
					for _, od := range parseDaysCSV(oDays) {
						if newDays[od] {
							warnings = append([]string{fmt.Sprintf("Bentrok jadwal siswa: %s tumpang tindih dengan %s (%s).", cycName, oName, oTime)}, warnings...)
							break
						}
					}
				}
				_ = oRows.Close()
			}
		}
	}

	if in.Discount < 0 || in.Discount > price {
		return EnrollResult{}, domain.NewBusinessError("Diskon tidak boleh melebihi harga paket.")
	}
	netPrice := price - in.Discount
	discountNote := strings.TrimSpace(in.DiscountNote)

	cid := newID()
	now := nowUTC()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO cycles (id, student_id, name, service, price, discount, discount_note, total, teacher_percent, fee_per_session,
		                    max_makeups, min_notice_hours, makeup_absence_policy, starts_at,
		                    class_id, schedule_id, teacher_id, days_of_week, start_time, status, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)
	`, cid, in.StudentID, cycName, service, netPrice, in.Discount, discountNote, total, feePerSession,
		maxMakeups, minNotice, policy, now, classIDPtr, scheduleIDPtr, teacherIDPtr, daysCSV, startTime, now); err != nil {
		return EnrollResult{}, err
	}
	// Jika sebelumnya siswa trial, ubah menjadi siswa resmi.
	_, _ = tx.ExecContext(ctx, `UPDATE students SET is_trial = 0 WHERE id = ?`, in.StudentID)
	for i := 1; i <= total; i++ {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO slots (id, cycle_id, number, fee_amount) VALUES (?, ?, ?, ?)
		`, newID(), cid, i, feePerSession); err != nil {
			return EnrollResult{}, err
		}
	}

	var invPtr *Invoice
	shouldInvoice := in.CreateInvoice == nil || *in.CreateInvoice
	if shouldInvoice && netPrice > 0 {
		invNotes := ""
		if in.Discount > 0 {
			invNotes = fmt.Sprintf("Diskon Rp %d", in.Discount)
			if discountNote != "" {
				invNotes += " (" + discountNote + ")"
			}
		}
		inv, err := createInvoiceTx(ctx, tx, actorID, CreateInvoiceInput{CycleID: cid, Notes: invNotes})
		if err != nil {
			return EnrollResult{}, err
		}
		invPtr = &inv
	}

	lessonsCreated := 0
	days := parseDaysCSV(daysCSV)
	if len(days) > 0 && startTime != "" && teacherIDPtr != nil {
		starts, err := generateRoutineStarts(in.StartDate, startTime, days, total)
		if err != nil {
			return EnrollResult{}, err
		}
		for _, sUTC := range starts {
			sISO := sUTC.Format(time.RFC3339Nano)
			eISO := sUTC.Add(time.Duration(durationMin) * time.Minute).Format(time.RFC3339Nano)
			var lid string
			if scheduleIDPtr != nil {
				_ = tx.QueryRowContext(ctx, `
					SELECT id FROM lessons WHERE schedule_id = ? AND starts_at = ? AND status = 'SCHEDULED'
				`, *scheduleIDPtr, sISO).Scan(&lid)
			}
			if lid == "" {
				lid = newID()
				if _, err := tx.ExecContext(ctx, `
					INSERT INTO lessons (id, title, class_id, schedule_id, teacher_id, starts_at, ends_at, location, status, version, created_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED', 1, ?)
				`, lid, cycName, classIDPtr, scheduleIDPtr, *teacherIDPtr, sISO, eISO, location, now); err != nil {
					return EnrollResult{}, err
				}
				lessonsCreated++
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT OR IGNORE INTO participations (id, lesson_id, cycle_id) VALUES (?, ?, ?)
			`, newID(), lid, cid); err != nil {
				return EnrollResult{}, err
			}
		}
	}

	if err := logAudit(tx, actorID, "ENROLL_STUDENT", cid, fmt.Sprintf("Mendaftarkan %s ke %s", stuName, cycName)); err != nil {
		return EnrollResult{}, err
	}
	return EnrollResult{
		Cycle: Cycle{
			ID: cid, StudentID: in.StudentID, StudentName: stuName, Name: cycName, Service: service,
			Price: netPrice, Discount: in.Discount, DiscountNote: discountNote, Total: total, FeePerSession: feePerSession, ClassID: classIDPtr,
			ScheduleID: scheduleIDPtr, TeacherID: teacherIDPtr, DaysOfWeek: days, StartTime: startTime,
			Status: "ACTIVE", RemainingSlots: total, State: domain.CycleState(total, 0, 0, false), CreatedAt: now,
		},
		Invoice:        invPtr,
		LessonsCreated: lessonsCreated,
		Warnings:       warnings,
	}, nil
}

type CycleStatusInput struct {
	Status      string `json:"status"`      // ACTIVE | PAUSED | STOPPED
	QuotaAction string `json:"quotaAction"` // FORFEIT | FREEZE | REFUND
}

type CycleStatusResult struct {
	Status         string `json:"status"`
	RemainingSlots int    `json:"remainingSlots"`
	RefundAmount   int    `json:"refundAmount"`
	ClassArchived  bool   `json:"classArchived"`
}

func (s *SQLiteStore) UpdateCycleStatus(ctx context.Context, actorID, cycleID string, in CycleStatusInput) (CycleStatusResult, error) {
	if in.Status != "ACTIVE" && in.Status != "PAUSED" && in.Status != "STOPPED" {
		return CycleStatusResult{}, domain.NewBusinessError("Status harus ACTIVE, PAUSED, atau STOPPED.")
	}
	tx, err := s.beginTx(ctx)
	if err != nil {
		return CycleStatusResult{}, err
	}
	defer func() { _ = tx.Rollback() }()
	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return CycleStatusResult{}, err
	}

	var stuID string
	var classID, scheduleID sql.NullString
	var price, total, used int
	err = tx.QueryRowContext(ctx, `
		SELECT c.student_id, c.class_id, c.schedule_id, c.price, c.total,
		       (SELECT COUNT(*) FROM slots sl WHERE sl.cycle_id = c.id AND sl.consumed_at IS NOT NULL)
		FROM cycles c WHERE c.id = ?
	`, cycleID).Scan(&stuID, &classID, &scheduleID, &price, &total, &used)
	if errors.Is(err, sql.ErrNoRows) {
		return CycleStatusResult{}, domain.NewBusinessError("Keikutsertaan tidak ditemukan.")
	}
	if err != nil {
		return CycleStatusResult{}, err
	}

	remaining := total - used
	if remaining < 0 {
		remaining = 0
	}
	now := nowUTC()
	refundAmt := 0
	archived := false

	if in.Status == "PAUSED" || in.Status == "STOPPED" {
		// Keluarkan dari sesi mendatang yang belum diabsen
		if _, err := tx.ExecContext(ctx, `
			DELETE FROM participations
			WHERE cycle_id = ? AND attendance IS NULL
			  AND lesson_id IN (SELECT id FROM lessons WHERE status = 'SCHEDULED' AND starts_at >= ?)
		`, cycleID, now); err != nil {
			return CycleStatusResult{}, err
		}
		// Batalkan sesi mendatang yang tidak lagi punya peserta (mis. privat
		// berhenti) agar tidak tampil di jadwal/portal sebagai Terjadwal.
		if _, err := tx.ExecContext(ctx, `
			UPDATE lessons SET status = 'CANCELLED', version = version + 1
			WHERE status = 'SCHEDULED' AND starts_at >= ?
			  AND NOT EXISTS (SELECT 1 FROM participations p WHERE p.lesson_id = lessons.id)
		`, now); err != nil {
			return CycleStatusResult{}, err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE cycles SET status = ? WHERE id = ?`, in.Status, cycleID); err != nil {
			return CycleStatusResult{}, err
		}
		if classID.Valid && classID.String != "" {
			act := 1
			stoppedAt := sql.NullString{}
			if in.Status == "STOPPED" {
				act = 0
				stoppedAt = sql.NullString{String: now, Valid: true}
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE memberships SET status = ?, active = ?, stop_quota_action = ?, stopped_at = ?
				WHERE class_id = ? AND student_id = ?
			`, in.Status, act, in.QuotaAction, stoppedAt, classID.String, stuID); err != nil {
				return CycleStatusResult{}, err
			}
			if in.Status == "STOPPED" {
				var remActive int
				_ = tx.QueryRowContext(ctx, `
					SELECT COUNT(*) FROM memberships WHERE class_id = ? AND status IN ('ACTIVE', 'PAUSED')
				`, classID.String).Scan(&remActive)
				if remActive == 0 {
					_, _ = tx.ExecContext(ctx, `UPDATE class_groups SET archived = 1 WHERE id = ?`, classID.String)
					archived = true
				}
			}
		}
		if in.Status == "STOPPED" && in.QuotaAction == "REFUND" && total > 0 && remaining > 0 {
			refundAmt = (remaining * price) / total
		}
	} else {
		// ACTIVE kembali (dari Cuti)
		if _, err := tx.ExecContext(ctx, `UPDATE cycles SET status = 'ACTIVE' WHERE id = ?`, cycleID); err != nil {
			return CycleStatusResult{}, err
		}
		if classID.Valid && classID.String != "" {
			_, _ = tx.ExecContext(ctx, `
				UPDATE memberships SET status = 'ACTIVE', active = 1, stopped_at = NULL
				WHERE class_id = ? AND student_id = ?
			`, classID.String, stuID)
			_, _ = tx.ExecContext(ctx, `UPDATE class_groups SET archived = 0 WHERE id = ?`, classID.String)
		}
		if scheduleID.Valid && scheduleID.String != "" && remaining > 0 {
			lRows, err := tx.QueryContext(ctx, `
				SELECT id FROM lessons
				WHERE schedule_id = ? AND status = 'SCHEDULED' AND starts_at >= ?
				ORDER BY starts_at ASC LIMIT ?
			`, scheduleID.String, now, remaining)
			if err == nil {
				var lids []string
				for lRows.Next() {
					var lid string
					if err := lRows.Scan(&lid); err == nil {
						lids = append(lids, lid)
					}
				}
				_ = lRows.Close()
				for _, lid := range lids {
					_, _ = tx.ExecContext(ctx, `INSERT OR IGNORE INTO participations (id, lesson_id, cycle_id) VALUES (?, ?, ?)`, newID(), lid, cycleID)
				}
			}
		}
	}

	if err := logAudit(tx, actorID, "UPDATE_CYCLE_STATUS", cycleID, fmt.Sprintf("Ubah status keikutsertaan menjadi %s", in.Status)); err != nil {
		return CycleStatusResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return CycleStatusResult{}, err
	}
	return CycleStatusResult{
		Status: in.Status, RemainingSlots: remaining, RefundAmount: refundAmt, ClassArchived: archived,
	}, nil
}

func (s *SQLiteStore) RenewClassCycles(ctx context.Context, actorID, classID string) (int, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return 0, err
	}
	rows, err := tx.QueryContext(ctx, `
		SELECT student_id, COALESCE(schedule_id, '') FROM memberships
		WHERE class_id = ? AND active = 1 AND status = 'ACTIVE'
	`, classID)
	if err != nil {
		return 0, err
	}
	type pair struct{ stuID, schID string }
	var targets []pair
	for rows.Next() {
		var p pair
		if err := rows.Scan(&p.stuID, &p.schID); err != nil {
			_ = rows.Close()
			return 0, err
		}
		if p.schID != "" {
			targets = append(targets, p)
		}
	}
	_ = rows.Close()
	if len(targets) == 0 {
		return 0, domain.NewBusinessError("Belum ada anggota aktif berjadwal di kelas ini untuk diperpanjang.")
	}
	now := nowUTC()
	for _, t := range targets {
		// Tutup siklus lama kelas ini: keluarkan dari sesi mendatang dan
		// tandai COMPLETED agar tidak tampil aktif dobel dengan siklus baru.
		if _, err := tx.ExecContext(ctx, `
			DELETE FROM participations
			WHERE attendance IS NULL
			  AND cycle_id IN (SELECT id FROM cycles WHERE student_id = ? AND class_id = ? AND COALESCE(status,'ACTIVE') = 'ACTIVE')
			  AND lesson_id IN (SELECT id FROM lessons WHERE status = 'SCHEDULED' AND starts_at >= ?)
		`, t.stuID, classID, now); err != nil {
			return 0, err
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE cycles SET status = 'COMPLETED'
			WHERE student_id = ? AND class_id = ? AND COALESCE(status,'ACTIVE') = 'ACTIVE'
		`, t.stuID, classID); err != nil {
			return 0, err
		}
		if _, err := enrollStudentTx(ctx, tx, actorID, EnrollStudentInput{
			StudentID: t.stuID, ClassID: classID, ScheduleID: t.schID,
		}); err != nil {
			return 0, err
		}
	}
	if err := logAudit(tx, actorID, "RENEW_CLASS_BULK", classID, fmt.Sprintf("Memperpanjang %d anggota kelas sekaligus", len(targets))); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return len(targets), nil
}

type TrialStudentInput struct {
	Name          string `json:"name"`
	Level         string `json:"level"`
	School        string `json:"school"`
	Curriculum    string `json:"curriculum"`
	GuardianName  string `json:"guardianName"`
	GuardianPhone string `json:"guardianPhone"`
	TeacherID     string `json:"teacherId"`
	StartsAt      string `json:"startsAt"`
	Location      string `json:"location"`
}

type TrialStudentResult struct {
	Student Student `json:"student"`
	Lesson  *Lesson `json:"lesson,omitempty"`
}

func (s *SQLiteStore) CreateTrialStudent(ctx context.Context, actorID string, in TrialStudentInput) (TrialStudentResult, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return TrialStudentResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return TrialStudentResult{}, err
	}
	stu, err := createStudentTx(ctx, tx, actorID, StudentInput{
		Name: in.Name, Level: in.Level, School: in.School, Curriculum: in.Curriculum,
		GuardianName: in.GuardianName, GuardianPhone: in.GuardianPhone, IsTrial: true,
	})
	if err != nil {
		return TrialStudentResult{}, err
	}

	var lesPtr *Lesson
	if strings.TrimSpace(in.TeacherID) != "" && strings.TrimSpace(in.StartsAt) != "" {
		if err := validateTeacherTx(ctx, tx, strings.TrimSpace(in.TeacherID)); err != nil {
			return TrialStudentResult{}, err
		}
		startUTC, err := domain.ParseJakartaDateTime(strings.TrimSpace(in.StartsAt))
		if err != nil {
			return TrialStudentResult{}, err
		}
		loc := strings.TrimSpace(in.Location)
		if loc == "" {
			loc = "Bimbel Agape"
		}
		lid := newID()
		now := nowUTC()
		sISO := startUTC.Format(time.RFC3339Nano)
		eISO := startUTC.Add(60 * time.Minute).Format(time.RFC3339Nano)
		title := "Sesi Trial — " + stu.Name
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO lessons (id, title, teacher_id, starts_at, ends_at, location, status, version, created_at)
			VALUES (?, ?, ?, ?, ?, ?, 'SCHEDULED', 1, ?)
		`, lid, title, strings.TrimSpace(in.TeacherID), sISO, eISO, loc, now); err != nil {
			return TrialStudentResult{}, err
		}
		lesPtr = &Lesson{
			ID: lid, Title: title, TeacherID: strings.TrimSpace(in.TeacherID),
			StartsAt: sISO, EndsAt: eISO, Location: loc, Status: "SCHEDULED", CreatedAt: now,
		}
	}

	if err := tx.Commit(); err != nil {
		return TrialStudentResult{}, err
	}
	return TrialStudentResult{Student: stu, Lesson: lesPtr}, nil
}

type TransferCycleClassInput struct {
	ToClassID    string `json:"toClassId"`
	ToScheduleID string `json:"toScheduleId"`
}

func (s *SQLiteStore) TransferCycleClass(ctx context.Context, actorID, cycleID string, in TransferCycleClassInput) (int, error) {
	in.ToClassID = strings.TrimSpace(in.ToClassID)
	in.ToScheduleID = strings.TrimSpace(in.ToScheduleID)
	if in.ToClassID == "" || in.ToScheduleID == "" {
		return 0, domain.NewBusinessError("Kelas tujuan dan pilihan jam wajib dipilih.")
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return 0, err
	}

	var stuID string
	var oldClassID sql.NullString
	var total, used int
	var status string
	err = tx.QueryRowContext(ctx, `
		SELECT c.student_id, c.class_id, c.total, COALESCE(c.status, 'ACTIVE'),
		       (SELECT COUNT(*) FROM slots sl WHERE sl.cycle_id = c.id AND sl.consumed_at IS NOT NULL)
		FROM cycles c WHERE c.id = ?
	`, cycleID).Scan(&stuID, &oldClassID, &total, &status, &used)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, domain.NewBusinessError("Keikutsertaan tidak ditemukan.")
	}
	if err != nil {
		return 0, err
	}
	if status == "STOPPED" {
		return 0, domain.NewBusinessError("Keikutsertaan yang sudah berhenti tidak dapat dipindahkan.")
	}
	remaining := total - used
	if remaining <= 0 {
		return 0, domain.NewBusinessError("Sisa kuota sudah habis.")
	}

	var toClassName, toLoc string
	if err := tx.QueryRowContext(ctx, `
		SELECT name, location FROM class_groups WHERE id = ? AND active = 1
	`, in.ToClassID).Scan(&toClassName, &toLoc); err != nil {
		return 0, domain.NewBusinessError("Kelas tujuan tidak ditemukan atau tidak aktif.")
	}
	var schLabel, toTeacherID, daysCSV, startTime string
	var durMin int
	if err := tx.QueryRowContext(ctx, `
		SELECT label, teacher_id, days_of_week, start_time, duration_minutes
		FROM class_schedules WHERE id = ? AND class_id = ? AND active = 1
	`, in.ToScheduleID, in.ToClassID).Scan(&schLabel, &toTeacherID, &daysCSV, &startTime, &durMin); err != nil {
		return 0, domain.NewBusinessError("Pilihan jam tujuan tidak ditemukan.")
	}

	now := nowUTC()
	// 1. Keluarkan dari sesi mendatang yang belum diabsen
	if _, err := tx.ExecContext(ctx, `
		DELETE FROM participations
		WHERE cycle_id = ? AND attendance IS NULL
		  AND lesson_id IN (SELECT id FROM lessons WHERE status = 'SCHEDULED' AND starts_at >= ?)
	`, cycleID, now); err != nil {
		return 0, err
	}

	// 2. Nonaktifkan membership lama (dan arsipkan kelas lama bila kosong)
	if oldClassID.Valid && oldClassID.String != "" && oldClassID.String != in.ToClassID {
		_, _ = tx.ExecContext(ctx, `
			UPDATE memberships SET active = 0, status = 'STOPPED', stopped_at = ?
			WHERE class_id = ? AND student_id = ?
		`, now, oldClassID.String, stuID)
		var remOld int
		_ = tx.QueryRowContext(ctx, `
			SELECT COUNT(*) FROM memberships WHERE class_id = ? AND status IN ('ACTIVE', 'PAUSED')
		`, oldClassID.String).Scan(&remOld)
		if remOld == 0 {
			_, _ = tx.ExecContext(ctx, `UPDATE class_groups SET archived = 1 WHERE id = ?`, oldClassID.String)
		}
	}

	// 3. Upsert membership kelas baru & unarchive kelas baru
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO memberships (id, class_id, schedule_id, student_id, status, active)
		VALUES (?, ?, ?, ?, 'ACTIVE', 1)
		ON CONFLICT(class_id, student_id) DO UPDATE SET schedule_id = excluded.schedule_id, status = 'ACTIVE', active = 1, stopped_at = NULL, stop_quota_action = ''
	`, newID(), in.ToClassID, in.ToScheduleID, stuID); err != nil {
		return 0, err
	}
	_, _ = tx.ExecContext(ctx, `UPDATE class_groups SET archived = 0 WHERE id = ?`, in.ToClassID)

	// 4. Update cycle ke kelas/jam/guru baru
	newName := fmt.Sprintf("%s — %s", toClassName, schLabel)
	if _, err := tx.ExecContext(ctx, `
		UPDATE cycles SET name = ?, class_id = ?, schedule_id = ?, teacher_id = ?, days_of_week = ?, start_time = ?, status = 'ACTIVE'
		WHERE id = ?
	`, newName, in.ToClassID, in.ToScheduleID, toTeacherID, daysCSV, startTime, cycleID); err != nil {
		return 0, err
	}

	// 5. Pasang ke sesi SCHEDULED mendatang milik schedule tujuan; buat sesi baru jika kurang
	lRows, err := tx.QueryContext(ctx, `
		SELECT id FROM lessons
		WHERE schedule_id = ? AND status = 'SCHEDULED' AND starts_at >= ?
		ORDER BY starts_at ASC LIMIT ?
	`, in.ToScheduleID, now, remaining)
	if err != nil {
		return 0, err
	}
	var attachIDs []string
	for lRows.Next() {
		var lid string
		if err := lRows.Scan(&lid); err == nil {
			attachIDs = append(attachIDs, lid)
		}
	}
	_ = lRows.Close()
	for _, lid := range attachIDs {
		_, _ = tx.ExecContext(ctx, `INSERT OR IGNORE INTO participations (id, lesson_id, cycle_id) VALUES (?, ?, ?)`, newID(), lid, cycleID)
	}
	if len(attachIDs) < remaining {
		days := parseDaysCSV(daysCSV)
		starts, err := generateRoutineStarts("", startTime, days, remaining)
		if err != nil {
			return 0, err
		}
		for i := len(attachIDs); i < len(starts) && i < remaining; i++ {
			sISO := starts[i].Format(time.RFC3339Nano)
			eISO := starts[i].Add(time.Duration(durMin) * time.Minute).Format(time.RFC3339Nano)
			lid := newID()
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO lessons (id, title, class_id, schedule_id, teacher_id, starts_at, ends_at, location, status, version, created_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED', 1, ?)
			`, lid, newName, in.ToClassID, in.ToScheduleID, toTeacherID, sISO, eISO, toLoc, now); err != nil {
				return 0, err
			}
			_, _ = tx.ExecContext(ctx, `INSERT OR IGNORE INTO participations (id, lesson_id, cycle_id) VALUES (?, ?, ?)`, newID(), lid, cycleID)
		}
	}

	if err := logAudit(tx, actorID, "TRANSFER_CYCLE_CLASS", cycleID, "Pindah kelas ke "+newName); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return remaining, nil
}
