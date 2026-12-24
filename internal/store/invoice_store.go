package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"bimbel/internal/domain"
)

func (s *SQLiteStore) ListInvoices(ctx context.Context, status string) ([]Invoice, error) {
	query := `
		SELECT inv.id, inv.invoice_no, inv.cycle_id, c.name, inv.student_id, st.name,
		       st.guardian_name, st.guardian_phone, inv.amount, inv.due_date, inv.status,
		       inv.payment_info, inv.notes, inv.paid_at, inv.proof_uploaded_at, inv.created_at
		FROM invoices inv
		JOIN cycles c ON c.id = inv.cycle_id
		JOIN students st ON st.id = inv.student_id
		WHERE 1=1
	`
	var args []any
	if status != "" {
		query += ` AND inv.status = ?`
		args = append(args, status)
	}
	query += ` ORDER BY CASE inv.status WHEN 'UNPAID' THEN 0 WHEN 'PAID' THEN 1 ELSE 2 END, inv.due_date ASC, inv.created_at DESC`

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Invoice
	for rows.Next() {
		var inv Invoice
		if err := rows.Scan(&inv.ID, &inv.InvoiceNo, &inv.CycleID, &inv.CycleName, &inv.StudentID,
			&inv.StudentName, &inv.GuardianName, &inv.GuardianPhone, &inv.Amount, &inv.DueDate,
			&inv.Status, &inv.PaymentInfo, &inv.Notes, &inv.PaidAt, &inv.ProofUploadedAt, &inv.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, inv)
	}
	return out, rows.Err()
}

type CreateInvoiceInput struct {
	CycleID     string `json:"cycleId"`
	DueDate     string `json:"dueDate"`
	PaymentInfo string `json:"paymentInfo"`
	Notes       string `json:"notes"`
}

func (s *SQLiteStore) CreateInvoice(ctx context.Context, actorID string, in CreateInvoiceInput) (Invoice, error) {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return Invoice{}, err
	}
	defer func() { _ = tx.Rollback() }()
	inv, err := createInvoiceTx(ctx, tx, actorID, in)
	if err != nil {
		return Invoice{}, err
	}
	if err := tx.Commit(); err != nil {
		return Invoice{}, err
	}
	return inv, nil
}

func validateDueDate(due string) (string, error) {
	due = strings.TrimSpace(due)
	if due == "" {
		return time.Now().Add(7 * 24 * time.Hour).Format("2006-01-02"), nil
	}
	if _, err := time.Parse("2006-01-02", due); err != nil {
		return "", domain.NewBusinessError("Tanggal jatuh tempo harus format YYYY-MM-DD.")
	}
	return due, nil
}

func createInvoiceTx(ctx context.Context, tx *sql.Tx, actorID string, in CreateInvoiceInput) (Invoice, error) {
	if strings.TrimSpace(in.CycleID) == "" {
		return Invoice{}, domain.NewBusinessError("Siklus belajar wajib dipilih.")
	}
	due, err := validateDueDate(in.DueDate)
	if err != nil {
		return Invoice{}, err
	}

	st, err := getSettingsTx(ctx, tx)
	if err != nil {
		return Invoice{}, err
	}
	payInfo := strings.TrimSpace(in.PaymentInfo)
	if payInfo == "" {
		payInfo = st.BankInfo
	}

	var studentID, cycleName string
	var price int
	var paidAt sql.NullString
	err = tx.QueryRowContext(ctx, `
		SELECT student_id, name, price, paid_at FROM cycles WHERE id = ?
	`, in.CycleID).Scan(&studentID, &cycleName, &price, &paidAt)
	if errors.Is(err, sql.ErrNoRows) {
		return Invoice{}, domain.NewBusinessError("Siklus belajar tidak ditemukan.")
	}
	if err != nil {
		return Invoice{}, err
	}
	if paidAt.Valid {
		return Invoice{}, domain.NewBusinessError("Siklus ini sudah lunas.")
	}

	var existingUnpaid int
	if err := tx.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM invoices WHERE cycle_id = ? AND status = 'UNPAID'
	`, in.CycleID).Scan(&existingUnpaid); err != nil {
		return Invoice{}, err
	}
	if existingUnpaid > 0 {
		return Invoice{}, domain.NewBusinessError("Sudah ada tagihan aktif (UNPAID) untuk siklus ini.")
	}

	var seq int
	_ = tx.QueryRowContext(ctx, `SELECT COUNT(*) + 1 FROM invoices`).Scan(&seq)
	invNo := fmt.Sprintf("INV-%s-%04d", time.Now().Format("200601"), seq)
	id := newID()
	now := nowUTC()

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO invoices (id, invoice_no, cycle_id, student_id, amount, due_date, status, payment_info, notes, created_at)
		VALUES (?, ?, ?, ?, ?, ?, 'UNPAID', ?, ?, ?)
	`, id, invNo, in.CycleID, studentID, price, due, payInfo, strings.TrimSpace(in.Notes), now); err != nil {
		return Invoice{}, fmt.Errorf("insert invoice: %w", err)
	}
	if err := logAudit(tx, actorID, "CREATE_INVOICE", id, fmt.Sprintf("Membuat tagihan %s (%s)", invNo, cycleName)); err != nil {
		return Invoice{}, err
	}
	return Invoice{
		ID: id, InvoiceNo: invNo, CycleID: in.CycleID, CycleName: cycleName,
		StudentID: studentID, Amount: price, DueDate: due, Status: "UNPAID",
		PaymentInfo: payInfo, Notes: strings.TrimSpace(in.Notes), CreatedAt: now,
	}, nil
}

func (s *SQLiteStore) MarkInvoicePaid(ctx context.Context, actorID, invoiceID, method, reference string) error {
	method = strings.TrimSpace(method)
	if method == "" {
		method = "Transfer"
	}
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var cycleID, invNo, status string
	err = tx.QueryRowContext(ctx, `
		SELECT cycle_id, invoice_no, status FROM invoices WHERE id = ?
	`, invoiceID).Scan(&cycleID, &invNo, &status)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.NewBusinessError("Tagihan tidak ditemukan.")
	}
	if err != nil {
		return err
	}
	if status != "UNPAID" {
		return domain.NewBusinessError("Hanya tagihan berstatus UNPAID yang dapat dilunasi.")
	}

	now := nowUTC()
	if _, err := tx.ExecContext(ctx, `
		UPDATE invoices SET status = 'PAID', paid_at = ? WHERE id = ?
	`, now, invoiceID); err != nil {
		return err
	}
	ref := strings.TrimSpace(reference)
	if ref == "" {
		ref = invNo
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE cycles SET paid_at = COALESCE(paid_at, ?), payment_method = ?, payment_reference = ?
		WHERE id = ?
	`, now, method, ref, cycleID); err != nil {
		return err
	}
	if err := logAudit(tx, actorID, "PAY_INVOICE", invoiceID, "Melunasi tagihan "+invNo+" ("+method+")"); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *SQLiteStore) CancelInvoice(ctx context.Context, actorID, invoiceID string) error {
	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.ExecContext(ctx, `
		UPDATE invoices SET status = 'CANCELLED' WHERE id = ? AND status = 'UNPAID'
	`, invoiceID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return domain.NewBusinessError("Tagihan tidak ditemukan atau tidak berstatus UNPAID.")
	}
	if err := logAudit(tx, actorID, "CANCEL_INVOICE", invoiceID, "Membatalkan tagihan"); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *SQLiteStore) SaveInvoiceProof(ctx context.Context, studentID, invoiceID, mimeType string, data []byte) error {
	if len(data) == 0 || len(data) > 2*1024*1024 {
		return domain.NewBusinessError("Ukuran file bukti transfer harus antara 1 byte sampai 2 MB.")
	}
	switch mimeType {
	case "image/jpeg", "image/png", "image/webp":
	default:
		return domain.NewBusinessError("Format bukti transfer harus JPG, PNG, atau WebP.")
	}

	tx, err := s.beginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var ownerStuID, invNo, status string
	err = tx.QueryRowContext(ctx, `
		SELECT student_id, invoice_no, status FROM invoices WHERE id = ?
	`, invoiceID).Scan(&ownerStuID, &invNo, &status)
	if errors.Is(err, sql.ErrNoRows) || ownerStuID != studentID {
		return domain.NewBusinessError("Tagihan tidak ditemukan.")
	}
	if err != nil {
		return err
	}
	if status != "UNPAID" {
		return domain.NewBusinessError("Bukti transfer hanya dapat diunggah untuk tagihan yang belum lunas.")
	}

	now := nowUTC()
	if _, err := tx.ExecContext(ctx, `
		UPDATE invoices SET proof_mime = ?, proof_data = ?, proof_uploaded_at = ? WHERE id = ?
	`, mimeType, data, now, invoiceID); err != nil {
		return err
	}
	if err := logAudit(tx, "parent:"+studentID, "UPLOAD_INVOICE_PROOF", invoiceID, "Wali mengunggah bukti transfer untuk tagihan "+invNo); err != nil {
		return err
	}
	if err := notifyInvoiceProofTx(ctx, tx, studentID, invoiceID, invNo); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *SQLiteStore) GetInvoiceProof(ctx context.Context, invoiceID string) (string, []byte, error) {
	var mime string
	var data []byte
	err := s.db.QueryRowContext(ctx, `
		SELECT proof_mime, proof_data FROM invoices WHERE id = ?
	`, invoiceID).Scan(&mime, &data)
	if errors.Is(err, sql.ErrNoRows) || len(data) == 0 {
		return "", nil, domain.NewBusinessError("Bukti transfer belum diunggah.")
	}
	if err != nil {
		return "", nil, err
	}
	return mime, data, nil
}
