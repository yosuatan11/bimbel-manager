package domain

import (
	"errors"
	"fmt"
	"math"
	"time"
)

// BusinessError represents a domain/validation error that can be surfaced directly to the client.
type BusinessError struct {
	Message string
}

func (e BusinessError) Error() string {
	return e.Message
}

func NewBusinessError(msg string) error {
	return BusinessError{Message: msg}
}

func IsBusinessError(err error) bool {
	var be BusinessError
	return errors.As(err, &be)
}

// ForbiddenError represents an authorization failure (HTTP 403).
type ForbiddenError struct {
	Message string
}

func (e ForbiddenError) Error() string {
	return e.Message
}

func NewForbiddenError(msg string) error {
	return ForbiddenError{Message: msg}
}

func IsForbiddenError(err error) bool {
	var fe ForbiddenError
	return errors.As(err, &fe)
}

var jakartaLoc = time.FixedZone("WIB", 7*3600)

// AllocateFee calculates the teacher fee for a specific 0-based slotIndex, distributing rounding remainder
// across the earliest slots so total fee equals round(price * teacherPercent / 100).
func AllocateFee(price, meetings, teacherPercent, slotIndex int) (int, error) {
	if price < 0 || meetings < 1 || teacherPercent < 0 || teacherPercent > 100 || slotIndex < 0 || slotIndex >= meetings {
		return 0, NewBusinessError("Nilai paket atau slot tidak valid.")
	}
	total := int(math.Round(float64(price*teacherPercent) / 100.0))
	base := total / meetings
	rem := total % meetings
	if slotIndex < rem {
		return base + 1, nil
	}
	return base, nil
}

// QualifiesForMakeup checks whether an absent student qualifies for a makeup slot.
func QualifiesForMakeup(startsAt time.Time, notifiedAt *time.Time, minNoticeHours, maxMakeups, granted int) bool {
	if notifiedAt == nil {
		return false
	}
	deadline := startsAt.Add(-time.Duration(minNoticeHours) * time.Hour)
	return !notifiedAt.After(deadline) && granted < maxMakeups
}

// CycleState returns the Indonesian status label for a student's learning cycle.
func CycleState(total, used, pending int, paid bool) string {
	if !paid {
		return "Menunggu pembayaran"
	}
	if used < total {
		return "Aktif"
	}
	if pending > 0 {
		return "Menunggu pengganti"
	}
	return "Selesai"
}

// Overlaps checks whether two half-open intervals [aStart, aEnd) and [bStart, bEnd) overlap.
func Overlaps(aStart, aEnd, bStart, bEnd time.Time) bool {
	return aStart.Before(bEnd) && bStart.Before(aEnd)
}

// ParseJakartaDateTime parses "YYYY-MM-DDTHH:MM" in Asia/Jakarta (+07:00) and returns UTC time.
func ParseJakartaDateTime(value string) (time.Time, error) {
	t, err := time.ParseInLocation("2006-01-02T15:04", value, jakartaLoc)
	if err != nil {
		return time.Time{}, NewBusinessError(fmt.Sprintf("Tanggal dan jam tidak valid: %s", value))
	}
	if t.In(jakartaLoc).Format("2006-01-02T15:04") != value {
		return time.Time{}, NewBusinessError("Tanggal tidak valid.")
	}
	return t.UTC(), nil
}
