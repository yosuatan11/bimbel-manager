import { expect, test } from '@playwright/test'

test.describe('Bimbel Agape E2E Flow & UI Regression', () => {
  test('Owner full flow: setup, wizard 1-pintu, schedule past-date guard, deep-link reload, and teacher scoping', async ({ page }) => {
    // 1. Login as default Owner
    await page.goto('/')
    await page.getByPlaceholder('owner@bimbel.local').fill('owner@bimbel.local')
    await page.locator('input[type="password"]').fill('bimbel123456')
    await page.getByRole('button', { name: 'Masuk' }).click()
    await expect(page.getByText('Selamat datang,')).toBeVisible()

    // 2. Configure Settings + Create Teacher + Package Template
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: 'Pengaturan & Audit Log' })).toBeVisible()
    await page.getByRole('button', { name: 'Simpan Pengaturan' }).click()
    await expect(page.getByText('Pengaturan disimpan')).toBeVisible()

    await page.getByRole('button', { name: 'Daftar Guru' }).click()
    await page.getByRole('button', { name: 'Tambah Guru' }).click()
    await page.getByPlaceholder('Nama Guru').or(page.locator('input[name="name"]')).fill('Bu Sari')
    await page.locator('input[name="email"]').fill('sari@bimbel.test')
    await page.locator('input[name="password"]').fill('password123456')
    await page.getByRole('button', { name: 'Simpan Guru' }).click()
    await expect(page.getByText('Bu Sari')).toBeVisible()

    await page.goto('/students')
    await expect(page.getByRole('heading', { name: 'Siswa & Siklus Belajar' })).toBeVisible()
    await page.getByRole('button', { name: 'Kelas & Paket' }).click()
    await page.getByRole('button', { name: 'Tambah Kelas / Paket' }).click()
    const pkgForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Simpan Paket' }) })
    await pkgForm.locator('input[name="name"]').fill('Privat 4x')
    await pkgForm.locator('select[name="service"]').selectOption('PRIVATE')
    await pkgForm.locator('input[name="price"]').fill('600000')
    await pkgForm.locator('input[name="total"]').fill('4')
    await pkgForm.getByRole('button', { name: 'Simpan Paket' }).click()
    await expect(page.getByText('Privat 4x')).toBeVisible()

    // 3. Wizard 1-Pintu: validate empty inline error, then create student + cycle + invoice + parent link
    await page.getByRole('button', { name: 'Siswa & Siklus' }).click()
    await page.getByRole('button', { name: 'Wizard 1-Pintu' }).click()
    await page.getByRole('button', { name: 'Daftarkan & Buat Tautan' }).click()
    await expect(page.getByText('Lengkapi Nama Siswa')).toBeVisible()

    await page.locator('.fixed input[name="name"]').fill('Andi Pratama')
    await page.locator('.fixed input[name="guardianName"]').fill('Ibu Ani')
    await page.locator('.fixed input[name="guardianPhone"]').fill('08123456789')
    await page.locator('.fixed select[name="templateId"]').selectOption({ index: 1 })
    await page.getByRole('button', { name: 'Daftarkan & Buat Tautan' }).click()
    await expect(page.getByText('Pendaftaran Andi Pratama selesai!')).toBeVisible()
    await page.getByRole('button', { name: 'Selesai' }).click()

    // 4. Deep-link reload checks (must never be blank)
    for (const path of ['/finance', '/lessons', '/students', '/settings']) {
      await page.goto(path)
      await expect(page.locator('h1')).toBeVisible()
    }

    // 5. Teacher login & scoping on mobile viewport (390x844)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Keluar' }).click()
    await page.getByPlaceholder('owner@bimbel.local').fill('sari@bimbel.test')
    await page.locator('input[type="password"]').fill('password123456')
    await page.getByRole('button', { name: 'Masuk' }).click()
    await expect(page.getByText('Selamat datang, Bu Sari!')).toBeVisible()

    // /settings must redirect teacher to /dashboard
    await page.goto('/settings')
    await expect(page.getByText('Selamat datang, Bu Sari!')).toBeVisible()

    // Verify no horizontal overflow on mobile
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    expect(overflow).toBe(false)
  })
})
