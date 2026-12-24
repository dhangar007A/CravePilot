import { test, expect as defaultExpect } from '@playwright/test'

const base = process.env.TEST_URL ?? 'http://127.0.0.1:3000'
// Remote tests include HTTPS transit and shared free-tier CPU time.
const expect = process.env.TEST_URL ? defaultExpect.configure({ timeout: 15000 }) : defaultExpect
test.use({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
const send = async (page,text) => {
  const input = page.getByRole('textbox',{name:'Message Genie'})
  await input.fill(text)
  await input.press('Enter')
}

test('guest order survives refresh, tool trace opens and status arrives by SSE', async ({page}) => {
  await page.goto(base)
  await send(page,'Something spicy under ₹300 within 30 minutes, no peanuts')
  const approve = page.getByRole('button',{name:/Place order/})
  await expect(approve).toBeVisible()
  await page.locator('.trace summary').first().click()
  await expect(page.locator('.trace').first()).toContainText('preview_order')
  await page.reload()
  await expect(approve).toBeVisible()
  await approve.click()
  await expect(page.getByText(/Order placed!/)).toBeVisible()
  await expect(page.locator('.tracking b')).toHaveText('accepted', {timeout:21000})
  await page.getByRole('button',{name:'Cancel order'}).click()
  await expect(page.locator('.tracking b').last()).toHaveText('cancelled')
})

test('mobile guest, preferences, quantity change and decline', async ({page}) => {
  await page.setViewportSize({width:360,height:780})
  await page.goto(base)
  await page.getByRole('button',{name:'View cart'}).click()
  await page.getByRole('button',{name:'Edit preferences'}).click()
  await page.getByLabel('Default budget').fill('1500')
  await page.getByRole('button',{name:'peanut',exact:true}).click()
  await page.getByRole('button',{name:'Save preferences'}).click()
  await expect(page.locator('dialog')).toHaveCount(0)
  await page.getByRole('button',{name:'Masala dosa'}).click()
  await expect(page.getByText('No thanks')).toBeVisible()
  await send(page,'make it two')
  await expect(page.locator('.approval').last()).toContainText('2 ×')
  await page.getByText('No thanks').click()
  await expect(page.getByText(/won’t place/)).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('account signup, sign out and sign in', async ({page}) => {
  const email = 'test-' + crypto.randomUUID() + '@example.org'
  const password = crypto.randomUUID()
  await page.goto(base)
  await page.getByRole('button',{name:'Sign in',exact:true}).click()
  await page.getByText('New here?',{exact:false}).click()
  const credentials = async () => {
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill(password)
  }
  await credentials()
  await page.locator('dialog .primary').click()
  await page.getByRole('button',{name:'Account',exact:true}).click()
  await page.getByText(/Sign out/).click()
  await page.getByRole('button',{name:'Sign in',exact:true}).click()
  await credentials()
  await page.locator('dialog .primary').click()
  await expect(page.getByRole('button',{name:'Account',exact:true})).toBeVisible()
})
