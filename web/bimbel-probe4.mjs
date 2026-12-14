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
async function click(page, text, nth = 0) {
  const el = page.locator(`button:has-text("${text}"), a:has-text("${text}")`).nth(nth)
  await el.scrollIntoViewIfNeeded().catch(() => {}); await el.click().catch(() => console.log('fail', text, nth)); await page.waitForTimeout(1100)
}
let { ctx, page } = await login('uji@bimbel.test', 'password123456')
console.log('=== guru beranda perlu tindakan ===')
console.log((await page.evaluate(() => document.body.innerText)).slice(0, 1100))
await click(page, 'Jadwal & Laporan'); await click(page, 'Jadwal Kosong Saya')
console.log('=== jadwal kosong ===')
console.log((await page.evaluate(() => document.body.innerText)).slice(0, 1200))
await click(page, 'Jadwal & Absen'); await click(page, 'Detail', 0)
console.log('=== detail panel buttons ===')
console.log(JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('button')].filter(e => e.offsetParent).map(e => e.innerText.trim()).filter(Boolean))))
await ctx.close()
;({ ctx, page } = await login('owner@bimbel.local', 'testpassword123'))
await click(page, 'Siswa & Kelas'); await click(page, 'Tautan Wali'); await click(page, 'Tampilkan Tautan')
console.log('=== tautan tampil ===')
console.log((await page.evaluate(() => document.body.innerText)).slice(0, 900))
console.log(JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('button')].filter(e => e.offsetParent).map(e => e.innerText.trim()).filter(Boolean))))
await ctx.close(); await browser.close()
