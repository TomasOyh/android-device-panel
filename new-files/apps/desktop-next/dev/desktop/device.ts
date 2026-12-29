import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { Page } from 'playwright-core'
import { type Check, type Checks, pause, until } from './lab'

// The phone beside a session, with a made-up phone (dev/desktop/phone/adb.mjs).

const SESSION = 'cs_images'
const PHONE = resolve('dev/desktop/phone/adb.mjs')
const folders = new Map<string, string>()

const phone = (set: Record<string, string> = {}, more: Record<string, string> = {}) => async (home: string, base: string) => {
  const folder = join(home, 'phone')
  const tools = join(home, 'sdk', 'platform-tools')
  await mkdir(folder, { recursive: true })
  await mkdir(tools, { recursive: true })
  await chmod(PHONE, 0o755)
  await symlink(PHONE, join(tools, 'adb'))
  for (const [name, value] of Object.entries(set)) await writeFile(join(folder, name), value)
  folders.set(base, folder)
  return { NEXUS_ELECTRON_ENGINE_URL: `${base.replace('http', 'ws')}/engine`, ANDROID_HOME: join(home, 'sdk'), PHONE_FOLDER: folder, ...more }
}
const told = (base: string) => readFile(join(folders.get(base)!, 'input'), 'utf8').catch(() => '')

async function openDevice(page: Page) {
  await page.evaluate((id) => void (location.hash = `/session/${id}`), SESSION)
  await page.getByText('It is 180 KB now.').waitFor()
  await page.getByRole('button', { name: 'Show the side pane' }).click()
  await page.getByRole('tab', { name: 'Device' }).click()
}
const screenOf = (page: Page) => page.getByTestId('device-screen')
/** The colour of the video at a place, 0 to 1. */
const colour = (page: Page, x: number, y: number) =>
  page.evaluate(([x, y]) => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid=device-screen]')!.parentElement!.querySelector('canvas')!
    return [...canvas.getContext('2d')!.getImageData(Math.round(canvas.width * x!), Math.round(canvas.height * y!), 1, 1).data].slice(0, 3)
  }, [x, y])
const near = (got: number[], want: number[]) => assert.ok(got.every((value, at) => Math.abs(value - want[at]!) < 14), `${got} is not ${want}`)
/** The button's own ground, beside its words. */
const BUTTON = [0.15, 0.91] as const
const BLUE = [28, 92, 255]
const PALE = [233, 237, 248]
const shows = (page: Page, want: number[]) => until(async () => near(await colour(page, ...BUTTON), want))
const tapAt = async (page: Page, x: number, y: number) => {
  const box = (await screenOf(page).boundingBox())!
  await page.mouse.click(box.x + box.width * x, box.y + box.height * y)
}
export const onPhone = (then: Check, set?: Record<string, string>, more?: Record<string, string>) => ({
  env: phone(set, more),
  run: (async (lab) => {
    await openDevice(lab.page)
    await then(lab)
  }) as Check,
})

export const showsCart: Check = ({ page }) => shows(page, BLUE)
export const pickPay: Check = async ({ page }) => {
  await shows(page, BLUE)
  await tapAt(page, ...BUTTON)
  await shows(page, PALE)
  await page.getByRole('button', { name: 'Select an element for the message' }).click()
  await tapAt(page, ...BUTTON)
  await page.getByText('Element and screenshot added to your message').waitFor()
}

export const device: Checks = {
  'device: the screen shows live, and a click is a tap at the same place': onPhone(async ({ page, base }) => {
    await shows(page, BLUE)
    await tapAt(page, ...BUTTON)
    // The phone sends one picture and then nothing: it must show without the next one.
    await shows(page, PALE)
    const [, x, y] = /tap (\d+) (\d+)/.exec(await told(base))!.map(Number)
    assert.ok(Math.abs(x! - 1080 * BUTTON[0]) < 6 && Math.abs(y! - 2400 * BUTTON[1]) < 6, `${x}, ${y}`)
    await page.getByRole('button', { name: 'Back', exact: true }).last().click()
    await shows(page, BLUE)
  }),
  'device: a drag is a swipe, and the keyboard types in order': onPhone(async ({ page, base }) => {
    await shows(page, BLUE)
    const box = (await screenOf(page).boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.3, { steps: 4 })
    await page.mouse.up()
    await screenOf(page).focus()
    await page.keyboard.type("it's 5% off")
    await page.keyboard.press('Enter')
    await until(async () => {
      const lines = (await told(base)).trim().split('\n')
      assert.match(lines[0]!, /^swipe 5\d\d 16\d\d 5\d\d 7\d\d \d+$/)
      assert.equal(lines.filter((line) => line.startsWith('text ')).map((line) => line.slice(5).replaceAll('%s', ' ')).join(''), "it's 5% off")
      assert.equal(lines.at(-1), 'keyevent KEYCODE_ENTER')
    })
    await page.keyboard.press('Escape')
    assert.equal(await screenOf(page).evaluate((one) => document.activeElement === one), false, 'the keyboard has no way out')
  }),
  'device: an element goes into the message with its picture': onPhone(async (lab) => {
    await pickPay(lab)
    const box = lab.page.getByRole('textbox', { name: 'Reply to the agent' }).or(lab.page.getByPlaceholder('Reply to the agent'))
    const text = await box.first().evaluate((one) => (one as HTMLTextAreaElement).value ?? one.textContent)
    for (const words of ['Element on Pixel 8', 'ID: com.acme.shop:id/pay', 'Text: Pay $227']) assert.ok(text.includes(words), `${words} is not in ${text}`)
    await lab.page.getByText('device.jpg').or(lab.page.getByAltText('device.jpg')).or(lab.page.getByRole('button', { name: /device\.jpg/ })).first().waitFor()
    // Selecting is no tap.
    assert.equal((await told(lab.base)).match(/tap/g)?.length, 1)
  }),
  'device: a recording that ends goes on by itself': onPhone(
    async ({ page }) => {
      await shows(page, BLUE)
      await new Promise((done) => setTimeout(done, 3_000))
      await tapAt(page, ...BUTTON)
      await shows(page, PALE)
    },
    {},
    { PHONE_RECORDS: '2300' },
  ),
  'device: a phone without video shows pictures': onPhone(
    async ({ page }) => {
      await page.getByText('No live video: showing pictures').waitFor()
      await shows(page, BLUE)
      await tapAt(page, ...BUTTON)
      await shows(page, PALE)
    },
    { video: 'no' },
  ),
  'device: a phone that comes, asks, and goes': onPhone(
    async ({ page, base }) => {
      const say = (state: string) => writeFile(join(folders.get(base)!, 'state'), state)
      await page.getByText('Connect a device').waitFor()
      await say('unauthorized')
      await page.getByText('Allow this computer on your phone').waitFor()
      await say('device')
      await shows(page, BLUE)
      await say('none')
      await page.getByText('Connect a device').waitFor()
    },
    { state: 'none' },
  ),
  'device: the agent asks, uses the phone while the person watches, and they take it back': onPhone(async ({ page, base, fake }) => {
    await shows(page, BLUE)
    const agent = await fake.agent(base)
    const use = (tool: string, args: object = {}) => agent.tool(SESSION, tool, args)
    const allow = async (button: string) => {
      const press = page.getByRole('button', { name: button, exact: true })
      await press.waitFor()
      // The card takes no press that was on its way when it came up.
      await pause(700)
      await press.click()
    }
    const read = use('device_read')
    await page.getByRole('region', { name: 'The agent wants to use a device' }).waitFor()
    assert.equal(await told(base), '')
    await allow('Allow')
    const { elements } = (await read) as { elements: { ref: string; text?: string; presses?: boolean }[] }
    const checkout = elements.find(({ text, presses }) => presses && text === 'Check out')!
    const tapped = use('device_tap', { element: checkout.ref })
    await page.getByTestId('agent-touch').waitFor()
    assert.deepEqual(await tapped, { result: 'Tapped “Check out”' })
    await shows(page, PALE)
    assert.match(await told(base), /^tap 540 2187$/m)
    assert.ok(String((await use('device_screenshot')).data).length > 1_000)

    assert.deepEqual(await use('device_type', { text: 'SALE 5' }), { result: 'Typed' })
    assert.match(await told(base), /^text SALE%s5$/m)
    // A button that pays asks each time.
    const pay = use('device_tap', { x: 0.5, y: 0.91 })
    await page.getByRole('heading', { name: 'Press “Pay $227” on Pixel 8?' }).waitFor()
    await allow('Press once')
    assert.deepEqual(await pay, { result: 'Tapped “Pay $227”' })
    assert.match(String((await use('device_open', { app: 'com.nobody.home' })).error), /not installed/)
    await use('device_open', { app: 'com.acme.shop' })
    await shows(page, BLUE)

    await page.getByRole('button', { name: 'Take over' }).click()
    const refused = use('device_key', { key: 'back' })
    await allow('Don’t allow'.replace('’', "'"))
    assert.match(String((await refused).error), /did not allow this device/)
    assert.doesNotMatch(await told(base), /BACK/)
  }),
}
