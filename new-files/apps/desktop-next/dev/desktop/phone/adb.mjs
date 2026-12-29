#!/usr/bin/env node
// A made-up `adb` with a made-up phone, for dev/desktop/device.ts: a shop with two screens. It answers as Android's own
// programs do, and keeps what it was told in PHONE_FOLDER.
import { appendFileSync, existsSync, readFileSync, watch, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const here = import.meta.dirname
const folder = process.env.PHONE_FOLDER
const file = (name) => join(folder, name)
const get = (name, usual) => (existsSync(file(name)) ? readFileSync(file(name), 'utf8') : usual)
const args = process.argv.slice(2)

const node = (attrs, inside = '') => `<node ${Object.entries({ text: '', 'resource-id': '', class: 'android.view.View', package: 'com.acme.shop', 'content-desc': '', clickable: 'false', password: 'false', ...attrs }).map(([name, value]) => `${name}="${value}"`).join(' ')}>${inside}</node>`
const button = (id, text) => node({ 'resource-id': `com.acme.shop:id/${id}`, class: 'android.widget.Button', clickable: 'true', bounds: '[60,2106][1020,2268]' }, node({ text, class: 'android.widget.TextView', bounds: '[420,2150][660,2220]' }))
const SCREENS = { cart: button('checkout', 'Check out'), checkout: node({ 'resource-id': 'com.acme.shop:id/promo', class: 'android.widget.EditText', focused: 'true', hint: 'Promo code', bounds: '[60,1200][1020,1300]' }) + button('pay', 'Pay $227') }
const screen = () => get('screen', 'cart')

if (args[0] === 'devices') {
  const state = get('state', 'device')
  console.log(`List of devices attached\n${state === 'none' ? '' : `R5CT1234ABC            ${state} usb:1-1 product:shiba model:Pixel_8 device:shiba transport_id:1\n`}`)
  process.exit(0)
}
// `-s <id> <shell|exec-out> <the words, quoted for the phone's shell>`
const words = [...args[3].matchAll(/'((?:[^']|'\\'')*)'(?= |$)/g)].map(([, word]) => word.replaceAll("'\\''", "'"))
const [program, ...rest] = words
if (program === 'dumpsys') console.log('  init=1080x2400 420dpi cur=1080x2400 app=1080x2400')
else if (program === 'cmd') console.log(rest.at(-1) === 'com.acme.shop' ? 'priority=0 match=0x108000\ncom.acme.shop/.Shop' : 'No activity found')
else if (program === 'am') writeFileSync(file('screen'), 'cart')
else if (program === 'screencap') process.stdout.write(readFileSync(join(here, `${screen()}.png`)))
else if (program === 'uiautomator') process.stdout.write(`<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">${node({ class: 'android.widget.FrameLayout', bounds: '[0,0][1080,2400]' }, SCREENS[screen()])}</hierarchy>UI hierchary dumped to: /dev/tty`)
else if (program === 'input') {
  appendFileSync(file('input'), `${rest.join(' ')}\n`)
  const [what, x, y] = rest
  if (what === 'tap' && Number(x) > 60 && Number(x) < 1020 && Number(y) > 2106 && Number(y) < 2268) writeFileSync(file('screen'), 'checkout')
  if (what === 'keyevent' && x === 'KEYCODE_BACK') writeFileSync(file('screen'), 'cart')
} else if (program === 'screenrecord') {
  if (get('video', 'yes') === 'no') process.exit(1)
  // As a phone does: a picture when something changed, in pieces as the cable gives them, and then nothing.
  let shown
  const show = () => {
    if (shown === screen()) return
    shown = screen()
    const video = readFileSync(join(here, `${shown || 'cart'}.h264`))
    for (let at = 0; at < video.length; at += 4096) process.stdout.write(video.subarray(at, at + 4096))
  }
  show()
  watch(folder, show)
  setTimeout(() => process.exit(0), Number(process.env.PHONE_RECORDS ?? 180_000))
}
