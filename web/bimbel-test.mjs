import { chromium } from 'playwright-core'
const BASE = 'http://127.0.0.1:18082'
let pass = 0, fail = 0
const results = []
function check(name, cond, extra = '') {
  if (cond) { pass++; results.push(`PASS ${name}`) }
  else { fail++; results.push(`FAIL ${name} ${extra}`) }
}
async function req(cookie, method, path, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await r.text()
  let data; try { data = JSON.parse(text) } catch { data = text }
  return { status: r.status, data, cookie: r.headers.get('set-cookie')?.split(';')[0] }
}
// --- login owner ---
let r = await req(null, 'POST', '/api/auth/login', { email: 'owner@bimbel.local', password: 'testpassword123' })
check('login owner', r.status === 200, JSON.stringify(r.data))
const owner = r.cookie
r = await req(owner, 'GET', '/api/auth/me')
check('me owner', (r.data.role||r.data.user?.role) === 'OWNER', JSON.stringify(r.data))
const ownerId = r.data.id||r.data.user?.id
r = await req(owner, 'PUT', '/api/settings', { name: 'Bimbel Uji', groupPercent: 50, privatePercent: 60, maxMakeups: 2, minNoticeHours: 6, linkDays: 30, durationMinutes: 60, makeupAbsencePolicy: 'REOPEN', bankInfo: 'BCA 123 a.n. Uji' })
check('simpan pengaturan', r.status === 200, JSON.stringify(r.data))
// --- guru + paket ---
r = await req(owner, 'POST', '/api/users', { name: 'Bu Uji', email: 'uji@bimbel.test', password: 'password123456', phone: '0812000000', subjects: 'Matematika' })
check('buat guru', r.status === 201, JSON.stringify(r.data))
const teacherId = r.data.id
r = await req(owner, 'POST', '/api/packages', { name: 'Privat 4x Uji', service: 'PRIVATE', price: 600000, total: 4 })
check('buat pilihan paket', r.status === 201)
const templateId = r.data.id
// --- wizard siswa ---
r = await req(owner, 'POST', '/api/wizard/register', {
  student: { name: 'Siswa Uji', level: 'SD', guardianName: 'Wali Uji', guardianPhone: '081234567890' },
  cycle: { templateId, name: 'Privat 4x Uji', service: 'PRIVATE', price: 600000, total: 4 },
  createInvoice: true, invoiceDueDate: '2026-12-21', createParentLink: true,
})
check('wizard atomik', r.status === 201 && !!r.data.student && !!r.data.cycle && !!r.data.invoice && !!r.data.parentLink?.token, JSON.stringify(r.data).slice(0, 300))
console.log('WIZARD', r.status, JSON.stringify(r.data).slice(0,400))
const cycleId = r.data.cycle.id, invoiceId = r.data.invoice.id, parentToken = r.data.parentLink.token
// tandai lunas via paket -> tagihan ikut lunas
r = await req(owner, 'POST', `/api/cycles/${cycleId}/pay`, { method: 'Transfer', reference: 'UJI-1' })
check('tandai paket lunas', r.status === 200)
r = await req(owner, 'GET', '/api/invoices')
check('tagihan ikut lunas (sinkron)', r.data.find(i => i.id === invoiceId)?.status === 'PAID')
// --- guru login, setor jadwal kosong, otorisasi ---
r = await req(null, 'POST', '/api/auth/login', { email: 'uji@bimbel.test', password: 'password123456' })
check('login guru', r.status === 200)
const teacher = r.cookie
r = await req(teacher, 'PUT', '/api/availability', { slots: [
  { dayOfWeek: 1, startTime: '15:00', endTime: '20:00', note: '' },
  { dayOfWeek: 4, startTime: '15:00', endTime: '20:00', note: '' },
]})
check('guru setor jadwal kosong', r.status === 200 && r.data.length === 2, JSON.stringify(r.data))
r = await req(teacher, 'POST', '/api/lessons', { teacherId, startsAt: '2026-12-21T16:00', durationMinutes: 60, cycleIds: [cycleId] })
check('guru ditolak buat jadwal (403)', r.status === 403, 'status=' + r.status)
r = await req(teacher, 'GET', '/api/settings')
check('settings guru tanpa info bank', r.status === 200 && !r.data.bankInfo)
// --- jadwal multi-hari Senin+Kamis 2 minggu mulai Senin 14 Des 2026 16:00 ---
r = await req(owner, 'POST', '/api/lessons', {
  teacherId, startsAt: '2026-12-14T16:00', durationMinutes: 60, weeks: 2, daysOfWeek: [1, 4], cycleIds: [cycleId],
})
check('jadwal multi-hari 4 sesi', r.status === 201 && r.data.lessons?.length === 4, JSON.stringify(r.data).slice(0, 300))
check('tanpa warning (di dalam jam kosong)', (r.data.warnings || []).length === 0, JSON.stringify(r.data.warnings))
const lessons = r.data.lessons
// jadwal di luar jam kosong -> warning tapi tersimpan
r = await req(owner, 'POST', '/api/lessons', { teacherId, startsAt: '2026-12-15T16:00', durationMinutes: 60, cycleIds: [cycleId] })
check('di luar jam kosong: warning muncul', r.status === 201 && (r.data.warnings || []).length > 0, JSON.stringify(r.data.warnings))
// --- selesaikan sesi pertama (sudah lewat? 14 Des 16:00, sekarang diasumsikan setelahnya; bila belum, pakai sesi lampau terpisah) ---
let target = lessons[0]
r = await req(owner, 'GET', `/api/lessons/${target.id}`)
const partId = r.data.participants?.[0]?.id
check('detail sesi ada peserta', !!partId, JSON.stringify(r.data).slice(0, 200))
r = await req(teacher, 'POST', `/api/lessons/${target.id}/finish`, {
  entries: [{ participationId: partId, attendance: 'PRESENT' }],
  reports: [{ participationId: partId, topic: 'Pecahan', progress: 'Bisa menyamakan penyebut', understanding: 'Baik', difficulty: '', nextSteps: 'Latihan soal cerita' }],
  submit: true,
})
if (r.status !== 200) {
  // sesi belum mulai -> buat sesi kemarin lalu selesaikan
  check('finish sesi belum mulai ditolak', /belum|mulai/i.test(JSON.stringify(r.data)), JSON.stringify(r.data))
  const y = new Date(Date.now() - 86400000)
  const pad = n => String(n).padStart(2, '0')
  const startsAt = `${y.getFullYear()}-${pad(y.getMonth() + 1)}-${pad(y.getDate())}T16:00`
  r = await req(owner, 'POST', '/api/lessons', { teacherId, startsAt, durationMinutes: 60, cycleIds: [cycleId] })
  target = r.data.lessons[0]
  r = await req(owner, 'GET', `/api/lessons/${target.id}`)
  const pid = r.data.participants[0].id
  r = await req(teacher, 'POST', `/api/lessons/${target.id}/finish`, {
    entries: [{ participationId: pid, attendance: 'PRESENT' }],
    reports: [{ participationId: pid, topic: 'Pecahan', progress: 'Bisa menyamakan penyebut', understanding: 'Baik', difficulty: '', nextSteps: 'Latihan soal cerita' }],
    submit: true,
  })
}
check('finish sesi atomik (absen+laporan)', r.status === 200, JSON.stringify(r.data).slice(0, 200))
r = await req(owner, 'GET', '/api/reports?status=SUBMITTED')
check('laporan masuk antrean review', r.data.length >= 1)
const reportId = r.data[0]?.id
r = await req(owner, 'POST', `/api/reports/${reportId}/review`, { decision: 'APPROVED', note: '' })
check('owner setujui laporan', r.status === 200, JSON.stringify(r.data))
r = await req(owner, 'GET', '/api/fees')
check('honor guru terbentuk', r.data.some(f => f.teacherId === teacherId && f.amount > 0), JSON.stringify(r.data).slice(0, 200))
// --- portal wali ---
r = await req(null, 'GET', `/api/p/${parentToken}`)
check('portal wali JSON tampil', r.status === 200 && JSON.stringify(r.data).includes('Siswa Uji'))
check('portal wali tanpa data sensitif', !JSON.stringify(r.data).includes('081234567890'))
const portalHtml = await (await fetch(`${BASE}/p/${parentToken}`)).text()
check('portal wali HTML tampil', portalHtml.includes('Siswa Uji'))
// --- perpanjang, duplikat, bulk anggota, edit paket ---
r = await req(owner, 'POST', `/api/cycles/${cycleId}/renew`, { createInvoice: true, dueDate: '2027-01-04' })
check('perpanjang paket + tagihan', r.status === 201 && !!r.data.cycle && !!r.data.invoice, JSON.stringify(r.data).slice(0, 200))
r = await req(owner, 'POST', `/api/lessons/${lessons[1].id}/duplicate`, { startsAt: '2026-12-28T16:00' })
check('duplikat sesi', r.status === 201 && !!r.data.lesson, JSON.stringify(r.data).slice(0, 200))
r = await req(owner, 'POST', '/api/classes', { name: 'Kelas Uji', subject: 'Matematika', service: 'GROUP', location: 'Bimbel Agape' })
const classId = r.data.id
r = await req(owner, 'GET', '/api/students')
const studentId = r.data[0].id
r = await req(owner, 'POST', `/api/classes/${classId}/members/bulk`, { studentIds: [studentId, studentId] })
check('anggota kelas massal idempotent', r.status === 200 && r.data.added === 1, JSON.stringify(r.data))
r = await req(owner, 'PUT', `/api/packages/${templateId}`, { name: 'Privat 4x Uji', service: 'PRIVATE', price: 650000, total: 4, active: false })
check('edit + nonaktifkan pilihan paket', r.status === 200 && r.data.active === false && r.data.price === 650000, JSON.stringify(r.data))
// --- UI browser ---
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const errors = []
page.on('pageerror', e => errors.push(String(e)))
await page.goto(BASE + '/')
await page.getByPlaceholder('owner@bimbel.local').fill('owner@bimbel.local')
await page.locator('input[type="password"]').fill('testpassword123')
await page.getByRole('button', { name: 'Masuk' }).click()
await page.waitForTimeout(1500)
check('UI login owner + Beranda tampil', (await page.locator('body').innerText()).includes('Perlu Tindakan'))
await page.screenshot({ path: '/tmp/bimbel-beranda.png' })
await page.goto(BASE + '/lessons')
await page.waitForTimeout(1200)
const lessonsText = await page.locator('body').innerText()
check('UI halaman Jadwal tampil', lessonsText.includes('Jadwal'))
await page.screenshot({ path: '/tmp/bimbel-jadwal.png' })
await page.setViewportSize({ width: 390, height: 844 })
await page.goto(BASE + '/')
await page.waitForTimeout(1200)
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
check('UI mobile tanpa overflow horizontal', !overflow)
await page.screenshot({ path: '/tmp/bimbel-mobile.png' })
check('UI tanpa error JS', errors.length === 0, errors.join(' | '))
await browser.close()
console.log(results.join('\n'))
console.log(`\nTOTAL: ${pass} pass, ${fail} fail`)
process.exit(fail ? 1 : 0)
