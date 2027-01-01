package store

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

type User struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Email     string `json:"email"`
	Role      string `json:"role"`
	Active    bool   `json:"active"`
	Phone     string `json:"phone"`
	Subjects  string `json:"subjects"`
	CreatedAt string `json:"createdAt"`
	UpdatedAt string `json:"updatedAt"`
}

type Settings struct {
	ID                  string  `json:"id"`
	Name                string  `json:"name"`
	GroupPercent        int     `json:"groupPercent"`
	PrivatePercent      int     `json:"privatePercent"`
	GroupFee            int     `json:"groupFee"`
	PrivateFee          int     `json:"privateFee"`
	MaxMakeups          *int    `json:"maxMakeups"`
	MinNoticeHours      *int    `json:"minNoticeHours"`
	LinkDays            *int    `json:"linkDays"`
	DurationMinutes     *int    `json:"durationMinutes"`
	MakeupAbsencePolicy *string `json:"makeupAbsencePolicy"`
	BankInfo            string  `json:"bankInfo"`
	AdminWhatsapp       string  `json:"adminWhatsapp"`
	UpdatedAt           string  `json:"updatedAt"`
}

type Student struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Level         string `json:"level"`
	School        string `json:"school"`
	GuardianName  string `json:"guardianName"`
	GuardianPhone string `json:"guardianPhone"`
	Address       string `json:"address"`
	Notes         string `json:"notes"`
	Curriculum    string `json:"curriculum"`
	IsTrial       bool   `json:"isTrial"`
	Active        bool   `json:"active"`
	CreatedAt     string `json:"createdAt"`
	ActiveCycles  int    `json:"activeCycles,omitempty"`
}

type ClassSchedule struct {
	ID              string `json:"id"`
	ClassID         string `json:"classId"`
	Label           string `json:"label"`
	TeacherID       string `json:"teacherId"`
	TeacherName     string `json:"teacherName,omitempty"`
	DaysOfWeek      []int  `json:"daysOfWeek"`
	StartTime       string `json:"startTime"`
	DurationMinutes int    `json:"durationMinutes"`
	Capacity        int    `json:"capacity"`
	PriceOverride   *int   `json:"priceOverride,omitempty"`
	FeeOverride     *int   `json:"feeOverride,omitempty"`
	Active          bool   `json:"active"`
	MemberCount     int    `json:"memberCount"`
}

type ClassGroup struct {
	ID            string          `json:"id"`
	Name          string          `json:"name"`
	Subject       string          `json:"subject"`
	Service       string          `json:"service"`
	Location      string          `json:"location"`
	Curriculum    string          `json:"curriculum"`
	Price         int             `json:"price"`
	TotalSessions int             `json:"totalSessions"`
	FeePerSession int             `json:"feePerSession"`
	IsIntensive   bool            `json:"isIntensive"`
	Archived      bool            `json:"archived"`
	Active        bool            `json:"active"`
	MemberCount   int             `json:"memberCount"`
	Schedules     []ClassSchedule `json:"schedules,omitempty"`
}

type Membership struct {
	ID         string  `json:"id"`
	ClassID    string  `json:"classId"`
	ScheduleID *string `json:"scheduleId,omitempty"`
	StudentID  string  `json:"studentId"`
	Student    string  `json:"studentName,omitempty"`
	Level      string  `json:"level,omitempty"`
	Status     string  `json:"status"`
	Active     bool    `json:"active"`
}

type PackageTemplate struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Service       string `json:"service"`
	Price         int    `json:"price"`
	Total         int    `json:"total"`
	FeePerSession int    `json:"feePerSession"`
	Active        bool   `json:"active"`
	CreatedAt     string `json:"createdAt"`
}

type Cycle struct {
	ID                  string  `json:"id"`
	StudentID           string  `json:"studentId"`
	StudentName         string  `json:"studentName,omitempty"`
	Name                string  `json:"name"`
	Service             string  `json:"service"`
	Price               int     `json:"price"`
	Discount            int     `json:"discount"`
	DiscountNote        string  `json:"discountNote,omitempty"`
	Total               int     `json:"total"`
	TeacherPercent      int     `json:"teacherPercent"`
	FeePerSession       int     `json:"feePerSession"`
	MaxMakeups          int     `json:"maxMakeups"`
	MinNoticeHours      int     `json:"minNoticeHours"`
	MakeupAbsencePolicy string  `json:"makeupAbsencePolicy"`
	StartsAt            string  `json:"startsAt"`
	PaidAt              *string `json:"paidAt"`
	PaymentMethod       string  `json:"paymentMethod"`
	PaymentReference    string  `json:"paymentReference"`
	CreatedAt           string  `json:"createdAt"`
	UsedSlots           int     `json:"usedSlots"`
	RemainingSlots      int     `json:"remainingSlots"`
	PendingMakeups      int     `json:"pendingMakeups"`
	State               string  `json:"state"`
	ClassID             *string `json:"classId,omitempty"`
	ScheduleID          *string `json:"scheduleId,omitempty"`
	TeacherID           *string `json:"teacherId,omitempty"`
	TeacherName         string  `json:"teacherName,omitempty"`
	DaysOfWeek          []int   `json:"daysOfWeek,omitempty"`
	StartTime           string  `json:"startTime,omitempty"`
	Status              string  `json:"status"`
	QuotaAction         string  `json:"quotaAction,omitempty"`
	StoppedAt           *string `json:"stoppedAt,omitempty"`
	RefundAmount        int     `json:"refundAmount"`
	RefundPaidAt        *string `json:"refundPaidAt,omitempty"`
}

type Slot struct {
	ID         string  `json:"id"`
	CycleID    string  `json:"cycleId"`
	Number     int     `json:"number"`
	FeeAmount  int     `json:"feeAmount"`
	ConsumedAt *string `json:"consumedAt"`
}

type Lesson struct {
	ID                 string  `json:"id"`
	Title              string  `json:"title"`
	ClassID            *string `json:"classId"`
	ClassName          string  `json:"className,omitempty"`
	TeacherID          string  `json:"teacherId"`
	TeacherName        string  `json:"teacherName,omitempty"`
	StartsAt           string  `json:"startsAt"`
	EndsAt             string  `json:"endsAt"`
	Location           string  `json:"location"`
	SeriesID           *string `json:"seriesId"`
	Status             string  `json:"status"`
	CancellationReason *string `json:"cancellationReason"`
	Version            int     `json:"version"`
	CreatedAt          string  `json:"createdAt"`
	ParticipantCount   int     `json:"participantCount,omitempty"`
	// HeldCount: peserta sesi selesai yang absennya ditahan karena belum
	// lunas dan sekarang sudah lunas, sehingga bisa diisi.
	HeldCount int `json:"heldCount,omitempty"`
}

type Participation struct {
	ID            string  `json:"id"`
	LessonID      string  `json:"lessonId"`
	CycleID       string  `json:"cycleId"`
	StudentID     string  `json:"studentId,omitempty"`
	StudentName   string  `json:"studentName,omitempty"`
	GuardianPhone string  `json:"guardianPhone,omitempty"`
	CycleName     string  `json:"cycleName,omitempty"`
	Attendance    *string `json:"attendance"`
	NotifiedAt    *string `json:"notifiedAt"`
	AbsenceReason string  `json:"absenceReason"`
	OriginSlotID  *string `json:"originSlotId"`
	MakeupID      *string `json:"makeupId"`
	// Paid hanya untuk Owner/Admin; untuk guru field ini dihilangkan dan
	// diganti AttendanceLocked yang generik (tanpa alasan pembayaran).
	Paid             *bool  `json:"paid,omitempty"`
	AttendanceLocked bool   `json:"attendanceLocked,omitempty"`
	Service          string `json:"service,omitempty"`
	// MinNoticeHours: batas kabar absen agar siswa privat mendapat hak pengganti.
	MinNoticeHours int `json:"minNoticeHours"`
}

type Makeup struct {
	ID          string `json:"id"`
	SlotID      string `json:"slotId"`
	CycleID     string `json:"cycleId,omitempty"`
	StudentName string `json:"studentName,omitempty"`
	CycleName   string `json:"cycleName,omitempty"`
	Status      string `json:"status"`
	GrantedAt   string `json:"grantedAt"`
}

type Report struct {
	ID              string  `json:"id"`
	ParticipationID string  `json:"participationId"`
	AuthorID        string  `json:"authorId"`
	AuthorName      string  `json:"authorName,omitempty"`
	StudentName     string  `json:"studentName,omitempty"`
	LessonTitle     string  `json:"lessonTitle,omitempty"`
	LessonStartsAt  string  `json:"lessonStartsAt,omitempty"`
	Version         int     `json:"version"`
	Status          string  `json:"status"`
	Topic           string  `json:"topic"`
	Understanding   string  `json:"understanding"`
	Progress        string  `json:"progress"`
	Difficulty      string  `json:"difficulty"`
	NextSteps       string  `json:"nextSteps"`
	ReviewNote      string  `json:"reviewNote"`
	ReviewedBy      *string `json:"reviewedBy"`
	ApprovedAt      *string `json:"approvedAt"`
	CreatedAt       string  `json:"createdAt"`
	UpdatedAt       string  `json:"updatedAt"`
}

type Fee struct {
	ID              string  `json:"id"`
	SlotID          string  `json:"slotId"`
	ParticipationID string  `json:"participationId"`
	TeacherID       string  `json:"teacherId"`
	TeacherName     string  `json:"teacherName,omitempty"`
	StudentName     string  `json:"studentName,omitempty"`
	LessonTitle     string  `json:"lessonTitle,omitempty"`
	CycleID         string  `json:"cycleId,omitempty"`
	CycleName       string  `json:"cycleName,omitempty"`
	CycleCompleted  bool    `json:"cycleCompleted"`
	Amount          int     `json:"amount"`
	EarnedAt        string  `json:"earnedAt"`
	PayoutID        *string `json:"payoutId"`
}

type Payout struct {
	ID          string `json:"id"`
	TeacherID   string `json:"teacherId"`
	TeacherName string `json:"teacherName,omitempty"`
	Amount      int    `json:"amount"`
	PaidAt      string `json:"paidAt"`
	Reference   string `json:"reference"`
	FeeCount    int    `json:"feeCount,omitempty"`
}

type ParentLink struct {
	ID           string  `json:"id"`
	StudentID    string  `json:"studentId"`
	StudentName  string  `json:"studentName,omitempty"`
	GuardianName string  `json:"guardianName,omitempty"`
	Token        string  `json:"token,omitempty"`
	Version      int     `json:"version"`
	ExpiresAt    string  `json:"expiresAt"`
	RevokedAt    *string `json:"revokedAt"`
	CreatedAt    string  `json:"createdAt"`
}

type SiblingPortalLink struct {
	StudentID   string `json:"studentId"`
	StudentName string `json:"studentName"`
	Level       string `json:"level"`
	Token       string `json:"token"`
}

type AuditEvent struct {
	ID        string `json:"id"`
	ActorID   string `json:"actorId"`
	ActorName string `json:"actorName,omitempty"`
	Action    string `json:"action"`
	EntityID  string `json:"entityId"`
	Detail    string `json:"detail"`
	CreatedAt string `json:"createdAt"`
}

type Invoice struct {
	ID            string  `json:"id"`
	InvoiceNo     string  `json:"invoiceNo"`
	CycleID       string  `json:"cycleId"`
	CycleName     string  `json:"cycleName,omitempty"`
	StudentID     string  `json:"studentId"`
	StudentName   string  `json:"studentName,omitempty"`
	GuardianName  string  `json:"guardianName,omitempty"`
	GuardianPhone string  `json:"guardianPhone,omitempty"`
	Amount        int     `json:"amount"`
	DueDate       string  `json:"dueDate"`
	Status        string  `json:"status"`
	PaymentInfo   string  `json:"paymentInfo"`
	Notes         string  `json:"notes"`
	PaidAt          *string `json:"paidAt"`
	ProofUploadedAt *string `json:"proofUploadedAt,omitempty"`
	CreatedAt       string  `json:"createdAt"`
}

func (s *SQLiteStore) beginTx(ctx context.Context) (*sql.Tx, error) {
	return s.db.BeginTx(ctx, nil)
}

type auditExecer interface {
	Exec(query string, args ...any) (sql.Result, error)
}

func logAudit(tx *sql.Tx, actorID, action, entityID, detail string) error {
	return logAuditOn(tx, actorID, action, entityID, detail)
}

func logAuditOn(db auditExecer, actorID, action, entityID, detail string) error {
	_, err := db.Exec(`
		INSERT INTO audit_events (id, actor_id, action, entity_id, detail, created_at)
		VALUES (?, ?, ?, ?, ?, ?)
	`, newID(), actorID, action, entityID, detail, nowUTC())
	if err != nil {
		return fmt.Errorf("insert audit_event: %w", err)
	}
	return nil
}

func studentName(tx *sql.Tx, studentID string) string {
	var name string
	if err := tx.QueryRow(`SELECT name FROM students WHERE id = ?`, studentID).Scan(&name); err == nil && name != "" {
		return name
	}
	return studentID
}

func parseTimeRFC3339(v string) (time.Time, error) {
	if t, err := time.Parse(time.RFC3339Nano, v); err == nil {
		return t, nil
	}
	return time.Parse(time.RFC3339, v)
}
