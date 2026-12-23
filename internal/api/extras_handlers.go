package api

import (
	"net/http"

	"bimbel/internal/store"

	"github.com/go-chi/chi/v5"
)

func (h *Handler) listAnnouncements(w http.ResponseWriter, r *http.Request) {
	out, err := h.store.ListAnnouncements(r.Context(), false)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) createAnnouncement(w http.ResponseWriter, r *http.Request) {
	var in store.CreateAnnouncementInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	out, err := h.store.CreateAnnouncement(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (h *Handler) deleteAnnouncement(w http.ResponseWriter, r *http.Request) {
	if err := h.store.DeleteAnnouncement(r.Context(), currentUser(r).ID, chi.URLParam(r, "id")); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) listExamScores(w http.ResponseWriter, r *http.Request) {
	out, err := h.store.ListExamScores(r.Context(), currentUser(r), r.URL.Query().Get("studentId"))
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) createExamScore(w http.ResponseWriter, r *http.Request) {
	var in store.CreateExamScoreInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	out, err := h.store.CreateExamScore(r.Context(), currentUser(r), in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (h *Handler) approveExamScore(w http.ResponseWriter, r *http.Request) {
	if err := h.store.ApproveExamScore(r.Context(), currentUser(r).ID, chi.URLParam(r, "id")); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) deleteExamScore(w http.ResponseWriter, r *http.Request) {
	if err := h.store.DeleteExamScore(r.Context(), currentUser(r).ID, chi.URLParam(r, "id")); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
