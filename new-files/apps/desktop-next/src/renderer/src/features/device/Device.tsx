import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Camera, ChevronLeft, Circle, Smartphone, Square, SquareDashedMousePointer } from 'lucide-react'
import type { Device } from '@shared/contract'
import { useDeviceAgent, usePickedDevice } from '@/models/device'
import { call } from '@/services/platform'
import { Button, EmptyState, IconButton, Select, Skeleton } from '@/ui'
import { press, takePicture } from './act'
import { DeviceAgentBar } from './Agent'
import { Screen } from './Screen'

const PLATFORM_TOOLS = 'https://developer.android.com/tools/releases/platform-tools'
const USB_DEBUGGING = 'https://developer.android.com/studio/debug/dev-options#Enable-debugging'

/** An Android phone or emulator beside the session: its live screen, and the way to show the agent a part of it. */
export function DeviceTool({ session }: { session: string }) {
  const list = useQuery({ queryKey: ['devices'], queryFn: () => call('app.device.list'), refetchInterval: 2_000, retry: false })
  const picked = usePickedDevice((s) => s.id)
  if (list.isPending)
    return (
      <div className="flex flex-col gap-3 p-3" aria-busy aria-label="Looking for devices">
        <Skeleton width="50%" />
      </div>
    )
  if (!list.data)
    return <EmptyState className="h-full" icon={Smartphone} title="Couldn't look for devices" description={(list.error as Error).message} action={<Button onClick={() => void list.refetch()}>Try again</Button>} />
  const { adb, devices } = list.data
  if (!adb) return <EmptyState className="h-full" icon={Smartphone} title="Install Android's platform tools" description="Nexus uses adb to show your phone. It comes with Android Studio, or on its own." action={<Open url={PLATFORM_TOOLS}>Get platform tools</Open>} />
  const device = devices.find(({ id }) => id === picked) ?? devices.find(({ state }) => state === 'ready') ?? devices[0]
  if (!device)
    return <EmptyState className="h-full" icon={Smartphone} title="Connect a device" description="Connect an Android phone by USB with USB debugging on, or start an emulator. It shows up here by itself." action={<Open url={USB_DEBUGGING}>How to turn on USB debugging</Open>} />
  return <Shown key={device.id} session={session} device={device} devices={devices} />
}

const Open = ({ url, children }: { url: string; children: string }) => <Button onClick={() => void call('app.openExternal', { url })}>{children}</Button>

function Shown({ session, device, devices }: { session: string; device: Device; devices: Device[] }) {
  const [picking, setPicking] = useState(false)
  const ready = device.state === 'ready'
  const agent = useDeviceAgent(session)
  const agentHere = agent?.device?.id === device.id ? agent : undefined
  // Two of one model have the same name.
  const label = (one: Device) => (devices.some(({ id, name }) => id !== one.id && name === one.name) ? `${one.name} (${one.id})` : one.name)
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-0.5 border-b border-border px-2">
        <div className="min-w-0 flex-1">
          {devices.length > 1 ? (
            <Select label="Device" className="h-7 max-w-full min-w-0" value={device.id} onValueChange={(id) => usePickedDevice.setState({ id })} options={devices.map((one) => ({ value: one.id, label: label(one) }))} />
          ) : (
            <h3 className="truncate px-1 text-sm">{device.name}</h3>
          )}
        </div>
        <IconButton icon={SquareDashedMousePointer} label={picking ? 'Stop selecting' : 'Select an element for the message'} aria-pressed={picking} active={picking} disabled={!ready} onClick={() => setPicking(!picking)} />
        <IconButton icon={Camera} label="Add a screenshot to the message" disabled={!ready} onClick={() => void takePicture(session, device.id)} />
      </div>
      {agentHere && <DeviceAgentBar session={session} agent={agentHere} />}
      {ready ? (
        <>
          <Screen session={session} device={device} touch={agentHere?.touch ?? null} picking={picking} onPicked={() => setPicking(false)} />
          <div className="flex h-11 shrink-0 items-center justify-center gap-8 border-t border-border">
            <IconButton icon={ChevronLeft} label="Back" onClick={() => void press(device.id, 'back')} />
            <IconButton icon={Circle} label="Home" onClick={() => void press(device.id, 'home')} />
            <IconButton icon={Square} label="Recent apps" onClick={() => void press(device.id, 'recents')} />
          </div>
        </>
      ) : (
        <EmptyState
          className="flex-1"
          icon={Smartphone}
          title={device.state === 'ask' ? 'Allow this computer on your phone' : 'The phone is offline'}
          description={device.state === 'ask' ? 'Unlock the phone, and choose “Allow” when it asks about USB debugging.' : 'Unlock it, or unplug the cable and connect it again.'}
        />
      )}
    </div>
  )
}
