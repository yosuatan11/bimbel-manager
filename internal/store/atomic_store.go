package store

import (
	"context"
	"strings"

	"bimbel/internal/domain"
)

// --- Finish lesson atomically: attendance + reports (+submit) ---

type FinishReportInput struct {
	ParticipationID string `json:"participationId"`
	Topic           string `json:"topic"`
	Progress        string `json:"progress"`
	Understanding   string `json:"understanding"`
	Difficulty      string `json:"difficulty"`
	NextSteps       string `json:"nextSteps"`
}

type FinishLessonInput struct {
	Entries         []AttendanceEntry   `json:"entries"`
	Reports         []FinishReportInput `json:"reports"`
	Submit          bool                `json:"submit"`
	ActualTeacherID string              `json:"actualTeacherId"`
}

type FinishLessonResult struct {
	Reports []Report `json:"reports"`
}

func (s *SQLiteStore) FinishLesson(ctx context.Context, actorID, lessonID string, in FinishLessonInput) (FinishLessonResult, error) {
	// Validate report coverage before opening the transaction.
	present := map[string]bool{}
	for _, e := range in.Entries {
		if e.Attendance == "PRESENT" {
			present[e.ParticipationID] = true
		}
	}
	reportByPart := map[string]FinishReportInput{}
	for _, r := range in.Reports {
		if _, dup := reportByPart[r.ParticipationID]; dup {
			return FinishLessonResult{}, domain.NewBusinessError("Laporan peserta duplikat.")
		}
		if !present[r.ParticipationID] {
			return FinishLessonResult{}, domain.NewBusinessError("Laporan hanya untuk peserta yang hadir pada sesi ini.")
		}
		if strings.TrimSpace(r.Topic) == "" || strings.TrimSpace(r.Progress) == "" {
			return FinishLessonResult{}, domain.NewBusinessError("Materi dan perkembangan anak wajib diisi untuk setiap peserta hadir.")
		}
		reportByPart[r.ParticipationID] = r
	}
	for pid := range present {
		if _, ok := reportByPart[pid]; !ok {
			return FinishLessonResult{}, domain.NewBusinessError("Laporan wajib diisi untuk setiap peserta yang hadir.")
		}
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return FinishLessonResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	if err := finalizeAttendanceTx(ctx, tx, actorID, lessonID, in.Entries, in.ActualTeacherID); err != nil {
		return FinishLessonResult{}, err
	}
	var reports []Report
	for _, r := range in.Reports {
		rep, err := saveReportTx(ctx, tx, actorID, SaveReportInput{
			ParticipationID: r.ParticipationID,
			Topic:           r.Topic,
			Understanding:   r.Understanding,
			Progress:        r.Progress,
			Difficulty:      r.Difficulty,
			NextSteps:       r.NextSteps,
		})
		if err != nil {
			return FinishLessonResult{}, err
		}
		if in.Submit {
			if err := submitReportTx(ctx, tx, actorID, rep.ID); err != nil {
				return FinishLessonResult{}, err
			}
			rep.Status = "SUBMITTED"
		}
		reports = append(reports, rep)
	}
	if err := tx.Commit(); err != nil {
		return FinishLessonResult{}, err
	}
	return FinishLessonResult{Reports: reports}, nil
}

// --- Wizard register atomically: student + cycle (+invoice) (+parent link) ---

type WizardRegisterInput struct {
	Student StudentInput     `json:"student"`
	Cycle   CreateCycleInput `json:"cycle"`
	// Enrollment mendaftarkan siswa langsung ke kelas/privat beserta jadwalnya;
	// bila diisi, Cycle diabaikan.
	Enrollment       *EnrollStudentInput `json:"enrollment"`
	CreateInvoice    bool                `json:"createInvoice"`
	InvoiceDueDate   string              `json:"invoiceDueDate"`
	CreateParentLink bool                `json:"createParentLink"`
}

type WizardRegisterResult struct {
	Student        Student     `json:"student"`
	Cycle          Cycle       `json:"cycle"`
	Invoice        *Invoice    `json:"invoice,omitempty"`
	ParentLink     *ParentLink `json:"parentLink,omitempty"`
	LessonsCreated int         `json:"lessonsCreated"`
	Warnings       []string    `json:"warnings"`
}

func (s *SQLiteStore) WizardRegister(ctx context.Context, actorID string, in WizardRegisterInput) (WizardRegisterResult, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return WizardRegisterResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	student, err := createStudentTx(ctx, tx, actorID, in.Student)
	if err != nil {
		return WizardRegisterResult{}, err
	}
	res := WizardRegisterResult{Student: student}
	if in.Enrollment != nil {
		enrollIn := *in.Enrollment
		enrollIn.StudentID = student.ID
		enrollIn.InvoiceDueDate = in.InvoiceDueDate
		enrollIn.CreateInvoice = &in.CreateInvoice
		enrolled, err := enrollStudentTx(ctx, tx, actorID, enrollIn)
		if err != nil {
			return WizardRegisterResult{}, err
		}
		res.Cycle, res.Invoice = enrolled.Cycle, enrolled.Invoice
		res.LessonsCreated, res.Warnings = enrolled.LessonsCreated, enrolled.Warnings
	} else {
		cycleIn := in.Cycle
		cycleIn.StudentID = student.ID
		if res.Cycle, err = createCycleTx(ctx, tx, actorID, cycleIn); err != nil {
			return WizardRegisterResult{}, err
		}
	}
	if in.CreateInvoice && in.Enrollment == nil {
		inv, err := createInvoiceTx(ctx, tx, actorID, CreateInvoiceInput{
			CycleID: res.Cycle.ID,
			DueDate: in.InvoiceDueDate,
		})
		if err != nil {
			return WizardRegisterResult{}, err
		}
		res.Invoice = &inv
	}
	if in.CreateParentLink {
		_, link, err := createParentLinkTx(ctx, tx, actorID, student.ID)
		if err != nil {
			return WizardRegisterResult{}, err
		}
		res.ParentLink = &link
	}
	if err := tx.Commit(); err != nil {
		return WizardRegisterResult{}, err
	}
	return res, nil
}

// --- Cycle + invoice atomically ---

type CycleWithInvoiceInput struct {
	Cycle   CreateCycleInput `json:"cycle"`
	DueDate string           `json:"dueDate"`
}

type CycleWithInvoiceResult struct {
	Cycle   Cycle   `json:"cycle"`
	Invoice Invoice `json:"invoice"`
}

func (s *SQLiteStore) CreateCycleWithInvoice(ctx context.Context, actorID string, in CycleWithInvoiceInput) (CycleWithInvoiceResult, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return CycleWithInvoiceResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	cycle, err := createCycleTx(ctx, tx, actorID, in.Cycle)
	if err != nil {
		return CycleWithInvoiceResult{}, err
	}
	inv, err := createInvoiceTx(ctx, tx, actorID, CreateInvoiceInput{
		CycleID: cycle.ID,
		DueDate: in.DueDate,
	})
	if err != nil {
		return CycleWithInvoiceResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return CycleWithInvoiceResult{}, err
	}
	return CycleWithInvoiceResult{Cycle: cycle, Invoice: inv}, nil
}
