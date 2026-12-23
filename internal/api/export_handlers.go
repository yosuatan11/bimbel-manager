package api

import (
	"encoding/csv"
	"fmt"
	"net/http"
	"strconv"
	"strings"
)

func csvSafe(s string) string {
	if s == "" {
		return ""
	}
	switch s[0] {
	case '=', '+', '@', '-':
		if _, err := strconv.ParseFloat(s, 64); err != nil {
			return "'" + s
		}
	}
	return s
}

func writeCSV(w http.ResponseWriter, filename string, headers []string, rows [][]string) {
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write([]byte{0xEF, 0xBB, 0xBF})

	cw := csv.NewWriter(w)
	_ = cw.Write(headers)
	for _, row := range rows {
		safe := make([]string, len(row))
		for i, col := range row {
			safe[i] = csvSafe(col)
		}
		_ = cw.Write(safe)
	}
	cw.Flush()
}

func (h *Handler) exportStudents(w http.ResponseWriter, r *http.Request) {
	list, err := h.store.ListStudents(r.Context(), "")
	if err != nil {
		writeErr(w, err)
		return
	}
	rows := make([][]string, 0, len(list))
	for _, s := range list {
		status := "Aktif"
		if !s.Active {
			status = "Nonaktif"
		}
		rows = append(rows, []string{
			s.Name, s.Level, s.School, s.GuardianName, s.GuardianPhone,
			s.Address, s.Notes, status, strconv.Itoa(s.ActiveCycles),
		})
	}
	writeCSV(w, "bimbel-siswa.csv",
		[]string{"Nama", "Jenjang", "Sekolah", "Nama Wali", "No HP Wali", "Alamat", "Catatan", "Status", "Siklus Aktif"},
		rows,
	)
}

func (h *Handler) exportInvoices(w http.ResponseWriter, r *http.Request) {
	list, err := h.store.ListInvoices(r.Context(), "")
	if err != nil {
		writeErr(w, err)
		return
	}
	rows := make([][]string, 0, len(list))
	for _, inv := range list {
		paidAt := ""
		if inv.PaidAt != nil {
			paidAt = *inv.PaidAt
		}
		rows = append(rows, []string{
			inv.InvoiceNo, inv.StudentName, inv.CycleName,
			strconv.Itoa(inv.Amount), inv.Status, inv.DueDate,
			paidAt, inv.PaymentInfo, strings.ReplaceAll(inv.Notes, "\n", " "),
		})
	}
	writeCSV(w, "bimbel-tagihan.csv",
		[]string{"No Tagihan", "Siswa", "Paket/Siklus", "Nominal", "Status", "Jatuh Tempo", "Tanggal Lunas", "Info Pembayaran", "Catatan"},
		rows,
	)
}

func (h *Handler) exportFees(w http.ResponseWriter, r *http.Request) {
	list, err := h.store.ListFees(r.Context(), "")
	if err != nil {
		writeErr(w, err)
		return
	}
	rows := make([][]string, 0, len(list))
	for _, f := range list {
		status := "Belum Dibayar"
		if f.PayoutID != nil && *f.PayoutID != "" {
			status = "Sudah Dibayar"
		}
		rows = append(rows, []string{
			f.TeacherName, f.StudentName, f.LessonTitle,
			strconv.Itoa(f.Amount), f.EarnedAt, status,
		})
	}
	writeCSV(w, "bimbel-honor.csv",
		[]string{"Guru", "Siswa", "Sesi", "Nominal", "Tanggal Terbentuk", "Status"},
		rows,
	)
}
