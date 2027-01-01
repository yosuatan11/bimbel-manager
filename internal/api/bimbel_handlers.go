package api

import (
	"net/http"
	"os"

	"bimbel/internal/store"

	"github.com/go-chi/chi/v5"
)

func (h *Handler) getDashboard(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	teacherID := ""
	if u.Role == "TEACHER" {
		teacherID = u.ID
	}
	sum, err := h.store.GetDashboardSummary(r.Context(), teacherID)
	if err != nil {
		writeErr(w, err)
		return
	}
	if u.Role == "ADMIN" {
		sum.UnpaidFees = 0
	}
	writeJSON(w, http.StatusOK, sum)
}

func (h *Handler) getSettings(w http.ResponseWriter, r *http.Request) {
	st, err := h.store.GetSettings(r.Context())
	if err != nil {
		writeErr(w, err)
		return
	}
	if currentUser(r).Role != "OWNER" {
		st.BankInfo = ""
		st.AdminWhatsapp = ""
		st.GroupFee = 0
		st.PrivateFee = 0
		st.GroupPercent = 0
		st.PrivatePercent = 0
	}
	writeJSON(w, http.StatusOK, st)
}

func (h *Handler) updateSettings(w http.ResponseWriter, r *http.Request) {
	var in store.UpdateSettingsInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	st, err := h.store.UpdateSettings(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

// --- Students & Cycles ---

func (h *Handler) listStudents(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	teacherID := ""
	if u.Role == "TEACHER" {
		teacherID = u.ID
	}
	out, err := h.store.ListStudents(r.Context(), teacherID)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) getStudentDetail(w http.ResponseWriter, r *http.Request) {
	out, err := h.store.GetStudentDetail(r.Context(), currentUser(r), chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) createStudent(w http.ResponseWriter, r *http.Request) {
	var in store.StudentInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	st, err := h.store.CreateStudent(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, st)
}

func (h *Handler) updateStudent(w http.ResponseWriter, r *http.Request) {
	var in store.StudentInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	if err := h.store.UpdateStudent(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), in); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) listCycles(w http.ResponseWriter, r *http.Request) {
	studentID := r.URL.Query().Get("studentId")
	out, err := h.store.ListCycles(r.Context(), currentUser(r), studentID)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) createCycle(w http.ResponseWriter, r *http.Request) {
	var in store.CreateCycleInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	c, err := h.store.CreateCycle(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, c)
}

func (h *Handler) renewCycle(w http.ResponseWriter, r *http.Request) {
	var in store.RenewCycleInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	out, err := h.store.RenewCycle(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), in)
	if err != nil {
		writeErr(w, err)
		return
	}
	if currentUser(r).Role == "ADMIN" {
		out.Cycle.FeePerSession = 0
	}
	writeJSON(w, http.StatusCreated, out)
}

func (h *Handler) markCyclePaid(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Method    string `json:"method"`
		Reference string `json:"reference"`
	}
	_ = decodeJSON(r, &body)
	if err := h.store.MarkCyclePaid(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), body.Method, body.Reference); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// --- Classes & Packages ---

func (h *Handler) listClasses(w http.ResponseWriter, r *http.Request) {
	out, err := h.store.ListClasses(r.Context(), currentUser(r))
	if err != nil {
		writeErr(w, err)
		return
	}
	if currentUser(r).Role != "OWNER" {
		for i := range out {
			out[i].FeePerSession = 0
			for j := range out[i].Schedules {
				out[i].Schedules[j].FeeOverride = nil
			}
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) createClass(w http.ResponseWriter, r *http.Request) {
	var in store.ClassInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	isAdmin := currentUser(r).Role == "ADMIN"
	if isAdmin {
		// Admin tidak melihat honor: kelas buatannya memakai nominal pengaturan.
		st, err := h.store.GetSettings(r.Context())
		if err != nil {
			writeErr(w, err)
			return
		}
		in.FeePerSession = st.GroupFee
		for i := range in.Schedules {
			in.Schedules[i].FeeOverride = nil
		}
	}
	c, err := h.store.CreateClass(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	if isAdmin {
		c.FeePerSession = 0
	}
	writeJSON(w, http.StatusCreated, c)
}

func (h *Handler) listClassMembers(w http.ResponseWriter, r *http.Request) {
	out, err := h.store.ListClassMembers(r.Context(), currentUser(r), chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) addClassMember(w http.ResponseWriter, r *http.Request) {
	var body struct {
		StudentID string `json:"studentId"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	if err := h.store.AddClassMember(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), body.StudentID); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) addClassMembersBulk(w http.ResponseWriter, r *http.Request) {
	var body struct {
		StudentIDs []string `json:"studentIds"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	out, err := h.store.AddClassMembersBulk(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), body.StudentIDs)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) removeClassMember(w http.ResponseWriter, r *http.Request) {
	if err := h.store.RemoveClassMember(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), chi.URLParam(r, "studentId")); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) listPackages(w http.ResponseWriter, r *http.Request) {
	out, err := h.store.ListPackages(r.Context())
	if err != nil {
		writeErr(w, err)
		return
	}
	if currentUser(r).Role != "OWNER" {
		for i := range out {
			out[i].FeePerSession = 0
		}
	}
	if currentUser(r).Role == "TEACHER" {
		for i := range out {
			out[i].Price = 0
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) createPackage(w http.ResponseWriter, r *http.Request) {
	var in store.PackageInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	p, err := h.store.CreatePackage(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, p)
}

func (h *Handler) updatePackage(w http.ResponseWriter, r *http.Request) {
	var in store.PackageInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	p, err := h.store.UpdatePackage(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

// --- Lessons & Attendance ---

func (h *Handler) listLessons(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	teacherID := ""
	if u.Role == "TEACHER" {
		teacherID = u.ID
	}
	status := r.URL.Query().Get("status")
	out, err := h.store.ListLessons(r.Context(), teacherID, status)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) getLessonDetail(w http.ResponseWriter, r *http.Request) {
	out, err := h.store.GetLessonDetail(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, err)
		return
	}
	u := currentUser(r)
	if u.Role == "TEACHER" {
		for i := range out.Participants {
			out.Participants[i].GuardianPhone = ""
			// Status pembayaran tidak dikirim ke guru; UI memakai
			// attendanceLocked generik untuk peserta yang absennya ditahan.
			out.Participants[i].Paid = nil
		}
	}
	if u.Role == "TEACHER" && out.Lesson.TeacherID != u.ID {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "akses sesi hanya untuk guru pengampu"})
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) createLesson(w http.ResponseWriter, r *http.Request) {
	var in store.CreateLessonInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	out, err := h.store.CreateLesson(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (h *Handler) updateLesson(w http.ResponseWriter, r *http.Request) {
	var in store.UpdateLessonInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	warnings, err := h.store.UpdateLesson(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "warnings": warnings})
}

func (h *Handler) cancelLesson(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Reason string `json:"reason"`
	}
	_ = decodeJSON(r, &body)
	if err := h.store.CancelLesson(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), body.Reason); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) deleteLesson(w http.ResponseWriter, r *http.Request) {
	if err := h.store.DeleteLesson(r.Context(), currentUser(r).ID, chi.URLParam(r, "id")); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) holidayCancelLessons(w http.ResponseWriter, r *http.Request) {
	var in store.HolidayCancelInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	out, err := h.store.CancelLessonsByDateRange(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) addParticipant(w http.ResponseWriter, r *http.Request) {
	var body struct {
		CycleID  string  `json:"cycleId"`
		MakeupID *string `json:"makeupId"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	if err := h.store.AddParticipant(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), body.CycleID, body.MakeupID); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"status": "ok"})
}

func (h *Handler) duplicateLesson(w http.ResponseWriter, r *http.Request) {
	var body struct {
		StartsAt string `json:"startsAt"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	out, err := h.store.DuplicateLesson(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), body.StartsAt)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (h *Handler) listAvailability(w http.ResponseWriter, r *http.Request) {
	out, err := h.store.ListAvailability(r.Context(), currentUser(r))
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) setAvailability(w http.ResponseWriter, r *http.Request) {
	var in store.SetAvailabilityInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	out, err := h.store.SetAvailability(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) finalizeAttendance(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Entries         []store.AttendanceEntry `json:"entries"`
		ActualTeacherID string                  `json:"actualTeacherId"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	if err := h.store.FinalizeAttendance(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), body.Entries, body.ActualTeacherID); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// --- Reports ---

func (h *Handler) listReports(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	teacherID := ""
	if u.Role == "TEACHER" {
		teacherID = u.ID
	}
	status := r.URL.Query().Get("status")
	out, err := h.store.ListReports(r.Context(), teacherID, status)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) saveReport(w http.ResponseWriter, r *http.Request) {
	var in store.SaveReportInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	rep, err := h.store.SaveReport(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, rep)
}

func (h *Handler) copyClassTopic(w http.ResponseWriter, r *http.Request) {
	var body struct {
		LessonID string `json:"lessonId"`
		Topic    string `json:"topic"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	count, err := h.store.CopyClassTopic(r.Context(), currentUser(r).ID, body.LessonID, body.Topic)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"copied": count})
}

func (h *Handler) submitReport(w http.ResponseWriter, r *http.Request) {
	if err := h.store.SubmitReport(r.Context(), currentUser(r).ID, chi.URLParam(r, "id")); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) reviewReport(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Decision string `json:"decision"`
		Note     string `json:"note"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	if err := h.store.ReviewReport(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), body.Decision, body.Note); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) approveAllReports(w http.ResponseWriter, r *http.Request) {
	var body struct {
		LessonID string `json:"lessonId"`
	}
	_ = decodeJSON(r, &body)
	n, err := h.store.ApproveSubmittedReports(r.Context(), currentUser(r).ID, body.LessonID)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"approved": n})
}

// --- Fees & Payouts ---

func (h *Handler) listFees(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if u.Role == "ADMIN" {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "akses keuangan tidak tersedia untuk admin"})
		return
	}
	teacherID := ""
	if u.Role == "TEACHER" {
		teacherID = u.ID
	}
	out, err := h.store.ListFees(r.Context(), teacherID)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) listPayouts(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if u.Role == "ADMIN" {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "akses keuangan tidak tersedia untuk admin"})
		return
	}
	teacherID := ""
	if u.Role == "TEACHER" {
		teacherID = u.ID
	}
	out, err := h.store.ListPayouts(r.Context(), teacherID)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) createPayout(w http.ResponseWriter, r *http.Request) {
	var body struct {
		TeacherID string   `json:"teacherId"`
		Reference string   `json:"reference"`
		FeeIDs    []string `json:"feeIds"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	po, err := h.store.CreatePayout(r.Context(), currentUser(r).ID, body.TeacherID, body.Reference, body.FeeIDs)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, po)
}

// --- Parent Links, Portal, Audit & Backup ---

func (h *Handler) listParentLinks(w http.ResponseWriter, r *http.Request) {
	out, err := h.store.ListParentLinks(r.Context())
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) createParentLink(w http.ResponseWriter, r *http.Request) {
	rawToken, link, err := h.store.CreateParentLink(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"token": rawToken,
		"link":  link,
	})
}

func (h *Handler) rotateParentLink(w http.ResponseWriter, r *http.Request) {
	rawToken, link, err := h.store.RotateParentLink(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"token": rawToken,
		"link":  link,
	})
}

func (h *Handler) revokeParentLink(w http.ResponseWriter, r *http.Request) {
	if err := h.store.RevokeParentLink(r.Context(), currentUser(r).ID, chi.URLParam(r, "id")); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) getParentPortal(w http.ResponseWriter, r *http.Request) {
	data, err := h.store.GetParentPortalByToken(r.Context(), chi.URLParam(r, "token"))
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, data)
}

func (h *Handler) listNotifications(w http.ResponseWriter, r *http.Request) {
	out, err := h.store.ListNotifications(r.Context(), currentUser(r).ID, 30)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// readNotifications: {"ids": [...]} menandai yang dipilih, tanpa ids menandai semuanya.
func (h *Handler) readNotifications(w http.ResponseWriter, r *http.Request) {
	var body struct {
		IDs []string `json:"ids"`
	}
	_ = decodeJSON(r, &body)
	if err := h.store.MarkNotificationsRead(r.Context(), currentUser(r).ID, body.IDs); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) listAudit(w http.ResponseWriter, r *http.Request) {
	out, err := h.store.ListAuditEvents(r.Context(), 100)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) downloadBackup(w http.ResponseWriter, r *http.Request) {
	path, cleanup, err := h.store.CreateBackupSnapshot(r.Context())
	if err != nil {
		writeErr(w, err)
		return
	}
	defer cleanup()
	f, err := os.Open(path)
	if err != nil {
		writeErr(w, err)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		writeErr(w, err)
		return
	}
	w.Header().Set("Content-Disposition", `attachment; filename="bimbel-backup.db"`)
	w.Header().Set("Content-Type", "application/octet-stream")
	http.ServeContent(w, r, "bimbel-backup.db", info.ModTime(), f)
}

// --- Atomic endpoints ---

func (h *Handler) finishLesson(w http.ResponseWriter, r *http.Request) {
	var in store.FinishLessonInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	out, err := h.store.FinishLesson(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) wizardRegister(w http.ResponseWriter, r *http.Request) {
	var in store.WizardRegisterInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	isAdmin := currentUser(r).Role == "ADMIN"
	if isAdmin {
		// Paket manual (tanpa kelas/privat) tetap khusus pemilik.
		if in.Enrollment == nil {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "pilih kelas atau les privat untuk siswa ini"})
			return
		}
		in.Enrollment.FeePerSession = nil
	}
	out, err := h.store.WizardRegister(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	if isAdmin {
		out.Cycle.FeePerSession = 0
	}
	writeJSON(w, http.StatusCreated, out)
}

func (h *Handler) createCycleWithInvoice(w http.ResponseWriter, r *http.Request) {
	var in store.CycleWithInvoiceInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	out, err := h.store.CreateCycleWithInvoice(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

// --- Invoices ---

func (h *Handler) listInvoices(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	out, err := h.store.ListInvoices(r.Context(), status)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) createInvoice(w http.ResponseWriter, r *http.Request) {
	var in store.CreateInvoiceInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	inv, err := h.store.CreateInvoice(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, inv)
}

func (h *Handler) markInvoicePaid(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Method    string `json:"method"`
		Reference string `json:"reference"`
	}
	_ = decodeJSON(r, &body)
	if err := h.store.MarkInvoicePaid(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), body.Method, body.Reference); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) cancelInvoice(w http.ResponseWriter, r *http.Request) {
	if err := h.store.CancelInvoice(r.Context(), currentUser(r).ID, chi.URLParam(r, "id")); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) getInvoiceProof(w http.ResponseWriter, r *http.Request) {
	mimeType, data, err := h.store.GetInvoiceProof(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, err)
		return
	}
	w.Header().Set("Content-Type", mimeType)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}
