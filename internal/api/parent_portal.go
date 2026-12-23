package api

import (
	"fmt"
	"html/template"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"

	"bimbel/internal/domain"
	"bimbel/internal/store"

	"github.com/go-chi/chi/v5"
)

func formatRupiah(n int) string {
	s := fmt.Sprintf("%d", n)
	var parts []string
	for len(s) > 3 {
		parts = append([]string{s[len(s)-3:]}, parts...)
		s = s[:len(s)-3]
	}
	parts = append([]string{s}, parts...)
	return "Rp " + strings.Join(parts, ".")
}

var parentPortalTmpl = template.Must(template.New("parent_portal").Funcs(template.FuncMap{
	"fmtRp": formatRupiah,
	"deref": func(p *string) string {
		if p == nil {
			return ""
		}
		return *p
	},
	"fmtShortDate": func(ymd string) string {
		t, err := time.Parse("2006-01-02", ymd)
		if err != nil {
			return ymd
		}
		months := []string{"Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"}
		return fmt.Sprintf("%d %s %d", t.Day(), months[t.Month()-1], t.Year())
	},
	"waConfirmURL": func(adminPhone, invoiceNo, studentName string, amount int) string {
		digits := strings.Map(func(r rune) rune {
			if r >= '0' && r <= '9' {
				return r
			}
			return -1
		}, adminPhone)
		if strings.HasPrefix(digits, "0") {
			digits = "62" + digits[1:]
		}
		text := fmt.Sprintf("Halo Admin, saya konfirmasi pembayaran tagihan %s untuk %s sebesar %s. Terima kasih.", invoiceNo, studentName, formatRupiah(amount))
		return "https://wa.me/" + digits + "?text=" + url.QueryEscape(text)
	},
	"fmtDate": func(iso string) string {
		t, err := time.Parse(time.RFC3339Nano, iso)
		if err != nil {
			t, err = time.Parse(time.RFC3339, iso)
			if err != nil {
				return iso
			}
		}
		wib := t.In(time.FixedZone("WIB", 7*3600))
		return wib.Format("02 Jan 2006, 15:04 WIB")
	},
}).Parse(`<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
  {{if .Error}}
  <title>Tautan Tidak Tersedia — Bimbel Agape</title>
  {{else}}
  <title>Laporan Belajar {{.Data.Student.Name}} — {{.Data.BimbelName}}</title>
  <meta property="og:title" content="Laporan Belajar {{.Data.Student.Name}} — {{.Data.BimbelName}}" />
  <meta property="og:description" content="Pantau tagihan, progres paket belajar, dan laporan pertemuan {{.Data.Student.Name}} ({{.Data.Student.Level}})." />
  {{end}}
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body { margin: 0; font-family: 'Inter', system-ui, -apple-system, sans-serif; background: #f6f7f8; color: #141c18; line-height: 1.5; -webkit-font-smoothing: antialiased; }
    .wrap { max-width: 680px; margin: 0 auto; padding: 24px 16px 48px; }
    .card { background: #fff; border: 1px solid #e3e8e5; border-radius: 12px; padding: 20px; margin-bottom: 16px; }
    .brand { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; color: #316e4d; margin: 0; }
    h1 { font-size: 24px; letter-spacing: -0.025em; margin: 4px 0 6px; }
    h2 { font-size: 15px; letter-spacing: -0.015em; margin: 0 0 12px; color: #141c18; }
    .muted { font-size: 13px; color: #65716c; margin: 0; }
    .row { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 12px 0; border-bottom: 1px solid #eef1ef; }
    .row:last-child { border-bottom: 0; padding-bottom: 0; }
    .badge { font-size: 11px; font-weight: 600; padding: 4px 10px; border-radius: 6px; background: #eaf3ee; color: #316e4d; white-space: nowrap; }
    .badge-warn { background: #fef3c7; color: #92400e; }
    .err-box { text-align: center; padding: 36px 24px; }
    .err-title { color: #b91c1c; font-size: 18px; font-weight: 700; margin: 0 0 8px; }
    .field { font-size: 14px; margin: 6px 0; }
    .field b { color: #334139; }
    .inv-box { background: #f4f8f5; border: 1px solid #d5e5dc; border-radius: 10px; padding: 14px; margin-top: 10px; }
    .tabular { font-variant-numeric: tabular-nums; }
    .wa-btn { display: inline-block; margin-top: 10px; background: #316e4d; color: #fff; font-size: 13px; font-weight: 600; padding: 9px 16px; border-radius: 9px; text-decoration: none; }
    @media print { body { background: #fff; } .card { box-shadow: none; break-inside: avoid; } }
  </style>
</head>
<body>
  <div class="wrap">
    {{if .Error}}
      <div class="card err-box">
        <p class="err-title">Tautan Tidak Tersedia</p>
        <p class="muted">{{.Error}}</p>
      </div>
    {{else}}
      <div class="card">
        <p class="brand">{{.Data.BimbelName}}</p>
        <h1>{{.Data.Student.Name}}</h1>
        <p class="muted">{{.Data.Student.Level}}{{if .Data.Student.School}} • {{.Data.Student.School}}{{end}} • Wali: {{.Data.Student.GuardianName}}</p>
        {{if .Data.Siblings}}
          <div style="margin-top:10px;padding-top:10px;border-top:1px solid #eef1ef;display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
            <span class="muted" style="font-size:12px;font-weight:600;">Anak Lainnya:</span>
            {{range .Data.Siblings}}
              <a href="/p/{{.Token}}" class="badge" style="text-decoration:none;">{{.StudentName}} ({{.Level}})</a>
            {{end}}
          </div>
        {{end}}
      </div>

      {{if .Uploaded}}
        <div class="card" style="background:#eaf3ee;border-color:#9fcbb3;color:#1f5136;font-size:13.5px;font-weight:600;">
          Bukti transfer berhasil dikirim. Menunggu verifikasi admin.
        </div>
      {{end}}

      {{if .Data.Announcements}}
        <div class="card" style="background:#f4f8f5;border-color:#d5e5dc;">
          <h2>Pengumuman Bimbel</h2>
          {{range .Data.Announcements}}
            <div class="row">
              <div>
                <div style="font-weight:600;font-size:14px">{{.Title}}</div>
                <div class="field" style="margin-top:4px;white-space:pre-line">{{.Body}}</div>
              </div>
            </div>
          {{end}}
        </div>
      {{end}}

      <div class="card">
        <h2>Jadwal Mendatang</h2>
        {{if .Data.UpcomingLessons}}
          {{range .Data.UpcomingLessons}}
            <div class="row">
              <div>
                <div style="font-weight:600;font-size:14px">{{.Title}}</div>
                <div class="muted">{{fmtDate .StartsAt}} • {{.Location}} • Guru: {{.TeacherName}}</div>
              </div>
              <span class="badge">Terjadwal</span>
            </div>
          {{end}}
        {{else}}
          <p class="muted">Belum ada jadwal sesi mendatang.</p>
        {{end}}
      </div>

      <div class="card">
        <h2>Tagihan &amp; Pembayaran</h2>
        {{if .Data.Invoices}}
          {{range .Data.Invoices}}
            <div class="row">
              <div style="flex:1">
                <div style="font-weight:600;font-size:14px">{{.InvoiceNo}} — {{.CycleName}}</div>
                <div class="muted tabular">Nominal: <b style="color:#141c18">{{fmtRp .Amount}}</b> • Jatuh tempo: {{fmtShortDate .DueDate}}{{if .PaidAt}} • Lunas: {{fmtDate (deref .PaidAt)}}{{end}}</div>
                {{if and (eq .Status "UNPAID") .PaymentInfo}}
                  <div class="inv-box">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px">
                      <span style="font-size:12px;font-weight:600;color:#316e4d">Instruksi Pembayaran</span>
                      <button type="button" onclick="navigator.clipboard&&navigator.clipboard.writeText(this.dataset.copy).then(()=>{this.textContent='Tersalin!'})" data-copy="{{.PaymentInfo}}" style="font-size:11px;font-weight:600;color:#316e4d;background:#fff;border:1px solid #c4decb;border-radius:6px;padding:2px 8px;cursor:pointer">Salin Rekening</button>
                    </div>
                    <div style="font-size:13px;white-space:pre-line">{{.PaymentInfo}}</div>
                  </div>
                {{end}}
                {{if .Notes}}<div class="muted" style="margin-top:4px">Catatan: {{.Notes}}</div>{{end}}
                {{if eq .Status "UNPAID"}}
                  {{if .ProofUploadedAt}}
                    <div style="margin-top:8px;font-size:12px;font-weight:600;color:#316e4d;">
                      Bukti transfer terkirim ({{fmtDate (deref .ProofUploadedAt)}}) — menunggu verifikasi admin.
                    </div>
                  {{end}}
                  <form method="post" action="/p/{{$.Token}}/invoices/{{.ID}}/proof" enctype="multipart/form-data" style="margin-top:8px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
                    <input type="file" name="proof" accept="image/jpeg,image/png,image/webp" required style="font-size:12px;" />
                    <button type="submit" style="background:#316e4d;color:#fff;border:0;border-radius:8px;padding:7px 12px;font-size:12px;font-weight:600;cursor:pointer;">
                      Kirim Bukti Transfer
                    </button>
                  </form>
                {{end}}
                {{if and (eq .Status "UNPAID") $.Data.AdminWhatsapp}}
                  <a class="wa-btn" target="_blank" rel="noreferrer" href="{{waConfirmURL $.Data.AdminWhatsapp .InvoiceNo $.Data.Student.Name .Amount}}">Konfirmasi via WhatsApp</a>
                {{end}}
              </div>
              {{if eq .Status "UNPAID"}}
                <span class="badge badge-warn">Belum Lunas</span>
              {{else}}
                <span class="badge">Lunas</span>
              {{end}}
            </div>
          {{end}}
        {{else}}
          <p class="muted">Belum ada riwayat tagihan.</p>
        {{end}}
      </div>

      <div class="card">
        <h2>Paket Belajar</h2>
        {{if .Data.Cycles}}
          {{range .Data.Cycles}}
            <div class="row">
              <div>
                <div style="font-weight:600;font-size:14px">{{.Name}}</div>
                <div class="muted tabular">Pertemuan terpakai: {{.UsedSlots}}/{{.Total}} • Sisa pertemuan: <b>{{.RemainingSlots}}</b> • Pengganti terbuka: {{.PendingMakeups}}</div>
              </div>
              <span class="badge">{{.State}}</span>
            </div>
          {{end}}
        {{else}}
          <p class="muted">Belum ada siklus belajar.</p>
        {{end}}
      </div>

      {{if .Data.ExamScores}}
        <div class="card">
          <h2>Riwayat Nilai / Hasil Ujian</h2>
          {{range .Data.ExamScores}}
            <div class="row">
              <div>
                <div style="font-weight:600;font-size:14px">{{.Subject}} ({{.ExamType}})</div>
                <div class="muted">{{fmtShortDate .ExamDate}}{{if .Note}} • {{.Note}}{{end}}</div>
              </div>
              <span class="badge tabular">{{.Score}}</span>
            </div>
          {{end}}
        </div>
      {{end}}

      <h2 style="padding: 0 4px;">Laporan Perkembangan Disetujui</h2>
      {{if .Data.Reports}}
        {{range .Data.Reports}}
          <div class="card">
            <div class="row" style="padding-top:0;border-bottom:1px solid #eef1ef;margin-bottom:10px;">
              <div>
                <div style="font-weight:600;font-size:15px">{{.LessonTitle}}</div>
                <div class="muted">{{if .LessonStartsAt}}{{fmtDate .LessonStartsAt}} • {{end}}Guru: {{.AuthorName}}</div>
              </div>
              <span class="badge">v{{.Version}}</span>
            </div>
            <div class="field"><b>Materi:</b> {{.Topic}}</div>
            <div class="field"><b>Perkembangan:</b> {{.Progress}}</div>
            {{if .Understanding}}<div class="field"><b>Pemahaman:</b> {{.Understanding}}</div>{{end}}
            {{if .Difficulty}}<div class="field"><b>Kendala:</b> {{.Difficulty}}</div>{{end}}
            {{if .NextSteps}}<div class="field"><b>Tindak Lanjut:</b> {{.NextSteps}}</div>{{end}}
          </div>
        {{end}}
      {{else}}
        <div class="card"><p class="muted">Belum ada laporan yang diterbitkan.</p></div>
      {{end}}
    {{end}}
  </div>
</body>
</html>`))

type parentPortalView struct {
	Token    string
	Uploaded bool
	Data     store.ParentPortalData
	Error    string
}

func (h *Handler) renderParentPortal(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	data, err := h.store.GetParentPortalByToken(r.Context(), token)

	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	if err != nil {
		msg := err.Error()
		if !domain.IsBusinessError(err) {
			log.Printf("parent portal error: %v", err)
			msg = "Terjadi kesalahan pada server, silakan coba lagi."
		}
		w.WriteHeader(http.StatusNotFound)
		_ = parentPortalTmpl.Execute(w, parentPortalView{Error: msg})
		return
	}
	w.WriteHeader(http.StatusOK)
	_ = parentPortalTmpl.Execute(w, parentPortalView{
		Token:    token,
		Uploaded: r.URL.Query().Get("uploaded") == "1",
		Data:     data,
	})
}

func (h *Handler) uploadParentInvoiceProof(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	invoiceID := chi.URLParam(r, "invoiceId")
	data, err := h.store.GetParentPortalByToken(r.Context(), token)
	if err != nil {
		writeErr(w, err)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 2500<<10)
	if err := r.ParseMultipartForm(2500 << 10); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "ukuran file maksimal 2 MB"})
		return
	}
	file, _, err := r.FormFile("proof")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "file bukti transfer wajib dipilih"})
		return
	}
	defer file.Close()
	buf, err := io.ReadAll(io.LimitReader(file, (2<<20)+1))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "gagal membaca file"})
		return
	}
	mimeType := http.DetectContentType(buf)
	if err := h.store.SaveInvoiceProof(r.Context(), data.Student.ID, invoiceID, mimeType, buf); err != nil {
		writeErr(w, err)
		return
	}
	if strings.Contains(r.Header.Get("Accept"), "application/json") {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
		return
	}
	http.Redirect(w, r, "/p/"+url.PathEscape(token)+"?uploaded=1", http.StatusSeeOther)
}
