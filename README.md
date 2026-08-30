# Scopos

A screen-aware onboarding assistant that lives in the corner of your screen. Type what you need to do, and a little blue cursor flies across your display to walk you through it — one step at a time, in the CRM, ticket tracker, or admin panel you're actually looking at.

> **Inspired by [Clicky](https://www.clicky.so/)** by [Farza](https://github.com/farzaa) ([github.com/farzaa/clicky](https://github.com/farzaa/clicky)).
> Clicky is the original idea — a macOS-only Swift app that talks and points at things. Scopos is an independent reimagining, rebuilt from scratch in Electron so the same pointing-cursor experience can run on **Windows, macOS, and Linux**, and retooled specifically for onboarding new hires into internal tools: text in, structured steps out, no voice pipeline. All credit for the original concept and the pointing-cursor interaction goes to Farza. If you're on a Mac and want the original voice-driven companion, go check it out — it's great.

---

## How it works

- **Ask a question, get steps, not a wall of text.** Every answer comes back as an ordered list of actions — one instruction at a time in a floating step window, with the pointer flying to the element it means when Claude can see where that element is.
- **You control the pace.** Press **Next** to advance; nothing happens automatically. If a step's target is behind a menu or panel that isn't open yet, the text still shows and the pointer catches up once you get there.
- **Two independent shortcuts.** `Alt+Space` opens the panel so you can type a question. `Alt+X` brings the step window to the front on its own, without touching the panel — the two occupy separate spaces and don't fight over the same key.
- **Claude only.** One reasoning provider, one API key, no voice input or output, no model picker — the model is fixed to Anthropic's current recommendation for agentic/vision work.
- **Local chat history** — every question and answer is stored on your machine, browsable from the panel, never uploaded anywhere else.
- **Long-running context management** — auto-compacts older exchanges into a summary near a configurable token budget so a session can run all day.
- **Multi-display aware overlay** — the pointer follows your real cursor across monitors and always renders above the step window, even when they overlap.

## Running locally

Requires [Bun](https://bun.sh) (or npm) and Node 20+.

```bash
bun install
bun run dev
```

That starts the TypeScript watcher for the main process and Vite for the renderer. Launch the Electron app from a separate terminal once the dev servers are up:

```bash
bun run start
```

## Building installers

```bash
bun run package          # current platform
bun run package:win      # Windows .exe (NSIS)
bun run package:mac      # macOS .dmg + .zip (universal)
bun run package:linux    # AppImage + .deb
```

Releases are also produced automatically by GitHub Actions on every `v*` tag — see [`.github/workflows/build.yml`](.github/workflows/build.yml).

## Configuration

You'll need an Anthropic API key. Add it in the panel under **Assistant** — it's stored locally with platform-appropriate encryption and never leaves your machine except in calls to Anthropic's API.

Screen Recording permission is required (macOS prompts for it on first use; Windows and Linux don't need explicit consent) so the assistant can see what's on your screen.

## License

MIT — see [LICENSE](LICENSE).

The original Clicky project is the intellectual seed for this work; Scopos is an independent implementation and does not bundle or redistribute Clicky's source. If you like what's here, please also star [Farza's repo](https://github.com/farzaa/clicky).
