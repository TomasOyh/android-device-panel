import type { ChildProcess } from 'node:child_process'
import type { DeviceEvents, Size } from '@shared/contract'
import { read, stream } from './adb'
import { sizeIn, videoSize } from './parse'
import { Pictures } from './video'

// The live screen of one phone, for one window.

/** After this long without a byte, a picture is whole. It doubles when that was wrong: a slow cable, or Wi-Fi. */
const QUIET = 24
const QUIETEST = 200
/** How often it looks whether the phone was turned. */
const LOOKS = 1_500
/** A video that ends sooner than this did not work. */
const SHORT = 2_000
const TRIES = 3

export type Tell = <E extends keyof DeviceEvents>(event: E, payload: DeviceEvents[E]) => void

export const sizeOf = async (device: string): Promise<Size> => {
  const size = sizeIn((await read(device, ['dumpsys', 'window', 'displays'])).toString()) ?? sizeIn((await read(device, ['wm', 'size'])).toString())
  if (!size) throw new Error("Couldn't read the size of the phone's screen.")
  return size
}

export class Watch {
  #over = false
  #child?: ChildProcess
  #quiet = QUIET
  #size?: Size
  #look?: NodeJS.Timeout
  #again?: NodeJS.Timeout
  #failed = 0

  constructor(
    readonly device: string,
    private tell: Tell,
  ) {
    void this.#start()
    this.#look = setInterval(() => void this.#turned(), LOOKS)
  }

  stop() {
    this.#over = true
    clearInterval(this.#look)
    clearTimeout(this.#again)
    this.#child?.kill()
  }

  async #turned() {
    const had = this.#size
    if (!had || this.#over) return
    const size = await sizeOf(this.device).catch(() => undefined)
    if (!size || this.#over || this.#size !== had || (size.width === had.width && size.height === had.height)) return
    this.#child?.kill()
  }

  #fail(error: string) {
    if (this.#over) return
    this.stop()
    this.tell('app.device.restart', { device: this.device, error })
  }

  async #start(): Promise<void> {
    if (this.#over) return
    const began = Date.now()
    let child: ChildProcess
    let size: Size
    try {
      size = this.#size = await sizeOf(this.device)
      const { width, height } = videoSize(size)
      child = await stream(this.device, ['screenrecord', '--output-format=h264', '--bit-rate', '8000000', '--size', `${width}x${height}`, '-'])
    } catch (error) {
      return this.#fail((error as Error).message)
    }
    // The window may have closed while the phone answered.
    if (this.#over) return void child.kill()
    this.#child = child
    this.tell('app.device.restart', { device: this.device })
    const pictures = new Pictures()
    const send = (all: ReturnType<Pictures['pause']>) => all.forEach((picture) => this.tell('app.device.video', { device: this.device, ...picture, size }))
    let timer: NodeJS.Timeout | undefined
    let torn = false
    child.stdout!.on('data', (bytes: Buffer) => {
      if (this.#over || torn) return
      const over = pictures.push(bytes)
      clearTimeout(timer)
      if (!over) {
        torn = true
        this.#quiet = Math.min(QUIETEST, this.#quiet * 2)
        return void child.kill()
      }
      send(over)
      timer = setTimeout(() => !this.#over && send(pictures.pause()), this.#quiet)
    })
    let ended = false
    const end = () => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      if (this.#over) return
      // Android ends each recording after three minutes. The next one follows at once.
      const turned = torn || child.killed
      this.#failed = turned || Date.now() - began > SHORT ? 0 : this.#failed + 1
      if (this.#failed >= TRIES) return this.#fail("This phone doesn't send live video.")
      this.#again = setTimeout(() => void this.#start(), turned ? 0 : 200)
    }
    child.once('close', end).once('error', end)
  }
}
