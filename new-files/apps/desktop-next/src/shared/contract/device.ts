// A phone beside a session: an Android phone on a cable or on Wi-Fi, or an emulator. Main talks to it through Android's
// own program `adb` (src/main/device). A window draws the screen, and says where the person pressed.

export interface Device {
  /** What `adb` calls it. */
  id: string
  name: string
  kind: 'phone' | 'emulator'
  /** `ask`: the phone shows a question that the person has not answered yet. */
  state: 'ready' | 'ask' | 'offline'
}
export interface DeviceList {
  /** False: this computer has no `adb`. */
  adb: boolean
  devices: Device[]
}
export interface Size {
  width: number
  height: number
}

/** All places are parts of the screen, 0 to 1: the page does not know how large the phone's own screen is. */
export type DeviceAct =
  | { kind: 'tap'; x: number; y: number }
  | { kind: 'swipe'; from: [number, number]; to: [number, number]; ms: number }
  | { kind: 'text'; text: string }
  | { kind: 'key'; key: DeviceKey }
export type DeviceKey = 'back' | 'home' | 'recents' | 'enter' | 'delete' | 'tab' | 'up' | 'down' | 'left' | 'right' | 'wake'

/** What is at a place of the screen, as the app on the phone describes it. All of it is that app's word. */
export interface DeviceElement {
  /** `com.acme.shop:id/pay`. Empty: the app gave it none. */
  id: string
  /** `android.widget.Button` */
  type: string
  text: string
  /** What a screen reader says. */
  description: string
  app: string
  /** Its box, as parts of the screen. */
  box: { x: number; y: number; width: number; height: number }
}

/** What the agent waits for the person to say. */
export interface DeviceAsk {
  id: string
  kind: 'control' | 'purchase'
  /** `purchase`: the button's words, and the price if it says one. */
  button?: string
  price?: string | null
}
/** The agent of a session on a device. */
export interface DeviceAgent {
  session: string
  /** The device it asks for, or uses. Null: it did not use one yet. */
  device: { id: string; name: string; kind: Device['kind'] } | null
  /** It has the person's yes for `device`. */
  allowed: boolean
  /** What it does now, such as `Tapping “Pay”`. */
  doing: string | null
  ask: DeviceAsk | null
  /** What only the person may type, such as `a password`. */
  handOver: string | null
  /** Where it pressed last, as parts of the screen. `count` goes up with each press. */
  touch: { x: number; y: number; to?: [number, number]; count: number } | null
}
/** `allow`, `buy` and `deny` answer `ask`. `take-over` takes back what was allowed. `stop` also ends the agent's turn. */
export type DeviceSay = 'allow' | 'buy' | 'deny' | 'take-over' | 'stop'

export interface DeviceApi {
  'app.device.list': { params: void; result: DeviceList }
  /** Sends this window the screen as it changes (`app.device.video`), until `on: false`. One device for each window. */
  'app.device.watch': { params: { device: string; on: boolean }; result: void }
  'app.device.act': { params: { device: string; act: DeviceAct }; result: void }
  /** A JPEG of the screen, base64. */
  'app.device.screenshot': { params: { device: string }; result: string }
  /** The smallest thing at this place. Null: the app says nothing about it. */
  'app.device.element': { params: { device: string; x: number; y: number }; result: DeviceElement | null }
  /** What the session's agent does on a device. Changes come as `app.device.agent`. */
  'app.device.agentOf': { params: { session: string }; result: DeviceAgent }
  'app.device.say': { params: { session: string; say: DeviceSay; ask?: string }; result: void }
}
export interface DeviceEvents {
  'app.device.agent': DeviceAgent
  /** The agent starts to use a device: the pane goes there. */
  'app.device.wants': { session: string; device: string }
  /** A picture of the video, H.264 with start codes. `key`: it needs none before it. `size`: of the phone's screen now. */
  'app.device.video': { device: string; data: Uint8Array; key: boolean; size: Size }
  /** The video starts over: what comes next is a key picture. `error`: it does not go on, and why, for the person. */
  'app.device.restart': { device: string; error?: string }
}
