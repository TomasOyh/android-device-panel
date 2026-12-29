# An Android phone beside the coding agent

An unofficial prototype on top of [Nexus](https://github.com/nexus-xyz/nexus), the open-source coding agent.
The agent fixes something in an Android app, then checks it on the phone by itself. You watch it live, and take over when you want.

## How it works, in 40 seconds

![Nine steps: tap the phone, pick what looks wrong, say what you want, or ask the agent; it asks first, uses the phone, fixes the code, installs the app and checks it](media/how-it-works.gif)

[The same as a video](media/how-it-works.mp4), and [the agent's part without cuts](media/agent-uses-the-phone.mp4).

*The Nexus engine (from step 4) and the Android 16 emulator are real. The sessions and the shop are made up, and the agent follows a script.*

## Why

I wanted to understand Nexus by building on it. I compared it with Orca, T3 Code and the Claude Code desktop app: each of them can work with a phone or a simulator. I could not find that in Nexus's code, issues or pull requests, so I built a first version.

## What it does

**For you**

- A Device tool in the side pane shows the phone's screen live. Click to tap, drag to swipe, and type.
- Point at an element, and it goes into your message with its ID, its text and a picture.

**For the agent**

- Eight tools: list, read, screenshot, tap, type, scroll, press a key and open an app.
- They are on the same MCP server as Nexus's browser tools, and follow the same path: engine, app, person.
- It asks before it uses a device, once per session. "Take over" and "Stop" are always in view.
- A button that pays, such as "Pay $227", asks every time.
- It refuses to type into fields for passwords, cards and IDs.
- Before a tap it reads the screen again. If the element changed, it does not tap.

## How it went

I built it in one evening with Claude Code, which wrote the code. I chose the problem and what to build, and set the direction:

1. **Find a real gap.** I didn't want to pick up an open issue. I looked for something that other tools have and Nexus does not.
2. **A panel for the person.** Live video, touch, and an element sent to the agent.
3. **An emulator instead of a cable,** so that anybody can try it.
4. **The agent uses the phone by itself,** the way it already uses the browser.

Two things we learned on the way:

- Android's raw H.264 stream does not say where a picture ends. You only know when the next one starts, so a still screen was always one picture behind. After a very short pause, the panel now takes the picture as finished.
- A simulated phone passed every check, and the first real Android showed a black line at the edge of the screen. The recorder leaves it there, and the panel now cuts it off.

## What is tested, and what is not

- On a Mac with an Android 16 emulator: live video, taps, scrolling, sending an element, and the full rehearsal above.
- 7 end-to-end checks in the real desktop app with a simulated phone, and 25 unit tests, pass.
- In Nexus's own Rust tests, 5 failed in my Linux container, in code I did not change. I did not run them on a clean copy to compare.
- **Not tested:** a real model as the agent, and a physical phone.
- Android only, no iPhone. Each tap by the agent takes about 2 seconds, because it reads the screen first.

## Read the code

- [`patches/`](patches): the two commits, on Nexus `82d70aa7b`. This is the whole change.
- [`new-files/`](new-files): the files that are new, to read them here. Start with [`agent.ts`](new-files/apps/desktop-next/src/main/device/agent.ts).
- [`demo/`](demo): the demo, the made-up shop and the scripted agent.

## Try it

You need Node 22.12 or newer, `gh` signed in to GitHub, and Android Studio with one virtual device. I only ran it on macOS.

```sh
./setup.sh
./demo/demo.sh             # the panel, with made-up sessions
```

The agent's part needs the engine with the new tools, so it also needs Rust:

```sh
./setup.sh --engine
./demo/demo.sh rehearse    # the scripted agent
./demo/demo.sh real        # your own Nexus sign-in and a real agent
```

## License

MIT, like Nexus. Nexus is a trademark of Nexus Laboratories, Inc. This project is not made or endorsed by them.
