package api

import (
	"net/http"

	"bimbel/internal/store"

	"github.com/go-chi/chi/v5"
)

func (h *Handler) addClassSchedule(w http.ResponseWriter, r *http.Request) {
	var in store.CreateClassScheduleInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	sch, warnings, err := h.store.AddClassSchedule(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"schedule": sch, "warnings": warnings})
}

func (h *Handler) deleteClassSchedule(w http.ResponseWriter, r *http.Request) {
	if err := h.store.DeleteClassSchedule(r.Context(), currentUser(r).ID, chi.URLParam(r, "scheduleId")); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) renewClassCycles(w http.ResponseWriter, r *http.Request) {
	n, err := h.store.RenewClassCycles(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"renewed": n})
}

func (h *Handler) enrollStudent(w http.ResponseWriter, r *http.Request) {
	var in store.EnrollStudentInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	res, err := h.store.EnrollStudent(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, res)
}

func (h *Handler) updateCycleStatus(w http.ResponseWriter, r *http.Request) {
	var in store.CycleStatusInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	res, err := h.store.UpdateCycleStatus(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *Handler) createTrialStudent(w http.ResponseWriter, r *http.Request) {
	var in store.TrialStudentInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	res, err := h.store.CreateTrialStudent(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, res)
}

func (h *Handler) transferCycleClass(w http.ResponseWriter, r *http.Request) {
	var in store.TransferCycleClassInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	remaining, err := h.store.TransferCycleClass(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"remainingSlots": remaining})
}
