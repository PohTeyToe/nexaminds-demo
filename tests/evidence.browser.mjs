// Run after npm run build and npx playwright install chromium.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { preview } from 'vite'

let server, browser, url
before(async () => {
  server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
  url = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
})
after(async () => {
  await browser?.close()
  await server?.close()
})

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  for (const [link, cell, finding] of [
    ['One of 4 Claude missed', 'Provinces_East!B9', 'August 2026'],
    ['Claude caught this one, with a hint', 'Summary!B5', 'double counts e-commerce'],
  ]) {
    test(`${viewport.width}px: ${link} opens ${cell} after another selection`, async t => {
      const page = await browser.newPage({ viewport })
      t.after(() => page.close())
      await page.goto(url)
      const evidence = page.locator('#profile')
      const button = name => evidence.getByRole('button', { name, exact: true })
      if (cell === 'Summary!B5') await page.getByRole('button', { name: '2. Series: Double count' }).click()
      for (const otherTab of [false, true]) {
        await button('Canada!B8 missed').click()
        assert.match(await evidence.locator('.proof').innerText(), /Canada!B8/)
        if (otherTab) await button('Tests').click()
        await page.getByRole('link', { name: link, exact: true }).click()
        assert.equal(await button('Profile').getAttribute('aria-pressed'), 'true')
        const proof = await evidence.locator('.proof').innerText()
        assert.ok(proof.includes(cell) && proof.includes(finding), proof)
        await page.waitForFunction(() => {
          const top = document.getElementById('profile').getBoundingClientRect().top
          return top >= -1 && top < 100
        }, null, { timeout: 3000 })
      }
    })
  }
}
