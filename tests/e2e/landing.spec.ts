import { test, expect } from '@playwright/test'

test('landing działa na desktopie i telefonie', async ({ browser, request }) => {
  const html = await (await request.get('/')).text()
  expect(html).toContain('Twoja kuchnia')
  expect(html).toContain('<link rel="canonical" href="https://kitchen.familyos.pl"')
  expect(await (await request.get('/robots.txt')).text()).toContain('https://kitchen.familyos.pl/sitemap.xml')
  expect(await (await request.get('/sitemap.xml')).text()).toContain('<loc>https://kitchen.familyos.pl/</loc>')
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport })
    await page.goto('/')
    await expect(page.getByRole('heading', { name: /Twoja kuchnia/ })).toBeVisible()
    await expect(page.getByRole('link', { name: /Otwórz KitchenOS/ })).toHaveAttribute('href', '/?login=1')
    await expect(page.locator('#faq details')).toHaveCount(4)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
    await page.screenshot({ path: `test-results/landing-${viewport.width}.png`, fullPage: true })
    await page.getByRole('link', { name: /Otwórz KitchenOS/ }).click()
    await expect(page.getByText('Zaloguj się', { exact: false }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Zaloguj', exact: true })).toBeVisible()
    await expect(page.getByText(/bootstrap|Utwórz administratora/i)).toHaveCount(0)
    await page.screenshot({ path: `test-results/login-${viewport.width}.png`, fullPage: true })
    await page.getByRole('button', { name: 'Załóż konto', exact: true }).click()
    await expect(page.getByPlaceholder('Jan', { exact: true })).toBeVisible()
    await expect(page.getByText(/bootstrap|Utwórz administratora/i)).toHaveCount(0)
    await page.getByRole('button', { name: 'Mam już konto' }).click()
    await expect(page.getByRole('button', { name: 'Zaloguj', exact: true })).toBeVisible()
    await page.close()
  }
})

test('Google Analytics działa dopiero po zgodzie i można ją wycofać', async ({ page }) => {
  const requests: string[] = []
  await page.route(/googletagmanager\.com|google-analytics\.com/, async route => {
    requests.push(route.request().url())
    await route.abort()
  })
  await page.goto('/')
  const banner = page.getByRole('complementary', { name: 'Zgoda na analitykę' })
  await expect(banner).toBeVisible()
  expect(requests).toEqual([])
  await banner.getByRole('button', { name: 'Zgadzam się' }).click()
  await expect(banner).toBeHidden()
  await expect.poll(() => requests.some(url => url.includes('G-QCNWMQRMFD'))).toBeTruthy()
  await page.goto('/prywatnosc')
  await page.getByRole('link', { name: 'Zmień ustawienia analityki' }).click()
  await expect(banner).toBeVisible()
  await banner.getByRole('button', { name: 'Nie, dziękuję' }).click()
  await expect(banner).toBeHidden()
  expect(await page.evaluate(() => localStorage.getItem('kitchenos.analyticsConsent.v1'))).toBe('denied')
})
test('kopiuje tylko dane kuchni bez sesji i bez nadpisywania', async ({ page, context, request }) => {
  await context.addInitScript(() => { Date.now = () => Date.parse('2027-01-02T12:00:00Z') })
  const body = await (await request.get('/przenies.html')).text()
  await context.route('https://*/przenies.html', route => route.fulfill({ contentType: 'text/html', body }))
  await page.goto('https://kitchen.familyos.pl/przenies.html')
  await page.evaluate(() => localStorage.setItem('kitchenOS_planner_1', '[2]'))
  await page.goto('https://kitchenos.pl/przenies.html')
  await page.evaluate(() => {
    localStorage.setItem('kitchenOS_token', 'private')
    localStorage.setItem('kitchenOS_planner_1', '[1]')
    localStorage.setItem('kitchenOS_shopping_list_1', '{}')
  })
  await page.reload()
  const popup = page.waitForEvent('popup')
  await page.getByRole('button').click()
  const copy = await popup
  await expect(copy.getByRole('status')).toContainText('Skopiowane wpisy: 1')
  expect(await copy.evaluate(() => ({ ...localStorage }))).toEqual({
    kitchenOS_planner_1: '[2]', kitchenOS_shopping_list_1: '{}',
  })
})
