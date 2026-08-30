# Scopos

A screen-aware onboarding assistant that lives in the corner of your screen. Type what you need to do, and a little blue cursor flies across your display to walk you through it — one step at a time, in the CRM, ticket tracker, or admin panel you're actually looking at.

> **Inspired by [Clicky](https://www.clicky.so/)** by [Farza](https://github.com/farzaa) ([github.com/farzaa/clicky](https://github.com/farzaa/clicky)).
> Clicky is the original idea — a macOS-only Swift app that talks and points at things. Scopos is an independent reimagining, rebuilt from scratch in Electron so the same pointing-cursor experience can run on **Windows, macOS, and Linux**, and retooled specifically for onboarding new hires into internal tools: text in, structured steps out, no voice pipeline. All credit for the original concept and the pointing-cursor interaction goes to Farza. If you're on a Mac and want the original voice-driven companion, go check it out — it's great.

---

## Download

### [⬇ Download Scopos for Windows](https://github.com/sajaboy15/scopos/releases/latest)

Grab `Scopos Setup <version>.exe` from the latest release, run it, and click through the installer. It puts a shortcut on your desktop and in the Start menu. Nothing else to install — no Node, no build step.

Two things to expect on a fresh machine:

- **Windows will warn you.** The installer isn't code-signed, so SmartScreen shows *"Windows protected your PC"*. Click **More info → Run anyway**.
- **You'll need an Anthropic API key** before the app can answer anything — that's the next section, and it takes about a minute.

Updating is the same flow: download the newer installer and run it over the top. Your settings and key are kept.

---

## Start here: add your Anthropic API key

**Scopos does nothing until you give it a key.** The whole app is a thin shell around one Anthropic API call: it screenshots your screen, sends the image plus your question to Claude, and turns the reply into on-screen steps. There is no Scopos server in the middle and no bundled account — the key is what pays for those calls, and it's yours.

Without a key, the panel shows the API key row marked **Needed** and every question fails.

### 1. Get a key

Go to [console.anthropic.com](https://console.anthropic.com/settings/keys) → **API keys** → **Create Key**. Copy it — it starts with `sk-ant-` and is shown only once.

You need a small amount of credit on the account (**Billing → Add credits**); a few dollars covers a long evaluation.

> **Tip for shared or demo builds:** create a **Workspace** first (**Settings → Workspaces**), give it a hard **spend limit**, and create the key *inside* that workspace. The key then can't spend past that limit no matter what.

### 2. Put it into Scopos

1. Launch Scopos and press **`Alt+Space`** to open the panel.
2. Open the **Assistant** tab in the sidebar.
3. Under **Claude → API key**, click **`+ Add key`**.
4. Paste the key into the field and click **Save** (or press Enter).

The row flips from **Needed** to **Connected**, and the key shows as `••••••••`. That's it — ask your first question in the panel.

Later you can click **Replace** to swap the key, or **Remove** to delete it.

### 3. Where the key lives

It's encrypted with your operating system's own credential store — Keychain on macOS, DPAPI on Windows, libsecret/kwallet on Linux — and written to `flicky-keys.json` in the app's user-data folder. It never goes anywhere except in the HTTPS request to Anthropic's API.

### Troubleshooting

| What you see | What it means |
|---|---|
| **Needed** badge, questions do nothing | No key saved yet — follow step 2 above. |
| `Claude API key not configured` | Same thing: the key was removed or never saved. |
| `Anthropic API error 401` | The key is wrong, was revoked, or you pasted it with extra spaces. Click **Replace** and paste it again. |
| `Anthropic API error 400 ... credit balance` | The key is valid but the account (or its workspace) is out of credit or hit its spend limit. |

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

Requires Node 20+.

```bash
npm install
npm run dev
```

That starts the TypeScript watcher for the main process and Vite for the renderer. Launch the Electron app from a separate terminal once the dev servers are up:

```bash
npm run start
```

## Building the installer

Windows is the only packaging target right now:

```bash
npm run package:win
```

The NSIS installer lands in `release/Scopos Setup <version>.exe`. Releases are also produced automatically by GitHub Actions on every `v*` tag — see [`.github/workflows/build.yml`](.github/workflows/build.yml).

> The app's own code is still cross-platform (macOS and Linux branches are intact throughout `src/`); only the build targets were narrowed. Re-adding `mac`/`linux` blocks to the `build` field in `package.json` brings those installers back.

## Configuration

The API key is the only required setting — see [Start here](#start-here-add-your-anthropic-api-key) above.

Screen Recording permission is also required (macOS prompts for it on first use; Windows and Linux don't need explicit consent) so the assistant can see what's on your screen.

### Shipping a build with a key already inside

For demos where the person trying the app shouldn't have to get their own key, a build can carry a fallback key. Set `ANTHROPIC_BUNDLED_KEY` when packaging:

```bash
ANTHROPIC_BUNDLED_KEY=sk-ant-... npm run package:win
```

The key is written to `build-resources/` (gitignored — it never enters the repository) and copied into the installer. A key entered in the panel always takes priority over it.

> **Only bundle a key scoped to a workspace with a hard spend limit.** The value is obfuscated, not encrypted: anyone holding the installer can recover it. Hand such builds to people directly — don't attach them to a public release.

## License

MIT — see [LICENSE](LICENSE).

The original Clicky project is the intellectual seed for this work; Scopos is an independent implementation and does not bundle or redistribute Clicky's source. If you like what's here, please also star [Farza's repo](https://github.com/farzaa/clicky).
