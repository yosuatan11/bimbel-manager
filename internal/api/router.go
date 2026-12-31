package api

import (
	"context"
	"encoding/json"
	"log"
	"net"
	"net/http"
	"strings"
	"time"

	"bimbel/internal/domain"
	"bimbel/internal/store"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

const sessionCookieName = "bimbel_session"

type ctxKey string

const userCtxKey ctxKey = "auth_user"

type Handler struct {
	store *store.SQLiteStore
}

func NewRouter(s *store.SQLiteStore) http.Handler {
	h := &Handler{store: s}

	r := chi.NewRouter()
	r.Use(middleware.Recoverer)
	r.Use(requestTimingLog)
	// NOTE: middleware.RealIP is intentionally not used; it trusts forwarded
	// headers from any peer, which would let clients spoof the rate-limit IP.
	// clientIP() below only honors X-Forwarded-For from a loopback peer
	// (the local nginx reverse proxy).

	r.Get("/p/{token}", h.renderParentPortal)
	r.Post("/p/{token}/invoices/{invoiceId}/proof", h.uploadParentInvoiceProof)

	r.Route("/api", func(r chi.Router) {
		r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
			writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
		})

		// Public parent portal & auth endpoints
		r.Get("/p/{token}", h.getParentPortal)
		r.Post("/auth/login", h.login)
		r.Post("/auth/logout", h.logout)

		r.Group(func(r chi.Router) {
			r.Use(h.requireAuth)

			r.Get("/auth/me", h.me)
			r.Put("/auth/password", h.changePassword)

			r.Get("/dashboard", h.getDashboard)
			r.Get("/notifications", h.listNotifications)
			r.Post("/notifications/read", h.readNotifications)
			r.Get("/settings", h.getSettings)

			// Teachers (read for all auth users, write for OWNER)
			r.Get("/users", h.listUsers)
			r.With(h.requireOwner).Post("/users", h.createTeacher)
			r.With(h.requireOwner).Put("/users/{id}", h.updateTeacher)
			r.With(h.requireOwner).Put("/users/{id}/password", h.resetUserPassword)
			r.With(h.requireOwner).Post("/users/{id}/transfer-lessons", h.transferTeacherLessons)

			// Students & Cycles
			r.Get("/students", h.listStudents)
			r.Get("/students/{id}", h.getStudentDetail)
			r.With(h.requireStaff).Post("/students", h.createStudent)
			r.With(h.requireStaff).Post("/students/trial", h.createTrialStudent)
			r.With(h.requireStaff).Put("/students/{id}", h.updateStudent)
			r.Get("/cycles", h.listCycles)
			r.With(h.requireOwner).Post("/cycles", h.createCycle)
			r.With(h.requireOwner).Post("/cycles/with-invoice", h.createCycleWithInvoice)
			r.With(h.requireStaff).Post("/wizard/register", h.wizardRegister)
			r.With(h.requireOwner).Post("/cycles/{id}/pay", h.markCyclePaid)
			r.With(h.requireStaff).Post("/cycles/{id}/renew", h.renewCycle)
			r.With(h.requireStaff).Post("/cycles/{id}/status", h.updateCycleStatus)
			r.With(h.requireOwner).Post("/cycles/{id}/refund-paid", h.markRefundPaid)
			r.With(h.requireStaff).Get("/makeups", h.listMakeups)
			r.With(h.requireStaff).Post("/makeups/{id}/schedule", h.scheduleMakeup)
			r.With(h.requireStaff).Post("/cycles/{id}/transfer-class", h.transferCycleClass)
			r.With(h.requireStaff).Post("/enrollments", h.enrollStudent)

			// Classes & Packages
			r.Get("/classes", h.listClasses)
			r.With(h.requireStaff).Post("/classes", h.createClass)
			r.With(h.requireStaff).Post("/classes/{id}/schedules", h.addClassSchedule)
			r.With(h.requireStaff).Put("/classes/{id}/schedules/{scheduleId}", h.updateClassSchedule)
			r.With(h.requireStaff).Delete("/classes/{id}/schedules/{scheduleId}", h.deleteClassSchedule)
			r.With(h.requireStaff).Post("/classes/{id}/renew-all", h.renewClassCycles)
			r.Get("/classes/{id}/members", h.listClassMembers)
			r.With(h.requireStaff).Post("/classes/{id}/members", h.addClassMember)
			r.With(h.requireStaff).Post("/classes/{id}/members/bulk", h.addClassMembersBulk)
			r.With(h.requireStaff).Delete("/classes/{id}/members/{studentId}", h.removeClassMember)
			r.Get("/packages", h.listPackages)
			r.With(h.requireOwner).Post("/packages", h.createPackage)
			r.With(h.requireOwner).Put("/packages/{id}", h.updatePackage)

			// Lessons & Attendance
			r.Get("/lessons", h.listLessons)
			r.Get("/lessons/{id}", h.getLessonDetail)
			r.With(h.requireStaff).Post("/lessons", h.createLesson)
			r.With(h.requireStaff).Post("/lessons/holiday", h.holidayCancelLessons)
			r.With(h.requireStaff).Put("/lessons/{id}", h.updateLesson)
			r.With(h.requireStaff).Post("/lessons/{id}/cancel", h.cancelLesson)
			r.With(h.requireStaff).Delete("/lessons/{id}", h.deleteLesson)
			r.With(h.requireStaff).Post("/lessons/{id}/participants", h.addParticipant)
			r.With(h.requireStaff).Post("/lessons/{id}/duplicate", h.duplicateLesson)

			// Teacher availability (jadwal kosong): teacher sets own, owner/admin any.
			r.Get("/availability", h.listAvailability)
			r.Put("/availability", h.setAvailability)
			r.Post("/lessons/{id}/attendance", h.finalizeAttendance)
			r.Post("/lessons/{id}/finish", h.finishLesson)

			// Reports
			r.Get("/reports", h.listReports)
			r.Post("/reports", h.saveReport)
			r.Post("/reports/copy-topic", h.copyClassTopic)
			r.Post("/reports/{id}/submit", h.submitReport)
			r.With(h.requireStaff).Post("/reports/{id}/review", h.reviewReport)
			r.With(h.requireStaff).Post("/reports/approve-all", h.approveAllReports)

			// Fees, Payouts & Invoices
			r.Get("/fees", h.listFees)
			r.Get("/payouts", h.listPayouts)
			r.With(h.requireOwner).Post("/payouts", h.createPayout)
			r.With(h.requireOwner).Get("/invoices", h.listInvoices)
			r.With(h.requireOwner).Post("/invoices", h.createInvoice)
			r.With(h.requireOwner).Post("/invoices/{id}/pay", h.markInvoicePaid)
			r.With(h.requireOwner).Post("/invoices/{id}/cancel", h.cancelInvoice)
			r.With(h.requireOwner).Get("/invoices/{id}/proof", h.getInvoiceProof)

			// Parent Links (Staff), Settings, Audit & Backup (OWNER only)
			r.With(h.requireOwner).Put("/settings", h.updateSettings)
			r.With(h.requireStaff).Get("/parent-links", h.listParentLinks)
			r.With(h.requireStaff).Post("/students/{id}/parent-links", h.createParentLink)
			r.With(h.requireStaff).Post("/students/{id}/parent-link/rotate", h.rotateParentLink)
			r.With(h.requireStaff).Post("/parent-links/{id}/revoke", h.revokeParentLink)
			r.With(h.requireOwner).Get("/audit", h.listAudit)
			r.With(h.requireOwner).Get("/backup", h.downloadBackup)
			r.With(h.requireOwner).Get("/export/students", h.exportStudents)
			r.With(h.requireOwner).Get("/export/invoices", h.exportInvoices)
			r.With(h.requireOwner).Get("/export/fees", h.exportFees)

			r.Get("/announcements", h.listAnnouncements)
			r.With(h.requireStaff).Post("/announcements", h.createAnnouncement)
			r.With(h.requireStaff).Delete("/announcements/{id}", h.deleteAnnouncement)

			r.Get("/exam-scores", h.listExamScores)
			r.Post("/exam-scores", h.createExamScore)
			r.With(h.requireStaff).Post("/exam-scores/{id}/approve", h.approveExamScore)
			r.With(h.requireStaff).Delete("/exam-scores/{id}", h.deleteExamScore)
		})
	})

	return r
}

func (h *Handler) requireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(sessionCookieName)
		if err != nil || c.Value == "" {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "silakan login terlebih dahulu"})
			return
		}
		u, err := h.store.GetSessionUser(r.Context(), c.Value)
		if err != nil {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "sesi berakhir, silakan login ulang"})
			return
		}
		ctx := context.WithValue(r.Context(), userCtxKey, u)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (h *Handler) requireOwner(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r)
		if u.Role != "OWNER" {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "akses hanya untuk pemilik bimbel"})
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (h *Handler) requireStaff(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r)
		if u.Role != "OWNER" && u.Role != "ADMIN" {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "akses hanya untuk pemilik atau admin"})
			return
		}
		next.ServeHTTP(w, r)
	})
}

func currentUser(r *http.Request) store.User {
	u, _ := r.Context().Value(userCtxKey).(store.User)
	return u
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, err error) {
	if domain.IsForbiddenError(err) {
		log.Printf("err 403 %s", err.Error())
		writeJSON(w, http.StatusForbidden, map[string]string{"error": err.Error()})
		return
	}
	if domain.IsBusinessError(err) {
		log.Printf("err 400 %s", err.Error())
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	// Do not leak internal error details (SQL, paths) to clients.
	log.Printf("err 500 %v", err)
	writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "terjadi kesalahan pada server, silakan coba lagi"})
}

const maxJSONBody = 1 << 20 // 1 MiB

func decodeJSON(r *http.Request, dst any) error {
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, maxJSONBody))
	dec.DisallowUnknownFields()
	return dec.Decode(dst)
}

// clientIP returns the peer IP. X-Forwarded-For is honored only when the
// direct peer is loopback (local nginx); in that case the LAST entry is used
// because nginx appends the address it actually saw, so earlier entries may
// be client-spoofed.
func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	ip := net.ParseIP(host)
	if ip != nil && ip.IsLoopback() {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			parts := strings.Split(xff, ",")
			last := strings.TrimSpace(parts[len(parts)-1])
			if parsed := net.ParseIP(last); parsed != nil {
				return last
			}
		}
	}
	return host
}

// isHTTPS reports whether the request arrived over HTTPS, directly or via
// the loopback nginx proxy (X-Forwarded-Proto).
func isHTTPS(r *http.Request) bool {
	if r.TLS != nil {
		return true
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
		return strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
	}
	return false
}

// requestTimingLog mencatat durasi request mutasi (POST/PUT/DELETE) dan
// request apa pun yang lambat (>300ms) ke log server, supaya keluhan
// "save lambat" bisa dilacak dari log container. Path parent portal
// disamarkan agar token tidak masuk log.
type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

func requestTimingLog(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(rec, r)
		dur := time.Since(start)
		isMutation := r.Method != http.MethodGet && r.Method != http.MethodHead
		if isMutation || dur > 300*time.Millisecond {
			path := r.URL.Path
			if strings.HasPrefix(path, "/p/") || strings.HasPrefix(path, "/api/p/") {
				path = "/p/[token]"
			}
			log.Printf("req %s %s %d %dms", r.Method, path, rec.status, dur.Milliseconds())
		}
	})
}
