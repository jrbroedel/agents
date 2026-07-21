# Dual Persona Demo — Jarvis & Elsey

Two standalone Electron voice-agent apps, **Jarvis** and **Elsey**. Each is a
separate installable product: its own window, icon, branding, and process.
They share logic through `core/` but do not share a window, a running
process, or any runtime state — closing one has zero effect on the other.

Both apps continuously listen for their own wake word (no button), then:

1. Transcribe the follow-up request locally with [Vosk](https://alphacephei.com/vosk/) speech-to-text (via [`vosk-koffi`](https://www.npmjs.com/package/vosk-koffi) — see note below).
2. Send it to a persona-specific [Open WebUI](https://openwebui.com/) Model over the OpenAI-compatible chat completions API.
3. Speak the reply back via Open WebUI's TTS endpoint (Azure AI Speech engine).

| | Jarvis | Elsey |
|---|---|---|
| Wake word | "Jarvis" | "Elsey" |
| TTS voice | `en-GB-RyanNeural` | `en-GB-SoniaNeural` |
| Open WebUI Model id | `yarvis` | `elsey` |
| Personality | Short, plain, occasionally hedges | Confident, complete, uses tools |

Persona system prompts, tools, Web Search, Memory, and Knowledge Base are all
configured server-side on the Open WebUI Models — neither app sends its own
system prompt, and neither app shows any model/backend name in its UI.

**Why "Jarvis" and not "Yarvis":** the original demo branding was "Yarvis",
but that word literally does not exist in Vosk's English vocabulary —
confirmed empirically, and Vosk can never transcribe a word outside its
lexicon regardless of mic quality, model size, or grammar tuning. "Jarvis"
is the closest real word and is what the app actually listens for. The
Open WebUI Model id is still `yarvis` (unrelated to the app's wake
word/branding — that's server-side config, only rename it there if you
also want to rename the Model itself).

## Repo layout

```
docker/srv-10/dual-persona-demo/
  core/                    shared, persona-agnostic logic (npm workspace)
  apps/
    jarvis/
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

Both apps need a local copy of a Vosk English model — it is **not**
committed to git (binary, large).

**Use the full model, not the small one.** `vosk-model-small-en-us-0.15`
(~50MB) has materially worse acoustic accuracy on short/unusual words —
confirmed empirically switching from it to the full model fixed
consistently wrong transcriptions of both wake words. Use
`vosk-model-en-us-0.22` (~1.8GB) instead:

1. Download `vosk-model-en-us-0.22.zip` from
   https://alphacephei.com/vosk/models
2. Unzip it.
3. Copy the **contents** of the unzipped folder (so you end up with
   `vosk-model/am/`, `vosk-model/conf/`, etc., not a nested
   `vosk-model/vosk-model-en-us-0.22/`) into **both**:
   - `apps/jarvis/vosk-model/`
   - `apps/elsey/vosk-model/`

Each app needs its own full copy (~1.8GB each, ~3.6GB total) — they run as
fully independent processes with no shared state, including no shared model
file handle.

Note: the full model does **not** support Vosk's grammar/runtime-graph
constraint feature (`Runtime graphs are not supported by this model`) — if
you ever see that warning, it's expected; wake-word matching in this repo
works by substring-matching the wake word against the free/open-vocabulary
transcript (`core/wakeWordListener.js`), not by constraining the recognizer.

## 2. Install dependencies

From `docker/srv-10/dual-persona-demo/`:

```bash
npm install
```

This is an npm workspaces root — it links `core/` into both
`apps/jarvis/node_modules` and `apps/elsey/node_modules` and installs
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
- Mic capture shells out to a platform binary, so that binary must be
  installed and on `PATH` separately:
  - **Windows**: [SoX for Windows](https://sourceforge.net/projects/sox/files/sox/).
    Install it, confirm `sox --version` works from a **fresh terminal
    window** — `PATH` changes from an installer don't reach terminals that
    were already open, so if you're running `npm start`/`npm run dist` from
    a shell that predates the SoX install, it won't see it even though a
    new terminal would. Symptom if this bites you: the app's window title
    becomes literally "Error" with a JS dialog reading
    `Error: spawn sox ENOENT` — that's always a stale-`PATH` problem, not a
    code bug.
  - **macOS**: SoX via Homebrew (`brew install sox`).
  - **Linux**: `arecord` (`alsa-utils`) — only relevant if you ever run
    these apps on Linux instead.
- **Windows input device selection**: the `mic` npm package hardcodes its
  Windows capture to `sox -t waveaudio default ...` with no way to override
  the device — a real problem on machines with multiple input devices
  (headset, onboard mic array, webcam mic), since Windows' "default"
  recording device isn't necessarily the one you're actually speaking into.
  `core/micCapture.js` bypasses `mic` on Windows and spawns `sox` directly
  so `MIC_DEVICE` (see `.env.example`) is actually respected. To find the
  right index for a given machine, run:
  ```
  sox -V6 -t waveaudio "x" -b 16 --endian little -c 1 -r 16000 -e signed-integer -t raw -
  ```
  and read the `Enumerating input device N: "..."` lines it prints to
  stderr (it's a real device-name listing, not `-V6` output guesswork).
- **Critical sox output format bug (already fixed in `core/micCapture.js`,
  documented here in case it resurfaces or you're debugging similar code):**
  sox's `-p` output flag is shorthand for SoX's own native piped container
  format (header + framing), **not** headerless raw PCM. Piping that
  directly into Vosk's `acceptWaveform()` (which expects raw samples)
  silently corrupts every sample — verified empirically: `-p` measured
  ~1.9-2x the expected byte rate for the requested format; explicit
  `-t raw -` output measures ~1.0x, matching true 16kHz mono 16-bit PCM.
  This produced real, audible-seeming captured audio with plausible (but
  essentially random) English words transcribed — a very easy bug to miss
  since nothing errors, the pipeline "works," and small-model inaccuracy
  looks superficially identical. If wake-word matching seems to hear
  coherent-but-wrong words no matter what you say, verify the actual byte
  rate out of the capture process before assuming it's a model/mic problem.
  Also note sox argument order matters: format flags apply to whichever
  file/stream token comes *next*, so the input spec (`-t waveaudio <device>`)
  must come before the format flags meant for the output.

## 3. Configure env vars (per app)

Copy each app's `.env.example` to `.env` and fill in the real values —
`.env` is gitignored, never commit it.

```bash
cp apps/jarvis/.env.example apps/jarvis/.env
cp apps/elsey/.env.example apps/elsey/.env
```

```
OPENWEBUI_BASE_URL=http://10.10.10.10:PORT   # fill in the actual Open WebUI port
OPENWEBUI_API_TOKEN=                          # Open WebUI API token (Settings -> Account)
MODEL_ID=yarvis                               # or elsey — the Open WebUI Model id, unrelated to app branding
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
cd apps/jarvis && npm start
```

```bash
cd apps/elsey && npm start
```

### Testing on one machine vs. the real demo

**The real demo runs each agent on its own dedicated machine, with its own
mic/speaker.** When developing/testing both apps on a single machine, prefer
running **one at a time** — two concurrent ~1.8GB Vosk models loaded plus
two concurrent `sox` capture processes competing for CPU/RAM/mic on one box
is not representative of the demo environment and will be slower and less
accurate than either app alone. If you do need to verify both running
together ahead of the actual demo hardware, treat any slowness/accuracy
drop there as a single-machine artifact, not necessarily a real issue — but
still confirm on the actual demo hardware/network before trusting it.

## 5. Build installers

```bash
cd apps/jarvis && npm run dist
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
  follow-up request as a finalized phrase. Wake-word matching is a plain
  substring match against the open-vocabulary transcript (see the Vosk
  model note above — the full model doesn't support grammar constraints).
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
