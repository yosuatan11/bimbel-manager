package api

import (
	"net/http"

	"bimbel/internal/store"

	"github.com/go-chi/chi/v5"
)

func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Email    string `json:"email"`
		Password string `json:"password"`
		Remember bool   `json:"remember"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	token, user, err := h.store.Login(r.Context(), body.Email, body.Password, clientIP(r), r.UserAgent(), body.Remember)
	if err != nil {
		writeErr(w, err)
		return
	}
	maxAge := 0 // session cookie: gone when the browser closes
	if body.Remember {
		maxAge = int(store.RememberSessionTTL.Seconds())
	}
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		Secure:   isHTTPS(r),
		SameSite: http.SameSiteLaxMode,
		MaxAge:   maxAge,
	})
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func (h *Handler) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(sessionCookieName); err == nil && c.Value != "" {
		_ = h.store.Logout(r.Context(), c.Value)
	}
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   isHTTPS(r),
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
	})
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) me(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"user": currentUser(r)})
}

func (h *Handler) changePassword(w http.ResponseWriter, r *http.Request) {
	var body struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	keepToken := ""
	if c, err := r.Cookie(sessionCookieName); err == nil {
		keepToken = c.Value
	}
	if err := h.store.ChangePassword(r.Context(), currentUser(r).ID, body.CurrentPassword, body.NewPassword, keepToken); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) listUsers(w http.ResponseWriter, r *http.Request) {
	users, err := h.store.ListUsers(r.Context(), currentUser(r))
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, users)
}

func (h *Handler) createTeacher(w http.ResponseWriter, r *http.Request) {
	var in store.CreateTeacherInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	u, err := h.store.CreateTeacher(r.Context(), currentUser(r).ID, in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, u)
}

func (h *Handler) updateTeacher(w http.ResponseWriter, r *http.Request) {
	var in store.UpdateTeacherInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	if err := h.store.UpdateTeacher(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), in); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) resetUserPassword(w http.ResponseWriter, r *http.Request) {
	var body struct {
		NewPassword string `json:"newPassword"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	if err := h.store.ResetUserPassword(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), body.NewPassword); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) transferTeacherLessons(w http.ResponseWriter, r *http.Request) {
	var in store.TransferLessonsInput
	if err := decodeJSON(r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format permintaan tidak valid"})
		return
	}
	n, err := h.store.TransferTeacherLessons(r.Context(), currentUser(r).ID, chi.URLParam(r, "id"), in)
	if err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"transferred": n})
}
