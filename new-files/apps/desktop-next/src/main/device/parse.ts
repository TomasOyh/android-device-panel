import type { Device, DeviceElement, Size } from '@shared/contract'

// What Android's programs print, and what they want to read. Without a phone, so that tests can.

/** `adb devices -l`. */
export function devicesIn(text: string): Device[] {
  return text.split('\n').flatMap((line): Device[] => {
    const [, id, state, rest = ''] = /^(\S+)\s+(device|unauthorized|authorizing|offline|no permissions)\b(.*)$/.exec(line.trim()) ?? []
    if (!id || !isDevice(id)) return []
    const model = /\bmodel:(\S+)/.exec(rest)?.[1]?.replaceAll('_', ' ')
    const emulator = id.startsWith('emulator-') || /\bdevice:(emu|generic)/.test(rest)
    return [{ id, name: emulator ? 'Android emulator' : (model ?? 'Android phone'), kind: emulator ? 'emulator' : 'phone', state: state === 'device' ? 'ready' : state === 'offline' ? 'offline' : 'ask' }]
  })
}
/** An id goes to a program as a word of its own, and must not be one of its switches. */
export const isDevice = (id: unknown): id is string => typeof id === 'string' && /^[\w][\w.:-]{0,127}$/.test(id)

/** `wm size`, turned as the screen is now: `dumpsys window displays` has `cur=`. */
export function sizeIn(text: string): Size | null {
  const [, width, height] = /\bcur=(\d+)x(\d+)/.exec(text) ?? /Override size: (\d+)x(\d+)/.exec(text) ?? /Physical size: (\d+)x(\d+)/.exec(text) ?? []
  return Number(width) > 0 && Number(height) > 0 ? { width: Number(width), height: Number(height) } : null
}

/** What the video is recorded at: sharp enough to read, and what each phone's encoder takes. */
export function videoSize({ width, height }: Size, longest = 1_600): Size {
  const by = Math.min(1, longest / Math.max(width, height))
  const even = (side: number) => Math.max(16, Math.round((side * by) / 8) * 8)
  return { width: even(width), height: even(height) }
}

/** The phone has a shell of its own, which reads the words again. */
export const quoted = (word: string) => `'${word.replaceAll("'", `'\\''`)}'`

/**
 * `input text` types a space only as `%s`, and has no letters outside of ASCII. Null: it cannot type this. A `%s` that
 * the person typed goes in two parts: in one it would become a space.
 */
export function typed(text: string): string[] | null {
  if (!/^[\x20-\x7e]+$/.test(text)) return null
  return text.split(/(?<=%)(?=s)/).map((part) => part.replaceAll(' ', '%s'))
}

// ---- The screen's elements ---------------------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (text: string) =>
  text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (all, hex?: string, number?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()]!
    const code = hex ? parseInt(hex, 16) : Number(number)
    return code <= 0x10ffff ? String.fromCodePoint(code) : all
  })

const LONGEST = 300
interface Node {
  attrs: Record<string, string>
  box: [left: number, top: number, right: number, bottom: number]
  /** Where the nodes after it start: what is between is inside of it. */
  end: number
}
/** The nodes of a `uiautomator dump`, each before what is in it. */
function nodesIn(xml: string): Node[] {
  const nodes: Node[] = []
  const open: Node[] = []
  for (const tag of xml.matchAll(/<node\b((?:\s+[\w-]+="[^"]*")*)\s*(\/?)>|<\/node>/g)) {
    if (tag[0] === '</node>') {
      const done = open.pop()
      if (done) done.end = nodes.length
      continue
    }
    const attrs = Object.fromEntries([...tag[1]!.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name!, decode(value!)]))
    const box = (/^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(attrs.bounds ?? '')?.slice(1).map(Number) ?? [0, 0, 0, 0]) as Node['box']
    const node = { attrs, box, end: nodes.length + 1 }
    nodes.push(node)
    if (!tag[2]) open.push(node)
  }
  return nodes
}
/** What it says, with what is inside of it. What is in a password field stays on the phone. */
const wordsIn = (inside: Node[], name: string) => [...new Set(inside.filter(({ attrs }) => attrs.password !== 'true').map(({ attrs }) => attrs[name]?.trim()).filter(Boolean))].join(' · ').slice(0, LONGEST)
const partsOf = ([left, top, right, bottom]: Node['box'], { width, height }: Size) => ({ x: left / width, y: top / height, width: (right - left) / width, height: (bottom - top) / height })

/**
 * The smallest element of a `uiautomator dump` at a place, with the words in it. A button is often a box without words
 * around a text: then the box is meant, and says the words of what is inside.
 */
export function elementAt(xml: string, at: { x: number; y: number }, screen: Size): DeviceElement | null {
  const x = at.x * screen.width
  const y = at.y * screen.height
  const nodes = nodesIn(xml)
  const area = ({ box: [left, top, right, bottom] }: Node) => (right - left) * (bottom - top)
  const here = nodes.filter((node) => area(node) > 0 && x >= node.box[0] && x < node.box[2] && y >= node.box[1] && y < node.box[3])
  // A later one lies over an earlier one of the same size.
  const smallest = (all: Node[]) => all.reduce<Node | undefined>((best, node) => (best && area(best) < area(node) ? best : node), undefined)
  const leaf = smallest(here)
  if (!leaf) return null
  const pressed = smallest(here.filter(({ attrs }) => attrs.clickable === 'true'))
  // Not a whole page that takes presses.
  const node = pressed && area(pressed) <= (screen.width * screen.height) / 3 ? pressed : leaf
  const inside = nodes.slice(nodes.indexOf(node), node.end)
  return {
    id: (node.attrs['resource-id'] || leaf.attrs['resource-id'] || '').slice(0, LONGEST),
    type: (node.attrs.class ?? '').slice(0, LONGEST),
    text: wordsIn(inside, 'text'),
    description: wordsIn(inside, 'content-desc'),
    app: (node.attrs.package ?? '').slice(0, LONGEST),
    box: partsOf(node.box, screen),
  }
}

/** An element as the agent gets it. */
export interface Part extends DeviceElement {
  presses: boolean
  scrolls: boolean
  /** A field to type in. */
  field: boolean
  focused: boolean
  password: boolean
  /** What an empty field asks for. */
  hint: string
  checked: boolean | null
  enabled: boolean
}
const MOST_PARTS = 250
/** The elements that say or do something and are on the screen, in the order of the screen. */
export function partsIn(xml: string, screen: Size): Part[] {
  const nodes = nodesIn(xml)
  return nodes
    .flatMap((node, at): Part[] => {
      const { attrs, box } = node
      const is = (name: string) => attrs[name] === 'true'
      const [left, top, right, bottom] = box
      if (right <= Math.max(0, left) || bottom <= Math.max(0, top) || left >= screen.width || top >= screen.height) return []
      const field = /EditText|AutoComplete/.test(attrs.class ?? '')
      const does = is('clickable') || is('scrollable') || is('checkable') || field
      const own = attrs.text?.trim() || attrs['content-desc']?.trim()
      if (!does && !own && !attrs['resource-id']) return []
      // A list says what its rows say. Only what is pressed as one thing speaks for what is in it.
      const inside = is('clickable') && !is('scrollable') ? nodes.slice(at, node.end) : [node]
      return [
        {
          id: (attrs['resource-id'] ?? '').slice(0, LONGEST),
          type: (attrs.class ?? '').slice(0, LONGEST),
          text: wordsIn(inside, 'text'),
          description: wordsIn(inside, 'content-desc'),
          app: (attrs.package ?? '').slice(0, LONGEST),
          box: partsOf(box, screen),
          presses: is('clickable'),
          scrolls: is('scrollable'),
          field,
          focused: is('focused'),
          password: is('password'),
          hint: (attrs.hint ?? '').slice(0, LONGEST),
          checked: is('checkable') ? is('checked') : null,
          enabled: attrs.enabled !== 'false',
        },
      ]
    })
    .slice(0, MOST_PARTS)
}
