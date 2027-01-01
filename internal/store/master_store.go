package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"bimbel/internal/domain"
)

// maxFeePerSession membatasi nominal honor guru per siswa per sesi.
const maxFeePerSession = 10000000

func validateFeePerSession(fee int) error {
	if fee < 0 || fee > maxFeePerSession {
		return domain.NewBusinessError("Honor guru per siswa per sesi harus antara Rp 0 sampai Rp 10.000.000.")
	}
	return nil
}

// defaultFeePerSession mengambil nominal default dari pengaturan sesuai layanan.
func defaultFeePerSession(st Settings, service string) int {
	if service == "PRIVATE" {
		return st.PrivateFee
	}
	return st.GroupFee
}

func (s *SQLiteStore) GetSettings(ctx context.Context) (Settings, error) {
	var st Settings
	err := s.db.QueryRowContext(ctx, `
		SELECT id, name, group_percent, private_percent, group_fee, private_fee, max_makeups, min_notice_hours,
		       link_days, duration_minutes, makeup_absence_policy, bank_info, admin_whatsapp, updated_at
		FROM settings WHERE id = 'main'
	`).Scan(&st.ID, &st.Name, &st.GroupPercent, &st.PrivatePercent, &st.GroupFee, &st.PrivateFee, &st.MaxMakeups,
		&st.MinNoticeHours, &st.LinkDays, &st.DurationMinutes, &st.MakeupAbsencePolicy, &st.BankInfo, &st.AdminWhatsapp, &st.UpdatedAt)
	return st, err
}

type UpdateSettingsInput struct {
	Name                string  `json:"name"`
	GroupPercent        int     `json:"groupPercent"`
	PrivatePercent      int     `json:"privatePercent"`
	GroupFee            *int    `json:"groupFee"`
	PrivateFee          *int    `json:"privateFee"`
	MaxMakeups          *int    `json:"maxMakeups"`
	MinNoticeHours      *int    `json:"minNoticeHours"`
	LinkDays            *int    `json:"linkDays"`
	DurationMinutes     *int    `json:"durationMinutes"`
	MakeupAbsencePolicy *string `json:"makeupAbsencePolicy"`
	BankInfo            string  `json:"bankInfo"`
	AdminWhatsapp       string  `json:"adminWhatsapp"`
}

func (s *SQLiteStore) UpdateSettings(ctx context.Context, actorID string, in UpdateSettingsInput) (Settings, error) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return Settings{}, domain.NewBusinessError("Nama bimbel wajib diisi.")
	}
	if in.GroupFee != nil {
		if err := validateFeePerSession(*in.GroupFee); err != nil {
			return Settings{}, err
		}
	}
	if in.PrivateFee != nil {
		if err := validateFeePerSession(*in.PrivateFee); err != nil {
			return Settings{}, err
		}
	}
	if in.MaxMakeups != nil && (*in.MaxMakeups < 0 || *in.MaxMakeups > 100) {
		return Settings{}, domain.NewBusinessError("Kuota pengganti tidak boleh negatif.")
	}
	if in.MinNoticeHours != nil && *in.MinNoticeHours < 0 {
		return Settings{}, domain.NewBusinessError("Minimal jam kabar tidak boleh negatif.")
	}
	if in.LinkDays != nil && (*in.LinkDays < 0 || *in.LinkDays > 365) {
		return Settings{}, domain.NewBusinessError("Masa berlaku tautan orang tua harus 0 (tanpa batas) sampai 365 hari.")
	}
	if in.DurationMinutes != nil && (*in.DurationMinutes < 15 || *in.DurationMinutes > 480) {
		return Settings{}, domain.NewBusinessError("Durasi sesi harus antara 15 sampai 480 menit.")
	}
	if in.MakeupAbsencePolicy != nil && *in.MakeupAbsencePolicy != "REOPEN" && *in.MakeupAbsencePolicy != "FORFEIT" {
		return Settings{}, domain.NewBusinessError("Kebijakan absen pengganti harus REOPEN atau FORFEIT.")
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return Settings{}, err
	}
	defer func() { _ = tx.Rollback() }()

	// Nominal honor: kosong (nil) berarti pertahankan nilai tersimpan, agar
	// klien lama yang hanya mengirim persentase tidak mereset nominal ke 0.
	current, err := getSettingsTx(ctx, tx)
	if err != nil {
		return Settings{}, err
	}
	groupFee := current.GroupFee
	if in.GroupFee != nil {
		groupFee = *in.GroupFee
	}
	privateFee := current.PrivateFee
	if in.PrivateFee != nil {
		privateFee = *in.PrivateFee
	}

	now := nowUTC()
	if _, err := tx.ExecContext(ctx, `
		UPDATE settings
		SET name = ?, group_fee = ?, private_fee = ?, max_makeups = ?, min_notice_hours = ?,
		    link_days = ?, duration_minutes = ?, makeup_absence_policy = ?, bank_info = ?, admin_whatsapp = ?, updated_at = ?
		WHERE id = 'main'
	`, in.Name, groupFee, privateFee, in.MaxMakeups, in.MinNoticeHours,
		in.LinkDays, in.DurationMinutes, in.MakeupAbsencePolicy, strings.TrimSpace(in.BankInfo), strings.TrimSpace(in.AdminWhatsapp), now); err != nil {
		return Settings{}, err
	}
	if err := logAudit(tx, actorID, "UPDATE_SETTINGS", "main", "Memperbarui pengaturan bimbel"); err != nil {
		return Settings{}, err
	}
	if err := tx.Commit(); err != nil {
		return Settings{}, err
	}
	return s.GetSettings(ctx)
}

// --- Students ---

func (s *SQLiteStore) ListStudents(ctx context.Context, teacherID string) ([]Student, error) {
	query := `
		SELECT st.id, st.name, st.level, st.school, st.guardian_name, st.guardian_phone,
		       st.address, st.notes, st.curriculum, st.is_trial, st.active, st.created_at,
		       (SELECT COUNT(*) FROM cycles c WHERE c.student_id = st.id) AS active_cycles
		FROM students st
	`
	var args []any
	if teacherID != "" {
		// Guru hanya melihat siswa aktif yang dia ajar (lihat
		// teacherTeachesStudentCondition); owner/admin melihat semua.
		query += ` WHERE st.active = 1 AND ` + teacherTeachesStudentCondition("st.id")
		args = append(args, teacherTeachesStudentArgs(teacherID)...)
	}
	query += ` ORDER BY st.active DESC, st.name ASC`

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Student
	for rows.Next() {
		var st Student
		var trialInt, activeInt int
		if err := rows.Scan(&st.ID, &st.Name, &st.Level, &st.School, &st.GuardianName, &st.GuardianPhone,
			&st.Address, &st.Notes, &st.Curriculum, &trialInt, &activeInt, &st.CreatedAt, &st.ActiveCycles); err != nil {
			return nil, err
		}
		st.IsTrial = trialInt == 1
		st.Active = activeInt == 1
		if teacherID != "" {
			st.Address = ""
			st.Notes = ""
			st.GuardianPhone = ""
		}
		out = append(out, st)
	}
	return out, rows.Err()
}

type StudentInput struct {
	Name          string `json:"name"`
	Level         string `json:"level"`
	School        string `json:"school"`
	GuardianName  string `json:"guardianName"`
	GuardianPhone string `json:"guardianPhone"`
	Address       string `json:"address"`
	Notes         string `json:"notes"`
	Curriculum    string `json:"curriculum"`
	IsTrial       bool   `json:"isTrial"`
	Active        *bool  `json:"active"`
}

func normalizeCurriculum(raw string) string {
	if strings.EqualFold(strings.TrimSpace(raw), "INTERNASIONAL") {
		return "INTERNASIONAL"
	}
	return "NASIONAL"
}

func (s *SQLiteStore) CreateStudent(ctx context.Context, actorID string, in StudentInput) (Student, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return Student{}, err
	}
	defer func() { _ = tx.Rollback() }()
	st, err := createStudentTx(ctx, tx, actorID, in)
	if err != nil {
		return Student{}, err
	}
	if err := tx.Commit(); err != nil {
		return Student{}, err
	}
	return st, nil
}

func createStudentTx(ctx context.Context, tx *sql.Tx, actorID string, in StudentInput) (Student, error) {
	in.Name = strings.TrimSpace(in.Name)
	in.Level = strings.TrimSpace(in.Level)
	in.GuardianName = strings.TrimSpace(in.GuardianName)
	in.GuardianPhone = strings.TrimSpace(in.GuardianPhone)
	if in.Name == "" || in.Level == "" || in.GuardianName == "" || in.GuardianPhone == "" {
		return Student{}, domain.NewBusinessError("Nama siswa, jenjang, nama wali, dan nomor wali wajib diisi.")
	}

	id := newID()
	now := nowUTC()
	cur := normalizeCurriculum(in.Curriculum)
	trialInt := 0
	if in.IsTrial {
		trialInt = 1
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO students (id, name, level, school, guardian_name, guardian_phone, address, notes, curriculum, is_trial, active, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
	`, id, in.Name, in.Level, strings.TrimSpace(in.School), in.GuardianName, in.GuardianPhone,
		strings.TrimSpace(in.Address), strings.TrimSpace(in.Notes), cur, trialInt, now); err != nil {
		return Student{}, err
	}
	if err := logAudit(tx, actorID, "CREATE_STUDENT", id, "Menambah siswa "+in.Name); err != nil {
		return Student{}, err
	}
	return Student{
		ID: id, Name: in.Name, Level: in.Level, School: strings.TrimSpace(in.School),
		GuardianName: in.GuardianName, GuardianPhone: in.GuardianPhone,
		Address: strings.TrimSpace(in.Address), Notes: strings.TrimSpace(in.Notes),
		Curriculum: cur, IsTrial: in.IsTrial, Active: true, CreatedAt: now,
	}, nil
}

func (s *SQLiteStore) UpdateStudent(ctx context.Context, actorID, id string, in StudentInput) error {
	in.Name = strings.TrimSpace(in.Name)
	in.Level = strings.TrimSpace(in.Level)
	in.GuardianName = strings.TrimSpace(in.GuardianName)
	in.GuardianPhone = strings.TrimSpace(in.GuardianPhone)
	if in.Name == "" || in.Level == "" || in.GuardianName == "" || in.GuardianPhone == "" {
		return domain.NewBusinessError("Nama siswa, jenjang, nama wali, dan nomor wali wajib diisi.")
	}
	activeInt := 1
	if in.Active != nil && !*in.Active {
		activeInt = 0
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	cur := normalizeCurriculum(in.Curriculum)
	res, err := tx.ExecContext(ctx, `
		UPDATE students
		SET name = ?, level = ?, school = ?, guardian_name = ?, guardian_phone = ?, address = ?, notes = ?, curriculum = ?, active = ?
		WHERE id = ?
	`, in.Name, in.Level, strings.TrimSpace(in.School), in.GuardianName, in.GuardianPhone,
		strings.TrimSpace(in.Address), strings.TrimSpace(in.Notes), cur, activeInt, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewBusinessError("Siswa tidak ditemukan.")
	}
	if err := logAudit(tx, actorID, "UPDATE_STUDENT", id, "Memperbarui siswa "+in.Name); err != nil {
		return err
	}
	return tx.Commit()
}

type StudentDetail struct {
	Student     Student      `json:"student"`
	Cycles      []Cycle      `json:"cycles"`
	Makeups     []Makeup     `json:"makeups"`
	ParentLinks []ParentLink `json:"parentLinks"`
}

func (s *SQLiteStore) GetStudentDetail(ctx context.Context, actor User, studentID string) (StudentDetail, error) {
	if actor.Role != "OWNER" && actor.Role != "ADMIN" {
		ok, err := s.teacherTeachesStudent(ctx, actor.ID, studentID)
		if err != nil {
			return StudentDetail{}, err
		}
		if !ok {
			return StudentDetail{}, domain.NewForbiddenError("Akses siswa hanya untuk pemilik, admin, atau guru pengampu.")
		}
	}
	detail, err := s.getStudentDetailInternal(ctx, studentID)
	if err != nil {
		return StudentDetail{}, err
	}
	if actor.Role != "OWNER" && actor.Role != "ADMIN" {
		ownCycles, err := s.listCyclesInternal(ctx, studentID, actor.ID)
		if err != nil {
			return StudentDetail{}, err
		}
		detail.Cycles = ownCycles
		ownCycleIDs := map[string]bool{}
		for _, c := range ownCycles {
			ownCycleIDs[c.ID] = true
		}
		ownMakeups := []Makeup{}
		for _, m := range detail.Makeups {
			if ownCycleIDs[m.CycleID] {
				ownMakeups = append(ownMakeups, m)
			}
		}
		detail.Makeups = ownMakeups
	}
	if actor.Role != "OWNER" {
		if actor.Role != "ADMIN" {
			detail.Student.Address = ""
			detail.Student.Notes = ""
			detail.Student.GuardianPhone = ""
			detail.ParentLinks = nil
		}
		for i := range detail.Cycles {
			detail.Cycles[i].PaymentMethod = ""
			detail.Cycles[i].PaymentReference = ""
			detail.Cycles[i].TeacherPercent = 0
			detail.Cycles[i].FeePerSession = 0
		}
	}
	return detail, nil
}

func (s *SQLiteStore) getStudentDetailInternal(ctx context.Context, studentID string) (StudentDetail, error) {
	var st Student
	var trialInt, activeInt int
	err := s.db.QueryRowContext(ctx, `
		SELECT id, name, level, school, guardian_name, guardian_phone, address, notes, curriculum, is_trial, active, created_at
		FROM students WHERE id = ?
	`, studentID).Scan(&st.ID, &st.Name, &st.Level, &st.School, &st.GuardianName, &st.GuardianPhone,
		&st.Address, &st.Notes, &st.Curriculum, &trialInt, &activeInt, &st.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return StudentDetail{}, domain.NewBusinessError("Siswa tidak ditemukan.")
	}
	if err != nil {
		return StudentDetail{}, err
	}
	st.IsTrial = trialInt == 1
	st.Active = activeInt == 1

	cycles, err := s.listCyclesInternal(ctx, studentID, "")
	if err != nil {
		return StudentDetail{}, err
	}

	mRows, err := s.db.QueryContext(ctx, `
		SELECT m.id, m.slot_id, sl.cycle_id, c.name, m.status, m.granted_at
		FROM makeups m
		JOIN slots sl ON sl.id = m.slot_id
		JOIN cycles c ON c.id = sl.cycle_id
		WHERE c.student_id = ?
		ORDER BY m.granted_at DESC
	`, studentID)
	if err != nil {
		return StudentDetail{}, err
	}
	defer mRows.Close()
	var makeups []Makeup
	for mRows.Next() {
		var m Makeup
		if err := mRows.Scan(&m.ID, &m.SlotID, &m.CycleID, &m.CycleName, &m.Status, &m.GrantedAt); err != nil {
			return StudentDetail{}, err
		}
		makeups = append(makeups, m)
	}

	lRows, err := s.db.QueryContext(ctx, `
		SELECT id, student_id, version, expires_at, revoked_at, created_at
		FROM parent_links WHERE student_id = ? ORDER BY created_at DESC
	`, studentID)
	if err != nil {
		return StudentDetail{}, err
	}
	defer lRows.Close()
	var links []ParentLink
	for lRows.Next() {
		var l ParentLink
		if err := lRows.Scan(&l.ID, &l.StudentID, &l.Version, &l.ExpiresAt, &l.RevokedAt, &l.CreatedAt); err != nil {
			return StudentDetail{}, err
		}
		links = append(links, l)
	}

	return StudentDetail{
		Student:     st,
		Cycles:      cycles,
		Makeups:     makeups,
		ParentLinks: links,
	}, nil
}

// --- Classes ---

// ListClasses returns all classes for OWNER/ADMIN. For a TEACHER (or any
// other non-staff role) it only returns the classes that teacher teaches,
// per teacherTeachesClassCondition.
func (s *SQLiteStore) ListClasses(ctx context.Context, actor User) ([]ClassGroup, error) {
	query := `
		SELECT cg.id, cg.name, cg.subject, cg.service, cg.location, cg.curriculum,
		       cg.price, cg.total_sessions, cg.fee_per_session, COALESCE(cg.is_intensive, 0), cg.archived, cg.active,
		       (SELECT COUNT(*) FROM memberships m WHERE m.class_id = cg.id AND m.active = 1) AS member_count
		FROM class_groups cg
	`
	var args []any
	if actor.Role != "OWNER" && actor.Role != "ADMIN" {
		query += ` WHERE ` + teacherTeachesClassCondition("cg.id")
		args = append(args, teacherTeachesClassArgs(actor.ID)...)
	}
	query += ` ORDER BY cg.archived ASC, cg.active DESC, cg.name ASC`
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ClassGroup{}
	byID := map[string]int{}
	for rows.Next() {
		var c ClassGroup
		var intInt, archInt, activeInt int
		if err := rows.Scan(&c.ID, &c.Name, &c.Subject, &c.Service, &c.Location, &c.Curriculum,
			&c.Price, &c.TotalSessions, &c.FeePerSession, &intInt, &archInt, &activeInt, &c.MemberCount); err != nil {
			return nil, err
		}
		c.IsIntensive = intInt == 1
		c.Archived = archInt == 1
		c.Active = activeInt == 1
		c.Schedules = []ClassSchedule{}
		byID[c.ID] = len(out)
		out = append(out, c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if len(out) == 0 {
		return out, nil
	}
	placeholders := make([]string, len(out))
	schedArgs := make([]any, len(out))
	for i, c := range out {
		placeholders[i] = "?"
		schedArgs[i] = c.ID
	}
	sRows, err := s.db.QueryContext(ctx, `
		SELECT cs.id, cs.class_id, cs.label, cs.teacher_id, COALESCE(u.name, ''),
		       cs.days_of_week, cs.start_time, cs.duration_minutes, cs.capacity,
		       cs.price_override, cs.fee_override, cs.active,
		       (SELECT COUNT(*) FROM memberships m WHERE m.schedule_id = cs.id AND m.active = 1) AS member_count
		FROM class_schedules cs
		LEFT JOIN users u ON u.id = cs.teacher_id
		WHERE cs.active = 1 AND cs.class_id IN (`+strings.Join(placeholders, ",")+`)
		ORDER BY cs.start_time ASC, cs.label ASC
	`, schedArgs...)
	if err != nil {
		return nil, err
	}
	defer sRows.Close()
	for sRows.Next() {
		var sch ClassSchedule
		var daysCSV string
		var actInt int
		if err := sRows.Scan(&sch.ID, &sch.ClassID, &sch.Label, &sch.TeacherID, &sch.TeacherName,
			&daysCSV, &sch.StartTime, &sch.DurationMinutes, &sch.Capacity,
			&sch.PriceOverride, &sch.FeeOverride, &actInt, &sch.MemberCount); err != nil {
			return nil, err
		}
		sch.Active = actInt == 1
		sch.DaysOfWeek = parseDaysCSV(daysCSV)
		if idx, ok := byID[sch.ClassID]; ok {
			out[idx].Schedules = append(out[idx].Schedules, sch)
		}
	}
	if err := sRows.Err(); err != nil {
		return nil, err
	}
	if actor.Role != "OWNER" && actor.Role != "ADMIN" {
		// Guru tidak melihat harga kelas maupun harga khusus pilihan jam.
		for i := range out {
			out[i].Price = 0
			for j := range out[i].Schedules {
				out[i].Schedules[j].PriceOverride = nil
			}
		}
	}
	return out, nil
}

type ClassInput struct {
	Name          string                     `json:"name"`
	Subject       string                     `json:"subject"`
	Service       string                     `json:"service"`
	Location      string                     `json:"location"`
	Curriculum    string                     `json:"curriculum"`
	Price         int                        `json:"price"`
	TotalSessions int                        `json:"totalSessions"`
	FeePerSession int                        `json:"feePerSession"`
	IsIntensive   bool                       `json:"isIntensive"`
	Schedules     []CreateClassScheduleInput `json:"schedules"`
	Active        *bool                      `json:"active"`
}

func (s *SQLiteStore) CreateClass(ctx context.Context, actorID string, in ClassInput) (ClassGroup, error) {
	in.Name = strings.TrimSpace(in.Name)
	in.Subject = strings.TrimSpace(in.Subject)
	in.Location = strings.TrimSpace(in.Location)
	if in.Name == "" || in.Subject == "" || in.Location == "" {
		return ClassGroup{}, domain.NewBusinessError("Nama kelas, mata pelajaran, dan lokasi wajib diisi.")
	}
	if in.Service == "" {
		in.Service = "GROUP"
	}
	if in.Service != "GROUP" && in.Service != "PRIVATE" {
		return ClassGroup{}, domain.NewBusinessError("Layanan harus GROUP atau PRIVATE.")
	}
	if in.TotalSessions == 0 {
		in.TotalSessions = 4
	}
	if in.TotalSessions < 1 || in.TotalSessions > 100 {
		return ClassGroup{}, domain.NewBusinessError("Jumlah pertemuan harus antara 1 sampai 100.")
	}
	if in.Price < 0 || in.FeePerSession < 0 {
		return ClassGroup{}, domain.NewBusinessError("Harga dan honor tidak boleh negatif.")
	}
	tx, err := s.beginTx(ctx)
	if err != nil {
		return ClassGroup{}, err
	}
	defer func() { _ = tx.Rollback() }()

	if err := requireStaffTx(ctx, tx, actorID); err != nil {
		return ClassGroup{}, err
	}

	id := newID()
	cur := normalizeCurriculum(in.Curriculum)
	intInt := 0
	if in.IsIntensive {
		intInt = 1
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO class_groups (id, name, subject, service, location, curriculum, price, total_sessions, fee_per_session, is_intensive, archived, active)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1)
	`, id, in.Name, in.Subject, in.Service, in.Location, cur, in.Price, in.TotalSessions, in.FeePerSession, intInt); err != nil {
		return ClassGroup{}, err
	}
	schedules := []ClassSchedule{}
	for _, sc := range in.Schedules {
		createdSch, _, err := createClassScheduleTx(ctx, tx, actorID, id, sc)
		if err != nil {
			return ClassGroup{}, err
		}
		schedules = append(schedules, createdSch)
	}
	if err := logAudit(tx, actorID, "CREATE_CLASS", id, "Menambah kelas "+in.Name); err != nil {
		return ClassGroup{}, err
	}
	if err := tx.Commit(); err != nil {
		return ClassGroup{}, err
	}
	return ClassGroup{
		ID: id, Name: in.Name, Subject: in.Subject, Service: in.Service, Location: in.Location,
		Curriculum: cur, Price: in.Price, TotalSessions: in.TotalSessions, FeePerSession: in.FeePerSession,
		IsIntensive: in.IsIntensive, Active: true, Schedules: schedules,
	}, nil
}

func (s *SQLiteStore) ListClassMembers(ctx context.Context, actor User, classID string) ([]Membership, error) {
	if actor.Role != "OWNER" && actor.Role != "ADMIN" {
		// Guru hanya boleh melihat anggota kelas yang dia ajar (definisi yang
		// sama dengan daftar kelas); kelas lain ditolak 403, konsisten dengan
		// akses detail sesi/siswa milik guru lain.
		ok, err := s.teacherTeachesClass(ctx, actor.ID, classID)
		if err != nil {
			return nil, err
		}
		if !ok {
			return nil, domain.NewForbiddenError("Akses kelas hanya untuk pemilik, admin, atau guru pengampu kelas ini.")
		}
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT m.id, m.class_id, m.schedule_id, m.student_id, st.name, st.level, COALESCE(m.status, 'ACTIVE'), m.active
		FROM memberships m
		JOIN students st ON st.id = m.student_id
		WHERE m.class_id = ?
		ORDER BY m.active DESC, st.name ASC
	`, classID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Membership
	for rows.Next() {
		var m Membership
		var activeInt int
		if err := rows.Scan(&m.ID, &m.ClassID, &m.ScheduleID, &m.StudentID, &m.Student, &m.Level, &m.Status, &activeInt); err != nil {
			return nil, err
		}
		m.Active = activeInt == 1
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *SQLiteStore) AddClassMember(ctx context.Context, actorID, classID, studentID string) error {
	if classID == "" || studentID == "" {
		return domain.NewBusinessError("Kelas dan siswa wajib dipilih.")
	}
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	id := newID()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO memberships (id, class_id, student_id, active) VALUES (?, ?, ?, 1)
		ON CONFLICT(class_id, student_id) DO UPDATE SET active = 1
	`, id, classID, studentID); err != nil {
		return err
	}
	if err := logAudit(tx, actorID, "ADD_CLASS_MEMBER", classID, "Menambah anggota siswa "+studentName(tx, studentID)); err != nil {
		return err
	}
	return tx.Commit()
}

type BulkAddClassMembersResult struct {
	Added   int `json:"added"`
	Skipped int `json:"skipped"`
}

// AddClassMembersBulk adds many students to a class atomically. Students who
// are already active members are skipped (idempotent); inactive memberships
// are reactivated and counted as added. Duplicate IDs in the input are
// counted once. Unknown class/student IDs fail the whole batch.
func (s *SQLiteStore) AddClassMembersBulk(ctx context.Context, actorID, classID string, studentIDs []string) (BulkAddClassMembersResult, error) {
	if classID == "" {
		return BulkAddClassMembersResult{}, domain.NewBusinessError("Kelas wajib dipilih.")
	}
	seen := map[string]bool{}
	ids := make([]string, 0, len(studentIDs))
	for _, id := range studentIDs {
		id = strings.TrimSpace(id)
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		ids = append(ids, id)
	}
	if len(ids) == 0 {
		return BulkAddClassMembersResult{}, domain.NewBusinessError("Pilih minimal satu siswa.")
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return BulkAddClassMembersResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var classExists int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM class_groups WHERE id = ?`, classID).Scan(&classExists); err != nil {
		return BulkAddClassMembersResult{}, err
	}
	if classExists == 0 {
		return BulkAddClassMembersResult{}, domain.NewBusinessError("Kelas tidak ditemukan.")
	}

	res := BulkAddClassMembersResult{}
	for _, studentID := range ids {
		var studentExists int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM students WHERE id = ?`, studentID).Scan(&studentExists); err != nil {
			return BulkAddClassMembersResult{}, err
		}
		if studentExists == 0 {
			return BulkAddClassMembersResult{}, domain.NewBusinessError("Siswa tidak ditemukan: " + studentID)
		}
		var active sql.NullInt64
		err := tx.QueryRowContext(ctx, `
			SELECT active FROM memberships WHERE class_id = ? AND student_id = ?
		`, classID, studentID).Scan(&active)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return BulkAddClassMembersResult{}, err
		}
		if err == nil && active.Valid && active.Int64 == 1 {
			res.Skipped++
			continue
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO memberships (id, class_id, student_id, active) VALUES (?, ?, ?, 1)
			ON CONFLICT(class_id, student_id) DO UPDATE SET active = 1
		`, newID(), classID, studentID); err != nil {
			return BulkAddClassMembersResult{}, err
		}
		res.Added++
	}
	if err := logAudit(tx, actorID, "ADD_CLASS_MEMBERS_BULK", classID,
		fmt.Sprintf("Menambah %d anggota kelas (%d sudah anggota)", res.Added, res.Skipped)); err != nil {
		return BulkAddClassMembersResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return BulkAddClassMembersResult{}, err
	}
	return res, nil
}

func (s *SQLiteStore) RemoveClassMember(ctx context.Context, actorID, classID, studentID string) error {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	// Hentikan juga keikutsertaannya (sisa kuota dibekukan) agar siswa tidak
	// tetap terjadwal dan tertagih di kelas yang sudah ditinggalkan.
	rows, err := tx.QueryContext(ctx, `
		SELECT id FROM cycles
		WHERE class_id = ? AND student_id = ? AND COALESCE(status, 'ACTIVE') IN ('ACTIVE', 'PAUSED')
	`, classID, studentID)
	if err != nil {
		return err
	}
	var cycleIDs []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			_ = rows.Close()
			return err
		}
		cycleIDs = append(cycleIDs, id)
	}
	_ = rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, id := range cycleIDs {
		if _, err := updateCycleStatusTx(ctx, tx, actorID, id, CycleStatusInput{Status: "STOPPED", QuotaAction: "FREEZE"}); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE memberships SET active = 0, status = 'STOPPED', stopped_at = COALESCE(stopped_at, ?)
		WHERE class_id = ? AND student_id = ?
	`, nowUTC(), classID, studentID); err != nil {
		return err
	}
	if err := logAudit(tx, actorID, "REMOVE_CLASS_MEMBER", classID, "Menonaktifkan anggota siswa "+studentName(tx, studentID)); err != nil {
		return err
	}
	return tx.Commit()
}

// --- Package Templates & Cycles ---

func (s *SQLiteStore) ListPackages(ctx context.Context) ([]PackageTemplate, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, name, service, price, total, fee_per_session, active, created_at
		FROM package_templates ORDER BY active DESC, service ASC, name ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []PackageTemplate
	for rows.Next() {
		var p PackageTemplate
		var activeInt int
		if err := rows.Scan(&p.ID, &p.Name, &p.Service, &p.Price, &p.Total, &p.FeePerSession, &activeInt, &p.CreatedAt); err != nil {
			return nil, err
		}
		p.Active = activeInt == 1
		out = append(out, p)
	}
	return out, rows.Err()
}

type PackageInput struct {
	Name    string `json:"name"`
	Service string `json:"service"`
	Price   int    `json:"price"`
	Total   int    `json:"total"`
	// FeePerSession: honor guru nominal per siswa per sesi. Nil pada buat =
	// ikuti pengaturan sesuai layanan; nil pada edit = pertahankan nilai lama.
	FeePerSession *int  `json:"feePerSession"`
	Active        *bool `json:"active"`
}

func (s *SQLiteStore) CreatePackage(ctx context.Context, actorID string, in PackageInput) (PackageTemplate, error) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return PackageTemplate{}, domain.NewBusinessError("Nama paket wajib diisi.")
	}
	if in.Service != "GROUP" && in.Service != "PRIVATE" {
		return PackageTemplate{}, domain.NewBusinessError("Layanan harus GROUP atau PRIVATE.")
	}
	if err := validatePriceTotal(in.Price, in.Total); err != nil {
		return PackageTemplate{}, err
	}
	if in.FeePerSession != nil {
		if err := validateFeePerSession(*in.FeePerSession); err != nil {
			return PackageTemplate{}, err
		}
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return PackageTemplate{}, err
	}
	defer func() { _ = tx.Rollback() }()

	feePerSession := 0
	if in.FeePerSession != nil {
		feePerSession = *in.FeePerSession
	} else {
		st, err := getSettingsTx(ctx, tx)
		if err != nil {
			return PackageTemplate{}, err
		}
		feePerSession = defaultFeePerSession(st, in.Service)
	}

	id := newID()
	now := nowUTC()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO package_templates (id, name, service, price, total, fee_per_session, active, created_at)
		VALUES (?, ?, ?, ?, ?, ?, 1, ?)
	`, id, in.Name, in.Service, in.Price, in.Total, feePerSession, now); err != nil {
		return PackageTemplate{}, err
	}
	if err := logAudit(tx, actorID, "CREATE_PACKAGE", id, "Menambah template paket "+in.Name); err != nil {
		return PackageTemplate{}, err
	}
	if err := tx.Commit(); err != nil {
		return PackageTemplate{}, err
	}
	return PackageTemplate{ID: id, Name: in.Name, Service: in.Service, Price: in.Price, Total: in.Total, FeePerSession: feePerSession, Active: true, CreatedAt: now}, nil
}

// UpdatePackage edits a package template. Active is optional: when nil the
// current active flag is preserved. Inactive templates stay listed (with
// active=false) but cannot be used for new cycles.
func (s *SQLiteStore) UpdatePackage(ctx context.Context, actorID, packageID string, in PackageInput) (PackageTemplate, error) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return PackageTemplate{}, domain.NewBusinessError("Nama paket wajib diisi.")
	}
	if in.Service != "GROUP" && in.Service != "PRIVATE" {
		return PackageTemplate{}, domain.NewBusinessError("Layanan harus GROUP atau PRIVATE.")
	}
	if err := validatePriceTotal(in.Price, in.Total); err != nil {
		return PackageTemplate{}, err
	}
	if in.FeePerSession != nil {
		if err := validateFeePerSession(*in.FeePerSession); err != nil {
			return PackageTemplate{}, err
		}
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return PackageTemplate{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var current PackageTemplate
	var activeInt int
	err = tx.QueryRowContext(ctx, `
		SELECT id, name, service, price, total, fee_per_session, active, created_at
		FROM package_templates WHERE id = ?
	`, packageID).Scan(&current.ID, &current.Name, &current.Service, &current.Price,
		&current.Total, &current.FeePerSession, &activeInt, &current.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return PackageTemplate{}, domain.NewBusinessError("Template paket tidak ditemukan.")
	}
	if err != nil {
		return PackageTemplate{}, err
	}
	active := activeInt == 1
	if in.Active != nil {
		active = *in.Active
	}
	activeVal := 0
	if active {
		activeVal = 1
	}
	feePerSession := current.FeePerSession
	if in.FeePerSession != nil {
		feePerSession = *in.FeePerSession
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE package_templates SET name = ?, service = ?, price = ?, total = ?, fee_per_session = ?, active = ?
		WHERE id = ?
	`, in.Name, in.Service, in.Price, in.Total, feePerSession, activeVal, packageID); err != nil {
		return PackageTemplate{}, err
	}
	if err := logAudit(tx, actorID, "UPDATE_PACKAGE", packageID, "Mengubah template paket "+in.Name); err != nil {
		return PackageTemplate{}, err
	}
	if err := tx.Commit(); err != nil {
		return PackageTemplate{}, err
	}
	return PackageTemplate{
		ID: packageID, Name: in.Name, Service: in.Service, Price: in.Price,
		Total: in.Total, FeePerSession: feePerSession, Active: active, CreatedAt: current.CreatedAt,
	}, nil
}

func (s *SQLiteStore) ListCycles(ctx context.Context, actor User, studentID string) ([]Cycle, error) {
	teacherID := ""
	if actor.Role != "OWNER" && actor.Role != "ADMIN" {
		teacherID = actor.ID
	}
	list, err := s.listCyclesInternal(ctx, studentID, teacherID)
	if err != nil {
		return nil, err
	}
	if actor.Role == "ADMIN" {
		for i := range list {
			list[i].PaymentMethod = ""
			list[i].PaymentReference = ""
			list[i].TeacherPercent = 0
			list[i].FeePerSession = 0
		}
	}
	return list, nil
}

func (s *SQLiteStore) listCyclesInternal(ctx context.Context, studentID, teacherID string) ([]Cycle, error) {
	query := `
		SELECT c.id, c.student_id, st.name, c.name, c.service, c.price, c.total, c.teacher_percent, c.fee_per_session,
		       c.max_makeups, c.min_notice_hours, c.makeup_absence_policy, c.starts_at,
		       c.paid_at, c.payment_method, c.payment_reference, c.created_at,
		       (SELECT COUNT(*) FROM slots sl WHERE sl.cycle_id = c.id AND sl.consumed_at IS NOT NULL) AS used_slots,
		       (SELECT COUNT(*) FROM makeups m JOIN slots sl ON sl.id = m.slot_id WHERE sl.cycle_id = c.id AND m.status = 'OPEN') AS pending_makeups,
		       c.class_id, c.schedule_id, c.teacher_id, COALESCE(tu.name, ''), c.days_of_week, c.start_time, COALESCE(c.status, 'ACTIVE'),
		       COALESCE(c.discount, 0), COALESCE(c.discount_note, ''),
		       c.quota_action, c.stopped_at, c.refund_amount, c.refund_paid_at
		FROM cycles c
		JOIN students st ON st.id = c.student_id
		LEFT JOIN users tu ON tu.id = c.teacher_id
	`
	var args []any
	conds := []string{}
	if studentID != "" {
		conds = append(conds, `c.student_id = ?`)
		args = append(args, studentID)
	}
	if teacherID != "" {
		conds = append(conds, `(c.teacher_id = ? OR EXISTS (
			SELECT 1 FROM participations p JOIN lessons l ON l.id = p.lesson_id
			WHERE p.cycle_id = c.id AND l.teacher_id = ?
			  AND l.status = 'SCHEDULED' AND l.ends_at >= ?
		))`)
		args = append(args, teacherID, teacherID, nowUTC())
	}
	if len(conds) > 0 {
		query += ` WHERE ` + strings.Join(conds, ` AND `)
	}
	query += ` ORDER BY c.created_at DESC`

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Cycle
	for rows.Next() {
		var c Cycle
		var daysCSV string
		if err := rows.Scan(&c.ID, &c.StudentID, &c.StudentName, &c.Name, &c.Service, &c.Price, &c.Total,
			&c.TeacherPercent, &c.FeePerSession, &c.MaxMakeups, &c.MinNoticeHours, &c.MakeupAbsencePolicy,
			&c.StartsAt, &c.PaidAt, &c.PaymentMethod, &c.PaymentReference, &c.CreatedAt,
			&c.UsedSlots, &c.PendingMakeups,
			&c.ClassID, &c.ScheduleID, &c.TeacherID, &c.TeacherName, &daysCSV, &c.StartTime, &c.Status,
			&c.Discount, &c.DiscountNote,
			&c.QuotaAction, &c.StoppedAt, &c.RefundAmount, &c.RefundPaidAt); err != nil {
			return nil, err
		}
		c.DaysOfWeek = parseDaysCSV(daysCSV)
		c.RemainingSlots = c.Total - c.UsedSlots
		if c.RemainingSlots < 0 {
			c.RemainingSlots = 0
		}
		c.State = domain.CycleState(c.Total, c.UsedSlots, c.PendingMakeups, c.PaidAt != nil)
		if teacherID != "" {
			// Guru tidak melihat harga paket maupun status pembayaran siswa;
			// sisa pertemuan/kuota tetap tampil. State dihitung dari kuota saja
			// agar tidak menjadi "Menunggu pembayaran".
			c.Price = 0
			c.Discount = 0
			c.DiscountNote = ""
			c.PaidAt = nil
			c.PaymentMethod = ""
			c.PaymentReference = ""
			c.TeacherPercent = 0
			c.FeePerSession = 0
			c.RefundAmount = 0
			c.RefundPaidAt = nil
			c.State = domain.CycleState(c.Total, c.UsedSlots, c.PendingMakeups, true)
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

type CreateCycleInput struct {
	StudentID  string `json:"studentId"`
	TemplateID string `json:"templateId"`
	Name       string `json:"name"`
	Service    string `json:"service"`
	Price      int    `json:"price"`
	Total      int    `json:"total"`
	// FeePerSession: honor guru nominal per siswa per sesi (snapshot).
	// Nil = ambil dari pilihan paket, atau pengaturan sesuai layanan.
	FeePerSession *int   `json:"feePerSession"`
	StartsAt      string `json:"startsAt"`
}

func (s *SQLiteStore) CreateCycle(ctx context.Context, actorID string, in CreateCycleInput) (Cycle, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return Cycle{}, err
	}
	defer func() { _ = tx.Rollback() }()
	c, err := createCycleTx(ctx, tx, actorID, in)
	if err != nil {
		return Cycle{}, err
	}
	if err := tx.Commit(); err != nil {
		return Cycle{}, err
	}
	return c, nil
}

func getSettingsTx(ctx context.Context, tx *sql.Tx) (Settings, error) {
	var st Settings
	err := tx.QueryRowContext(ctx, `
		SELECT id, name, group_percent, private_percent, group_fee, private_fee, max_makeups, min_notice_hours,
		       link_days, duration_minutes, makeup_absence_policy, bank_info, admin_whatsapp, updated_at
		FROM settings WHERE id = 'main'
	`).Scan(&st.ID, &st.Name, &st.GroupPercent, &st.PrivatePercent, &st.GroupFee, &st.PrivateFee, &st.MaxMakeups,
		&st.MinNoticeHours, &st.LinkDays, &st.DurationMinutes, &st.MakeupAbsencePolicy, &st.BankInfo, &st.AdminWhatsapp, &st.UpdatedAt)
	return st, err
}

func createCycleTx(ctx context.Context, tx *sql.Tx, actorID string, in CreateCycleInput) (Cycle, error) {
	if in.StudentID == "" {
		return Cycle{}, domain.NewBusinessError("Siswa wajib dipilih.")
	}
	var studentActive int
	err := tx.QueryRowContext(ctx, `SELECT active FROM students WHERE id = ?`, in.StudentID).Scan(&studentActive)
	if errors.Is(err, sql.ErrNoRows) {
		return Cycle{}, domain.NewBusinessError("Siswa tidak ditemukan.")
	}
	if err != nil {
		return Cycle{}, err
	}

	st, err := getSettingsTx(ctx, tx)
	if err != nil {
		return Cycle{}, err
	}
	if st.MaxMakeups == nil || st.MinNoticeHours == nil || st.MakeupAbsencePolicy == nil {
		return Cycle{}, domain.NewBusinessError("Lengkapi pengaturan kuota pengganti, batas jam kabar, dan kebijakan absen pengganti terlebih dahulu.")
	}

	templateFee := 0
	hasTemplate := false
	if in.TemplateID != "" {
		var tpl PackageTemplate
		var activeInt int
		err := tx.QueryRowContext(ctx, `
			SELECT id, name, service, price, total, fee_per_session, active FROM package_templates WHERE id = ?
		`, in.TemplateID).Scan(&tpl.ID, &tpl.Name, &tpl.Service, &tpl.Price, &tpl.Total, &tpl.FeePerSession, &activeInt)
		if errors.Is(err, sql.ErrNoRows) {
			return Cycle{}, domain.NewBusinessError("Template paket tidak ditemukan.")
		}
		if err != nil {
			return Cycle{}, err
		}
		if activeInt != 1 {
			return Cycle{}, domain.NewBusinessError("Template paket sudah tidak aktif.")
		}
		if in.Name == "" {
			in.Name = tpl.Name
		}
		if in.Service == "" {
			in.Service = tpl.Service
		}
		if in.Price == 0 {
			in.Price = tpl.Price
		}
		if in.Total == 0 {
			in.Total = tpl.Total
		}
		templateFee = tpl.FeePerSession
		hasTemplate = true
	}

	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return Cycle{}, domain.NewBusinessError("Nama siklus/paket wajib diisi.")
	}
	if in.Service != "GROUP" && in.Service != "PRIVATE" {
		return Cycle{}, domain.NewBusinessError("Layanan harus GROUP atau PRIVATE.")
	}
	if err := validatePriceTotal(in.Price, in.Total); err != nil {
		return Cycle{}, err
	}

	startsAtUTC := nowUTC()
	if strings.TrimSpace(in.StartsAt) != "" {
		t, err := domain.ParseJakartaDateTime(strings.TrimSpace(in.StartsAt))
		if err != nil {
			return Cycle{}, err
		}
		startsAtUTC = t.Format("2006-01-02T15:04:05Z")
	}

	// teacher_percent hanya catatan skema lama; honor kini nominal tetap.
	teacherPercent := st.GroupPercent
	if in.Service == "PRIVATE" {
		teacherPercent = st.PrivatePercent
	}
	feePerSession := defaultFeePerSession(st, in.Service)
	if hasTemplate && templateFee > 0 {
		feePerSession = templateFee
	}
	if in.FeePerSession != nil {
		feePerSession = *in.FeePerSession
	}
	if err := validateFeePerSession(feePerSession); err != nil {
		return Cycle{}, err
	}

	id := newID()
	now := nowUTC()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO cycles (
			id, student_id, name, service, price, total, teacher_percent, fee_per_session,
			max_makeups, min_notice_hours, makeup_absence_policy, starts_at,
			payment_method, payment_reference, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?)
	`, id, in.StudentID, in.Name, in.Service, in.Price, in.Total, teacherPercent, feePerSession,
		*st.MaxMakeups, *st.MinNoticeHours, *st.MakeupAbsencePolicy, startsAtUTC, now); err != nil {
		return Cycle{}, fmt.Errorf("insert cycle: %w", err)
	}

	for i := 0; i < in.Total; i++ {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO slots (id, cycle_id, number, fee_amount) VALUES (?, ?, ?, ?)
		`, newID(), id, i+1, feePerSession); err != nil {
			return Cycle{}, fmt.Errorf("insert slot %d: %w", i+1, err)
		}
	}

	if err := logAudit(tx, actorID, "CREATE_CYCLE", id, fmt.Sprintf("Membuat siklus %s (%d pertemuan)", in.Name, in.Total)); err != nil {
		return Cycle{}, err
	}

	return Cycle{
		ID: id, StudentID: in.StudentID, Name: in.Name, Service: in.Service,
		Price: in.Price, Total: in.Total, TeacherPercent: teacherPercent, FeePerSession: feePerSession,
		MaxMakeups: *st.MaxMakeups, MinNoticeHours: *st.MinNoticeHours,
		MakeupAbsencePolicy: *st.MakeupAbsencePolicy, StartsAt: startsAtUTC,
		CreatedAt: now, State: domain.CycleState(in.Total, 0, 0, false),
	}, nil
}

type RenewCycleInput struct {
	CreateInvoice bool   `json:"createInvoice"`
	DueDate       string `json:"dueDate"`
}

type RenewCycleResult struct {
	Cycle   Cycle    `json:"cycle"`
	Invoice *Invoice `json:"invoice,omitempty"`
	// LessonsScheduled: sesi rutin yang langsung terpasang ke paket baru.
	LessonsScheduled int      `json:"lessonsScheduled"`
	Warnings         []string `json:"warnings"`
}

// RenewCycle creates a fresh unpaid cycle copying the old cycle's student,
// name, service, price, total, nominal honor per sesi, and makeup policy, with
// new slots starting now. Paket skema lama (nominal 0) memakai nominal default
// pengaturan sesuai layanan. Optionally creates its invoice in the same
// transaction.
func (s *SQLiteStore) RenewCycle(ctx context.Context, actorID, cycleID string, in RenewCycleInput) (RenewCycleResult, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return RenewCycleResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var old Cycle
	var daysCSV, location string
	var durationMin int
	err = tx.QueryRowContext(ctx, `
		SELECT c.student_id, st.name, c.name, c.service, c.price, c.total,
		       c.teacher_percent, c.fee_per_session, c.max_makeups, c.min_notice_hours, c.makeup_absence_policy,
		       c.class_id, c.schedule_id, c.teacher_id, c.days_of_week, c.start_time, c.duration_minutes, c.location,
		       COALESCE(c.status, 'ACTIVE'), c.payment_method,
		       (SELECT COUNT(*) FROM slots sl WHERE sl.cycle_id = c.id AND sl.consumed_at IS NULL)
		FROM cycles c JOIN students st ON st.id = c.student_id
		WHERE c.id = ?
	`, cycleID).Scan(&old.StudentID, &old.StudentName, &old.Name, &old.Service,
		&old.Price, &old.Total, &old.TeacherPercent, &old.FeePerSession, &old.MaxMakeups,
		&old.MinNoticeHours, &old.MakeupAbsencePolicy,
		&old.ClassID, &old.ScheduleID, &old.TeacherID, &daysCSV, &old.StartTime, &durationMin, &location,
		&old.Status, &old.PaymentMethod, &old.RemainingSlots)
	if errors.Is(err, sql.ErrNoRows) {
		return RenewCycleResult{}, domain.NewBusinessError("Siklus belajar tidak ditemukan.")
	}
	if err != nil {
		return RenewCycleResult{}, err
	}
	if old.PaymentMethod == "TRIAL" {
		return RenewCycleResult{}, domain.NewBusinessError("Sesi trial tidak bisa diperpanjang. Daftarkan siswa ke kelas atau les privat.")
	}
	if old.Status == "PAUSED" || old.Status == "STOPPED" {
		return RenewCycleResult{}, domain.NewBusinessError("Paket ini sedang cuti atau berhenti. Aktifkan dulu sebelum memperpanjang.")
	}
	if err := validatePriceTotal(old.Price, old.Total); err != nil {
		return RenewCycleResult{}, err
	}

	feePerSession := old.FeePerSession
	if feePerSession == 0 {
		// Paket skema persentase lama: paket baru memakai nominal pengaturan.
		st, err := getSettingsTx(ctx, tx)
		if err != nil {
			return RenewCycleResult{}, err
		}
		feePerSession = defaultFeePerSession(st, old.Service)
	}
	if err := validateFeePerSession(feePerSession); err != nil {
		return RenewCycleResult{}, err
	}

	id := newID()
	now := nowUTC()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO cycles (
			id, student_id, name, service, price, total, teacher_percent, fee_per_session,
			max_makeups, min_notice_hours, makeup_absence_policy, starts_at,
			payment_method, payment_reference, created_at,
			class_id, schedule_id, teacher_id, days_of_week, start_time, duration_minutes, location
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, ?, ?)
	`, id, old.StudentID, old.Name, old.Service, old.Price, old.Total,
		old.TeacherPercent, feePerSession, old.MaxMakeups, old.MinNoticeHours,
		old.MakeupAbsencePolicy, now, now,
		old.ClassID, old.ScheduleID, old.TeacherID, daysCSV, old.StartTime, durationMin, location); err != nil {
		return RenewCycleResult{}, fmt.Errorf("insert renewed cycle: %w", err)
	}
	for i := 0; i < old.Total; i++ {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO slots (id, cycle_id, number, fee_amount) VALUES (?, ?, ?, ?)
		`, newID(), id, i+1, feePerSession); err != nil {
			return RenewCycleResult{}, fmt.Errorf("insert renewed slot %d: %w", i+1, err)
		}
	}
	lessons := 0
	var warnings []string
	if old.TeacherID != nil && daysCSV != "" {
		// Paket baru melanjutkan rutinitas setelah sesi terakhir paket lama.
		after, err := afterLastLessonTx(ctx, tx, cycleID, now)
		if err != nil {
			return RenewCycleResult{}, err
		}
		if lessons, warnings, err = restoreRoutineLessonsTx(ctx, tx, id, old.Total, now, routineWindow{After: after}); err != nil {
			return RenewCycleResult{}, err
		}
		if old.RemainingSlots == 0 {
			if _, err := tx.ExecContext(ctx, `UPDATE cycles SET status = 'COMPLETED' WHERE id = ?`, cycleID); err != nil {
				return RenewCycleResult{}, err
			}
		}
	}
	if err := logAudit(tx, actorID, "RENEW_CYCLE", id,
		fmt.Sprintf("Memperpanjang paket %s untuk %s (%d pertemuan)", old.Name, old.StudentName, old.Total)); err != nil {
		return RenewCycleResult{}, err
	}

	res := RenewCycleResult{LessonsScheduled: lessons, Warnings: warnings, Cycle: Cycle{
		ID: id, StudentID: old.StudentID, StudentName: old.StudentName,
		Name: old.Name, Service: old.Service, Price: old.Price, Total: old.Total,
		TeacherPercent: old.TeacherPercent, FeePerSession: feePerSession, MaxMakeups: old.MaxMakeups,
		MinNoticeHours: old.MinNoticeHours, MakeupAbsencePolicy: old.MakeupAbsencePolicy,
		StartsAt: now, CreatedAt: now, State: domain.CycleState(old.Total, 0, 0, false),
	}}
	if in.CreateInvoice {
		inv, err := createInvoiceTx(ctx, tx, actorID, CreateInvoiceInput{
			CycleID: id,
			DueDate: in.DueDate,
		})
		if err != nil {
			return RenewCycleResult{}, err
		}
		res.Invoice = &inv
	}
	if err := tx.Commit(); err != nil {
		return RenewCycleResult{}, err
	}
	return res, nil
}

func (s *SQLiteStore) MarkCyclePaid(ctx context.Context, actorID, cycleID, method, reference string) error {
	method = strings.TrimSpace(method)
	if method == "" {
		method = "Transfer"
	}
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	now := nowUTC()
	res, err := tx.ExecContext(ctx, `
		UPDATE cycles SET paid_at = ?, payment_method = ?, payment_reference = ?
		WHERE id = ? AND paid_at IS NULL
	`, now, method, strings.TrimSpace(reference), cycleID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewBusinessError("Siklus tidak ditemukan atau sudah lunas.")
	}
	// Keep invoice state in sync with the cycle.
	if _, err := tx.ExecContext(ctx, `
		UPDATE invoices SET status = 'PAID', paid_at = ?
		WHERE cycle_id = ? AND status = 'UNPAID'
	`, now, cycleID); err != nil {
		return err
	}
	if err := logAudit(tx, actorID, "MARK_CYCLE_PAID", cycleID, "Mencatat pelunasan paket ("+method+")"); err != nil {
		return err
	}
	return tx.Commit()
}
