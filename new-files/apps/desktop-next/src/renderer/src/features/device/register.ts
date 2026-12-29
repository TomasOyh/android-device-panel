import { Smartphone } from 'lucide-react'
import { useNavigation } from '@/models/navigation'
import { toggleTool } from '@/models/pane'
import { defineCommand, defineSlot, defineTool, part } from '@/models/registry'
import { sessionOf } from '@/models/sessions'
import { platform } from '@/services/platform'

const open = () => sessionOf(useNavigation.getState().route)

defineTool({ id: 'device', label: 'Device', icon: Smartphone, order: 35, when: () => platform().has.desktop, component: part(() => import('./Device').then((m) => m.DeviceTool)) })
defineCommand({ id: 'device.toggle', label: 'Show the device', icon: Smartphone, words: 'phone android emulator mobile adb', group: 'Session', when: () => platform().has.desktop && !!open(), run: () => toggleTool(open()!, 'device') })
defineSlot({ slot: 'session.tray', id: 'device.ask', order: 11, component: part(() => import('./Agent').then((m) => m.DeviceAskCard)) })
