// The device panel of Nexus with a virtual Android phone.
//   demo.mts open     opens the app and leaves it to you
//   demo.mts film     plays the demo by itself, checks each step, and keeps its pictures in ./film
//   demo.mts rehearse the agent's part, with Nexus's real engine and a scripted agent in the model's place
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'

const here = import.meta.dirname
const app = join(here, '..', 'nexus', 'apps', 'desktop-next')
process.chdir(app)
const load = (file: string) => import(join(app, file))
const { startFake } = await load('dev/fake/server.ts')
const { fakeEnv } = await load('dev/env.ts')
const { _electron } = await load('node_modules/playwright-core/index.mjs')
// The package gets the program on first use.
const electron: string = createRequire(join(app, 'package.json'))('electron')
const sdk = process.env.ANDROID_HOME ?? join(homedir(), 'Library', 'Android', 'sdk')
const adb = (...words: string[]) => execFileSync(join(sdk, 'platform-tools', 'adb'), words, { encoding: 'utf8' })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const film = process.argv[2] === 'film'
const rehearse = process.argv[2] === 'rehearse'

const fake = await startFake()
const base = fake.at(rehearse ? 'empty' : 'default', 'demo')
let shop = ''
const { env, remove } = await fakeEnv(base, async (home: string) => (rehearse ? withEngine(home) : { NEXUS_ELECTRON_ENGINE_URL: `${base.replace('http', 'ws')}/engine`, ANDROID_HOME: sdk }))
/** The real engine, in a home of its own. Where it starts Claude Code it finds a script (agent.mjs): no model, no account. */
async function withEngine(home: string) {
  shop = join(home, 'acme-shop')
  cpSync(join(here, 'shop'), shop, { recursive: true, filter: (from) => !/\/(build|\.git)$/.test(from) })
  const git = (...words: string[]) => execFileSync('git', ['-c', 'user.name=Demo', '-c', 'user.email=demo@example.com', ...words], { cwd: shop, stdio: 'ignore' })
  git('init', '-b', 'main')
  git('add', '.')
  git('commit', '-m', 'Acme Shop')
  mkdirSync(join(home, 'bin'))
  const engine = join(app, 'resources', 'bin', 'nexus-host')
  const stand = join(here, '..', 'rust', 'target', 'debug', 'fake-claude')
  writeFileSync(join(home, 'bin', 'claude'), `#!/bin/sh\nexport ANDROID_HOME='${sdk}' PATH="${process.env.PATH}"\nexec '${process.execPath}' '${join(here, 'agent.mjs')}' '${stand}' "$@"\n`, { mode: 0o755 })
  return { NEXUS_HOST_BINARY: engine, ANDROID_HOME: sdk, PATH: `${join(home, 'bin')}:/usr/bin:/bin` }
}
const nexus = await _electron.launch({ executablePath: electron, args: ['.'], env, timeout: 30_000 })
let failed = false
try {
  const page = await nexus.firstWindow()
  page.setDefaultTimeout(15_000)
  await page.locator('html[data-ready]').waitFor({ timeout: 30_000 })
  await nexus.evaluate(({ BrowserWindow }: any) => BrowserWindow.getAllWindows()[0].setBounds({ x: 40, y: 40, width: 1360, height: 860 }))
  if (rehearse) await rehearsal(page)
  else {
  await page.evaluate(() => void (location.hash = '/session/cs_images'))
  await page.getByText('It is 180 KB now.').waitFor()
  await page.getByRole('button', { name: 'Show the side pane' }).click()
  await page.getByRole('tab', { name: 'Device' }).click()
  const screen = page.getByTestId('device-screen')
  await screen.waitFor()
  if (!film) {
    console.log('Nexus is open. Close its window to end.')
    await new Promise((done) => nexus.once('close', done))
  } else await play(page, screen)
  }
} catch (error) {
  failed = true
  console.error(error)
  await nexus.firstWindow().then((page: any) => page.screenshot({ path: join(here, 'failed.png') })).catch(() => {})
} finally {
  await nexus.close().catch(() => {})
  await fake.close()
  await remove()
}
process.exit(failed ? 1 : 0)

async function play(page: any, screen: any) {
  const focus = () => /mCurrentFocus=.*?([\w.]+\/[\w.]+)/.exec(adb('shell', 'dumpsys', 'window'))?.[1]
  // A pointer that the pictures show.
  await page.evaluate(`(() => { const p = document.createElement('div'); p.id = 'pointer'; p.style.cssText = 'position:fixed;z-index:99999;left:0;top:0;width:22px;height:22px;pointer-events:none;transform:translate(700px,500px)'; p.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l14 8-6 1.6L8 18z" fill="#111" stroke="#fff" stroke-width="1.4"/></svg>'; document.body.append(p); addEventListener('mousemove', (e) => { p.style.transform = 'translate(' + (e.clientX - 3) + 'px,' + (e.clientY - 2) + 'px)' }, true) })()`)
  let at = { x: 700, y: 500 }
  const glide = async (x: number, y: number) => {
    const from = at
    const steps = 26
    for (let i = 1; i <= steps; i++) {
      const part = i / steps
      const eased = part * part * (3 - 2 * part)
      await page.mouse.move(from.x + (x - from.x) * eased, from.y + (y - from.y) * eased)
      await wait(16)
    }
    at = { x, y }
  }
  const to = async (one: any) => {
    const box = await one.boundingBox()
    await glide(box.x + box.width / 2, box.y + box.height / 2)
  }
  const press = async (one: any) => {
    await to(one)
    await wait(200)
    await page.mouse.click(at.x, at.y)
  }
  const place = async (x: number, y: number) => {
    const box = await screen.boundingBox()
    return [box.x + box.width * x, box.y + box.height * y] as const
  }
  const size = /cur=(\d+)x(\d+)/.exec(adb('shell', 'dumpsys', 'window', 'displays'))!
  /** Where Android itself says that the button is. */
  const button = (id: string) => {
    const xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty')
    const [, x1, y1, x2, y2] = new RegExp(`resource-id="com.acme.shop:id/${id}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`).exec(xml) ?? []
    assert.ok(x1, `${id} is not on the phone's screen`)
    return [(Number(x1) + Number(x2)) / 2 / Number(size[1]), (Number(y1) + Number(y2)) / 2 / Number(size[2])] as const
  }
  /** The words on the phone's screen, as Android reads them. */
  const words = () => [...adb('exec-out', 'uiautomator', 'dump', '/dev/tty').matchAll(/ text="([^"]+)"/g)].map(([, word]) => word).filter((word) => !/^\d+:\d+$/.test(word!)).join('|')
  const colour = (x: number, y: number) =>
    page.evaluate(([x, y]: number[]) => {
      const canvas = document.querySelector('[data-testid=device-screen]')!.parentElement!.querySelector('canvas')!
      return [...canvas.getContext('2d')!.getImageData(Math.round(canvas.width * x!), Math.round(canvas.height * y!), 1, 1).data].slice(0, 3)
    }, [x, y])
  const shows = async (x: number, y: number, want: number[], what: string) => {
    let got: number[] = []
    for (const end = Date.now() + 8_000; Date.now() < end; await wait(60)) {
      got = await colour(x, y)
      if (got.every((value, i) => Math.abs(value - want[i]!) < 24)) return console.log(`✓ ${what}`)
    }
    throw new Error(`${what}: ${got} is not ${want}`)
  }

  adb('shell', 'am', 'start', '-n', 'com.acme.shop/.Shop')
  await wait(1500)
  const checkout = button('checkout')
  await shows(0.12, checkout[1], [28, 92, 255], 'the live video shows the app')

  const stopFilm = await record(page)

  await wait(900)
  await glide(...(await place(...checkout)))
  await wait(250)
  const pressed = Date.now()
  await page.mouse.click(at.x, at.y)
  await shows(0.12, checkout[1], [233, 237, 248], 'a click is a tap: the checkout opened')
  console.log(`  from the click to the new screen: ${Date.now() - pressed} ms`)
  await wait(1100)
  const pay = button('pay')

  await press(page.getByRole('button', { name: 'Select an element for the message' }))
  await wait(500)
  await glide(...(await place(...pay)))
  await wait(300)
  await page.mouse.click(at.x, at.y)
  await page.getByText('Element and screenshot added to your message').waitFor()
  const box = page.getByRole('textbox', { name: 'Reply to the agent' }).or(page.getByPlaceholder('Reply to the agent')).first()
  const text: string = await box.evaluate((one: any) => one.value ?? one.textContent)
  for (const words of ['com.acme.shop:id/pay', 'Pay $227']) assert.ok(text.includes(words), `${words} is not in ${text}`)
  console.log(`✓ the button is in the message:\n${text}`)
  await wait(1200)
  await press(box)
  await page.keyboard.press('ControlOrMeta+ArrowDown')
  await page.keyboard.type('Nobody can read this button. Give it the blue of the one before.', { delay: 32 })
  await wait(1600)

  // Android's own settings: a list to scroll, and a field to type in.
  adb('shell', 'am', 'start', '-a', 'android.settings.SETTINGS')
  await wait(1200)
  const top = words()
  await glide(...(await place(0.5, 0.75)))
  await page.mouse.down()
  await glide(...(await place(0.5, 0.3)))
  await page.mouse.up()
  await wait(1200)
  assert.notEqual(words(), top, 'the list did not move')
  const now = focus()
  assert.match(now ?? '', /settings/)
  await press(page.getByRole('button', { name: 'Home', exact: true }).last())
  await wait(1500)
  assert.doesNotMatch(focus() ?? '', /settings/)
  console.log('✓ a drag scrolls, and Home goes home')
  await stopFilm()
}

/** Keeps what the window shows in ./film, for video.sh. */
async function record(page: any) {
  const frames = join(here, 'film')
  rmSync(frames, { recursive: true, force: true })
  mkdirSync(frames, { recursive: true })
  const cdp = await page.context().newCDPSession(page)
  const list: { file: string; at: number }[] = []
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }: any) => {
    const file = `${String(list.length).padStart(5, '0')}.jpg`
    writeFileSync(join(frames, file), Buffer.from(data, 'base64'))
    list.push({ file, at: metadata.timestamp })
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 2720, maxHeight: 1720, everyNthFrame: 1 })
  return async () => {
    await cdp.send('Page.stopScreencast')
    writeFileSync(join(frames, 'list.json'), JSON.stringify(list))
    console.log(`✓ ${list.length} pictures, ${(list.at(-1)!.at - list[0]!.at).toFixed(1)} s`)
  }
}

async function rehearsal(page: any) {
  page.setDefaultTimeout(60_000)
  await page.getByText('What should we build?').waitFor()
  await nexus.evaluate(({ dialog }: any, folder: string) => void (dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [folder] })), shop)
  await page.getByRole('button', { name: 'Open a folder' }).click()
  await page.getByRole('main').getByRole('button', { name: 'acme-shop' }).waitFor()
  // Whoever sees the film knows what answers.
  await page.evaluate(`(() => { const p = document.createElement('div'); p.textContent = 'Rehearsal: real Nexus engine and Android, scripted agent'; p.style.cssText = 'position:fixed;z-index:99999;left:50%;bottom:6px;transform:translateX(-50%);padding:3px 12px;border-radius:99px;background:#111;color:#fff;font:12px system-ui;pointer-events:none'; document.body.append(p) })()`)
  const box = page.locator('main textarea:not([inert] *)')
  const stopFilm = await record(page)
  await box.click()
  await page.keyboard.type('The Pay button at checkout is hard to read. Fix it, and check it on the phone.', { delay: 22 })
  await page.keyboard.press('Enter')
  const ask = page.getByRole('region', { name: 'The agent wants to use a device' })
  await ask.waitFor()
  console.log('✓ the engine gave the agent the device tools, and the app asks the person')
  if (!(await page.getByRole('tab', { name: 'Device' }).count())) await page.getByRole('button', { name: 'Show the side pane' }).click()
  await page.getByRole('tab', { name: 'Device' }).click()
  await wait(2500)
  await ask.getByRole('button', { name: 'Allow', exact: true }).click()
  await page.getByTestId('agent-touch').waitFor()
  console.log('✓ the agent taps, and the panel shows where')
  await page.getByText('I checked it on the phone').waitFor({ timeout: 90_000 })
  await wait(2500)
  await stopFilm()
  const source = execFileSync('git', ['-C', shop, 'worktree', 'list', '--porcelain'], { encoding: 'utf8' }).split('\n').filter((line) => line.startsWith('worktree ')).map((line) => line.slice(9)).filter((path) => readFileSync(join(path, 'src/com/acme/shop/Shop.java'), 'utf8').includes('"Pay $227", BLUE'))
  assert.equal(source.length, 1, 'the change is not in the session')
  console.log('✓ the change is in the session, and the phone shows it')
}
