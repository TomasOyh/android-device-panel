import { execFile, spawn } from 'node:child_process'
import { access, constants } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { quoted } from './parse'

// Android's own program for talking to a phone. Nexus does not bring it: who builds apps for Android has it.

const exe = process.platform === 'win32' ? 'adb.exe' : 'adb'

/** An app that was not started from a terminal has a short PATH, so the usual places come too. */
export function placesOf(env: NodeJS.ProcessEnv, home: string, os: NodeJS.Platform): string[] {
  const sdks = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT, os === 'darwin' ? join(home, 'Library', 'Android', 'sdk') : os === 'win32' ? env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Android', 'Sdk') : join(home, 'Android', 'Sdk')]
  const folders = [...sdks.flatMap((sdk) => (sdk ? [join(sdk, 'platform-tools')] : [])), ...(env.PATH ?? '').split(delimiter).filter(Boolean), ...(os === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin'] : [])]
  return [...new Set(folders)].map((folder) => join(folder, exe))
}

let known: string | undefined
export async function findAdb(): Promise<string | null> {
  for (const file of known ? [known] : placesOf(process.env, homedir(), process.platform)) {
    if (await access(file, constants.X_OK).then(() => true, () => false)) return (known = file)
  }
  // It was there and is gone, or was never there. It may come while the app runs.
  known = undefined
  return null
}
async function adb(): Promise<string> {
  const file = await findAdb()
  if (!file) throw new Error("This computer doesn't have adb. Install Android's platform tools.")
  return file
}

const LARGEST = 64 * 1024 * 1024
export class AdbError extends Error {}

export async function run(args: string[], timeout = 10_000): Promise<Buffer> {
  const file = await adb()
  return new Promise((resolve, reject) =>
    execFile(file, args, { encoding: 'buffer', timeout, maxBuffer: LARGEST, windowsHide: true }, (error, stdout, stderr) => (error ? reject(new AdbError(sayWhy(stderr.toString() || stdout.toString().slice(0, 500), error.killed === true))) : resolve(stdout))),
  )
}

/** What adb says, in words that say what to do. */
export function sayWhy(said: string, late = false): string {
  if (/unauthorized|authorizing/.test(said)) return 'Unlock the phone and allow USB debugging.'
  if (/not found|no devices|offline|closed/.test(said)) return 'The phone is no longer connected.'
  if (late) return 'The phone took too long to answer.'
  if (/INJECT_EVENTS/.test(said)) return "The phone doesn't let this computer press its screen. In its Developer options, turn on “USB debugging (Security settings)”."
  return "The phone didn't answer. Try again."
}

/** A command on the phone. Its shell reads the words again, so each one is quoted. */
const onPhone = (device: string, how: 'shell' | 'exec-out', words: string[]) => ['-s', device, how, words.map(quoted).join(' ')]
export const shell = (device: string, words: string[], timeout?: number) => run(onPhone(device, 'shell', words), timeout)
export const read = (device: string, words: string[], timeout?: number) => run(onPhone(device, 'exec-out', words), timeout)
export const stream = async (device: string, words: string[]) => spawn(await adb(), onPhone(device, 'exec-out', words), { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
