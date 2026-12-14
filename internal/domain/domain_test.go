package domain

import (
	"testing"
	"time"
)

func TestAllocateFee(t *testing.T) {
	// 100000 * 30% = 30000 across 4 meetings = 7500 each
	for i := 0; i < 4; i++ {
		got, err := AllocateFee(100000, 4, 30, i)
		if err != nil {
			t.Fatalf("unexpected err: %v", err)
		}
		if got != 7500 {
			t.Fatalf("slot %d: want 7500, got %d", i, got)
		}
	}

	// 100000 * 70% = 70000 across 3 meetings = 23334, 23333, 23333
	wants := []int{23334, 23333, 23333}
	for i, w := range wants {
		got, err := AllocateFee(100000, 3, 70, i)
		if err != nil {
			t.Fatalf("unexpected err: %v", err)
		}
		if got != w {
			t.Fatalf("slot %d: want %d, got %d", i, w, got)
		}
	}

	if _, err := AllocateFee(-1, 4, 30, 0); !IsBusinessError(err) {
		t.Fatalf("expected BusinessError for negative price")
	}
}

func TestQualifiesForMakeup(t *testing.T) {
	start := time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC)
	onTime := start.Add(-3 * time.Hour)
	late := start.Add(-2 * time.Hour)

	if !QualifiesForMakeup(start, &onTime, 3, 2, 0) {
		t.Fatal("expected exact notice boundary to qualify")
	}
	if QualifiesForMakeup(start, &late, 3, 2, 0) {
		t.Fatal("expected late notice not to qualify")
	}
	if QualifiesForMakeup(start, nil, 3, 2, 0) {
		t.Fatal("expected nil notice not to qualify")
	}
	if QualifiesForMakeup(start, &onTime, 3, 2, 2) {
		t.Fatal("expected exhausted quota not to qualify")
	}
}

func TestCycleState(t *testing.T) {
	if got := CycleState(8, 0, 0, false); got != "Menunggu pembayaran" {
		t.Fatalf("got %q", got)
	}
	if got := CycleState(8, 3, 0, true); got != "Aktif" {
		t.Fatalf("got %q", got)
	}
	if got := CycleState(8, 8, 1, true); got != "Menunggu pengganti" {
		t.Fatalf("got %q", got)
	}
	if got := CycleState(8, 8, 0, true); got != "Selesai" {
		t.Fatalf("got %q", got)
	}
}

func TestOverlapsAndJakartaDateTime(t *testing.T) {
	t1 := time.Date(2026, 12, 4, 9, 0, 0, 0, time.UTC)
	t2 := time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC)
	t3 := time.Date(2026, 12, 4, 11, 0, 0, 0, time.UTC)

	if Overlaps(t1, t2, t2, t3) {
		t.Fatal("adjacent intervals should not overlap")
	}
	if !Overlaps(t1, t3, t2, t3) {
		t.Fatal("overlapping intervals should overlap")
	}

	parsed, err := ParseJakartaDateTime("2026-12-04T14:00")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if parsed.Hour() != 7 {
		t.Fatalf("expected 07:00 UTC for 14:00 WIB, got %d", parsed.Hour())
	}
}
