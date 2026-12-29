import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { type Picture, Pictures } from './video'

/** 24 pictures of three slices each, and a key picture every ten. */
const MOVING = new Uint8Array(readFileSync('dev/desktop/phone/moving.h264'))
const whole = (all: Picture[]) => all.reduce((sum, { data }) => sum + data.length, 0)
const keys = (all: Picture[]) => all.flatMap(({ key }, at) => (key ? [at] : []))

const inPieces = (video: Uint8Array, length: number) => {
  const pictures = new Pictures()
  const all: Picture[] = []
  for (let at = 0; at < video.length; at += length) all.push(...pictures.push(video.subarray(at, at + length))!)
  return [...all, ...pictures.pause()]
}

it('finds the same pictures however the bytes come', () => {
  const once = inPieces(MOVING, MOVING.length)
  expect(once).toHaveLength(24)
  expect(keys(once)).toEqual([0, 10, 20])
  for (const length of [1, 2, 3, 5, 7, 64, 1000]) expect(inPieces(MOVING, length), `pieces of ${length}`).toEqual(once)
  // Nothing got lost on the way.
  expect(whole(once)).toBe(MOVING.length)
})

it('gives the last picture of a still screen after a pause, and goes on', () => {
  const all = inPieces(MOVING, MOVING.length)
  const pictures = new Pictures()
  const seen: Picture[] = []
  for (const { data } of all) seen.push(...pictures.push(data)!, ...pictures.pause())
  expect(seen.map(({ key }) => key)).toEqual(all.map(({ key }) => key))
  expect(pictures.pause()).toEqual([])
})

it('says when a pause came in the middle of a picture', () => {
  const pictures = new Pictures()
  pictures.push(MOVING.subarray(0, 700))
  pictures.pause()
  expect(pictures.push(MOVING.subarray(700, 900))).toBeNull()
})

it('starts a key picture with what a decoder has to know', () => {
  const [first] = inPieces(MOVING, 64)
  expect([...first!.data.subarray(0, 4)]).toEqual([0, 0, 0, 1])
  expect(first!.data[4]! & 31).toBe(7)
})

it('gives nothing for bytes that are no video', () => {
  const pictures = new Pictures()
  expect(pictures.push(new TextEncoder().encode('screenrecord: not found'))).toEqual([])
  expect(pictures.pause()).toEqual([])
})
