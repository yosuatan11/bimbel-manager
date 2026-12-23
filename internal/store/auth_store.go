package store

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"bimbel/internal/domain"

	"golang.org/x/crypto/bcrypt"
)

// Session lifetimes. Without "remember me" the browser drops the cookie when it
// closes; the short server-side limit covers browsers that restore sessions.
const (
	SessionTTL         = 24 * time.Hour
	RememberSessionTTL = 30 * 24 * time.Hour
)

func (s *SQLiteStore) checkRateLimit(ctx context.Context, key string, limit int, windowSec int64) error {
	now := time.Now().Unix()
	var count int
	var lastReq int64
	err := s.db.QueryRowContext(ctx, `SELECT count, last_request FROM rate_limits WHERE key = ?`, key).Scan(&count, &lastReq)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if errors.Is(err, sql.ErrNoRows) || now-lastReq > windowSec {
		_, err = s.db.ExecContext(ctx, `
			INSERT INTO rate_limits (key, count, last_request) VALUES (?, 1, ?)
			ON CONFLICT(key) DO UPDATE SET count = 1, last_request = excluded.last_request
		`, key, now)
		return err
	}
	if count >= limit {
		return domain.NewBusinessError("Terlalu banyak percobaan login. Silakan coba beberapa saat lagi.")
	}
	_, err = s.db.ExecContext(ctx, `UPDATE rate_limits SET count = count + 1, last_request = ? WHERE key = ?`, now, key)
	return err
}

func (s *SQLiteStore) clearRateLimit(ctx context.Context, key string) {
	_, _ = s.db.ExecContext(ctx, `DELETE FROM rate_limits WHERE key = ?`, key)
}

func (s *SQLiteStore) Login(ctx context.Context, email, password, ip, ua string, remember bool) (string, User, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" || password == "" {
		return "", User{}, domain.NewBusinessError("Email dan kata sandi wajib diisi.")
	}

	rlKey := "login:" + email + ":" + ip
	if err := s.checkRateLimit(ctx, rlKey, 8, 300); err != nil {
		_ = logAuditOn(s.db, "anonymous", "LOGIN_FAILED", email, "Login ditolak rate limit dari "+ip)
		return "", User{}, err
	}

	var u User
	var hash string
	var activeInt int
	err := s.db.QueryRowContext(ctx, `
		SELECT id, name, email, password_hash, role, active, phone, subjects, created_at, updated_at
		FROM users WHERE email = ?
	`, email).Scan(&u.ID, &u.Name, &u.Email, &hash, &u.Role, &activeInt, &u.Phone, &u.Subjects, &u.CreatedAt, &u.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		_ = logAuditOn(s.db, "anonymous", "LOGIN_FAILED", email, "Login gagal (email tidak dikenal) dari "+ip)
		return "", User{}, domain.NewBusinessError("Email atau kata sandi salah.")
	}
	if err != nil {
		return "", User{}, err
	}
	u.Active = activeInt == 1
	if !u.Active {
		_ = logAuditOn(s.db, u.ID, "LOGIN_FAILED", u.ID, "Login gagal (akun nonaktif) dari "+ip)
		return "", User{}, domain.NewBusinessError("Akun dinonaktifkan. Hubungi pemilik bimbel.")
	}
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)); err != nil {
		_ = logAuditOn(s.db, u.ID, "LOGIN_FAILED", u.ID, "Login gagal (kata sandi salah) dari "+ip)
		return "", User{}, domain.NewBusinessError("Email atau kata sandi salah.")
	}

	s.clearRateLimit(ctx, rlKey)

	tokenBytes := make([]byte, 32)
	if _, err := rand.Read(tokenBytes); err != nil {
		return "", User{}, err
	}
	token := hex.EncodeToString(tokenBytes)
	now := time.Now().UTC()
	ttl := SessionTTL
	if remember {
		ttl = RememberSessionTTL
	}
	expiresAt := now.Add(ttl).Format(time.RFC3339Nano)

	if _, err := s.db.ExecContext(ctx, `
		INSERT INTO auth_sessions (token, user_id, ip_address, user_agent, expires_at, created_at)
		VALUES (?, ?, ?, ?, ?, ?)
	`, hashToken(token), u.ID, ip, ua, expiresAt, now.Format(time.RFC3339Nano)); err != nil {
		return "", User{}, fmt.Errorf("create session: %w", err)
	}
	_ = logAuditOn(s.db, u.ID, "LOGIN", u.ID, "Login berhasil dari "+ip)
	return token, u, nil
}

func (s *SQLiteStore) GetSessionUser(ctx context.Context, token string) (User, error) {
	if token == "" {
		return User{}, errors.New("empty token")
	}
	var u User
	var activeInt int
	var expiresAtStr string
	err := s.db.QueryRowContext(ctx, `
		SELECT u.id, u.name, u.email, u.role, u.active, u.phone, u.subjects, u.created_at, u.updated_at, s.expires_at
		FROM auth_sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.token = ?
	`, hashToken(token)).Scan(&u.ID, &u.Name, &u.Email, &u.Role, &activeInt, &u.Phone, &u.Subjects, &u.CreatedAt, &u.UpdatedAt, &expiresAtStr)
	if err != nil {
		return User{}, err
	}
	u.Active = activeInt == 1
	if !u.Active {
		return User{}, errors.New("inactive user")
	}
	exp, err := parseTimeRFC3339(expiresAtStr)
	if err != nil || time.Now().UTC().After(exp) {
		_, _ = s.db.ExecContext(ctx, `DELETE FROM auth_sessions WHERE token = ?`, hashToken(token))
		return User{}, errors.New("session expired")
	}
	return u, nil
}

func (s *SQLiteStore) Logout(ctx context.Context, token string) error {
	if token == "" {
		return nil
	}
	var userID string
	_ = s.db.QueryRowContext(ctx, `SELECT user_id FROM auth_sessions WHERE token = ?`, hashToken(token)).Scan(&userID)
	_, err := s.db.ExecContext(ctx, `DELETE FROM auth_sessions WHERE token = ?`, hashToken(token))
	if err == nil && userID != "" {
		_ = logAuditOn(s.db, userID, "LOGOUT", userID, "Logout")
	}
	return err
}

func (s *SQLiteStore) ChangePassword(ctx context.Context, userID, currentPassword, newPassword, keepToken string) error {
	if len(newPassword) < 12 {
		return domain.NewBusinessError("Kata sandi baru minimal 12 karakter.")
	}
	var hash string
	if err := s.db.QueryRowContext(ctx, `SELECT password_hash FROM users WHERE id = ?`, userID).Scan(&hash); err != nil {
		return err
	}
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(currentPassword)); err != nil {
		return domain.NewBusinessError("Kata sandi lama tidak sesuai.")
	}
	newHash, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := tx.ExecContext(ctx, `UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`, string(newHash), nowUTC(), userID); err != nil {
		return err
	}
	// Revoke every other session of this user.
	if _, err := tx.ExecContext(ctx, `DELETE FROM auth_sessions WHERE user_id = ? AND token != ?`, userID, hashToken(keepToken)); err != nil {
		return err
	}
	if err := logAudit(tx, userID, "CHANGE_PASSWORD", userID, "Mengganti kata sandi; sesi lain dicabut"); err != nil {
		return err
	}
	return tx.Commit()
}

// ResetUserPassword lets the owner set a new password for a teacher or admin
// who is locked out. Every session of that account is revoked.
func (s *SQLiteStore) ResetUserPassword(ctx context.Context, actorID, id, newPassword string) error {
	if len(newPassword) < 12 {
		return domain.NewBusinessError("Kata sandi baru minimal 12 karakter.")
	}
	if len(newPassword) > 72 {
		return domain.NewBusinessError("Kata sandi baru maksimal 72 karakter.")
	}
	newHash, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	var name, email string
	err = tx.QueryRowContext(ctx, `SELECT name, email FROM users WHERE id = ? AND role IN ('TEACHER', 'ADMIN')`, id).Scan(&name, &email)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.NewBusinessError("Akun guru atau admin tidak ditemukan.")
	}
	if err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`, string(newHash), nowUTC(), id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM auth_sessions WHERE user_id = ?`, id); err != nil {
		return err
	}
	// Failed attempts with the forgotten password must not block the new one.
	prefix := "login:" + email + ":"
	if _, err := tx.ExecContext(ctx, `DELETE FROM rate_limits WHERE substr(key, 1, length(?)) = ?`, prefix, prefix); err != nil {
		return err
	}
	if err := logAudit(tx, actorID, "RESET_PASSWORD", id, "Mengatur ulang kata sandi "+name+"; semua sesinya dicabut"); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *SQLiteStore) ListUsers(ctx context.Context, actor User) ([]User, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, name, email, role, active, phone, subjects, created_at, updated_at
		FROM users ORDER BY role ASC, name ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []User
	for rows.Next() {
		var u User
		var activeInt int
		if err := rows.Scan(&u.ID, &u.Name, &u.Email, &u.Role, &activeInt, &u.Phone, &u.Subjects, &u.CreatedAt, &u.UpdatedAt); err != nil {
			return nil, err
		}
		u.Active = activeInt == 1
		if actor.Role != "OWNER" && u.ID != actor.ID {
			u.Email = ""
			u.Phone = ""
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

type CreateTeacherInput struct {
	Name     string `json:"name"`
	Email    string `json:"email"`
	Password string `json:"password"`
	Phone    string `json:"phone"`
	Subjects string `json:"subjects"`
	Role     string `json:"role"` // TEACHER (default) | ADMIN
}

func (s *SQLiteStore) CreateTeacher(ctx context.Context, actorID string, in CreateTeacherInput) (User, error) {
	in.Name = strings.TrimSpace(in.Name)
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))
	if in.Name == "" || in.Email == "" {
		return User{}, domain.NewBusinessError("Nama dan email guru wajib diisi.")
	}
	if len(in.Password) < 12 {
		return User{}, domain.NewBusinessError("Kata sandi guru minimal 12 karakter.")
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if err != nil {
		return User{}, err
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return User{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var exists int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM users WHERE email = ?`, in.Email).Scan(&exists); err != nil {
		return User{}, err
	}
	if exists > 0 {
		return User{}, domain.NewBusinessError("Email sudah terdaftar.")
	}

	role := "TEACHER"
	if strings.EqualFold(strings.TrimSpace(in.Role), "ADMIN") {
		role = "ADMIN"
	}
	id := newID()
	now := nowUTC()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO users (id, name, email, password_hash, role, active, phone, subjects, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
	`, id, in.Name, in.Email, string(hash), role, strings.TrimSpace(in.Phone), strings.TrimSpace(in.Subjects), now, now); err != nil {
		return User{}, err
	}
	if err := logAudit(tx, actorID, "CREATE_TEACHER", id, "Menambah "+role+" "+in.Name); err != nil {
		return User{}, err
	}
	if err := tx.Commit(); err != nil {
		return User{}, err
	}

	return User{
		ID: id, Name: in.Name, Email: in.Email, Role: role, Active: true,
		Phone: strings.TrimSpace(in.Phone), Subjects: strings.TrimSpace(in.Subjects),
		CreatedAt: now, UpdatedAt: now,
	}, nil
}

type UpdateTeacherInput struct {
	Name     string `json:"name"`
	Phone    string `json:"phone"`
	Subjects string `json:"subjects"`
	Active   bool   `json:"active"`
}

func (s *SQLiteStore) UpdateTeacher(ctx context.Context, actorID, id string, in UpdateTeacherInput) error {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return domain.NewBusinessError("Nama guru wajib diisi.")
	}
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	activeInt := 0
	if in.Active {
		activeInt = 1
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE users SET name = ?, phone = ?, subjects = ?, active = ?, updated_at = ?
		WHERE id = ? AND role IN ('TEACHER', 'ADMIN')
	`, in.Name, strings.TrimSpace(in.Phone), strings.TrimSpace(in.Subjects), activeInt, nowUTC(), id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return domain.NewBusinessError("Guru tidak ditemukan.")
	}
	if !in.Active {
		_, _ = tx.ExecContext(ctx, `DELETE FROM auth_sessions WHERE user_id = ?`, id)
	}
	if err := logAudit(tx, actorID, "UPDATE_TEACHER", id, "Memperbarui data guru "+in.Name); err != nil {
		return err
	}
	return tx.Commit()
}
