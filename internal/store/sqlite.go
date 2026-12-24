package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"fmt"
	"os"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"
	_ "modernc.org/sqlite"
)

type SQLiteStore struct {
	db     *sql.DB
	dbPath string
}

func NewSQLiteStore(dbPath string) (*SQLiteStore, error) {
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	db.SetMaxOpenConns(1)

	pragmas := []string{
		"PRAGMA journal_mode=WAL;",
		"PRAGMA synchronous=NORMAL;",
		"PRAGMA foreign_keys=ON;",
		"PRAGMA busy_timeout=5000;",
	}
	for _, p := range pragmas {
		if _, err := db.Exec(p); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("exec pragma %q: %w", p, err)
		}
	}

	s := &SQLiteStore{db: db, dbPath: dbPath}
	if err := s.migrate(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	if err := s.seedDefaults(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("seed: %w", err)
	}
	return s, nil
}

// CreateBackupSnapshot writes a consistent snapshot via VACUUM INTO to a
// temp file. Caller must call cleanup after serving.
func (s *SQLiteStore) CreateBackupSnapshot(ctx context.Context) (path string, cleanup func(), err error) {
	f, err := os.CreateTemp("", "bimbel-backup-*.db")
	if err != nil {
		return "", nil, err
	}
	path = f.Name()
	_ = f.Close()
	// VACUUM INTO requires the target file to not exist.
	if err := os.Remove(path); err != nil {
		return "", nil, err
	}
	cleanup = func() { _ = os.Remove(path) }
	escaped := strings.ReplaceAll(path, "'", "''")
	if _, err := s.db.ExecContext(ctx, "VACUUM INTO '"+escaped+"'"); err != nil {
		cleanup()
		return "", nil, fmt.Errorf("vacuum into backup: %w", err)
	}
	return path, cleanup, nil
}

func (s *SQLiteStore) Close() error {
	return s.db.Close()
}

func (s *SQLiteStore) DB() *sql.DB {
	return s.db
}

func newID() string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func nowUTC() string {
	return time.Now().UTC().Format(time.RFC3339Nano)
}

func (s *SQLiteStore) migrate() error {
	const schema = `
CREATE TABLE IF NOT EXISTS users (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	email TEXT NOT NULL UNIQUE,
	password_hash TEXT NOT NULL,
	role TEXT NOT NULL DEFAULT 'TEACHER' CHECK (role IN ('OWNER', 'ADMIN', 'TEACHER')),
	active INTEGER NOT NULL DEFAULT 1,
	phone TEXT NOT NULL DEFAULT '',
	subjects TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_sessions (
	token TEXT PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	ip_address TEXT NOT NULL DEFAULT '',
	user_agent TEXT NOT NULL DEFAULT '',
	expires_at TEXT NOT NULL,
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);

CREATE TABLE IF NOT EXISTS rate_limits (
	key TEXT PRIMARY KEY,
	count INTEGER NOT NULL DEFAULT 0,
	last_request INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL DEFAULT 'Bimbel Agape',
	group_percent INTEGER NOT NULL DEFAULT 30,
	private_percent INTEGER NOT NULL DEFAULT 70,
	group_fee INTEGER NOT NULL DEFAULT 0,
	private_fee INTEGER NOT NULL DEFAULT 0,
	max_makeups INTEGER,
	min_notice_hours INTEGER,
	link_days INTEGER,
	duration_minutes INTEGER,
	makeup_absence_policy TEXT,
	bank_info TEXT NOT NULL DEFAULT '',
	admin_whatsapp TEXT NOT NULL DEFAULT '',
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS students (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	level TEXT NOT NULL,
	school TEXT NOT NULL DEFAULT '',
	guardian_name TEXT NOT NULL,
	guardian_phone TEXT NOT NULL,
	address TEXT NOT NULL DEFAULT '',
	notes TEXT NOT NULL DEFAULT '',
	active INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS class_groups (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	subject TEXT NOT NULL,
	service TEXT NOT NULL CHECK (service IN ('GROUP', 'PRIVATE')),
	location TEXT NOT NULL,
	active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS memberships (
	id TEXT PRIMARY KEY,
	class_id TEXT NOT NULL REFERENCES class_groups(id) ON DELETE CASCADE,
	student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
	active INTEGER NOT NULL DEFAULT 1,
	UNIQUE (class_id, student_id)
);

CREATE TABLE IF NOT EXISTS package_templates (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	service TEXT NOT NULL CHECK (service IN ('GROUP', 'PRIVATE')),
	price INTEGER NOT NULL CHECK (price >= 0),
	total INTEGER NOT NULL CHECK (total >= 1),
	fee_per_session INTEGER NOT NULL DEFAULT 0,
	active INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cycles (
	id TEXT PRIMARY KEY,
	student_id TEXT NOT NULL REFERENCES students(id),
	name TEXT NOT NULL,
	service TEXT NOT NULL CHECK (service IN ('GROUP', 'PRIVATE')),
	price INTEGER NOT NULL CHECK (price >= 0),
	total INTEGER NOT NULL CHECK (total >= 1),
	teacher_percent INTEGER NOT NULL CHECK (teacher_percent >= 0 AND teacher_percent <= 100),
	fee_per_session INTEGER NOT NULL DEFAULT 0,
	max_makeups INTEGER NOT NULL CHECK (max_makeups >= 0),
	min_notice_hours INTEGER NOT NULL CHECK (min_notice_hours >= 0),
	makeup_absence_policy TEXT NOT NULL CHECK (makeup_absence_policy IN ('REOPEN', 'FORFEIT')),
	starts_at TEXT NOT NULL,
	paid_at TEXT,
	payment_method TEXT NOT NULL DEFAULT '',
	payment_reference TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cycles_student ON cycles(student_id);

CREATE TABLE IF NOT EXISTS slots (
	id TEXT PRIMARY KEY,
	cycle_id TEXT NOT NULL REFERENCES cycles(id) ON DELETE CASCADE,
	number INTEGER NOT NULL CHECK (number >= 1),
	fee_amount INTEGER NOT NULL CHECK (fee_amount >= 0),
	consumed_at TEXT,
	UNIQUE (cycle_id, number)
);

CREATE TABLE IF NOT EXISTS lessons (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	class_id TEXT REFERENCES class_groups(id),
	teacher_id TEXT NOT NULL REFERENCES users(id),
	starts_at TEXT NOT NULL,
	ends_at TEXT NOT NULL,
	location TEXT NOT NULL,
	series_id TEXT,
	status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'COMPLETED', 'CANCELLED')),
	cancellation_reason TEXT,
	version INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lessons_teacher_start ON lessons(teacher_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_lessons_series ON lessons(series_id);

CREATE TABLE IF NOT EXISTS makeups (
	id TEXT PRIMARY KEY,
	slot_id TEXT NOT NULL UNIQUE REFERENCES slots(id) ON DELETE CASCADE,
	status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'COMPLETED', 'FORFEITED')),
	granted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS participations (
	id TEXT PRIMARY KEY,
	lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
	cycle_id TEXT NOT NULL REFERENCES cycles(id),
	attendance TEXT CHECK (attendance IN ('PRESENT', 'ABSENT')),
	notified_at TEXT,
	absence_reason TEXT NOT NULL DEFAULT '',
	origin_slot_id TEXT UNIQUE REFERENCES slots(id),
	makeup_id TEXT REFERENCES makeups(id),
	UNIQUE (lesson_id, cycle_id)
);
CREATE INDEX IF NOT EXISTS idx_participations_makeup ON participations(makeup_id);

CREATE TABLE IF NOT EXISTS reports (
	id TEXT PRIMARY KEY,
	participation_id TEXT NOT NULL REFERENCES participations(id) ON DELETE CASCADE,
	author_id TEXT NOT NULL REFERENCES users(id),
	version INTEGER NOT NULL,
	status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'REVISION', 'APPROVED')),
	topic TEXT NOT NULL,
	understanding TEXT NOT NULL,
	progress TEXT NOT NULL,
	difficulty TEXT NOT NULL,
	next_steps TEXT NOT NULL,
	review_note TEXT NOT NULL DEFAULT '',
	reviewed_by TEXT,
	approved_at TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	UNIQUE (participation_id, version)
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);

CREATE TABLE IF NOT EXISTS payouts (
	id TEXT PRIMARY KEY,
	teacher_id TEXT NOT NULL REFERENCES users(id),
	amount INTEGER NOT NULL CHECK (amount >= 0),
	paid_at TEXT NOT NULL,
	reference TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fees (
	id TEXT PRIMARY KEY,
	slot_id TEXT NOT NULL UNIQUE REFERENCES slots(id),
	participation_id TEXT NOT NULL UNIQUE REFERENCES participations(id),
	teacher_id TEXT NOT NULL REFERENCES users(id),
	amount INTEGER NOT NULL CHECK (amount >= 0),
	earned_at TEXT NOT NULL,
	payout_id TEXT REFERENCES payouts(id)
);
CREATE INDEX IF NOT EXISTS idx_fees_teacher_earned ON fees(teacher_id, earned_at);

CREATE TABLE IF NOT EXISTS parent_links (
	id TEXT PRIMARY KEY,
	student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
	token_hash TEXT NOT NULL UNIQUE,
	token_raw TEXT NOT NULL DEFAULT '',
	version INTEGER NOT NULL DEFAULT 1,
	expires_at TEXT NOT NULL,
	revoked_at TEXT,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
	id TEXT PRIMARY KEY,
	actor_id TEXT NOT NULL,
	action TEXT NOT NULL,
	entity_id TEXT NOT NULL,
	detail TEXT NOT NULL,
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_entity_created ON audit_events(entity_id, created_at);

CREATE TABLE IF NOT EXISTS invoices (
	id TEXT PRIMARY KEY,
	invoice_no TEXT NOT NULL UNIQUE,
	cycle_id TEXT NOT NULL REFERENCES cycles(id) ON DELETE CASCADE,
	student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
	amount INTEGER NOT NULL CHECK (amount >= 0),
	due_date TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (status IN ('UNPAID', 'PAID', 'CANCELLED')),
	payment_info TEXT NOT NULL DEFAULT '',
	notes TEXT NOT NULL DEFAULT '',
	paid_at TEXT,
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_invoices_student ON invoices(student_id);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);

CREATE TABLE IF NOT EXISTS teacher_availability (
	id TEXT PRIMARY KEY,
	teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
	start_time TEXT NOT NULL,
	end_time TEXT NOT NULL,
	note TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_teacher_availability_teacher ON teacher_availability(teacher_id, day_of_week, start_time);

CREATE TABLE IF NOT EXISTS announcements (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	body TEXT NOT NULL,
	active INTEGER NOT NULL DEFAULT 1,
	created_by TEXT NOT NULL REFERENCES users(id),
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exam_scores (
	id TEXT PRIMARY KEY,
	student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
	exam_type TEXT NOT NULL CHECK (exam_type IN ('ULANGAN', 'UTS', 'UAS', 'TRY_OUT')),
	subject TEXT NOT NULL,
	score INTEGER NOT NULL CHECK (score >= 0 AND score <= 100),
	exam_date TEXT NOT NULL,
	note TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED')),
	author_id TEXT NOT NULL REFERENCES users(id),
	reviewed_by TEXT REFERENCES users(id),
	approved_at TEXT,
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_exam_scores_student ON exam_scores(student_id, exam_date DESC);

CREATE TABLE IF NOT EXISTS class_schedules (
	id TEXT PRIMARY KEY,
	class_id TEXT NOT NULL REFERENCES class_groups(id) ON DELETE CASCADE,
	label TEXT NOT NULL,
	teacher_id TEXT NOT NULL REFERENCES users(id),
	days_of_week TEXT NOT NULL,
	start_time TEXT NOT NULL,
	duration_minutes INTEGER NOT NULL DEFAULT 60,
	capacity INTEGER NOT NULL DEFAULT 10,
	price_override INTEGER,
	fee_override INTEGER,
	active INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_class_schedules_class ON class_schedules(class_id);
`
	if _, err := s.db.Exec(schema + notificationsSchema); err != nil {
		return fmt.Errorf("exec schema: %w", err)
	}
	// Safe additive column migration for existing databases
	_, _ = s.db.Exec(`ALTER TABLE settings ADD COLUMN bank_info TEXT NOT NULL DEFAULT ''`)
	_, _ = s.db.Exec(`ALTER TABLE settings ADD COLUMN admin_whatsapp TEXT NOT NULL DEFAULT ''`)
	// Honor guru nominal tetap per siswa per sesi (menggantikan persentase).
	_, _ = s.db.Exec(`ALTER TABLE settings ADD COLUMN group_fee INTEGER NOT NULL DEFAULT 0`)
	_, _ = s.db.Exec(`ALTER TABLE settings ADD COLUMN private_fee INTEGER NOT NULL DEFAULT 0`)
	_, _ = s.db.Exec(`ALTER TABLE package_templates ADD COLUMN fee_per_session INTEGER NOT NULL DEFAULT 0`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN fee_per_session INTEGER NOT NULL DEFAULT 0`)
	_, _ = s.db.Exec(`ALTER TABLE parent_links ADD COLUMN token_raw TEXT NOT NULL DEFAULT ''`)
	_, _ = s.db.Exec(`ALTER TABLE invoices ADD COLUMN proof_mime TEXT NOT NULL DEFAULT ''`)
	_, _ = s.db.Exec(`ALTER TABLE invoices ADD COLUMN proof_data BLOB`)
	_, _ = s.db.Exec(`ALTER TABLE invoices ADD COLUMN proof_uploaded_at TEXT`)
	_, _ = s.db.Exec(`ALTER TABLE class_groups ADD COLUMN curriculum TEXT NOT NULL DEFAULT 'NASIONAL'`)
	_, _ = s.db.Exec(`ALTER TABLE students ADD COLUMN curriculum TEXT NOT NULL DEFAULT 'NASIONAL'`)
	_, _ = s.db.Exec(`ALTER TABLE class_groups ADD COLUMN price INTEGER NOT NULL DEFAULT 0`)
	_, _ = s.db.Exec(`ALTER TABLE class_groups ADD COLUMN total_sessions INTEGER NOT NULL DEFAULT 4`)
	_, _ = s.db.Exec(`ALTER TABLE class_groups ADD COLUMN fee_per_session INTEGER NOT NULL DEFAULT 0`)
	_, _ = s.db.Exec(`ALTER TABLE class_groups ADD COLUMN archived INTEGER NOT NULL DEFAULT 0`)
	_, _ = s.db.Exec(`ALTER TABLE memberships ADD COLUMN schedule_id TEXT`)
	_, _ = s.db.Exec(`ALTER TABLE memberships ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE'`)
	_, _ = s.db.Exec(`ALTER TABLE memberships ADD COLUMN stop_quota_action TEXT NOT NULL DEFAULT ''`)
	_, _ = s.db.Exec(`ALTER TABLE memberships ADD COLUMN stopped_at TEXT`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN class_id TEXT`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN schedule_id TEXT`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN teacher_id TEXT`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN days_of_week TEXT NOT NULL DEFAULT ''`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN start_time TEXT NOT NULL DEFAULT ''`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE'`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN duration_minutes INTEGER NOT NULL DEFAULT 0`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN location TEXT NOT NULL DEFAULT ''`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN quota_action TEXT NOT NULL DEFAULT ''`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN stopped_at TEXT`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN refund_amount INTEGER NOT NULL DEFAULT 0`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN refund_paid_at TEXT`)
	_, _ = s.db.Exec(`ALTER TABLE lessons ADD COLUMN schedule_id TEXT`)
	_, _ = s.db.Exec(`ALTER TABLE students ADD COLUMN is_trial INTEGER NOT NULL DEFAULT 0`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN discount INTEGER NOT NULL DEFAULT 0`)
	_, _ = s.db.Exec(`ALTER TABLE cycles ADD COLUMN discount_note TEXT NOT NULL DEFAULT ''`)
	_, _ = s.db.Exec(`ALTER TABLE class_groups ADD COLUMN is_intensive INTEGER NOT NULL DEFAULT 0`)

	// Idempotent migration: allow 'ADMIN' role in users CHECK constraint.
	{
		var usersSQL string
		if err := s.db.QueryRow(`SELECT sql FROM sqlite_master WHERE type='table' AND name='users'`).Scan(&usersSQL); err == nil {
			if !strings.Contains(usersSQL, "'ADMIN'") {
				if _, err := s.db.Exec(`PRAGMA foreign_keys = OFF`); err != nil {
					return err
				}
				tx, err := s.db.Begin()
				if err != nil {
					return err
				}
				stmts := []string{
					`CREATE TABLE users_new (
						id TEXT PRIMARY KEY,
						name TEXT NOT NULL,
						email TEXT NOT NULL UNIQUE,
						password_hash TEXT NOT NULL,
						role TEXT NOT NULL DEFAULT 'TEACHER' CHECK (role IN ('OWNER', 'ADMIN', 'TEACHER')),
						active INTEGER NOT NULL DEFAULT 1,
						phone TEXT NOT NULL DEFAULT '',
						subjects TEXT NOT NULL DEFAULT '',
						created_at TEXT NOT NULL,
						updated_at TEXT NOT NULL
					)`,
					`INSERT INTO users_new (id, name, email, password_hash, role, active, phone, subjects, created_at, updated_at)
					 SELECT id, name, email, password_hash, role, active, phone, subjects, created_at, updated_at FROM users`,
					`DROP TABLE users`,
					`ALTER TABLE users_new RENAME TO users`,
				}
				for _, q := range stmts {
					if _, err := tx.Exec(q); err != nil {
						_ = tx.Rollback()
						_, _ = s.db.Exec(`PRAGMA foreign_keys = ON`)
						return fmt.Errorf("migrate users role check: %w", err)
					}
				}
				if err := tx.Commit(); err != nil {
					_, _ = s.db.Exec(`PRAGMA foreign_keys = ON`)
					return err
				}
				_, _ = s.db.Exec(`PRAGMA foreign_keys = ON`)
			}
		}
	}
	// Permanent parent links: version column (idempotent migration).
	{
		rows, err := s.db.Query(`PRAGMA table_info(parent_links)`)
		if err != nil {
			return fmt.Errorf("inspect parent_links: %w", err)
		}
		hasVersion := false
		for rows.Next() {
			var cid int
			var name, typ string
			var notNull, pk int
			var dflt any
			if err := rows.Scan(&cid, &name, &typ, &notNull, &dflt, &pk); err != nil {
				_ = rows.Close()
				return err
			}
			if name == "version" {
				hasVersion = true
			}
		}
		_ = rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		if !hasVersion {
			if _, err := s.db.Exec(`ALTER TABLE parent_links ADD COLUMN version INTEGER NOT NULL DEFAULT 1`); err != nil {
				return fmt.Errorf("add parent_links.version: %w", err)
			}
		}
	}

	// One-time security migration (user_version 0 -> 1):
	// - hash existing plaintext session tokens in place (cookies keep working)
	// - wipe plaintext parent-link tokens
	// - dedupe participations.makeup_id before adding the unique index
	var userVersion int
	if err := s.db.QueryRow(`PRAGMA user_version`).Scan(&userVersion); err != nil {
		return fmt.Errorf("read user_version: %w", err)
	}
	if userVersion < 1 {
		rows, err := s.db.Query(`SELECT token FROM auth_sessions`)
		if err != nil {
			return fmt.Errorf("list sessions for hashing: %w", err)
		}
		var tokens []string
		for rows.Next() {
			var tok string
			if err := rows.Scan(&tok); err != nil {
				_ = rows.Close()
				return err
			}
			tokens = append(tokens, tok)
		}
		_ = rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		for _, tok := range tokens {
			sum := sha256.Sum256([]byte(tok))
			if _, err := s.db.Exec(`UPDATE auth_sessions SET token = ? WHERE token = ?`,
				hex.EncodeToString(sum[:]), tok); err != nil {
				return fmt.Errorf("hash session token: %w", err)
			}
		}
		if _, err := s.db.Exec(`UPDATE parent_links SET token_raw = '' WHERE token_raw != ''`); err != nil {
			return fmt.Errorf("wipe parent link tokens: %w", err)
		}
		if _, err := s.db.Exec(`
			UPDATE participations SET makeup_id = NULL
			WHERE makeup_id IS NOT NULL AND rowid NOT IN (
				SELECT MIN(rowid) FROM participations WHERE makeup_id IS NOT NULL GROUP BY makeup_id
			)`); err != nil {
			return fmt.Errorf("dedupe makeup participations: %w", err)
		}
		if _, err := s.db.Exec(`PRAGMA user_version = 1`); err != nil {
			return fmt.Errorf("set user_version: %w", err)
		}
	}
	if _, err := s.db.Exec(`
		CREATE UNIQUE INDEX IF NOT EXISTS idx_participations_makeup_unique
		ON participations(makeup_id) WHERE makeup_id IS NOT NULL
	`); err != nil {
		return fmt.Errorf("create makeup unique index: %w", err)
	}
	// Siklus berhenti yang lama hanya mencatat perlakuan kuota di keanggotaan kelas.
	if _, err := s.db.Exec(`
		UPDATE cycles SET quota_action = COALESCE((
			SELECT m.stop_quota_action FROM memberships m
			WHERE m.class_id = cycles.class_id AND m.student_id = cycles.student_id AND m.status = 'STOPPED'
		), '')
		WHERE status = 'STOPPED' AND quota_action = '' AND class_id IS NOT NULL
	`); err != nil {
		return fmt.Errorf("backfill quota action: %w", err)
	}
	return s.repairTrialLessons()
}

// repairTrialLessons memasang peserta pada sesi trial lama yang dibuat tanpa
// peserta sehingga tidak bisa diabsen. Nama siswa trial yang ganda dilewati
// karena sesinya tidak bisa dipastikan milik siapa.
func (s *SQLiteStore) repairTrialLessons() error {
	ctx := context.Background()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	rows, err := tx.QueryContext(ctx, `
		SELECT l.id, l.teacher_id, st.id FROM lessons l
		JOIN students st ON l.title = 'Sesi Trial — ' || st.name AND st.is_trial = 1
		WHERE l.status = 'SCHEDULED'
		  AND NOT EXISTS (SELECT 1 FROM participations p WHERE p.lesson_id = l.id)
		  AND NOT EXISTS (SELECT 1 FROM cycles c WHERE c.student_id = st.id)
		  AND (SELECT COUNT(*) FROM students o WHERE o.name = st.name AND o.is_trial = 1) = 1
		GROUP BY st.id
	`)
	if err != nil {
		return fmt.Errorf("find trial lessons: %w", err)
	}
	var found [][3]string
	for rows.Next() {
		var t [3]string
		if err := rows.Scan(&t[0], &t[1], &t[2]); err != nil {
			_ = rows.Close()
			return err
		}
		found = append(found, t)
	}
	_ = rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, t := range found {
		if err := attachTrialCycleTx(ctx, tx, t[2], t[1], t[0], nowUTC()); err != nil {
			return fmt.Errorf("repair trial lesson: %w", err)
		}
	}
	return tx.Commit()
}

func (s *SQLiteStore) seedDefaults() error {
	now := nowUTC()
	if _, err := s.db.Exec(`
		INSERT OR IGNORE INTO settings (id, name, group_percent, private_percent, updated_at)
		VALUES ('main', 'Bimbel Agape', 30, 70, ?)
	`, now); err != nil {
		return fmt.Errorf("seed settings: %w", err)
	}

	var userCount int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&userCount); err != nil {
		return fmt.Errorf("count users: %w", err)
	}
	if userCount == 0 {
		ownerEmail := strings.TrimSpace(os.Getenv("OWNER_EMAIL"))
		if ownerEmail == "" {
			ownerEmail = "owner@bimbel.local"
		}
		ownerName := strings.TrimSpace(os.Getenv("OWNER_NAME"))
		if ownerName == "" {
			ownerName = "Pemilik Bimbel"
		}
		ownerPass := os.Getenv("OWNER_PASSWORD")
		if len(ownerPass) < 12 {
			return fmt.Errorf("database kosong: set env OWNER_PASSWORD minimal 12 karakter untuk membuat akun pemilik pertama")
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(ownerPass), bcrypt.DefaultCost)
		if err != nil {
			return fmt.Errorf("hash owner password: %w", err)
		}
		if _, err := s.db.Exec(`
			INSERT INTO users (id, name, email, password_hash, role, active, phone, subjects, created_at, updated_at)
			VALUES (?, ?, ?, ?, 'OWNER', 1, '', '', ?, ?)
		`, newID(), ownerName, strings.ToLower(ownerEmail), string(hash), now, now); err != nil {
			return fmt.Errorf("insert default owner: %w", err)
		}
	}
	return nil
}
