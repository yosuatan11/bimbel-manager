package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"bimbel/internal/store"
)

func TestRememberMeAndPasswordReset(t *testing.T) {
	const ownerPass, oldPass, newPass = "owner-password-123", "teacher-password-1", "teacher-password-2"
	t.Setenv("OWNER_PASSWORD", ownerPass)
	t.Setenv("PARENT_LINK_SECRET", "test-parent-link-secret-0123456789")
	st, err := store.NewSQLiteStore(filepath.Join(t.TempDir(), "login.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	srv := httptest.NewServer(NewRouter(st))
	defer srv.Close()

	cookieAge := func(remember bool) int {
		t.Helper()
		b, _ := json.Marshal(map[string]any{"email": "owner@bimbel.local", "password": ownerPass, "remember": remember})
		resp, err := http.Post(srv.URL+"/api/auth/login", "application/json", bytes.NewReader(b))
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK || len(resp.Cookies()) != 1 {
			t.Fatalf("login status=%d cookies=%d", resp.StatusCode, len(resp.Cookies()))
		}
		return resp.Cookies()[0].MaxAge
	}
	if got := cookieAge(false); got != 0 {
		t.Fatalf("without remember: MaxAge=%d, want a session cookie", got)
	}
	if got := cookieAge(true); got != 30*24*3600 {
		t.Fatalf("with remember: MaxAge=%d, want 30 days", got)
	}

	login := func(c *apiClient, email, pass string) int {
		code, _ := c.do("POST", "/api/auth/login", map[string]string{"email": email, "password": pass})
		return code
	}
	owner, teacher := newClient(t, srv.URL), newClient(t, srv.URL)
	if code := login(owner, "owner@bimbel.local", ownerPass); code != http.StatusOK {
		t.Fatalf("owner login=%d", code)
	}
	code, body := owner.do("POST", "/api/users", map[string]string{"name": "Sari", "email": "sari@test.local", "password": oldPass})
	if code != http.StatusCreated {
		t.Fatalf("create teacher=%d %s", code, body)
	}
	var u, me store.User
	if err := json.Unmarshal(body, &u); err != nil {
		t.Fatal(err)
	}
	if code := login(teacher, u.Email, oldPass); code != http.StatusOK {
		t.Fatalf("teacher login=%d", code)
	}
	path := "/api/users/" + u.ID + "/password"
	if code, _ := teacher.do("PUT", path, map[string]string{"newPassword": newPass}); code != http.StatusForbidden {
		t.Fatalf("teacher reset=%d, want 403", code)
	}
	if code, _ := owner.do("PUT", path, map[string]string{"newPassword": "pendek"}); code == http.StatusOK {
		t.Fatal("short password accepted")
	}
	_, body = owner.do("GET", "/api/auth/me", nil)
	var wrap struct{ User *store.User }
	wrap.User = &me
	if err := json.Unmarshal(body, &wrap); err != nil || me.ID == "" {
		t.Fatalf("me: %v %s", err, body)
	}
	if code, _ := owner.do("PUT", "/api/users/"+me.ID+"/password", map[string]string{"newPassword": newPass}); code == http.StatusOK {
		t.Fatal("owner account must not be resettable here")
	}

	// Lock the account out with wrong attempts from another device.
	other := newClient(t, srv.URL)
	for i := 0; i < 9; i++ {
		login(other, u.Email, "salah-salah-salah")
	}
	if code, body := owner.do("PUT", path, map[string]string{"newPassword": newPass}); code != http.StatusOK {
		t.Fatalf("reset=%d %s", code, body)
	}
	if code, _ := teacher.do("GET", "/api/auth/me", nil); code != http.StatusUnauthorized {
		t.Fatalf("old session after reset=%d, want 401", code)
	}
	if code := login(other, u.Email, oldPass); code == http.StatusOK {
		t.Fatal("old password still works")
	}
	if code := login(other, u.Email, newPass); code != http.StatusOK {
		t.Fatalf("new password login=%d", code)
	}
}
