// Stands in the place of Claude Code for the rehearsal. The turn is the engine's own `fake-claude`; the work in it is
// real: it calls the device tools as the engine gives them, changes the shop's code, and installs it on the phone.
import { spawn, execFile } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const [stand, ...args] = process.argv.slice(2)
const out = (line) => process.stdout.write(`${JSON.stringify(line)}\n`)
const child = spawn(stand, args, { stdio: ['pipe', 'pipe', 'inherit'] })
child.on('exit', (code) => process.exit(code ?? 1))
let work
let count = 0

const say = (text) => out({ type: 'assistant', parent_tool_use_id: null, message: { id: `m_${++count}`, content: [{ type: 'text', text }] } })
async function step(name, input, run) {
  const id = `toolu_demo_${++count}`
  out({ type: 'assistant', parent_tool_use_id: null, message: { id: `m_${id}`, content: [{ type: 'tool_use', id, name, input }] } })
  const { content, failed = false, value } = await run()
  out({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error: failed }] } })
  if (failed) throw new Error(`${name}: ${JSON.stringify(content)}`)
  return value
}

function connect() {
  const config = args.filter((arg) => arg.startsWith('--mcp-config=')).map((arg) => JSON.parse(arg.slice(13)).mcpServers ?? {})
  const { command, args: words = [], env = {} } = config.find((one) => one.nexus_browser).nexus_browser
  const filled = Object.fromEntries(Object.entries(env).map(([key, value]) => [key, value.replace(/\$\{(\w+)\}/g, (_, one) => process.env[one] ?? '')]))
  const server = spawn(command, words, { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...filled } })
  const waits = new Map()
  createInterface({ input: server.stdout }).on('line', (line) => {
    const { id, result, error } = JSON.parse(line)
    waits.get(id)?.(result ?? { isError: true, content: [{ type: 'text', text: JSON.stringify(error) }] })
  })
  let next = 0
  const call = (method, params) => new Promise((done) => (waits.set(++next, done), server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: next, method, params })}\n`)))
  return { call, end: () => server.kill() }
}

async function fix() {
  const { call, end } = connect()
  await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'rehearsal', version: '1' } })
  const device = (name, input = {}) =>
    step(`mcp__nexus_browser__${name}`, input, async () => {
      const { content, isError } = await call('tools/call', { name, arguments: input })
      const text = content.find(({ type }) => type === 'text')?.text
      return { content, failed: !!isError, value: text ? JSON.parse(text) : undefined }
    })
  const bash = (command) => step('Bash', { command }, () => new Promise((done) => execFile('/bin/sh', ['-c', command], (error, stdout, stderr) => done({ content: `${stdout}${stderr}`, failed: !!error }))))
  const tap = async (id) => {
    const { elements } = await device('device_read')
    await device('device_tap', { element: elements.find((one) => one.id === `com.acme.shop:id/${id}`).ref })
  }
  say("I'll look at the checkout on the phone first.")
  await tap('checkout')
  await device('device_screenshot')
  say('The words are pale blue on a paler blue. I will give the button the colors of the one before it.')
  const file = 'src/com/acme/shop/Shop.java'
  const [old_string, new_string] = ['"Pay $227", 0xFFE9EDF8, 0xFFC3CCE2', '"Pay $227", BLUE, Color.WHITE']
  await step('Edit', { file_path: `${process.cwd()}/${file}`, old_string, new_string }, async () => {
    writeFileSync(file, readFileSync(file, 'utf8').replace(old_string, () => new_string))
    return { content: 'The file was updated.' }
  })
  await bash('bash run.sh')
  await tap('checkout')
  await device('device_screenshot')
  say('Fixed. The Pay button is blue with white words now, like “Check out”. I checked it on the phone.')
  end()
}

createInterface({ input: process.stdin })
  .on('line', (line) => {
    const message = JSON.parse(line)
    if (message.type === 'user' && JSON.stringify(message.message).includes('Pay button')) work = fix().catch((error) => say(`It did not work: ${error.message}`))
    child.stdin.write(`${line}\n`)
  })
  .on('close', () => child.stdin.end())
createInterface({ input: child.stdout }).on('line', (line) => {
  const type = line.startsWith('{') ? JSON.parse(line).type : ''
  // What the stand-in says by itself has no place in this turn.
  if (work && (type === 'assistant' || type === 'stream_event')) return
  if (work && type === 'result') return void work.then(() => ((work = undefined), process.stdout.write(`${line}\n`)))
  process.stdout.write(`${line}\n`)
})
