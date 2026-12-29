import { beforeEach, expect, it, vi } from 'vitest'
import type { Device, DeviceAct, DeviceAgent } from '@shared/contract'
import { type Around, paysFor, type Phone, PhoneAgent, secretIn } from './agent'
import type { Part } from './parse'

vi.mock('electron', () => ({ app: { isPackaged: true, getAppPath: () => '/' } }))

const PHONE: Device = { id: 'emulator-5554', name: 'Android emulator', kind: 'emulator', state: 'ready' }
const part = (more: Partial<Part>): Part => ({ id: '', type: 'android.widget.TextView', text: '', description: '', app: 'com.acme.shop', box: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 }, presses: false, scrolls: false, field: false, focused: false, password: false, hint: '', checked: null, enabled: true, ...more })
const button = (id: string, text: string, y = 0.8) => part({ id: `com.acme.shop:id/${id}`, type: 'android.widget.Button', text, presses: true, box: { x: 0, y, width: 1, height: 0.1 } })
const field = (id: string, more: Partial<Part> = {}) => part({ id: `com.acme.shop:id/${id}`, type: 'android.widget.EditText', field: true, presses: true, ...more })

let devices: Device[]
let screen: Part[]
let acts: DeviceAct[]
let states: DeviceAgent[]
let told: string[]
let agent: PhoneAgent
const stop = vi.fn()
const never = new AbortController().signal
const run = (tool: string, args: object = {}, over = never) => agent.run(tool, args as Record<string, unknown>, over)
const asked = () => vi.waitFor(() => (expect(agent.state.ask).not.toBeNull(), agent.state.ask!))
async function allowed() {
  const read = run('device_read')
  agent.say('allow', (await asked()).id)
  return read
}

beforeEach(() => {
  devices = [PHONE]
  screen = [button('checkout', 'Check out')]
  acts = []
  states = []
  told = []
  stop.mockClear()
  const phone: Phone = {
    list: async () => devices,
    act: async (_device, act) => void acts.push(act),
    open: async () => {},
    picture: async () => 'AAAA',
    parts: async () => ({ parts: screen, size: { width: 1080, height: 2400 } }),
  }
  const around: Around = { changed: (state) => states.push(state), show: () => {}, tell: (words) => told.push(words), stopSession: stop }
  agent = new PhoneAgent('s', phone, around)
})

it('sees nothing before the person says yes, and a no is a no', async () => {
  expect(await run('device_list')).toEqual({ devices: [{ device: PHONE.id, name: PHONE.name, kind: 'emulator', ready: true, agentAllowed: false }] })
  const read = run('device_read')
  const ask = await asked()
  expect(told).toEqual(['The agent wants to use Android emulator.'])
  // An answer to another question allows nothing.
  agent.say('allow', 'another')
  agent.say('buy', ask.id)
  expect(agent.state.ask?.id).toBe(ask.id)
  agent.say('deny', ask.id)
  await expect(read).rejects.toThrow('did not allow this device')
  expect(agent.state.allowed).toBe(false)
})
it('taps what it read, where it is now', async () => {
  expect(await allowed()).toMatchObject({ app: 'com.acme.shop', elements: [{ ref: 'e1', type: 'Button', text: 'Check out', x: 0.5, y: 0.85, presses: true }] })
  screen = [button('checkout', 'Check out', 0.5)]
  expect(await run('device_tap', { element: 'e1' })).toEqual({ result: 'Tapped “Check out”' })
  expect(acts).toEqual([{ kind: 'tap', x: 0.5, y: 0.55 }])
  expect(agent.state.touch).toEqual({ x: 0.5, y: 0.55, count: 1 })
  screen = [button('pay', 'Pay')]
  await expect(run('device_tap', { element: 'e1' })).rejects.toThrow('not on the screen any more')
  await expect(run('device_tap', { element: 'e9' })).rejects.toThrow('Use device_read first')
  await expect(run('device_tap', { x: 2, y: 0 })).rejects.toThrow('from 0 to 1')
  expect(acts).toHaveLength(1)
})
it('asks before a button that pays, also when it is pressed by its place, and not when the button changed since', async () => {
  screen = [button('pay', 'Pay $227')]
  await allowed()
  const tap = run('device_tap', { x: 0.5, y: 0.85 })
  const ask = await asked()
  expect(ask).toMatchObject({ kind: 'purchase', button: 'Pay $227', price: '$227' })
  expect(acts).toEqual([])
  screen = [button('pay', 'Pay $900')]
  agent.say('buy', ask.id)
  await expect(tap).rejects.toThrow('changed after the person said yes')
  expect(acts).toEqual([])
  const again = run('device_tap', { x: 0.5, y: 0.85 })
  agent.say('buy', (await asked()).id)
  await again
  expect(acts).toHaveLength(1)
})
it('never types a password, whether it names the field or the field has the focus', async () => {
  screen = [field('password', { password: true }), field('name', { focused: true })]
  await allowed()
  await expect(run('device_type', { element: 'e1', text: 'x' })).rejects.toThrow('asks for a password')
  expect(agent.state.handOver).toBe('a password')
  expect(acts).toEqual([])
  await run('device_type', { text: 'Ana' })
  expect(acts).toEqual([{ kind: 'text', text: 'Ana' }])
  expect(agent.state.handOver).toBeNull()
  // The app moves the focus by itself.
  screen = [field('password', { password: true, focused: true })]
  await expect(run('device_type', { text: 'x' })).rejects.toThrow('asks for a password')
  screen = [button('checkout', 'Check out')]
  await expect(run('device_type', { text: 'x' })).rejects.toThrow('No field has the focus')
  expect(acts).toHaveLength(1)
})
it('stops at once when the person takes over, and asks again after', async () => {
  await allowed()
  agent.say('take-over')
  expect(agent.state).toMatchObject({ allowed: false, doing: null })
  const tap = run('device_tap', { element: 'e1' })
  await asked()
  agent.say('stop')
  await expect(tap).rejects.toThrow('took the device back')
  expect(stop).toHaveBeenCalledOnce()
  expect(acts).toEqual([])
})
it('does nothing more when the agent does not wait any more', async () => {
  const over = new AbortController()
  const read = run('device_read', {}, over.signal)
  await asked()
  over.abort()
  await expect(read).rejects.toThrow('over')
  expect(agent.state.ask).toBeNull()
})
it('does not guess between two devices', async () => {
  devices = [PHONE, { ...PHONE, id: 'R5CT', name: 'Pixel 8', kind: 'phone' }]
  await expect(run('device_read')).rejects.toThrow('Name one')
  const read = run('device_read', { device: 'R5CT' })
  agent.say('allow', (await asked()).id)
  await read
  // A yes is for one device.
  const other = run('device_read', { device: PHONE.id })
  agent.say('deny', (await asked()).id)
  await expect(other).rejects.toThrow('did not allow')
  devices = [{ ...PHONE, state: 'ask' }]
  await expect(run('device_read')).rejects.toThrow('allow USB debugging')
  devices = []
  await expect(run('device_read')).rejects.toThrow('No Android device')
})
it('knows a secret field and a payment by the words of the app', () => {
  expect(secretIn(field('cardNumber'))).toBe('a card number')
  expect(secretIn(field('q', { hint: 'Passport' }))).toBe('an ID number')
  expect(secretIn(field('email'))).toBeNull()
  expect(paysFor(button('x', 'Place order'))).toMatchObject({ sure: true })
  expect(paysFor(button('x', 'Check out'))).toBeNull()
})
