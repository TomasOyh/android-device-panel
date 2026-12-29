import type { DeviceAct, DeviceElement, DeviceKey } from '@shared/contract'
import { addFiles } from '@/features/composer'
import { readDraft, writeDraft } from '@/models/drafts'
import { failed, notify } from '@/models/notices'
import { call } from '@/services/platform'

export const act = (device: string, what: DeviceAct) => call('app.device.act', { device, act: what }).catch(failed("The phone didn't do that"))
export const press = (device: string, key: DeviceKey) => act(device, { kind: 'key', key })

/** Keys of the keyboard that the phone has too. */
export const KEYS: Partial<Record<string, DeviceKey>> = { Enter: 'enter', Backspace: 'delete', Tab: 'tab', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }

/** Letters that are typed while the phone still takes the ones before go together: each call takes it a while. */
export function typist(device: string) {
  let waiting = ''
  let busy = false
  const go = async () => {
    if (busy) return
    busy = true
    while (waiting) {
      const text = waiting
      waiting = ''
      await act(device, { kind: 'text', text })
    }
    busy = false
  }
  return {
    type(text: string) {
      waiting += text
      void go()
    },
    /** After the letters that still wait. */
    async press(key: DeviceKey) {
      const text = waiting
      waiting = ''
      if (text) void act(device, { kind: 'text', text })
      await press(device, key)
    },
  }
}

const pictureOf = async (device: string) => {
  const bytes = Uint8Array.from(atob(await call('app.device.screenshot', { device })), (char) => char.charCodeAt(0))
  return new File([bytes], 'device.jpg', { type: 'image/jpeg' })
}
export async function takePicture(session: string, device: string) {
  try {
    await addFiles(session, [await pictureOf(device)])
    notify('Screenshot added to your message')
  } catch (error) {
    failed("Couldn't take a screenshot")(error)
  }
}

/** What an agent needs to find the element in the code. */
export function wordsOf(name: string, { id, type, text, description, app, box }: DeviceElement): string {
  const percent = (part: number) => `${Math.round(part * 100)}%`
  return [
    `Element on ${name}`,
    `App: ${app}`,
    ...(id ? [`ID: ${id}`] : []),
    `Type: ${type}`,
    ...(text ? [`Text: ${text}`] : []),
    // A screen reader says the text. Without both, it has nothing to say.
    ...(description ? [`Accessibility label: ${description}`] : text ? [] : ['Accessibility label: none']),
    `Place: ${percent(box.x)} from the left, ${percent(box.y)} from the top, ${percent(box.width)} wide, ${percent(box.height)} high`,
  ].join('\n')
}
/** The element and a picture of the screen go into the message. */
export async function addElement(session: string, device: string, name: string, element: DeviceElement) {
  // A fence of the phone's own words cannot end this one.
  writeDraft(session, `${readDraft(session)}\n~~~~\n${wordsOf(name, element).replaceAll('~~~~', '~ ~ ~ ~')}\n~~~~\n`.trimStart())
  try {
    await addFiles(session, [await pictureOf(device)])
    notify('Element and screenshot added to your message')
  } catch (error) {
    failed("Added the element, but couldn't take a screenshot")(error)
  }
}
