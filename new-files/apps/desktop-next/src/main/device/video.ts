// `screenrecord` writes one stream of H.264 with no lengths in it: a picture ends where the next one starts. But a phone
// that shows a still page sends no next one. So a picture is also over when nothing came for a moment; without that,
// the page would always show the screen from before the last change.

export interface Picture {
  data: Uint8Array
  /** It needs no picture before it, and has what a decoder has to know first. */
  key: boolean
}

const SLICE = 1
const KEY_SLICE = 5
const INFO = 6
const SETUP = 7
const SETUP_MORE = 8
const DELIMITER = 9

/** Where the next start code is, and how long it is. */
function startAt(data: Uint8Array, from: number): { at: number; length: number } | null {
  for (let i = Math.max(0, from); i + 2 < data.length; i++) {
    if (data[i + 2]! > 1) i += 2
    else if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1) return i > 0 && data[i - 1] === 0 ? { at: i - 1, length: 4 } : { at: i, length: 3 }
  }
  return null
}
const join = (parts: Uint8Array[]) => {
  const all = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}

/** More than any picture has. A phone that sends no start codes would fill the memory. */
const MOST = 16 * 1024 * 1024

export class Pictures {
  #rest = new Uint8Array()
  /** Of `#rest`, how much has no start code after its first. */
  #read = 0
  /** The parts of the picture that is not over yet. */
  #parts: Uint8Array[] = []
  #drawn = false
  #key = false
  #setup: Uint8Array[] = []
  /** The last picture was taken for whole after a pause. */
  #cut = false

  /** The pictures that are over with these bytes. `null`: the last one was not whole after all, so the stream is of no use. */
  push(bytes: Uint8Array): Picture[] | null {
    if (this.#cut && bytes.length) {
      this.#cut = false
      if (!(bytes[0] === 0 && bytes[1] === 0 && (bytes[2] === 1 || (bytes[2] === 0 && bytes[3] === 1)))) return null
    }
    this.#rest = this.#rest.length ? join([this.#rest, bytes]) : bytes.slice()
    if (this.#rest.length > MOST) return null
    const over: Picture[] = []
    for (;;) {
      const first = startAt(this.#rest, 0)
      if (!first) break
      const next = startAt(this.#rest, Math.max(first.at + first.length, this.#read - 3))
      if (!next) {
        this.#read = this.#rest.length
        break
      }
      this.#unit(this.#rest.subarray(first.at, next.at), over)
      this.#rest = this.#rest.slice(next.at)
      this.#read = 0
    }
    return over
  }

  /** Nothing came for a moment: what is here is whole. */
  pause(): Picture[] {
    const over: Picture[] = []
    const first = startAt(this.#rest, 0)
    if (first && this.#rest.length > first.at + first.length) {
      this.#unit(this.#rest.subarray(first.at), over)
      this.#rest = new Uint8Array()
      this.#read = 0
      this.#cut = true
    }
    this.#end(over)
    return over
  }

  #unit(unit: Uint8Array, over: Picture[]) {
    const head = unit[2] === 1 ? 3 : 4
    const type = unit[head]! & 31
    const slice = type === SLICE || type === KEY_SLICE
    // A picture may have several slices. The first one starts at its first block, and that number is one bit long: 1.
    const starts = slice ? (unit[head + 1]! & 128) !== 0 : type === INFO || type === SETUP || type === SETUP_MORE || type === DELIMITER
    if (starts) this.#end(over)
    const own = unit.slice()
    if (type === SETUP) this.#setup = [own]
    else if (type === SETUP_MORE) this.#setup.push(own)
    else {
      this.#parts.push(own)
      this.#drawn ||= slice
      this.#key ||= type === KEY_SLICE
    }
  }
  #end(over: Picture[]) {
    if (!this.#drawn) return
    over.push({ data: join(this.#key ? [...this.#setup, ...this.#parts] : this.#parts), key: this.#key })
    this.#parts = []
    this.#drawn = this.#key = false
  }
}
