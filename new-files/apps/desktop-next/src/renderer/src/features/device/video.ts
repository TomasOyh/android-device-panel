import type { DeviceEvents, Size } from '@shared/contract'
import { on } from '@/services/platform'

// The phone's video, drawn as it comes. The browser's own decoder does the work, mostly on the graphics card.

/** `avc1.` and three bytes of the stream's own description: which H.264 it is. */
export function codecOf(data: Uint8Array): string | null {
  for (let i = 0; i + 6 < data.length; i++)
    if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1 && (data[i + 3]! & 31) === 7) return `avc1.${[...data.subarray(i + 4, i + 7)].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`
  return null
}

/**
 * The part of the video that has the phone's screen. Android keeps the screen's shape and leaves the rest black, mostly
 * one column at the right: its own sums (screenrecord.cpp) round down, with numbers of 32 bits.
 */
export function partOf(video: Size, phone: Size): Size & { x: number; y: number } {
  const shape = Math.fround(phone.height / phone.width)
  const high = Math.trunc(Math.fround(video.width * shape))
  const { width, height } = video.height > high ? { width: video.width, height: high } : { width: Math.trunc(Math.fround(video.height / shape)), height: video.height }
  return { x: Math.trunc((video.width - width) / 2), y: Math.trunc((video.height - height) / 2), width, height }
}

export interface Shown {
  size(size: Size): void
  /** The first picture is there. */
  drawn(): void
  /** It does not go on. */
  failed(why: string): void
}

/** Draws `device` on `canvas` until the answer is called. */
export function play(device: string, canvas: HTMLCanvasElement, shown: Shown): () => void {
  const paint = canvas.getContext('2d', { alpha: false })
  let decoder: VideoDecoder | undefined
  let count = 0
  let over = false
  let phone: Size = { width: 0, height: 0 }
  const drop = () => {
    if (decoder && decoder.state !== 'closed') decoder.close()
    decoder = undefined
  }
  const start = (codec: string) => {
    drop()
    const made = new VideoDecoder({
      output: (frame) => {
        if (!over && decoder === made) {
          const { x, y, width, height } = partOf({ width: frame.displayWidth, height: frame.displayHeight }, phone)
          if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
          paint?.drawImage(frame, x, y, width, height, 0, 0, width, height)
          shown.drawn()
        }
        frame.close()
      },
      // The next key picture starts a new one.
      error: () => decoder === made && (decoder = undefined),
    })
    made.configure({ codec, optimizeForLatency: true })
    decoder = made
  }
  const take = ({ device: from, data, key, size }: DeviceEvents['app.device.video']) => {
    if (over || from !== device) return
    if (key) {
      const codec = codecOf(data)
      try {
        if (codec && !decoder) start(codec)
      } catch {
        return shown.failed("This computer can't show the phone's video.")
      }
    }
    if (!decoder || decoder.state !== 'configured') return
    if (phone.width !== size.width || phone.height !== size.height) {
      phone = size
      shown.size(size)
    }
    // The phone sends no times. Only their order counts here.
    decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: count++ * 1_000, data }))
  }
  const stops = [
    on('app.device.video', take),
    on('app.device.restart', ({ device: from, error }) => {
      if (over || from !== device) return
      drop()
      if (error) shown.failed(error)
    }),
  ]
  return () => {
    over = true
    stops.forEach((stop) => stop())
    drop()
  }
}
