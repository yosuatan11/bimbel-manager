import { chromium } from 'playwright-core'
const BASE = 'http://127.0.0.1:18082'
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
const page = await ctx.newPage()
await page.goto(BASE); await page.waitForTimeout(900)
await page.fill('input[type="email"]', 'owner@bimbel.local'); await page.fill('input[type="password"]', 'testpassword123')
await page.click('button[type="submit"]'); await page.waitForTimeout(1600)
async function click(text) {
  const el = page.locator(`button:has-text("${text}"), a:has-text("${text}")`).first()
  await el.scrollIntoViewIfNeeded().catch(() => {}); await el.click().catch(e => console.log('fail', text)); await page.waitForTimeout(1200)
}
await click('Jadwal & Laporan'); await click('Laporan & Review'); await click('Menunggu Review')
console.log(await page.evaluate(() => document.body.innerText.slice(0, 1600)))
console.log('BUTTONS', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('button')].filter(e => e.offsetParent).map(e => e.innerText.trim()).filter(Boolean))))
await browser.close()
