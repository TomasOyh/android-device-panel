import { app, type BrowserWindow, BrowserWindow as Windows, type IpcMainInvokeEvent, nativeImage } from 'electron'
import type { DeviceAct, DeviceApi, DeviceKey, DeviceSay } from '@shared/contract'
import type { HostToMain } from '@shared/ipc'
import { tell } from '../host'
import type { Handlers } from '../ipc'
import { log } from '../log'
import { tellOfAsk } from '../notify'
import { jpegOf } from '../web/picture'
import { appWindows, send } from '../windows'
import { findAdb, read, run, shell } from './adb'
import { type Phone, PhoneAgent } from './agent'
import { devicesIn, elementAt, isDevice, partsIn, typed } from './parse'
import { sizeOf, Watch } from './watch'

// The phone beside a session. A page that was taken over sends anything, so every word is checked here.

const KEYS: Record<DeviceKey, string> = {
  back: 'KEYCODE_BACK',
  home: 'KEYCODE_HOME',
  recents: 'KEYCODE_APP_SWITCH',
  enter: 'KEYCODE_ENTER',
  delete: 'KEYCODE_DEL',
  tab: 'KEYCODE_TAB',
  up: 'KEYCODE_DPAD_UP',
  down: 'KEYCODE_DPAD_DOWN',
  left: 'KEYCODE_DPAD_LEFT',
  right: 'KEYCODE_DPAD_RIGHT',
  wake: 'KEYCODE_WAKEUP',
}
const LONGEST_TEXT = 2_000
/** Base64 of a picture for a model. */
const LARGEST_PICTURE = 3_500_000

const deviceOf = ({ device }: { device?: unknown }): string => {
  if (!isDevice(device)) throw new Error('That is not a device.')
  return device
}
const part = (value: unknown): number => {
  if (typeof value !== 'number' || !(value >= 0 && value <= 1)) throw new Error('That place is not on the screen.')
  return value
}

/** What `input` is told for something the person did: a call for each. */
async function inputOf(device: string, act: DeviceAct): Promise<string[][]> {
  if (act?.kind === 'key' && Object.hasOwn(KEYS, act.key)) return [['keyevent', KEYS[act.key]]]
  if (act?.kind === 'text' && typeof act.text === 'string') {
    const text = act.text.length <= LONGEST_TEXT ? typed(act.text) : null
    if (text === null) throw new Error("Android can only be sent plain letters, digits and signs. Type this on the phone's own keyboard.")
    return text.map((part) => ['text', part])
  }
  if (act?.kind !== 'tap' && act?.kind !== 'swipe') throw new Error('The phone cannot do that.')
  const places = act.kind === 'tap' ? [part(act.x), part(act.y)] : [part(act.from?.[0]), part(act.from?.[1]), part(act.to?.[0]), part(act.to?.[1])]
  const { width, height } = await sizeOf(device)
  const points = places.map((value, at) => String(Math.min(Math.round(value * (at % 2 ? height : width)), (at % 2 ? height : width) - 1)))
  return [act.kind === 'tap' ? ['tap', ...points] : ['swipe', ...points, String(Math.min(5_000, Math.max(20, Math.round(Number(act.ms) || 200))))]]
}

const watches = new Map<number, Watch>()
const followed = new WeakSet<BrowserWindow>()
function unwatch(win: number) {
  watches.get(win)?.stop()
  watches.delete(win)
}
/** The video ends with the window, and with its page. */
function follow(win: BrowserWindow) {
  if (followed.has(win)) return
  followed.add(win)
  const { id, webContents } = win
  win.once('closed', () => unwatch(id))
  webContents.on('render-process-gone', () => unwatch(id))
  webContents.on('did-start-navigation', (_event, _url, inPlace, main) => main && !inPlace && unwatch(id))
}

/** What the person did goes to the phone in their order: a letter must not pass the one before it. */
const lines = new Map<string, Promise<unknown>>()
function inLine<T>(device: string, work: () => Promise<T>): Promise<T> {
  const next = (lines.get(device) ?? Promise.resolve()).then(work, work)
  const quiet = next.catch(() => {})
  lines.set(device, quiet)
  void quiet.then(() => lines.get(device) === quiet && lines.delete(device))
  return next
}

const act = (device: string, what: DeviceAct) =>
  inLine(device, async () => {
    for (const words of await inputOf(device, what)) await shell(device, ['input', ...words])
  })
const list = async () => ((await findAdb()) ? { adb: true, devices: devicesIn((await run(['devices', '-l'])).toString()) } : { adb: false, devices: [] })
async function picture(device: string, most: number) {
  const taken = nativeImage.createFromBuffer(await read(device, ['screencap', '-p']))
  if (taken.isEmpty()) throw new Error("The phone didn't send a picture.")
  return jpegOf(taken, most)
}
async function dump(device: string) {
  const [size, xml] = await Promise.all([sizeOf(device), read(device, ['uiautomator', 'dump', '/dev/tty'], 15_000)])
  const text = xml.toString()
  if (!text.includes('<hierarchy')) throw new Error("The screen keeps moving, so its parts can't be read. Wait until it stands still.")
  return { size, text }
}

// ---- The agent -------------------------------------------------------------------------------------------------

const phone: Phone = {
  list: async () => (await list()).devices,
  act,
  picture,
  async open(device, app) {
    const said = (await shell(device, ['cmd', 'package', 'resolve-activity', '--brief', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', app])).toString()
    const activity = said.trim().split('\n').at(-1)!.trim()
    if (!/^[\w.]+\/[\w.$]+$/.test(activity)) throw new Error(`${app} is not installed on this device, or it has nothing to open.`)
    await shell(device, ['am', 'start', '-n', activity])
  },
  async parts(device) {
    const { size, text } = await dump(device)
    return { parts: partsIn(text, size), size }
  },
}
const agents = new Map<string, PhoneAgent>()
function agentOf(session: string): PhoneAgent {
  const known = agents.get(session)
  if (known) return known
  const agent = new PhoneAgent(session, phone, {
    changed: (state) => appWindows().forEach((win) => send(win, 'app.device.agent', state)),
    show: (device) => appWindows().forEach((win) => send(win, 'app.device.wants', { session, device })),
    tell: (words) => tellOfAsk(session, words),
    stopSession: () => {
      log('info', 'the person stopped the agent from the device')
      tell({ kind: 'stop-session', session })
    },
  })
  agents.set(session, agent)
  return agent
}
const running = new Map<string, AbortController>()
export function runDeviceTool({ id, session, tool, args }: Extract<HostToMain, { kind: 'tool' }>) {
  const over = new AbortController()
  running.set(id, over)
  agentOf(session)
    .run(tool, typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}, over.signal)
    .catch((error: unknown) => ({ error: error instanceof Error ? error.message : 'The device could not do that.' }))
    .then((answer) => {
      running.delete(id)
      if (!over.signal.aborted) tell({ kind: 'tool-answer', id, answer })
    })
    .catch((error: Error) => log('error', `a device tool: ${error.message}`))
}
export const endDeviceTool = (id: string) => running.get(id)?.abort()
/** Another person: no yes of the last one stays. */
export function endDeviceAgents() {
  for (const agent of agents.values()) agent.revoke()
  agents.clear()
}

// ---- What a window asks ----------------------------------------------------------------------------------------

const sessionOf = ({ session }: { session?: unknown }): string => {
  if (typeof session !== 'string' || !session || session.length > 200) throw new Error('There is no such session.')
  return session
}
const SAYS: readonly DeviceSay[] = ['allow', 'buy', 'deny', 'take-over', 'stop']

export const deviceHandlers: Handlers<keyof DeviceApi> = {
  'app.device.list': list,
  'app.device.watch': (params, event: IpcMainInvokeEvent) => {
    const device = deviceOf(params)
    const win = Windows.fromWebContents(event.sender)
    if (!win) return
    if (params.on !== true) {
      if (watches.get(win.id)?.device === device) unwatch(win.id)
      return
    }
    follow(win)
    unwatch(win.id)
    watches.set(win.id, new Watch(device, (name, payload) => send(win, name, payload as never)))
  },
  'app.device.act': (params) => act(deviceOf(params), params.act),
  'app.device.screenshot': (params) => picture(deviceOf(params), LARGEST_PICTURE),
  'app.device.element': async (params) => {
    const at = { x: part(params.x), y: part(params.y) }
    const { size, text } = await dump(deviceOf(params))
    return elementAt(text, at, size)
  },
  'app.device.agentOf': (params) => agentOf(sessionOf(params)).state,
  'app.device.say': (params) => {
    if (SAYS.includes(params.say)) agentOf(sessionOf(params)).say(params.say, params.ask)
  },
}

app.on('will-quit', () => [...watches.keys()].forEach(unwatch))
