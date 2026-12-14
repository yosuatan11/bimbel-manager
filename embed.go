package bimbel

import "embed"

//go:embed all:web/dist
var WebDist embed.FS

//go:embed manual.html
var ManualHTML []byte

//go:embed manual.pdf
var ManualPDF []byte

//go:embed manual-owner.pdf
var ManualOwnerPDF []byte

//go:embed manual-guru.pdf
var ManualGuruPDF []byte
