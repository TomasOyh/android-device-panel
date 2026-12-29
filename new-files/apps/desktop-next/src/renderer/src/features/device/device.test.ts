import { expect, it } from 'vitest'
import { wordsOf } from './act'
import { codecOf, partOf } from './video'

it('reads which H.264 it is', () => {
  expect(codecOf(new Uint8Array([0, 0, 0, 1, 0x67, 0x42, 0xc0, 0x1f, 9]))).toBe('avc1.42c01f')
  expect(codecOf(new Uint8Array([0, 0, 0, 1, 0x65, 1, 2, 3]))).toBeNull()
})
it('tells the agent where to look, and what is missing', () => {
  const pay = { id: 'com.acme.shop:id/pay', type: 'android.widget.Button', text: 'Pay $227', description: '', app: 'com.acme.shop', box: { x: 0.055, y: 0.8775, width: 0.889, height: 0.0675 } }
  const words = wordsOf('Pixel 8', pay)
  expect(words).toContain('ID: com.acme.shop:id/pay')
  expect(words).not.toContain('Accessibility label')
  expect(wordsOf('Pixel 8', { ...pay, text: '' })).toContain('Accessibility label: none')
  expect(words).toContain('88% from the top')
})

it('leaves out what Android adds around the screen', () => {
  // Measured on Android 16: 719 columns of the screen, and a black one.
  expect(partOf({ width: 720, height: 1600 }, { width: 1080, height: 2400 })).toEqual({ x: 0, y: 0, width: 719, height: 1600 })
  expect(partOf({ width: 1600, height: 720 }, { width: 2400, height: 1080 })).toMatchObject({ width: 1600, x: 0 })
  expect(partOf({ width: 720, height: 1600 }, { width: 1344, height: 2992 })).toEqual({ x: 1, y: 0, width: 718, height: 1600 })
})
