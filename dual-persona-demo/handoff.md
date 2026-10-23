# Handoff — Dual Persona Demo (Hugo & Hazel)

Status as of 2026-07-21. For full technical detail (setup, architecture,
troubleshooting) see [README.md](README.md) — this file is just "where
things stand" so a new session can pick up without re-deriving history.

## Status: working end-to-end

Both apps are confirmed working on the dev machine (Joshua's Windows box):
wake word detection, natural-speech follow-up question capture, real Open
WebUI chat responses, and spoken TTS playback all tested and functioning.

- **Hugo** (was Jarvis, was Yarvis) — `apps/hugo/`, wake word "Hugo"
- **Hazel** (was Elsa, was Elsey) — `apps/hazel/`, wake word "Hazel"

Both have real, filled-in `.env` files locally (gitignored, not committed).
Both currently use `MIC_DEVICE=0` (the Plantronics headset on this dev
machine — **re-verify this index on the actual demo hardware**, it's
machine-specific).

## Git state

All work is committed locally on `main`, **not pushed**:

```
c325f3f Rebrand Jarvis/Elsa to Hugo/Hazel — IP-clean final names
8a60132 Fix Open WebUI TTS endpoint, tune audio, rebrand Elsey to Elsa
e2f33ae Rebrand Yarvis to Jarvis, fix wake-word detection end to end
c35f851 Switch vosk-koffi for Vosk STT, fix crash-on-missing-config bugs
d85954a Clarify Windows mic capture path for dual-persona-demo
aff4a76 Add Yarvis and Elsey dual-persona voice agent demo apps
```

Push whenever ready — no open questions blocking it as of this writing.

## Quick start (dev machine already set up)

```bash
cd dual-persona-demo/apps/hugo && npm start
cd dual-persona-demo/apps/hazel && npm start
```

Test **one at a time** on a single dev machine — running both concurrently
competes for mic/CPU/RAM and isn't representative of the real demo (each
agent gets its own dedicated machine there). See README "Testing on one
machine vs. the real demo".

## Not done yet — pre-demo checklist

- [ ] **Test on actual demo hardware**, not just this dev machine. Different
      mic, different `MIC_DEVICE` index, different SoX PATH state — all of
      this was machine-specific and needs re-verification.
- [ ] **Unset `ELSEY_DEV_MODEL_OVERRIDE`** in `apps/hazel/.env` before the
      live demo, *and* repoint the `elsey` Open WebUI Model from
      `claude-haiku-4-5` to `claude-fable-5` server-side. Both steps
      required — see README "Hazel dev/demo model swap".
- [ ] Push commits to remote once ready.
- [ ] Build installers (`npm run dist` in each app) if the demo needs
      standalone installed apps rather than `npm start` from source.
- [ ] Copy the ~1.8GB Vosk model (`vosk-model-en-us-0.22`) into both apps'
      `vosk-model/` on whatever machine(s) run the demo — gitignored, not
      in the repo, has to be done manually per machine (see README step 1).

## The short version of how we got here

Three real, hard-won technical findings, in case something regresses:

1. **`sox`'s `-p` output flag silently corrupted every audio sample** —
   it's SoX's own container format, not headerless raw PCM. Fixed by using
   `-t raw -` instead. This was the root cause of "hears something but
   transcribes nonsense" for a long time. (`core/micCapture.js`)
2. **Vosk's finalization signal (`acceptWaveform()` returning `true`)
   doesn't reliably fire with real content** on this model/audio setup —
   verified by logging hundreds of finalized results, nearly all empty.
   Wake-word matching and follow-up question capture were both rewritten
   to work off partial (in-progress) results instead of waiting for a
   finalization that may never usefully arrive. (`core/wakeWordListener.js`)
3. **Wake word naming went through three rounds** because of two distinct
   Vosk failure modes (word missing from vocabulary entirely, vs. a real
   word that phonetically loses to a more common competing word/letter-
   sequence) plus a late-caught IP concern (Jarvis/Elsa are Marvel/Disney
   characters). Full story and the general lesson for picking any future
   wake word is in README "Naming history" and "Architecture notes".

Also fixed along the way: TTS endpoint was missing `/v1/` (`/api/audio/speech`
→ `/api/v1/audio/speech`, confirmed against Open WebUI's own source), mic
gain was too quiet for natural speech (added a 6dB clip-safe boost), and the
request-capture silence timeout was tuned to 1800ms to tolerate natural
pauses mid-question.

## Known dev-machine quirks (probably not relevant elsewhere)

- This session's shells predated the SoX install, so `sox` wasn't on `PATH`
  without an explicit prefix. A **fresh terminal** opened after installing
  SoX doesn't have this problem — only relevant if debugging in an
  already-open old shell.
- `npm install` needed `npm approve-scripts --all` + `npm rebuild electron
  koffi vosk-koffi` once, because of npm's `allow-scripts` gate blocking
  install scripts for those three packages. One-time per fresh `node_modules`.
