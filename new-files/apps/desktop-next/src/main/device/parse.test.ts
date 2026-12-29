import { describe, expect, it } from 'vitest'
import { placesOf, sayWhy } from './adb'
import { devicesIn, elementAt, isDevice, partsIn, quoted, sizeIn, typed, videoSize } from './parse'

it('reads the devices', () => {
  const said = `* daemon started successfully
List of devices attached
R5CT1234ABC            device usb:1-1 product:shiba model:Pixel_8 device:shiba transport_id:1
emulator-5554          device product:sdk_gphone64_arm64 model:sdk_gphone64_arm64 device:emu64a transport_id:2
192.168.1.20:5555      unauthorized transport_id:3
0A1B2C                 offline usb:1-2 transport_id:4
`
  expect(devicesIn(said)).toEqual([
    { id: 'R5CT1234ABC', name: 'Pixel 8', kind: 'phone', state: 'ready' },
    { id: 'emulator-5554', name: 'Android emulator', kind: 'emulator', state: 'ready' },
    { id: '192.168.1.20:5555', name: 'Android phone', kind: 'phone', state: 'ask' },
    { id: '0A1B2C', name: 'Android phone', kind: 'phone', state: 'offline' },
  ])
  expect(devicesIn('List of devices attached\n\n')).toEqual([])
})
it('takes no switch for a device', () => {
  for (const bad of ['-a', '', 'a b', 'x;reboot', undefined, 3]) expect(isDevice(bad), String(bad)).toBe(false)
})
it('reads the size as the screen is turned now', () => {
  expect(sizeIn('init=1080x2400 420dpi cur=2400x1080 app=2400x1080')).toEqual({ width: 2400, height: 1080 })
  expect(sizeIn('Physical size: 1080x2400\nOverride size: 720x1600')).toEqual({ width: 720, height: 1600 })
  expect(sizeIn('nothing')).toBeNull()
  expect(videoSize({ width: 1080, height: 2400 })).toEqual({ width: 720, height: 1600 })
  expect(videoSize({ width: 1344, height: 2992 })).toEqual({ width: 720, height: 1600 })
})
it('types what Android can type, and says when it cannot', () => {
  expect(typed('hello there')).toEqual(['hello%sthere'])
  expect(typed('100%s off')).toEqual(['100%', 's%soff'])
  expect(typed('señal')).toBeNull()
  expect(typed('')).toBeNull()
})
it("quotes for the phone's shell", () => {
  expect(quoted("it's; reboot $(id)")).toBe(`'it'\\''s; reboot $(id)'`)
})

describe('the element at a place', () => {
  const screen = { width: 1000, height: 2000 }
  const node = (bounds: string, attrs = '', inside = '') => `<node text="" package="com.acme" class="android.view.View" ${attrs} bounds="${bounds}">${inside}</node>`
  const at = (xml: string, x: number, y: number) => elementAt(`<hierarchy>${xml}</hierarchy>`, { x, y }, screen)
  it('is the button around the words', () => {
    const xml = node('[0,0][1000,2000]', '', node('[100,1800][900,1900]', 'clickable="true" resource-id="com.acme:id/pay"', '<node text="Pay &amp; go" class="android.widget.TextView" package="com.acme" bounds="[400,1820][600,1880]" />'))
    expect(at(xml, 0.5, 0.925)).toEqual({ id: 'com.acme:id/pay', type: 'android.view.View', text: 'Pay & go', description: '', app: 'com.acme', box: { x: 0.1, y: 0.9, width: 0.8, height: 0.05 } })
  })
  it('is not a page that takes presses', () => {
    const xml = node('[0,0][1000,2000]', 'clickable="true"', node('[100,100][300,200]', 'content-desc="Logo"'))
    expect(at(xml, 0.2, 0.07)?.description).toBe('Logo')
  })
  it('never says a password', () => {
    expect(at('<node text="hunter2" password="true" class="android.widget.EditText" package="com.acme" clickable="true" bounds="[0,0][500,100]" />', 0.1, 0.01)?.text).toBe('')
  })
  it('is nothing where nothing is', () => {
    expect(at(node('[0,0][100,100]'), 0.9, 0.9)).toBeNull()
  })
})

it('looks for adb where Android puts it', () => {
  expect(placesOf({ PATH: '/usr/bin' }, '/Users/ana', 'darwin')).toEqual(['/Users/ana/Library/Android/sdk/platform-tools/adb', '/usr/bin/adb', '/opt/homebrew/bin/adb', '/usr/local/bin/adb'])
  expect(placesOf({ ANDROID_HOME: '/sdk', PATH: '' }, '/home/ana', 'linux')[0]).toBe('/sdk/platform-tools/adb')
})
it('says what the person can do', () => {
  expect(sayWhy('java.lang.SecurityException: Injecting input events requires the caller to have the INJECT_EVENTS permission')).toMatch('Security settings')
  expect(sayWhy("error: device 'X' not found")).toBe('The phone is no longer connected.')
})

it('gives the agent what says or does something, and never what is in a password field', () => {
  const node = (attrs: string, inside = '') => `<node ${attrs}>${inside}</node>`
  const xml = `<hierarchy rotation="0">${node(
    'class="android.widget.FrameLayout" package="com.acme.shop" bounds="[0,0][1000,2000]"',
    [
      node('class="android.widget.ScrollView" scrollable="true" bounds="[0,0][1000,1500]"', node('text="Your cart" class="android.widget.TextView" bounds="[0,0][500,100]"')),
      node('class="android.view.View" clickable="true" bounds="[0,1600][1000,1800]"', node('text="Check out" class="android.widget.TextView" bounds="[400,1650][600,1750]"')),
      node('text="hunter2" class="android.widget.EditText" password="true" bounds="[0,1500][1000,1600]"'),
      node('text="Below" class="android.widget.TextView" bounds="[0,2100][500,2200]"'),
      node('class="android.view.View" bounds="[0,0][10,10]"'),
    ].join(''),
  )}</hierarchy>`
  const parts = partsIn(xml, { width: 1000, height: 2000 })
  expect(parts.map(({ text, scrolls, presses }) => [text, scrolls, presses])).toEqual([
    ['', true, false],
    ['Your cart', false, false],
    ['Check out', false, true],
    ['Check out', false, false],
    ['', false, false],
  ])
  expect(JSON.stringify(parts)).not.toContain('hunter2')
  expect(parts[2]!.box).toEqual({ x: 0, y: 0.8, width: 1, height: 0.1 })
})
