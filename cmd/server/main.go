package main

import (
	"io/fs"
	"log"
	"net/http"
	"os"
	"path"
	"strings"
	"time"

	"bimbel"
	"bimbel/internal/api"
	"bimbel/internal/store"

	"github.com/go-chi/chi/v5"
)

func main() {
	dbPath := os.Getenv("BIMBEL_DB")
	if dbPath == "" {
		dbPath = "bimbel.db"
	}
	addr := os.Getenv("BIMBEL_ADDR")
	if addr == "" {
		addr = ":8080"
	}

	st, err := store.NewSQLiteStore(dbPath)
	if err != nil {
		log.Fatalf("gagal inisialisasi database: %v", err)
	}
	defer func() { _ = st.Close() }()

	r := chi.NewRouter()
	r.Mount("/", api.NewRouter(st))
	r.Get("/manual-owner.pdf", func(w http.ResponseWriter, req *http.Request) {
		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Content-Disposition", `inline; filename="USER_MANUAL_BIMBEL_OWNER.pdf"`)
		_, _ = w.Write(bimbel.ManualOwnerPDF)
	})
	r.Get("/manual-guru.pdf", func(w http.ResponseWriter, req *http.Request) {
		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Content-Disposition", `inline; filename="USER_MANUAL_BIMBEL_GURU.pdf"`)
		_, _ = w.Write(bimbel.ManualGuruPDF)
	})
	r.Get("/manual.pdf", func(w http.ResponseWriter, req *http.Request) {
		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Content-Disposition", `inline; filename="USER_MANUAL_BIMBEL.pdf"`)
		w.Header().Set("Cache-Control", "no-cache")
		_, _ = w.Write(bimbel.ManualPDF)
	})
	r.Get("/manual", func(w http.ResponseWriter, req *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		_, _ = w.Write(bimbel.ManualHTML)
	})

	distFS, err := fs.Sub(bimbel.WebDist, "web/dist")
	if err != nil {
		log.Fatalf("gagal membuka embedded web/dist: %v", err)
	}
	fileServer := http.FileServer(http.FS(distFS))

	r.NotFound(func(w http.ResponseWriter, req *http.Request) {
		if strings.HasPrefix(req.URL.Path, "/api/") {
			http.NotFound(w, req)
			return
		}
		clean := strings.TrimPrefix(path.Clean(req.URL.Path), "/")
		if clean == "" || clean == "." {
			clean = "index.html"
		}
		if clean == "index.html" {
			w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
		}
		if _, err := fs.Stat(distFS, clean); err == nil {
			fileServer.ServeHTTP(w, req)
			return
		}
		if strings.HasPrefix(req.URL.Path, "/assets/") {
			http.NotFound(w, req)
			return
		}
		w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
		req2 := req.Clone(req.Context())
		req2.URL.Path = "/"
		fileServer.ServeHTTP(w, req2)
	})

	srv := &http.Server{
		Addr:              addr,
		Handler:           r,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	log.Printf("Bimbel Manager berjalan di http://%s (DB: %s)", addr, dbPath)
	if err := srv.ListenAndServe(); err != nil {
		log.Fatal(err)
	}
}
