import { chromium } from 'playwright-core'
const BASE = 'http://127.0.0.1:18082'
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] })
async function login(email, pw) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await ctx.newPage()
  await page.goto(BASE); await page.waitForTimeout(900)
  await page.fill('input[type="email"]', email); await page.fill('input[type="password"]', pw)
  await page.click('button[type="submit"]'); await page.waitForTimeout(1600)
  return { ctx, page }
}
async function dump(page, label) {
  const info = await page.evaluate(() => {
    const vis = e => e.offsetParent !== null
    return {
      url: location.pathname,
      buttons: [...document.querySelectorAll('button')].filter(vis).map(e => (e.innerText || '').trim().replace(/\s+/g, ' ')).filter(Boolean),
      inputs: [...document.querySelectorAll('input,select,textarea')].filter(vis).map(e => `${e.tagName}:${e.type || ''}:${e.placeholder || ''}:${e.name || ''}`),
      labels: [...document.querySelectorAll('label')].filter(vis).map(e => e.innerText.trim().replace(/\s+/g, ' ')).filter(Boolean),
      text: document.body.innerText.slice(0, 1400),
    }
  })
  console.log(`\n=== ${label} (${info.url}) ===`)
  console.log('BUTTONS:', JSON.stringify(info.buttons))
  console.log('INPUTS:', JSON.stringify(info.inputs))
  console.log('LABELS:', JSON.stringify(info.labels))
  console.log(info.text)
}
async function click(page, text, nth = 0) {
  const el = page.locator(`button:has-text("${text}"), a:has-text("${text}")`).nth(nth)
  await el.scrollIntoViewIfNeeded().catch(() => {})
  await el.click().catch(e => console.log('click fail', text, String(e).slice(0, 100)))
  await page.waitForTimeout(1200)
}
// OWNER
let { ctx, page } = await login('owner@bimbel.local', 'testpassword123')
await click(page, 'Siswa & Kelas')
await click(page, 'Daftar Siswa Cepat')
await dump(page, 'owner modal Daftar Siswa Cepat')
await page.keyboard.press('Escape'); await page.waitForTimeout(600)
await click(page, 'Tautan Wali')
await dump(page, 'owner tab Tautan Wali')
await click(page, 'Jadwal & Laporan')
await click(page, 'Buat Jadwal')
await dump(page, 'owner modal Buat Jadwal')
await page.keyboard.press('Escape'); await page.waitForTimeout(600)
await click(page, 'Detail', 5) // sesi hari ini (selesai) - urutan desc
await dump(page, 'owner detail sesi selesai')
await page.keyboard.press('Escape'); await page.waitForTimeout(600)
await click(page, 'Laporan & Review')
await dump(page, 'owner tab Laporan & Review')
await click(page, 'Keuangan')
await click(page, 'Honor Guru')
await dump(page, 'owner tab Honor Guru')
await ctx.close()
// GURU
;({ ctx, page } = await login('uji@bimbel.test', 'password123456'))
await click(page, 'Jadwal & Laporan')
await click(page, 'Jadwal Kosong Saya')
await dump(page, 'guru Jadwal Kosong Saya')
await click(page, 'Jadwal & Absen')
await click(page, 'Detail', 0)
await dump(page, 'guru detail sesi terjadwal')
await page.keyboard.press('Escape'); await page.waitForTimeout(600)
await click(page, 'Laporan & Review')
await dump(page, 'guru Laporan')
await click(page, 'Honor Saya')
await dump(page, 'guru Honor')
await ctx.close()
await browser.close()
