import { CreditCard, Smartphone } from 'lucide-react'
import type { DeviceAgent, DeviceAsk } from '@shared/contract'
import { tellDevice, useDeviceAgent } from '@/models/device'
import { Button, Icon, Spinner } from '@/ui'
import { useAim } from '@/ui/aim'

/** The agent wants to use a device, or to press a button that pays. It waits until the person answers. */
export function DeviceAskCard({ session }: { session: string }) {
  const agent = useDeviceAgent(session)
  return agent?.ask && agent.device ? <Ask session={session} ask={agent.ask} device={agent.device} /> : null
}

function Ask({ session, ask, device }: { session: string; ask: DeviceAsk; device: NonNullable<DeviceAgent['device']> }) {
  const pays = ask.kind === 'purchase'
  const aim = useAim(ask.id)
  return (
    <section aria-label={pays ? 'A payment needs your approval' : 'The agent wants to use a device'} className="animate-arrive flex flex-col gap-3 rounded-lg bg-card p-3 shadow-panel ring-1 ring-ring-panel">
      <div className="flex items-start gap-2.5 px-1 pt-0.5">
        <Icon icon={pays ? CreditCard : Smartphone} size={16} className="mt-0.5 text-waiting" />
        <div className="min-w-0">
          <h3 className="text-sm font-medium [overflow-wrap:anywhere]">{pays ? `Press ${ask.button ? `“${ask.button}”` : 'a button that pays'} on ${device.name}?` : `Let the agent use ${device.name}?`}</h3>
          <p className="text-sm text-muted-foreground">
            {pays
              ? 'It may pay for something. Check the screen first. This approves only this one press.'
              : `The agent sees everything on ${device.kind === 'phone' ? 'your phone’s screen, notifications too' : 'its screen'}, and can tap, type and open apps. It never types passwords, card numbers or IDs. You allow this device in this session, until you take over.`}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => void tellDevice(session, 'deny', ask.id)}>
          Don&apos;t allow
        </Button>
        <Button size="sm" variant="primary" {...aim(() => void tellDevice(session, pays ? 'buy' : 'allow', ask.id))}>
          {pays ? 'Press once' : 'Allow'}
        </Button>
      </div>
    </section>
  )
}

/** While the agent may use the device: what it does, and the way to take it back. */
export function DeviceAgentBar({ session, agent }: { session: string; agent: DeviceAgent }) {
  const { allowed, doing, handOver } = agent
  if (!allowed) return null
  return (
    <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-info/8 px-3 py-1 text-sm">
      {doing && !handOver ? <Spinner size={12} /> : <span className="size-1.5 shrink-0 rounded-full bg-info" />}
      <span role="status" className="min-w-40 flex-1 truncate">
        {handOver ? `The agent is waiting for you to type ${handOver}.` : doing ? `Agent: ${doing}` : 'The agent can use this device.'}
      </span>
      <Button size="sm" variant="ghost" onClick={() => void tellDevice(session, 'take-over')}>
        Take over
      </Button>
      <Button size="sm" variant="ghost" onClick={() => void tellDevice(session, 'stop')}>
        Stop
      </Button>
    </div>
  )
}
