import { useEffect } from 'react'
import type { DeviceAgent, DeviceSay } from '@shared/contract'
import { call, on, platform } from '@/services/platform'
import { failed } from './notices'
import { deviceStore, scopedStore } from './scope'
import { surface } from './surface'
import { touched } from './workbench/follow'

// The phone beside a session, and what the session's agent does on it, as main has it (src/main/device).

/** The phone the person picked, or the one an agent uses. The same one beside every session: it is on their desk. */
export const usePickedDevice = deviceStore<{ id?: string }>(() => ({}))

const useAgents = scopedStore<Record<string, DeviceAgent | undefined>>(() => ({}))
export function useDeviceAgent(session: string): DeviceAgent | undefined {
  useEffect(() => {
    if (!platform().has.desktop || surface !== 'app' || useAgents.getState()[session]) return
    // What came meanwhile is newer.
    void call('app.device.agentOf', { session }).then((state) => useAgents.setState((all) => (all[session] ? {} : { [session]: state })), () => {})
  }, [session])
  return useAgents((all) => all[session])
}
export const tellDevice = (session: string, say: DeviceSay, ask?: string) => call('app.device.say', { session, say, ask }).catch(failed("Couldn't answer the agent"))

export function startDevice() {
  if (!platform().has.desktop || surface !== 'app') return
  on('app.device.agent', (state) => useAgents.setState({ [state.session]: state }))
  on('app.device.wants', ({ session, device }) => {
    usePickedDevice.setState({ id: device })
    // The pane goes there as it follows the agent: one the person hid stays hidden, with a dot.
    touched(session, { tool: 'device' })
  })
}
