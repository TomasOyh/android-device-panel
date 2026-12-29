import type { DeviceAct, DeviceAgent, DeviceAsk, DeviceSay, Device, Size } from '@shared/contract'
import { showHidden } from '@shared/links'
import { purchaseOf, secretOf } from '../web/rules'
import type { Part } from './parse'

// The agent on a phone, by the Browser's rules (src/main/web/agent.ts). It starts with no permission. The person gives
// it one device for one session, and takes it back at any time. Passwords, cards and IDs are theirs to type, and a
// button that says it pays asks each time.

const DECLINED = 'The person did not allow this device. Do not use adb or another tool as a substitute.'
const UNANSWERED = 'Nobody answered within ten minutes. Ask again when the person returns.'
const TOOK_OVER = 'The person took the device back.'
const OVER = 'The request is over.'
const NO_DEVICE = 'No Android device is ready. Ask the person to connect a phone or start an emulator.'
const CHANGED = 'That element is not on the screen any more. Use device_read again.'
const ANSWER_IN = 10 * 60_000
/** An app needs a moment to draw what a press opened. */
const SETTLES = 350
/** The engine takes no larger answer. */
const LARGEST = 1_000_000

/** What the agent needs of the phone. The tests have their own. */
export interface Phone {
  list(): Promise<Device[]>
  act(device: string, act: DeviceAct): Promise<void>
  open(device: string, app: string): Promise<void>
  picture(device: string, most: number): Promise<string>
  parts(device: string): Promise<{ parts: Part[]; size: Size }>
}
export interface Around {
  changed(state: DeviceAgent): void
  /** Shows the device beside the session. */
  show(device: string): void
  /** Tells a person who looks elsewhere. */
  tell(words: string): void
  stopSession(): void
}

type Args = Record<string, unknown>
const KEYS = ['back', 'home', 'recents', 'enter', 'delete', 'wake'] as const
/** Where the finger goes. To see what is below, it goes up. */
const SCROLLS: Record<string, [from: [number, number], to: [number, number]]> = {
  down: [[0.5, 0.75], [0.5, 0.25]],
  up: [[0.5, 0.25], [0.5, 0.75]],
  right: [[0.8, 0.5], [0.2, 0.5]],
  left: [[0.2, 0.5], [0.8, 0.5]],
}
const TOOLS = ['device_list', 'device_read', 'device_screenshot', 'device_tap', 'device_type', 'device_scroll', 'device_key', 'device_open']
export const isDeviceTool = (tool: string) => tool.startsWith('device_')

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
/** The app writes it, so what hides in it is shown. */
const nameOf = ({ text, description }: Part) => showHidden(text || description).replace(/\s+/g, ' ').replace(/^(.{60}).+$/u, '$1…')
const quote = (part: Part) => (nameOf(part) ? ` “${nameOf(part)}”` : '')
const middle = ({ box }: Part) => ({ x: inside(box.x + box.width / 2), y: inside(box.y + box.height / 2) })
const inside = (value: number) => Math.min(0.999, Math.max(0.001, value))
const round = (value: number) => Math.round(value * 1_000) / 1_000

/** Null: the agent may type here. */
export function secretIn(part: Part) {
  if (part.password) return 'a password'
  const id = part.id.split('/').at(-1) ?? ''
  return secretOf({ type: '', autocomplete: '', name: '', id, label: part.description, placeholder: part.hint })
}
/** What a press says that it buys. The browser's words, on what the button and its label say. */
export function paysFor(part: Part) {
  const page = { url: '', title: '', card: false, priced: false, fields: [] }
  return purchaseOf({ text: part.text, label: part.description, title: '', outer: '', submits: false, fills: part.field, near: '', totals: '', page })
}

export class PhoneAgent {
  /** Goes up when the person takes the device back: work from before then stops. */
  #epoch = 0
  #answer: ((say: DeviceSay | null) => void) | undefined
  /** The devices it has a yes for. */
  #yes = new Set<string>()
  /** What `device_read` said last, for the refs. */
  #read: { device: string; parts: Part[] } | null = null
  /** One call after the other: a tap must not land on another call's screen. */
  #last: Promise<unknown> = Promise.resolve()
  #quiet: NodeJS.Timeout | undefined
  state: DeviceAgent

  constructor(
    session: string,
    private readonly phone: Phone,
    private readonly around: Around,
  ) {
    this.state = { session, device: null, allowed: false, doing: null, ask: null, handOver: null, touch: null }
  }

  #set(change: Partial<DeviceAgent>) {
    this.state = { ...this.state, ...change }
    this.around.changed(this.state)
  }

  /** What a tool gives back. `over`: the agent does not wait any more. */
  async run(tool: string, args: Args, over: AbortSignal): Promise<unknown> {
    const turn = this.#last.then(() => this.#run(tool, args, over))
    this.#last = turn.catch(() => {})
    return turn
  }

  async #run(tool: string, args: Args, over: AbortSignal): Promise<unknown> {
    if (!TOOLS.includes(tool)) throw new Error('Unknown device tool.')
    const epoch = this.#epoch
    const check = () => {
      if (over.aborted) throw new Error(OVER)
      if (epoch !== this.#epoch) throw new Error(TOOK_OVER)
    }
    check()
    const devices = await this.phone.list()
    if (tool === 'device_list') return { devices: devices.map(({ id, name, kind, state }) => ({ device: id, name, kind, ready: state === 'ready', agentAllowed: this.#yes.has(id) })) }

    const device = this.#which(devices, args.device)
    const { id, name, kind } = device
    this.#set({ device: { id, name, kind }, allowed: this.#yes.has(id) })
    this.around.show(id)
    if (!this.#yes.has(id)) {
      await this.#ask({ kind: 'control' }, over)
      check()
      this.#yes.add(id)
      this.#set({ allowed: true })
    }
    clearTimeout(this.#quiet)
    try {
      const answer = await this.#act(tool, id, args, check, over)
      check()
      if (JSON.stringify(answer).length > LARGEST) throw new Error('The answer is too large.')
      return answer
    } finally {
      // The next call follows in a moment: what it does stays readable until then.
      this.#quiet = setTimeout(() => this.#set({ doing: null }), 2_500)
    }
  }

  #which(devices: Device[], asked: unknown): Device {
    const ready = devices.filter(({ state }) => state === 'ready')
    if (asked !== undefined) {
      const found = ready.find(({ id }) => id === asked)
      if (!found) throw new Error('That device is not ready. Use device_list.')
      return found
    }
    const used = ready.find(({ id }) => id === this.state.device?.id)
    if (used) return used
    if (ready.length > 1) throw new Error('Several devices are connected. Name one from device_list.')
    if (!ready[0]) throw new Error(devices.some(({ state }) => state === 'ask') ? 'The phone asks the person to allow this computer. Ask them to unlock it and allow USB debugging.' : NO_DEVICE)
    return ready[0]
  }

  async #act(tool: string, device: string, args: Args, check: () => void, over: AbortSignal): Promise<unknown> {
    const doing = (words: string) => this.#set({ doing: words })
    if (tool === 'device_read') {
      doing('Reading the screen')
      const { parts, size } = await this.phone.parts(device)
      this.#read = { device, parts }
      return { app: parts.findLast(({ app }) => app && app !== 'com.android.systemui')?.app ?? '', screen: size, elements: parts.map(said) }
    }
    if (tool === 'device_screenshot') {
      doing('Taking a screenshot')
      return { mediaType: 'image/jpeg', data: await this.phone.picture(device, LARGEST - 1_000) }
    }
    if (tool === 'device_key') {
      const key = KEYS.find((one) => one === args.key)
      if (!key) throw new Error(`The keys are ${KEYS.join(', ')}.`)
      doing(`Pressing ${key}`)
      if (key === 'enter') await this.#noSecretFocused(device)
      check()
      return this.#did(device, { kind: 'key', key }, `Pressed ${key}`)
    }
    if (tool === 'device_open') {
      const { app } = args
      if (typeof app !== 'string' || !/^[a-z]\w*(\.\w+)+$/i.test(app) || app.length > 200) throw new Error('Give the package name of an app, such as com.example.app.')
      doing(`Opening ${app}`)
      await this.phone.open(device, app)
      await wait(SETTLES * 2)
      return { result: `Opened ${app}` }
    }

    if (tool === 'device_scroll') {
      const way = typeof args.direction === 'string' && Object.hasOwn(SCROLLS, args.direction) ? SCROLLS[args.direction]! : undefined
      if (!way) throw new Error('A direction is up, down, left or right.')
      const box = args.element === undefined ? { x: 0, y: 0, width: 1, height: 1 } : (await this.#find(device, args.element)).box
      const place = ([x, y]: [number, number]): [number, number] => [inside(box.x + box.width * x), inside(box.y + box.height * y)]
      const [from, to] = [place(way[0]), place(way[1])]
      doing(`Scrolling ${String(args.direction)}`)
      check()
      this.#touch(from, to)
      return this.#did(device, { kind: 'swipe', from, to, ms: 300 }, `Scrolled ${String(args.direction)}`)
    }

    if (tool === 'device_tap') {
      const byPlace = args.element === undefined
      const { x, y } = args
      if (byPlace && !(typeof x === 'number' && typeof y === 'number' && x >= 0 && x <= 1 && y >= 0 && y <= 1)) throw new Error('Give an element from device_read, or x and y from 0 to 1.')
      doing('Looking for the element')
      const find = () => (byPlace ? this.#at(device, x as number, y as number) : this.#find(device, args.element))
      let part = await find()
      const pays = part && paysFor(part)
      if (part && pays) {
        await this.#ask({ kind: 'purchase', button: nameOf(part), price: pays.price }, over)
        check()
        const now = await find()
        if (!now || !same(now, part)) throw new Error('The screen changed after the person said yes, so nothing was pressed. Read it again.')
        part = now
      }
      check()
      if (part && !part.enabled) throw new Error(`The element${quote(part)} is off, so a tap does nothing.`)
      const at = byPlace ? { x: inside(x as number), y: inside(y as number) } : middle(part!)
      doing(`Tapping${part ? quote(part) : ''}`)
      this.#touch([at.x, at.y])
      return this.#did(device, { kind: 'tap', ...at }, `Tapped${part ? quote(part) : ''}`)
    }

    // device_type
    const { text } = args
    if (typeof text !== 'string' || !text || text.length > 2_000) throw new Error('Text is required, 2,000 characters at most.')
    doing('Typing')
    if (args.element !== undefined) {
      const field = await this.#find(device, args.element)
      this.#mayType(field)
      check()
      const at = middle(field)
      this.#touch([at.x, at.y])
      await this.phone.act(device, { kind: 'tap', ...at })
      await wait(SETTLES)
    }
    // Where the words really go: a tap can move the focus elsewhere.
    const focused = await this.#noSecretFocused(device)
    if (!focused) throw new Error('No field has the focus. Give an element to type into.')
    check()
    return this.#did(device, { kind: 'text', text }, 'Typed')
  }

  async #did(device: string, act: DeviceAct, result: string) {
    await this.phone.act(device, act)
    await wait(SETTLES)
    return { result }
  }
  #touch([x, y]: [number, number], to?: [number, number]) {
    this.#set({ touch: { x, y, ...(to && { to }), count: (this.state.touch?.count ?? 0) + 1 } })
  }

  /** The element of a ref, where it is now. */
  async #find(device: string, ref: unknown): Promise<Part> {
    const known = this.#read?.device === device && typeof ref === 'string' && /^e\d+$/.test(ref) ? this.#read.parts[Number(ref.slice(1)) - 1] : undefined
    if (!known) throw new Error('There is no such element. Use device_read first.')
    const { parts } = await this.phone.parts(device)
    const far = (part: Part) => Math.hypot(part.box.x - known.box.x, part.box.y - known.box.y)
    const now = parts.filter((part) => same(part, known)).sort((a, b) => far(a) - far(b))[0]
    if (!now) throw new Error(CHANGED)
    return now
  }
  /** What is pressed at a place. Null: the app says nothing about it. */
  async #at(device: string, x: number, y: number): Promise<Part | null> {
    const { parts } = await this.phone.parts(device)
    const area = ({ box }: Part) => box.width * box.height
    const here = parts.filter(({ box }) => x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height).sort((a, b) => area(a) - area(b))
    return here.find(({ presses }) => presses) ?? here[0] ?? null
  }
  #mayType(part: Part) {
    const secret = secretIn(part)
    if (!secret) return
    this.#set({ handOver: secret })
    this.around.tell(`Type ${secret} on ${this.state.device?.name ?? 'the device'}. The agent cannot.`)
    throw new Error(`This field asks for ${secret}. Only the person can type it, and they were told. Wait for them, then read the screen again.`)
  }
  /** The field that has the focus, if there is one. Throws when it is one for the person. */
  async #noSecretFocused(device: string): Promise<Part | null> {
    const { parts } = await this.phone.parts(device)
    const field = parts.find(({ field, focused }) => field && focused) ?? null
    if (field) this.#mayType(field)
    if (this.state.handOver) this.#set({ handOver: null })
    return field
  }

  async #ask(ask: Omit<DeviceAsk, 'id'>, over: AbortSignal): Promise<void> {
    const name = this.state.device?.name ?? 'the device'
    this.#set({ ask: { id: crypto.randomUUID(), ...ask } })
    this.around.tell(ask.kind === 'control' ? `The agent wants to use ${name}.` : `The agent wants to press${ask.button ? ` “${ask.button}”` : ' a button that pays'} on ${name}.`)
    let timer: NodeJS.Timeout | undefined
    let stop = () => {}
    const say = await new Promise<DeviceSay | null | 'late' | 'over'>((resolve) => {
      this.#answer = resolve
      timer = setTimeout(() => resolve('late'), ANSWER_IN)
      stop = () => resolve('over')
      over.addEventListener('abort', stop)
      if (over.aborted) stop()
    })
    clearTimeout(timer)
    over.removeEventListener('abort', stop)
    this.#answer = undefined
    this.#set({ ask: null })
    if (say === 'late') throw new Error(UNANSWERED)
    if (say === 'over') throw new Error(OVER)
    if (say === null) throw new Error(TOOK_OVER)
    if (say === 'deny') throw new Error(ask.kind === 'control' ? DECLINED : 'The person did not allow this payment.')
  }

  /** The person speaks. An answer counts only for the question it saw. */
  say(say: DeviceSay, ask?: string) {
    if (say === 'take-over' || say === 'stop') {
      this.revoke()
      if (say === 'stop') this.around.stopSession()
      return
    }
    const asked = this.state.ask
    if (!asked || asked.id !== ask || (say !== 'deny' && say !== (asked.kind === 'purchase' ? 'buy' : 'allow'))) return
    this.#answer?.(say)
  }
  /** The agent has nothing any more, and asks again next time. */
  revoke() {
    this.#epoch++
    this.#yes.clear()
    this.#read = null
    clearTimeout(this.#quiet)
    this.#answer?.(null)
    this.#set({ allowed: false, doing: null, ask: null, handOver: null, touch: null })
  }
}

/** What is typed into a field changes, and it stays the same field. */
const same = (a: Part, b: Part) => a.id === b.id && a.type === b.type && a.app === b.app && (a.field || a.text === b.text) && a.description === b.description

/** An element for the agent, without what goes without saying. */
function said(part: Part, at: number) {
  const { id, type, text, description, presses, scrolls, field, focused, hint, checked, enabled } = part
  const { x, y } = middle(part)
  const secret = field ? secretIn(part) : null
  return {
    ref: `e${at + 1}`,
    type: type.split('.').at(-1),
    ...(id && { id }),
    ...(text && !secret && { text }),
    ...(description && { label: description }),
    ...(hint && { hint }),
    x: round(x),
    y: round(y),
    ...(presses && { presses }),
    ...(scrolls && { scrolls }),
    ...(field && { field }),
    ...(focused && { focused }),
    ...(checked !== null && { checked }),
    ...(!enabled && { enabled }),
    ...(secret && { secret }),
  }
}
