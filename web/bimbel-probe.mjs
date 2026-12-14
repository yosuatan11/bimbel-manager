import { chromium } from 'playwright-core'
const BASE = 'http://127.0.0.1:18082'
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] })
async function dump(who, email, pw, paths) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await ctx.newPage()
  await page.goto(BASE); await page.waitForTimeout(1000)
  console.log('=== LOGIN', who, '===')
  console.log(await page.evaluate(() => document.body.innerText.slice(0, 600)))
  await page.fill('input[type="email"]', email)
  await page.fill('input[type="password"]', pw)
  await page.click('button[type="submit"]'); await page.waitForTimeout(1800)
  for (const p of paths) {
    await page.goto(BASE + p); await page.waitForTimeout(1300)
    const info = await page.evaluate(() => {
      const els = [...document.querySelectorAll('a,button')].filter(e => e.offsetParent !== null)
      return {
        url: location.pathname,
        nav: els.map(e => (e.innerText || '').trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 60),
        text: document.body.innerText.slice(0, 900),
      }
    })
    console.log(`\n--- ${who} ${p} -> ${info.url} ---`)
    console.log('BUTTONS/LINKS:', JSON.stringify(info.nav))
    console.log(info.text)
  }
  await ctx.close()
}
await dump('owner', 'owner@bimbel.local', 'testpassword123', ['/', '/students', '/lessons', '/finance', '/settings'])
await dump('guru', 'uji@bimbel.test', 'password123456', ['/', '/availability', '/lessons', '/reports', '/fees'])
await browser.close()
