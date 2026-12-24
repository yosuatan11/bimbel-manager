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
	var members int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM memberships WHERE schedule_id = ? AND active = 1`, scheduleID).Scan(&members); err != nil {
		return err
	}
	if members > 0 {
		return domain.NewBusinessError(fmt.Sprintf("Masih ada %d siswa di pilihan jam ini. Pindahkan atau keluarkan dulu sebelum menghapusnya.", members))
	}
	res, err := tx.ExecContext(ctx, `UPDATE class_schedules SET active = 0 WHERE id = ?`, scheduleID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewBusinessError("Pilihan jam tidak ditemukan.")
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE lessons SET status = 'CANCELLED', cancellation_reason = 'Pilihan jam dihapus', version = version + 1
		WHERE schedule_id = ? AND status = 'SCHEDULED'
		  AND NOT EXISTS (SELECT 1 FROM participations p WHERE p.lesson_id = lessons.id)
	`, scheduleID); err != nil {
		return err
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
	InvoiceDueDate  string `json:"invoiceDueDate"`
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

		if err := validateTeacherTx(ctx, tx, schTeacherID); err != nil {
			if domain.IsBusinessError(err) {
				return EnrollResult{}, domain.NewBusinessError(fmt.Sprintf("Guru pilihan jam %s sudah tidak aktif. Pindahkan sesinya ke guru lain dulu di menu Aturan & Guru.", schLabel))
			}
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
		                    class_id, schedule_id, teacher_id, days_of_week, start_time, duration_minutes, location, status, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)
	`, cid, in.StudentID, cycName, service, netPrice, in.Discount, discountNote, total, feePerSession,
		maxMakeups, minNotice, policy, now, classIDPtr, scheduleIDPtr, teacherIDPtr, daysCSV, startTime, durationMin, location, now); err != nil {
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
		inv, err := createInvoiceTx(ctx, tx, actorID, CreateInvoiceInput{CycleID: cid, DueDate: in.InvoiceDueDate, Notes: invNotes})
		if err != nil {
			return EnrollResult{}, err
		}
		invPtr = &inv
	}

	lessonsCreated, conflicts := 0, 0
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
				busy, err := teacherBusyTx(ctx, tx, *teacherIDPtr, sISO, eISO)
				if err != nil {
					return EnrollResult{}, err
				}
				if busy {
					conflicts++
				}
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

	if conflicts > 0 {
		warnings = append(warnings, teacherConflictWarning(conflicts))
	}

	if err := notifyEnrollTx(ctx, tx, actorID, in.StudentID, stuName, cycName); err != nil {
		return EnrollResult{}, err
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
	Status            string   `json:"status"`
	RemainingSlots    int      `json:"remainingSlots"`
	RefundAmount      int      `json:"refundAmount"`
	ClassArchived     bool     `json:"classArchived"`
	InvoicesCancelled int      `json:"invoicesCancelled"`
	InvoiceCreated    bool     `json:"invoiceCreated"`
	LessonsRestored   int      `json:"lessonsRestored"`
	Warnings          []string `json:"warnings"`
}

func (s *SQLiteStore) UpdateCycleStatus(ctx context.Context, actorID, cycleID string, in CycleStatusInput) (CycleStatusResult, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return CycleStatusResult{}, err
	}
	defer func() { _ = tx.Rollback() }()
	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return CycleStatusResult{}, err
	}
	res, err := updateCycleStatusTx(ctx, tx, actorID, cycleID, in)
	if err != nil {
		return CycleStatusResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return CycleStatusResult{}, err
	}
	return res, nil
}

// detachFutureLessonsTx mengeluarkan siklus dari sesi mendatang yang belum
// diabsen, lalu membatalkan hanya sesi yang menjadi kosong karenanya. Sesi
// kosong lain (mis. jadwal yang pesertanya belum diisi) tidak disentuh.
func detachFutureLessonsTx(ctx context.Context, tx *sql.Tx, cycleID, now string) error {
	rows, err := tx.QueryContext(ctx, `
		SELECT l.id FROM lessons l
		JOIN participations p ON p.lesson_id = l.id
		WHERE p.cycle_id = ? AND p.attendance IS NULL
		  AND l.status = 'SCHEDULED' AND l.starts_at >= ?
	`, cycleID, now)
	if err != nil {
		return err
	}
	var lessonIDs []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			_ = rows.Close()
			return err
		}
		lessonIDs = append(lessonIDs, id)
	}
	_ = rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, id := range lessonIDs {
		if _, err := tx.ExecContext(ctx, `
			DELETE FROM participations WHERE lesson_id = ? AND cycle_id = ? AND attendance IS NULL
		`, id, cycleID); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE lessons SET status = 'CANCELLED', version = version + 1
			WHERE id = ? AND NOT EXISTS (SELECT 1 FROM participations p WHERE p.lesson_id = lessons.id)
		`, id); err != nil {
			return err
		}
	}
	return nil
}

// teacherBusyTx melaporkan apakah guru sudah punya sesi terjadwal pada rentang itu.
func teacherBusyTx(ctx context.Context, tx *sql.Tx, teacherID, startISO, endISO string) (bool, error) {
	var n int
	err := tx.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM lessons
		WHERE teacher_id = ? AND status = 'SCHEDULED' AND starts_at < ? AND ends_at > ?
	`, teacherID, endISO, startISO).Scan(&n)
	return n > 0, err
}

func teacherConflictWarning(n int) string {
	return fmt.Sprintf("%d sesi bentrok dengan jadwal lain guru yang sama; periksa menu Jadwal.", n)
}

// routineWindow membatasi tanggal sesi rutin yang dibuat ulang. After kosong
// berarti mulai besok; [SkipFrom, SkipTo) adalah rentang libur yang dilewati.
type routineWindow struct {
	After, SkipFrom, SkipTo string
	// IgnoreAttached menjadwalkan sebanyak sisa kuota penuh walau masih ada
	// sesi lampau yang belum diabsen (pindah kelas).
	IgnoreAttached bool
}

// afterLastLessonTx mengembalikan waktu sesi terjadwal terakhir siklus, atau
// now bila tidak ada yang lebih lambat, sehingga sesi susulan ditaruh di ujung.
func afterLastLessonTx(ctx context.Context, tx *sql.Tx, cycleID, now string) (string, error) {
	var last string
	err := tx.QueryRowContext(ctx, `
		SELECT COALESCE(MAX(l.starts_at), '') FROM lessons l
		JOIN participations p ON p.lesson_id = l.id
		WHERE p.cycle_id = ? AND p.makeup_id IS NULL AND l.status = 'SCHEDULED'
	`, cycleID).Scan(&last)
	if last < now {
		last = now
	}
	return last, err
}

// restoreRoutineLessonsTx memasang kembali siklus ke sesi rutin mendatang
// sebanyak sisa kuota: memakai sesi pilihan jam yang masih ada, lalu membuat
// sesi baru untuk kekurangannya. Tanggal yang diliburkan dilewati.
func restoreRoutineLessonsTx(ctx context.Context, tx *sql.Tx, cycleID string, remaining int, now string, win routineWindow) (int, []string, error) {
	var name, daysCSV, startTime, location string
	var classID, scheduleID, teacherID sql.NullString
	var durationMin, attached int
	if err := tx.QueryRowContext(ctx, `
		SELECT c.name, c.class_id, c.schedule_id, c.teacher_id, c.days_of_week, c.start_time, c.duration_minutes, c.location,
		       (SELECT COUNT(*) FROM participations p JOIN lessons l ON l.id = p.lesson_id
		        WHERE p.cycle_id = c.id AND p.attendance IS NULL AND p.makeup_id IS NULL AND l.status IN ('SCHEDULED', 'COMPLETED'))
		FROM cycles c WHERE c.id = ?
	`, cycleID).Scan(&name, &classID, &scheduleID, &teacherID, &daysCSV, &startTime, &durationMin, &location, &attached); err != nil {
		return 0, nil, err
	}
	if win.IgnoreAttached {
		attached = 0
	}
	need := remaining - attached
	if need <= 0 {
		return 0, nil, nil
	}
	restored := 0
	attach := func(lessonID string) error {
		res, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO participations (id, lesson_id, cycle_id) VALUES (?, ?, ?)`, newID(), lessonID, cycleID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n > 0 {
			restored++
		}
		return nil
	}
	manual := func(reason string) (int, []string, error) {
		return restored, []string{fmt.Sprintf("%s %d pertemuan perlu dijadwalkan manual.", reason, need-restored)}, nil
	}

	if scheduleID.String != "" {
		err := tx.QueryRowContext(ctx, `
			SELECT cs.teacher_id, cs.days_of_week, cs.start_time, cs.duration_minutes, cg.location
			FROM class_schedules cs JOIN class_groups cg ON cg.id = cs.class_id
			WHERE cs.id = ? AND cs.active = 1
		`, scheduleID.String).Scan(&teacherID, &daysCSV, &startTime, &durationMin, &location)
		if errors.Is(err, sql.ErrNoRows) {
			return manual("Pilihan jam kelas sudah dihapus.")
		}
		if err != nil {
			return 0, nil, err
		}
		rows, err := tx.QueryContext(ctx, `
			SELECT id FROM lessons
			WHERE schedule_id = ? AND status = 'SCHEDULED' AND starts_at > ?
			  AND NOT EXISTS (SELECT 1 FROM participations p WHERE p.lesson_id = lessons.id AND p.cycle_id = ?)
			ORDER BY starts_at ASC LIMIT ?
		`, scheduleID.String, max(now, win.After), cycleID, need)
		if err != nil {
			return 0, nil, err
		}
		var ids []string
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				_ = rows.Close()
				return 0, nil, err
			}
			ids = append(ids, id)
		}
		_ = rows.Close()
		if err := rows.Err(); err != nil {
			return 0, nil, err
		}
		for _, id := range ids {
			if err := attach(id); err != nil {
				return 0, nil, err
			}
		}
	}
	if restored >= need {
		return restored, nil, nil
	}

	days := parseDaysCSV(daysCSV)
	if len(days) == 0 || startTime == "" || teacherID.String == "" {
		return manual("Keikutsertaan ini tidak punya hari rutin.")
	}
	if err := validateTeacherTx(ctx, tx, teacherID.String); err != nil {
		if domain.IsBusinessError(err) {
			return manual("Guru rutinnya sudah tidak aktif.")
		}
		return 0, nil, err
	}
	if durationMin <= 0 {
		// Siklus lama belum menyimpan durasi & lokasi: ambil dari sesi terakhirnya.
		var sStr, eStr string
		err := tx.QueryRowContext(ctx, `
			SELECT starts_at, ends_at, location FROM lessons
			WHERE title = ? AND teacher_id = ? AND class_id IS NULL ORDER BY starts_at DESC LIMIT 1
		`, name, teacherID.String).Scan(&sStr, &eStr, &location)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return 0, nil, err
		}
		durationMin = 60
		if st, err1 := parseTimeRFC3339(sStr); err1 == nil {
			if et, err2 := parseTimeRFC3339(eStr); err2 == nil && et.After(st) {
				durationMin = int(et.Sub(st) / time.Minute)
			}
		}
	}
	if location == "" {
		location = "Bimbel Agape"
	}
	startDate := ""
	if win.After != "" {
		after, err := parseTimeRFC3339(win.After)
		if err != nil {
			return 0, nil, err
		}
		startDate = after.In(time.FixedZone("WIB", 7*3600)).Format("2006-01-02")
	}
	starts, err := generateRoutineStarts(startDate, startTime, days, min(365, need+30))
	if err != nil {
		return 0, nil, err
	}
	conflicts := 0
	for _, start := range starts {
		if restored >= need {
			break
		}
		sISO := start.Format(time.RFC3339Nano)
		eISO := start.Add(time.Duration(durationMin) * time.Minute).Format(time.RFC3339Nano)
		if sISO <= win.After || (sISO >= win.SkipFrom && sISO < win.SkipTo) {
			continue
		}
		// Lewati tanggal yang sudah dipegang siklus/pilihan jam ini atau yang diliburkan.
		var taken int
		if err := tx.QueryRowContext(ctx, `
			SELECT COUNT(*) FROM lessons l
			WHERE l.starts_at = ?
			  AND (l.status != 'CANCELLED' OR COALESCE(l.cancellation_reason, '') != '')
			  AND ((l.schedule_id IS NOT NULL AND l.schedule_id = ?)
			       OR EXISTS (SELECT 1 FROM participations p WHERE p.lesson_id = l.id AND p.cycle_id = ?))
		`, sISO, scheduleID.String, cycleID).Scan(&taken); err != nil {
			return 0, nil, err
		}
		if taken > 0 {
			continue
		}
		busy, err := teacherBusyTx(ctx, tx, teacherID.String, sISO, eISO)
		if err != nil {
			return 0, nil, err
		}
		if busy {
			conflicts++
		}
		lessonID := newID()
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO lessons (id, title, class_id, schedule_id, teacher_id, starts_at, ends_at, location, status, version, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED', 1, ?)
		`, lessonID, name, classID, scheduleID, teacherID.String, sISO, eISO, location, now); err != nil {
			return 0, nil, err
		}
		if err := attach(lessonID); err != nil {
			return 0, nil, err
		}
	}
	var warnings []string
	if conflicts > 0 {
		warnings = append(warnings, teacherConflictWarning(conflicts))
	}
	if restored < need {
		warnings = append(warnings, fmt.Sprintf("%d pertemuan perlu dijadwalkan manual.", need-restored))
	}
	return restored, warnings, nil
}

func updateCycleStatusTx(ctx context.Context, tx *sql.Tx, actorID, cycleID string, in CycleStatusInput) (CycleStatusResult, error) {
	if in.Status != "ACTIVE" && in.Status != "PAUSED" && in.Status != "STOPPED" {
		return CycleStatusResult{}, domain.NewBusinessError("Status harus ACTIVE, PAUSED, atau STOPPED.")
	}

	var stuID, current, frozen string
	var classID, scheduleID, paidAt sql.NullString
	var price, total, used int
	err := tx.QueryRowContext(ctx, `
		SELECT c.student_id, c.class_id, c.schedule_id, c.paid_at, COALESCE(c.status, 'ACTIVE'), c.quota_action, c.price, c.total,
		       (SELECT COUNT(*) FROM slots sl WHERE sl.cycle_id = c.id AND sl.consumed_at IS NOT NULL)
		FROM cycles c WHERE c.id = ?
	`, cycleID).Scan(&stuID, &classID, &scheduleID, &paidAt, &current, &frozen, &price, &total, &used)
	if errors.Is(err, sql.ErrNoRows) {
		return CycleStatusResult{}, domain.NewBusinessError("Keikutsertaan tidak ditemukan.")
	}
	if err != nil {
		return CycleStatusResult{}, err
	}
	if current == "COMPLETED" {
		return CycleStatusResult{}, domain.NewBusinessError("Siklus yang sudah selesai tidak dapat diubah statusnya.")
	}

	remaining := total - used
	if remaining < 0 {
		remaining = 0
	}
	if current == "STOPPED" {
		if in.Status != "ACTIVE" {
			return CycleStatusResult{}, domain.NewBusinessError("Keikutsertaan ini sudah berhenti.")
		}
		if frozen == "FORFEIT" || frozen == "REFUND" {
			return CycleStatusResult{}, domain.NewBusinessError("Sisa kuota paket ini sudah dihanguskan atau direfund. Daftarkan siswa ke paket baru.")
		}
		if remaining == 0 {
			return CycleStatusResult{}, domain.NewBusinessError("Sisa pertemuan paket ini sudah habis. Daftarkan siswa ke paket baru.")
		}
	}
	otherCycles := 0
	if classID.String != "" {
		if err := tx.QueryRowContext(ctx, `
			SELECT COUNT(*) FROM cycles
			WHERE class_id = ? AND student_id = ? AND id != ? AND COALESCE(status, 'ACTIVE') IN ('ACTIVE', 'PAUSED')
		`, classID.String, stuID, cycleID).Scan(&otherCycles); err != nil {
			return CycleStatusResult{}, err
		}
		if current == "STOPPED" && otherCycles > 0 {
			return CycleStatusResult{}, domain.NewBusinessError("Siswa sudah punya paket lain yang berjalan di kelas ini.")
		}
	}
	now := nowUTC()
	invoiceCreated := false
	refundAmt, invoicesCancelled, restored := 0, 0, 0
	archived := false
	var warnings []string

	if in.Status == "PAUSED" || in.Status == "STOPPED" {
		if in.Status == "STOPPED" {
			// Bukti transfer yang belum diperiksa berarti wali mungkin sudah membayar.
			var pendingProof int
			if err := tx.QueryRowContext(ctx, `
				SELECT COUNT(*) FROM invoices WHERE cycle_id = ? AND status = 'UNPAID' AND proof_uploaded_at IS NOT NULL
			`, cycleID).Scan(&pendingProof); err != nil {
				return CycleStatusResult{}, err
			}
			if pendingProof > 0 {
				return CycleStatusResult{}, domain.NewBusinessError("Ada bukti transfer yang belum diperiksa. Tandai lunas atau batalkan tagihannya dulu di menu Keuangan.")
			}
			res, err := tx.ExecContext(ctx, `
				UPDATE invoices SET status = 'CANCELLED' WHERE cycle_id = ? AND status = 'UNPAID'
			`, cycleID)
			if err != nil {
				return CycleStatusResult{}, err
			}
			n, _ := res.RowsAffected()
			invoicesCancelled = int(n)
		}
		if err := detachFutureLessonsTx(ctx, tx, cycleID, now); err != nil {
			return CycleStatusResult{}, err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE cycles SET status = ? WHERE id = ?`, in.Status, cycleID); err != nil {
			return CycleStatusResult{}, err
		}
		// Keanggotaan kelas tetap aktif selama ada paket lain yang berjalan di sana.
		if classID.String != "" && otherCycles == 0 {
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
		if in.Status == "STOPPED" && in.QuotaAction == "REFUND" && paidAt.Valid && total > 0 && remaining > 0 {
			refundAmt = (remaining * price) / total
		}
		if in.Status == "STOPPED" {
			action := in.QuotaAction
			if action == "" {
				action = "FREEZE"
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE cycles SET quota_action = ?, stopped_at = ?, refund_amount = ? WHERE id = ?
			`, action, now, refundAmt, cycleID); err != nil {
				return CycleStatusResult{}, err
			}
		}
	} else {
		// ACTIVE kembali (dari Cuti atau Berhenti dengan kuota dibekukan)
		if _, err := tx.ExecContext(ctx, `UPDATE cycles SET status = 'ACTIVE', quota_action = '', stopped_at = NULL WHERE id = ?`, cycleID); err != nil {
			return CycleStatusResult{}, err
		}
		if classID.Valid && classID.String != "" {
			_, _ = tx.ExecContext(ctx, `
				UPDATE memberships SET status = 'ACTIVE', active = 1, stopped_at = NULL, stop_quota_action = '',
				       schedule_id = COALESCE(?, schedule_id)
				WHERE class_id = ? AND student_id = ?
			`, scheduleID, classID.String, stuID)
			_, _ = tx.ExecContext(ctx, `UPDATE class_groups SET archived = 0 WHERE id = ?`, classID.String)
		}
		if current != "ACTIVE" && remaining > 0 {
			if restored, warnings, err = restoreRoutineLessonsTx(ctx, tx, cycleID, remaining, now, routineWindow{}); err != nil {
				return CycleStatusResult{}, err
			}
		}
		// Tagihan yang dibatalkan saat berhenti diterbitkan lagi.
		if current == "STOPPED" && !paidAt.Valid && price > 0 {
			var cancelled, unpaid int
			if err := tx.QueryRowContext(ctx, `
				SELECT COUNT(CASE WHEN status = 'CANCELLED' THEN 1 END), COUNT(CASE WHEN status = 'UNPAID' THEN 1 END)
				FROM invoices WHERE cycle_id = ?
			`, cycleID).Scan(&cancelled, &unpaid); err != nil {
				return CycleStatusResult{}, err
			}
			if cancelled > 0 && unpaid == 0 {
				if _, err := createInvoiceTx(ctx, tx, actorID, CreateInvoiceInput{CycleID: cycleID}); err != nil {
					return CycleStatusResult{}, err
				}
				invoiceCreated = true
			}
		}
	}

	if err := logAudit(tx, actorID, "UPDATE_CYCLE_STATUS", cycleID, fmt.Sprintf("Ubah status keikutsertaan menjadi %s", in.Status)); err != nil {
		return CycleStatusResult{}, err
	}
	return CycleStatusResult{
		Status: in.Status, RemainingSlots: remaining, RefundAmount: refundAmt, ClassArchived: archived,
		InvoicesCancelled: invoicesCancelled, InvoiceCreated: invoiceCreated, LessonsRestored: restored, Warnings: warnings,
	}, nil
}

// MarkRefundPaid mencatat bahwa refund siklus sudah ditransfer ke wali.
func (s *SQLiteStore) MarkRefundPaid(ctx context.Context, actorID, cycleID string) error {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := requireOwnerTx(ctx, tx, actorID); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE cycles SET refund_paid_at = ? WHERE id = ? AND refund_amount > 0 AND refund_paid_at IS NULL
	`, nowUTC(), cycleID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewBusinessError("Refund tidak ditemukan atau sudah ditandai dibayar.")
	}
	if err := logAudit(tx, actorID, "REFUND_PAID", cycleID, "Menandai refund sudah dibayar"); err != nil {
		return err
	}
	return tx.Commit()
}

type RenewClassResult struct {
	Renewed int `json:"renewed"`
	Skipped int `json:"skipped"`
	// Unscheduled: anggota yang pilihan jamnya sudah dihapus, perlu dipindahkan dulu.
	Unscheduled int `json:"unscheduled"`
}

func (s *SQLiteStore) RenewClassCycles(ctx context.Context, actorID, classID string) (RenewClassResult, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return RenewClassResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return RenewClassResult{}, err
	}
	rows, err := tx.QueryContext(ctx, `
		SELECT student_id, COALESCE(schedule_id, '') FROM memberships
		WHERE class_id = ? AND active = 1 AND status = 'ACTIVE'
	`, classID)
	if err != nil {
		return RenewClassResult{}, err
	}
	type pair struct{ stuID, schID string }
	var targets []pair
	for rows.Next() {
		var p pair
		if err := rows.Scan(&p.stuID, &p.schID); err != nil {
			_ = rows.Close()
			return RenewClassResult{}, err
		}
		if p.schID != "" {
			targets = append(targets, p)
		}
	}
	_ = rows.Close()
	if len(targets) == 0 {
		return RenewClassResult{}, domain.NewBusinessError("Belum ada anggota aktif berjadwal di kelas ini untuk diperpanjang.")
	}
	now := nowUTC()
	result := RenewClassResult{}
	for _, t := range targets {
		// Kuota yang belum habis tidak boleh hangus: anggota ini dilewati.
		var openSlots int
		if err := tx.QueryRowContext(ctx, `
			SELECT COUNT(*) FROM slots sl JOIN cycles c ON c.id = sl.cycle_id
			WHERE c.student_id = ? AND c.class_id = ? AND COALESCE(c.status,'ACTIVE') IN ('ACTIVE', 'PAUSED')
			  AND sl.consumed_at IS NULL
		`, t.stuID, classID).Scan(&openSlots); err != nil {
			return RenewClassResult{}, err
		}
		if openSlots > 0 {
			result.Skipped++
			continue
		}
		var schActive int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM class_schedules WHERE id = ? AND active = 1`, t.schID).Scan(&schActive); err != nil {
			return RenewClassResult{}, err
		}
		if schActive == 0 {
			result.Unscheduled++
			continue
		}
		// Tutup siklus lama kelas ini: keluarkan dari sesi mendatang dan
		// tandai COMPLETED agar tidak tampil aktif dobel dengan siklus baru.
		if _, err := tx.ExecContext(ctx, `
			DELETE FROM participations
			WHERE attendance IS NULL
			  AND cycle_id IN (SELECT id FROM cycles WHERE student_id = ? AND class_id = ? AND COALESCE(status,'ACTIVE') = 'ACTIVE')
			  AND lesson_id IN (SELECT id FROM lessons WHERE status = 'SCHEDULED' AND starts_at >= ?)
		`, t.stuID, classID, now); err != nil {
			return RenewClassResult{}, err
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE cycles SET status = 'COMPLETED'
			WHERE student_id = ? AND class_id = ? AND COALESCE(status,'ACTIVE') = 'ACTIVE'
		`, t.stuID, classID); err != nil {
			return RenewClassResult{}, err
		}
		if _, err := enrollStudentTx(ctx, tx, actorID, EnrollStudentInput{
			StudentID: t.stuID, ClassID: classID, ScheduleID: t.schID,
		}); err != nil {
			return RenewClassResult{}, err
		}
		result.Renewed++
	}
	if result.Renewed == 0 {
		return result, nil
	}
	if err := logAudit(tx, actorID, "RENEW_CLASS_BULK", classID, fmt.Sprintf("Memperpanjang %d anggota kelas sekaligus (%d dilewati, kuota belum habis)", result.Renewed, result.Skipped)); err != nil {
		return RenewClassResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return RenewClassResult{}, err
	}
	return result, nil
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
		if err := attachTrialCycleTx(ctx, tx, stu.ID, strings.TrimSpace(in.TeacherID), lid, now); err != nil {
			return TrialStudentResult{}, err
		}
		lesPtr = &Lesson{
			ID: lid, Title: title, TeacherID: strings.TrimSpace(in.TeacherID),
			StartsAt: sISO, EndsAt: eISO, Location: loc, Status: "SCHEDULED", CreatedAt: now, ParticipantCount: 1,
		}
	}

	if err := tx.Commit(); err != nil {
		return TrialStudentResult{}, err
	}
	return TrialStudentResult{Student: stu, Lesson: lesPtr}, nil
}

// attachTrialCycleTx membuat siklus gratis 1 pertemuan (tanpa tagihan, honor 0,
// tanpa hak pengganti) dan memasangnya ke sesi trial, supaya sesi itu bisa
// diabsen dan dilaporkan lewat alur Selesaikan Sesi yang sama.
func attachTrialCycleTx(ctx context.Context, tx *sql.Tx, studentID, teacherID, lessonID, now string) error {
	cycleID := newID()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO cycles (id, student_id, name, service, price, total, teacher_percent, fee_per_session,
		                    max_makeups, min_notice_hours, makeup_absence_policy, starts_at,
		                    paid_at, payment_method, teacher_id, status, created_at)
		VALUES (?, ?, 'Sesi Trial', 'PRIVATE', 0, 1, 0, 0, 0, 0, 'FORFEIT', ?, ?, 'TRIAL', ?, 'ACTIVE', ?)
	`, cycleID, studentID, now, now, teacherID, now); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO slots (id, cycle_id, number, fee_amount) VALUES (?, ?, 1, 0)`, newID(), cycleID); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO participations (id, lesson_id, cycle_id) VALUES (?, ?, ?)`, newID(), lessonID, cycleID)
	return err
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

	var toClassName string
	if err := tx.QueryRowContext(ctx, `
		SELECT name FROM class_groups WHERE id = ? AND active = 1
	`, in.ToClassID).Scan(&toClassName); err != nil {
		return 0, domain.NewBusinessError("Kelas tujuan tidak ditemukan atau tidak aktif.")
	}
	var schLabel, toTeacherID, daysCSV, startTime string
	if err := tx.QueryRowContext(ctx, `
		SELECT label, teacher_id, days_of_week, start_time
		FROM class_schedules WHERE id = ? AND class_id = ? AND active = 1
	`, in.ToScheduleID, in.ToClassID).Scan(&schLabel, &toTeacherID, &daysCSV, &startTime); err != nil {
		return 0, domain.NewBusinessError("Pilihan jam tujuan tidak ditemukan.")
	}

	now := nowUTC()
	// 1. Keluarkan dari sesi mendatang yang belum diabsen
	if err := detachFutureLessonsTx(ctx, tx, cycleID, now); err != nil {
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
	if _, _, err := restoreRoutineLessonsTx(ctx, tx, cycleID, remaining, now, routineWindow{IgnoreAttached: true}); err != nil {
		return 0, err
	}

	if err := logAudit(tx, actorID, "TRANSFER_CYCLE_CLASS", cycleID, "Pindah kelas ke "+newName); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return remaining, nil
}
