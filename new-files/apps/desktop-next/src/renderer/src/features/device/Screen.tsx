import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react'
import type { Device, DeviceAgent, DeviceElement, Size } from '@shared/contract'
import { cn } from '@/lib/cn'
import { failed, notify } from '@/models/notices'
import { call } from '@/services/platform'
import { Button, Spinner } from '@/ui'
import { act, addElement, KEYS, press, typist } from './act'
import { play } from './video'

/** Farther than this part of the screen, a press is a swipe. */
const MOVED = 0.015
/** A phone needs this long to take a press for a long one. */
const HELD = 450
/** Without live video: how long between two pictures. */
const STILLS = 700
/** A wheel sends many small steps. One swipe for each would come too late. */
const WHEEL = 140

type Point = [number, number]

/** The phone's screen. It takes the mouse and the keyboard as the phone takes a finger. */
export function Screen({ session, device, touch, picking, onPicked }: { session: string; device: Device; touch: DeviceAgent['touch']; picking: boolean; onPicked(): void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState<Size>()
  const [drawn, setDrawn] = useState(false)
  const [stills, setStills] = useState<string>()
  const [error, setError] = useState<string>()
  const [turn, setTurn] = useState(0)
  const { id } = device

  useEffect(() => {
    const stop = play(id, canvas.current!, { size: setSize, drawn: () => setDrawn(true), failed: setStills })
    void call('app.device.watch', { device: id, on: true }).catch(() => setStills("Couldn't start the live video."))
    return () => {
      stop()
      void call('app.device.watch', { device: id, on: false }).catch(() => {})
    }
  }, [id, turn])

  // Some phones send no video. Then pictures of the screen come, one after the other.
  useEffect(() => {
    if (!stills) return
    let over = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const next = async () => {
      try {
        const image = new Image()
        image.src = `data:image/jpeg;base64,${await call('app.device.screenshot', { device: id })}`
        await image.decode()
        const box = canvas.current
        if (over || !box) return
        Object.assign(box, { width: image.naturalWidth, height: image.naturalHeight })
        box.getContext('2d', { alpha: false })?.drawImage(image, 0, 0)
        setSize({ width: image.naturalWidth, height: image.naturalHeight })
        setDrawn(true)
        setError(undefined)
      } catch (error) {
        if (over) return
        setError((error as Error).message)
      }
      timer = setTimeout(() => void next(), STILLS)
    }
    void next()
    return () => {
      over = true
      clearTimeout(timer)
    }
  }, [stills, id])

  const again = () => {
    setStills(undefined)
    setError(undefined)
    setDrawn(false)
    setTurn(turn + 1)
  }
  return (
    <div className="@container-size relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
      {/* As large as fits, in the phone's own shape. */}
      <div
        className={cn('relative max-h-full max-w-full overflow-hidden rounded-lg bg-well ring-1 ring-ring-panel', !drawn && 'invisible')}
        style={size && { aspectRatio: `${size.width} / ${size.height}`, width: `min(100cqw, calc(100cqh * ${size.width / size.height}))` }}
      >
        <canvas ref={canvas} aria-hidden className="block size-full" />
        {touch && <AgentTouch key={touch.count} {...touch} />}
        <Touch session={session} device={device} picking={picking} onPicked={onPicked} />
      </div>
      {!drawn && (
        <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-sm text-muted-foreground">
          {error ? (
            <>
              <p>{error}</p>
              <Button size="sm" onClick={again}>
                Try again
              </Button>
            </>
          ) : (
            <>
              <Spinner size={14} />
              <p>Waiting for the screen. If the phone is asleep, wake it.</p>
              <Button size="sm" onClick={() => void press(id, 'wake')}>
                Wake the phone
              </Button>
            </>
          )}
        </div>
      )}
      {drawn && stills && (
        <p role="status" className="absolute bottom-1 left-1/2 max-w-full -translate-x-1/2 truncate rounded-full bg-menu px-2.5 py-0.5 text-xs text-muted-foreground shadow-pop">
          {error ?? 'No live video: showing pictures'}
          <button type="button" onClick={again} className="focus-ring ml-2 rounded-sm text-foreground underline">
            Try again
          </button>
        </p>
      )}
    </div>
  )
}

/** How long the agent's press stays on the picture. */
const TOUCHED = 1_400
/** Where the agent pressed, for a moment. */
function AgentTouch({ x, y, to }: NonNullable<DeviceAgent['touch']>) {
  const [over, setOver] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setOver(true), TOUCHED)
    return () => clearTimeout(timer)
  }, [])
  const at = ([left, top]: Point) => ({ left: `${left * 100}%`, top: `${top * 100}%` })
  if (over) return null
  return (
    <>
      {to && (
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full text-info">
          <line x1={x * 100} y1={y * 100} x2={to[0] * 100} y2={to[1] * 100} stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeOpacity={0.5} vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      <span aria-hidden data-testid="agent-touch" className="animate-arrive pointer-events-none absolute size-9 -translate-x-1/2 -translate-y-1/2 rounded-full bg-info/30 ring-2 ring-info" style={at(to ?? [x, y])} />
    </>
  )
}

function Touch({ session, device, picking, onPicked }: { session: string; device: Device; picking: boolean; onPicked(): void }) {
  const { id, name } = device
  const down = useRef<{ at: Point; since: number }>(undefined)
  const box = useRef<HTMLDivElement>(null)
  const [finger, setFinger] = useState<Point>()
  const [reading, setReading] = useState(false)
  const [found, setFound] = useState<DeviceElement>()
  const keys = useRef<ReturnType<typeof typist>>(undefined)
  useEffect(() => void (keys.current = typist(id)), [id])

  const place = (event: { clientX: number; clientY: number }): Point => {
    const { left, top, width, height } = box.current!.getBoundingClientRect()
    const part = (value: number) => Math.min(1, Math.max(0, value))
    return [part((event.clientX - left) / width), part((event.clientY - top) / height)]
  }
  const pick = async ([x, y]: Point) => {
    if (reading) return
    setReading(true)
    try {
      const element = await call('app.device.element', { device: id, x, y })
      if (!element) return notify("This app doesn't describe that part of its screen", { description: 'Add a screenshot instead.' })
      setFound(element)
      await addElement(session, id, name, element)
      onPicked()
    } catch (error) {
      failed("Couldn't read the screen")(error)
    } finally {
      setReading(false)
      setFound(undefined)
    }
  }
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    down.current = { at: place(event), since: performance.now() }
    setFinger(down.current.at)
  }
  const end = (event: PointerEvent<HTMLDivElement>) => {
    const from = down.current
    down.current = undefined
    setFinger(undefined)
    if (!from) return
    const to = place(event)
    if (picking) return void pick(to)
    const ms = performance.now() - from.since
    const moved = Math.hypot(to[0] - from.at[0], to[1] - from.at[1]) > MOVED
    void act(id, moved || ms > HELD ? { kind: 'swipe', from: from.at, to: moved ? to : from.at, ms: Math.max(ms, moved ? 80 : 600) } : { kind: 'tap', x: to[0], y: to[1] })
  }

  // React listens to the wheel without the right to stop it, and then the pane would scroll too.
  useEffect(() => {
    const element = box.current!
    let sum = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const { height } = element.getBoundingClientRect()
      sum += event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
      const [x, y] = place(event)
      timer ??= setTimeout(() => {
        const by = Math.min(0.7, Math.max(-0.7, sum / height))
        sum = 0
        timer = undefined
        if (Math.abs(by) < 0.01) return
        // The finger stays on the screen, off its edges: a swipe from there means something else.
        const from = Math.min(0.88, Math.max(0.12, by > 0 ? Math.max(y, 0.12 + by) : Math.min(y, 0.88 + by)))
        void act(id, { kind: 'swipe', from: [x, from], to: [x, Math.min(0.88, Math.max(0.12, from - by))], ms: 180 })
      }, WHEEL)
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => {
      clearTimeout(timer)
      element.removeEventListener('wheel', wheel)
    }
  }, [id])

  const key = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key === 'Escape') {
      // The keyboard must have a way out of here: Tab goes to the phone.
      if (picking) onPicked()
      else box.current?.blur()
    } else if (KEYS[event.key]) void keys.current?.press(KEYS[event.key]!)
    else if (event.key.length === 1) keys.current?.type(event.key)
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  return (
    <div
      ref={box}
      role="application"
      aria-label={`Screen of ${name}. Type to send keys, and press Escape to leave.`}
      data-testid="device-screen"
      tabIndex={0}
      onPointerDown={start}
      onPointerMove={(event) => down.current && setFinger(place(event))}
      onPointerUp={end}
      onPointerCancel={() => {
        down.current = undefined
        setFinger(undefined)
      }}
      onKeyDown={key}
      onPaste={(event) => {
        event.preventDefault()
        const text = event.clipboardData.getData('text/plain')
        if (text) keys.current?.type(text)
      }}
      className={cn('absolute inset-0 touch-none outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset', picking ? 'cursor-crosshair' : 'cursor-default')}
    >
      {finger && !picking && <span aria-hidden className="pointer-events-none absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full bg-info/30 ring-2 ring-info" style={{ left: `${finger[0] * 100}%`, top: `${finger[1] * 100}%` }} />}
      {found && <span aria-hidden className="pointer-events-none absolute rounded-xs bg-info/15 ring-2 ring-info" style={{ left: `${found.box.x * 100}%`, top: `${found.box.y * 100}%`, width: `${found.box.width * 100}%`, height: `${found.box.height * 100}%` }} />}
      {reading && !found && (
        <span role="status" className="absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-menu px-3 py-1 text-xs whitespace-nowrap shadow-pop">
          <Spinner size={12} /> Reading the screen
        </span>
      )}
    </div>
  )
}
