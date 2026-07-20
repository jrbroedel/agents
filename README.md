# Dual Persona Demo — Yarvis & Elsey

Two standalone Electron voice-agent apps, **Yarvis** and **Elsey**. Each is a
separate installable product: its own window, icon, branding, and process.
They share logic through `core/` but do not share a window, a running
process, or any runtime state — closing one has zero effect on the other.

Both apps continuously listen for their own wake word (no button), then:

1. Transcribe the follow-up request locally with [Vosk](https://alphacephei.com/vosk/) speech-to-text (via [`vosk-koffi`](https://www.npmjs.com/package/vosk-koffi) — see note below).
2. Send it to a persona-specific [Open WebUI](https://openwebui.com/) Model over the OpenAI-compatible chat completions API.
3. Speak the reply back via Open WebUI's TTS endpoint (Azure AI Speech engine).

| | Yarvis | Elsey |
|---|---|---|
| Wake word | "Yarvis" | "Elsey" |
| TTS voice | `en-GB-RyanNeural` | `en-GB-SoniaNeural` |
| Open WebUI Model id | `yarvis` | `elsey` |
| Personality | Short, plain, occasionally hedges | Confident, complete, uses tools |

Persona system prompts, tools, Web Search, Memory, and Knowledge Base are all
configured server-side on the Open WebUI Models — neither app sends its own
system prompt, and neither app shows any model/backend name in its UI.

## Repo layout

```
docker/srv-10/dual-persona-demo/
  core/                    shared, persona-agnostic logic (npm workspace)
  apps/
    yarvis/
      vosk-model/          gitignored — copy the Vosk model here (see below)
      assets/icon.png      generated lettermark icon
      src/                 Electron main/preload/renderer
      .env.example
    elsey/
      vosk-model/          gitignored — copy the Vosk model here
      assets/icon.png
      src/
      .env.example
  package.json             root workspace (links core/ into both apps)
```

## 1. Get the Vosk model

Both apps need a local copy of the small English Vosk model — it is **not**
committed to git (binary, ~50MB).

1. Download `vosk-model-small-en-us-0.15.zip` from
   https://alphacephei.com/vosk/models
2. Unzip it.
3. Copy the **contents** of the unzipped folder (so you end up with
   `vosk-model/am/`, `vosk-model/conf/`, etc., not a nested
   `vosk-model/vosk-model-small-en-us-0.15/`) into **both**:
   - `apps/yarvis/vosk-model/`
   - `apps/elsey/vosk-model/`

Each app needs its own full copy — they run as fully independent processes
with no shared state, including no shared model file handle.

## 2. Install dependencies

From `docker/srv-10/dual-persona-demo/`:

```bash
npm install
```

This is an npm workspaces root — it links `core/` into both
`apps/yarvis/node_modules` and `apps/elsey/node_modules` and installs
Electron/electron-builder for each app.

`core/`'s native dependencies (`vosk-koffi`, `mic`) require:
- **Not** the original `vosk` npm package — it binds to native code via
  `ffi-napi`, which has no prebuilt binary for recent Node versions and
  fails to compile from source on current MSVC/VS2026 toolchains (a bug in
  its own vendored, unmaintained `libffi` Windows build scripts — confirmed
  by reproducing the identical failure against both upstream `ffi-napi` and
  the maintained `@2060.io/ffi-napi` fork). `vosk-koffi` uses
  [`koffi`](https://koffi.dev/) instead, which ships real prebuilt binaries
  — `npm install` needs no C++ compiler for it at all.
  `core/wakeWordListener.js` has a comment on the one API difference
  (`result()` returns `{ alternatives: [...] }` instead of `{ text }`).
- `npm install` may print `allow-scripts` warnings for `electron`,
  `koffi`, and `vosk-koffi` and skip their install/postinstall scripts —
  those scripts are what actually fetch the Electron binary, the koffi
  native module, and `libvosk` respectively, so nothing works until they
  run. Review with `npm approve-scripts --allow-scripts-pending`, approve
  with `npm approve-scripts --all` (or per-package), then run
  `npm rebuild electron koffi vosk-koffi` to make the approved scripts
  actually execute (`npm install` alone won't re-run scripts for packages
  npm considers already installed).
- The `mic` package doesn't capture audio itself — it shells out to a
  platform binary it picks automatically at runtime, so that binary must be
  installed and on `PATH` separately:
  - **Windows** (the demo machine): [SoX for Windows](https://sourceforge.net/projects/sox/files/sox/) —
    `mic` invokes `sox -t waveaudio default ...`. Install it, confirm
    `sox --version` works from a **fresh terminal window** — `PATH` changes
    from an installer don't reach terminals that were already open, so if
    you're running `npm start`/`npm run dist` from a shell that predates
    the SoX install, it won't see it even though a new terminal would.
    Symptom if this bites you: the app's window title becomes literally
    "Error" with a JS dialog reading `Error: spawn sox ENOENT` — that's
    always a stale-`PATH` problem, not a code bug. `arecord`/ALSA tools are
    Linux-only and are **not** used or needed on Windows.
  - **macOS**: SoX via Homebrew (`brew install sox`) — `mic` invokes `rec`.
  - **Linux**: `arecord` (`alsa-utils`) — only relevant if you ever run
    these apps on Linux instead.

## 3. Configure env vars (per app)

Copy each app's `.env.example` to `.env` and fill in the real values —
`.env` is gitignored, never commit it.

```bash
cp apps/yarvis/.env.example apps/yarvis/.env
cp apps/elsey/.env.example apps/elsey/.env
```

```
OPENWEBUI_BASE_URL=http://10.10.10.10:PORT   # fill in the actual Open WebUI port
OPENWEBUI_API_TOKEN=                          # Open WebUI API token (Settings -> Account)
MODEL_ID=yarvis                               # or elsey
TTS_VOICE=en-GB-RyanNeural                    # or en-GB-SoniaNeural
```

Apps only ever hold an Open WebUI API token — neither app talks to Azure
directly or handles an Azure key; Open WebUI owns that.

### Elsey dev/demo model swap — read this before the client demo

`apps/elsey/.env.example` includes:

```
ELSEY_DEV_MODEL_OVERRIDE=claude-haiku-4-5
```

When set, Elsey calls that model id directly instead of the `elsey` Open
WebUI Model, which is a convenient way to iterate without touching the
server-side Model config.

- **Use the dev override for all testing.**
- **Before the live client demo:** unset/remove `ELSEY_DEV_MODEL_OVERRIDE`
  from `apps/elsey/.env`, *and* in Open WebUI's Admin panel repoint the
  `elsey` Model's base model from `claude-haiku-4-5` to `claude-fable-5`.
  Both steps are required — the env override alone won't reflect the
  server-side Model swap, and the server-side swap alone won't matter if the
  override env var is still set.

## 4. Run

Each app is fully standalone — run one or both:

```bash
cd apps/yarvis && npm start
```

```bash
cd apps/elsey && npm start
```

### Running both at once for the demo

Running both simultaneously means **two concurrent microphone streams and
two local Vosk STT processes** on the same machine. This is more CPU/audio-
device contention than running one app alone.

**Test this on the actual demo hardware ahead of time**, not just a dev
laptop — confirm both apps pick up their own wake word reliably with both
running, that the OS lets two processes open the mic concurrently (some
audio drivers are exclusive-access), and that CPU load doesn't introduce
noticeable STT lag.

## 5. Build installers

```bash
cd apps/yarvis && npm run dist
cd apps/elsey && npm run dist
```

Uses `electron-builder` — produces a separate installer/exe per app in
`apps/<name>/dist/`. The Vosk model in `apps/<name>/vosk-model/` is bundled
into the package via `extraResources` (make sure it's present locally before
running `npm run dist` — being gitignored only affects git, not the build).

`assets/icon.png` (256x256, generated by `npm run generate-icons` at the
repo root via `core/scripts/generate-icons.js`) is used directly as the
window/taskbar icon. Some `electron-builder` targets (notably Windows NSIS)
expect a platform-native `.ico`/`.icns` — convert `icon.png` with a tool
like `electron-icon-builder` first if your `electron-builder` version
doesn't auto-convert a single PNG.

## Architecture notes

- **Wake word + STT** (`core/wakeWordListener.js`) runs entirely in
  Electron's **main process** using native Vosk bindings — not the
  browser/WASM build — so there's no browser sandbox constraint on mic
  access. It relies on Vosk's own endpointer (`acceptWaveform()` returning
  `true` on a detected pause) to both catch the wake word and capture the
  follow-up request as a finalized phrase.
- **Chat + TTS** (`core/openWebUiClient.js`) are plain HTTP calls to Open
  WebUI's OpenAI-compatible `/api/chat/completions` and its
  `/api/audio/speech` endpoint, with `voice` always passed explicitly (see
  the Azure voice bug note above).
- **Audio playback** happens in the renderer (`<audio>` element), since
  that's where a normal system audio output path exists — the main process
  hands the renderer a base64-encoded audio buffer over IPC and waits for a
  `playback-done` signal before resuming wake-word listening, so the mic
  doesn't pick up the persona's own voice.
- `core/personaAgent.js` is the persona-parameterized state machine
  (`idle -> listening -> thinking -> speaking -> idle`) that both apps
  instantiate with their own config object; it's the only place that knows
  how to drive a conversation turn, and it's entirely persona-agnostic.
- `core/openWebUiClient.js` doesn't validate `OPENWEBUI_BASE_URL`/
  `OPENWEBUI_API_TOKEN` until a request is actually made — wake-word
  detection and mic capture have no dependency on Open WebUI being
  configured and keep working without a `.env` at all; only the
  chat/TTS calls fail (gracefully, logged to console) until it's set up.
- Both apps' `main.js` install a top-level `process.on('uncaughtException')`
  guard. `mic`'s underlying spawn (e.g. a missing `sox`) can emit an async
  error on a child-process object our own code has no listener on — Node
  treats an unlistened `'error'` event as fatal, so without this guard a
  mic-spawn failure hard-crashes the whole app to a raw JS error dialog
  mid-demo instead of just logging and leaving the window up.
