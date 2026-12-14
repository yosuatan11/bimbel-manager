package bimbel

import "embed"

//go:embed all:web/dist
var WebDist embed.FS

//go:embed manual.html
var ManualHTML []byte
