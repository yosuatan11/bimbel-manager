package store

import (
	"context"
	"testing"
)

func slotFees(t *testing.T, st *SQLiteStore, cycleID string) []int {
	t.Helper()
	rows, err := st.db.Query(`SELECT fee_amount FROM slots WHERE cycle_id = ? ORDER BY number`, cycleID)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []int
	for rows.Next() {
		var fee int
		if err := rows.Scan(&fee); err != nil {
			t.Fatal(err)
		}
		out = append(out, fee)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return out
}

func setNominalSettings(t *testing.T, st *SQLiteStore, ownerID string, groupFee, privateFee int) {
	t.Helper()
	ctx := context.Background()
	cur, err := st.GetSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.UpdateSettings(ctx, ownerID, UpdateSettingsInput{
		Name: cur.Name, GroupFee: &groupFee, PrivateFee: &privateFee,
		MaxMakeups: cur.MaxMakeups, MinNoticeHours: cur.MinNoticeHours,
		LinkDays: cur.LinkDays, DurationMinutes: cur.DurationMinutes,
		MakeupAbsencePolicy: cur.MakeupAbsencePolicy,
		BankInfo:            cur.BankInfo, AdminWhatsapp: cur.AdminWhatsapp,
	}); err != nil {
		t.Fatalf("update settings nominal: %v", err)
	}
}

func TestHonorNominalSettingsAndCycleSlots(t *testing.T) {
	ctx := context.Background()
	st, owner, _ := setupStore(t)
	setNominalSettings(t, st, owner.ID, 25000, 75000)

	got, err := st.GetSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if got.GroupFee != 25000 || got.PrivateFee != 75000 {
		t.Fatalf("settings nominal tidak tersimpan: %+v", got)
	}

	stu, err := st.CreateStudent(ctx, owner.ID, StudentInput{
		Name: "Andi", Level: "SD 5", GuardianName: "Ibu Ani", GuardianPhone: "0812",
	})
	if err != nil {
		t.Fatal(err)
	}
	// Tanpa template/input: nominal dari pengaturan sesuai layanan.
	cyc, err := st.CreateCycle(ctx, owner.ID, CreateCycleInput{
		StudentID: stu.ID, Name: "Privat 4x", Service: "PRIVATE", Price: 600000, Total: 4,
	})
	if err != nil {
		t.Fatal(err)
	}
	if cyc.FeePerSession != 75000 {
		t.Fatalf("feePerSession privat = %d, mau 75000", cyc.FeePerSession)
	}
	for i, fee := range slotFees(t, st, cyc.ID) {
		if fee != 75000 {
			t.Fatalf("slot %d fee = %d, mau 75000", i+1, fee)
		}
	}

	// Kelompok memakai nominal kelompok.
	grp, err := st.CreateCycle(ctx, owner.ID, CreateCycleInput{
		StudentID: stu.ID, Name: "Group 8x", Service: "GROUP", Price: 480000, Total: 8,
	})
	if err != nil {
		t.Fatal(err)
	}
	if grp.FeePerSession != 25000 {
		t.Fatalf("feePerSession kelompok = %d, mau 25000", grp.FeePerSession)
	}

	// Renew menyalin nominal paket lama, bukan nominal pengaturan terbaru.
	setNominalSettings(t, st, owner.ID, 30000, 90000)
	res, err := st.RenewCycle(ctx, owner.ID, cyc.ID, RenewCycleInput{})
	if err != nil {
		t.Fatal(err)
	}
	if res.Cycle.FeePerSession != 75000 {
		t.Fatalf("renew feePerSession = %d, mau salinan 75000", res.Cycle.FeePerSession)
	}
	for i, fee := range slotFees(t, st, res.Cycle.ID) {
		if fee != 75000 {
			t.Fatalf("renew slot %d fee = %d, mau 75000", i+1, fee)
		}
	}
}

func TestHonorNominalTemplateAndExplicitOverride(t *testing.T) {
	ctx := context.Background()
	st, owner, _ := setupStore(t)
	setNominalSettings(t, st, owner.ID, 25000, 75000)

	// Template tanpa nominal eksplisit mengikuti pengaturan.
	tpl, err := st.CreatePackage(ctx, owner.ID, PackageInput{
		Name: "Privat 4x", Service: "PRIVATE", Price: 600000, Total: 4,
	})
	if err != nil {
		t.Fatal(err)
	}
	if tpl.FeePerSession != 75000 {
		t.Fatalf("template feePerSession = %d, mau default pengaturan 75000", tpl.FeePerSession)
	}

	// Template dengan nominal sendiri mengalahkan pengaturan.
	custom := 100000
	tpl2, err := st.CreatePackage(ctx, owner.ID, PackageInput{
		Name: "Intensif 6x", Service: "PRIVATE", Price: 900000, Total: 6, FeePerSession: &custom,
	})
	if err != nil {
		t.Fatal(err)
	}
	if tpl2.FeePerSession != 100000 {
		t.Fatalf("template custom feePerSession = %d, mau 100000", tpl2.FeePerSession)
	}

	stu, err := st.CreateStudent(ctx, owner.ID, StudentInput{
		Name: "Budi", Level: "SMP 7", GuardianName: "Bapak Budi", GuardianPhone: "0813",
	})
	if err != nil {
		t.Fatal(err)
	}
	cyc, err := st.CreateCycle(ctx, owner.ID, CreateCycleInput{
		StudentID: stu.ID, TemplateID: tpl2.ID,
	})
	if err != nil {
		t.Fatal(err)
	}
	if cyc.FeePerSession != 100000 {
		t.Fatalf("cycle dari template feePerSession = %d, mau 100000", cyc.FeePerSession)
	}

	// Input eksplisit owner mengalahkan template.
	explicit := 60000
	cyc2, err := st.CreateCycle(ctx, owner.ID, CreateCycleInput{
		StudentID: stu.ID, TemplateID: tpl2.ID, FeePerSession: &explicit,
	})
	if err != nil {
		t.Fatal(err)
	}
	if cyc2.FeePerSession != 60000 {
		t.Fatalf("cycle eksplisit feePerSession = %d, mau 60000", cyc2.FeePerSession)
	}
	for i, fee := range slotFees(t, st, cyc2.ID) {
		if fee != 60000 {
			t.Fatalf("slot %d fee = %d, mau 60000", i+1, fee)
		}
	}

	// Edit template tanpa feePerSession mempertahankan nominal lama.
	upd, err := st.UpdatePackage(ctx, owner.ID, tpl2.ID, PackageInput{
		Name: "Intensif 6x", Service: "PRIVATE", Price: 950000, Total: 6,
	})
	if err != nil {
		t.Fatal(err)
	}
	if upd.FeePerSession != 100000 {
		t.Fatalf("edit template tanpa nominal mengubah feePerSession jadi %d", upd.FeePerSession)
	}
}

func TestHonorNominalValidation(t *testing.T) {
	ctx := context.Background()
	st, owner, _ := setupStore(t)
	tooBig := 10000001
	if _, err := st.UpdateSettings(ctx, owner.ID, UpdateSettingsInput{
		Name: "Bimbel Agape", GroupFee: &tooBig,
	}); err == nil {
		t.Fatal("groupFee di atas batas harus ditolak")
	}
	negative := -1
	if _, err := st.CreatePackage(ctx, owner.ID, PackageInput{
		Name: "X", Service: "GROUP", Price: 100000, Total: 4, FeePerSession: &negative,
	}); err == nil {
		t.Fatal("feePerSession negatif harus ditolak")
	}
	stu, err := st.CreateStudent(ctx, owner.ID, StudentInput{
		Name: "Citra", Level: "SD 6", GuardianName: "Ibu Citra", GuardianPhone: "0814",
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.CreateCycle(ctx, owner.ID, CreateCycleInput{
		StudentID: stu.ID, Name: "Privat", Service: "PRIVATE", Price: 100000, Total: 4,
		FeePerSession: &tooBig,
	}); err == nil {
		t.Fatal("cycle feePerSession di atas batas harus ditolak")
	}
}
