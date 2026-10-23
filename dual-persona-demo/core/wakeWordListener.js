const { EventEmitter } = require('events');
// vosk-koffi: koffi-based bindings, ships real prebuilt binaries (no
// node-gyp/MSVC compile step required). API matches the original 'vosk'
// package except result() returns { alternatives: [{ text, ... }] }
// instead of { text }.
const vosk = require('vosk-koffi');
const { createMicCapture, SAMPLE_RATE } = require('./micCapture');

// How long to wait with no new partial-result text before treating a
// follow-up request as complete. See class doc comment for why this exists
// instead of relying on Vosk's own finalization signal. Generous enough to
// tolerate natural pauses between words/phrases in a spoken question
// without cutting it short.
const REQUEST_SILENCE_MS = 1800;

/**
 * Continuous local speech-to-text over the mic using native Vosk.
 * Two recognizer modes, swapped in place so audio is never dropped:
 *  - 'wake'    listening for the persona's wake word
 *  - 'request' capturing the follow-up utterance after wake word triggers
 *
 * Neither mode depends on Vosk's own finalization signal
 * (acceptWaveform() returning true) to decide anything. Empirically, with
 * this model/audio combination, acceptWaveform() finalizes very frequently
 * with empty text — verified via logging every finalized wake-mode result:
 * hundreds of calls, all empty, even while partial results clearly showed
 * the wake word moments earlier. Waiting on a real finalized result
 * (wake-word match, or a complete follow-up question) basically never
 * happens with this setup.
 *
 * Instead:
 *  - wake-mode matches the wake word against the live *partial* hypothesis
 *    directly — also just the right design for a wake word anyway: lower
 *    latency, react the instant the word is recognized.
 *  - request-mode tracks the latest non-empty partial and completes the
 *    utterance itself via a JS-side silence timer (REQUEST_SILENCE_MS of no
 *    new partial text), rather than waiting for Vosk to finalize. A genuine
 *    finalized result with content is still used as a fast path if one
 *    ever arrives, but nothing depends on it arriving.
 *
 * Events: 'wake', 'partial' (string), 'utterance' (string), 'error'
 */
class WakeWordListener extends EventEmitter {
  constructor({ modelPath, wakeWord, micDevice }) {
    super();
    this.modelPath = modelPath;
    this.wakeWord = wakeWord.toLowerCase();
    this.micDevice = micDevice;
    this.model = null;
    this.recognizer = null;
    this.micInstance = null;
    this.micInputStream = null;
    this.mode = 'wake'; // 'wake' | 'request' | 'paused'
    this.started = false;
    this._requestText = '';
    this._requestSilenceTimer = null;
  }

  start() {
    if (this.started) return;
    vosk.setLogLevel(-1);
    this.model = new vosk.Model(this.modelPath);
    this._newRecognizer();

    this.micInstance = createMicCapture({ device: this.micDevice });
    this.micInputStream = this.micInstance.getAudioStream();
    this.micInputStream.on('data', (data) => this._onAudio(data));
    this.micInputStream.on('error', (err) => this.emit('error', err));
    this.micInstance.start();
    this.started = true;
  }

  stop() {
    if (!this.started) return;
    this._clearRequestTimer();
    try { this.micInstance.stop(); } catch (_) { /* already stopped */ }
    try { this.recognizer.free(); } catch (_) { /* already freed */ }
    try { this.model.free(); } catch (_) { /* already freed */ }
    this.started = false;
  }

  /** Suspend wake-word matching (e.g. while a response is being spoken). */
  pause() {
    this._clearRequestTimer();
    this.mode = 'paused';
  }

  /** Resume wake-word matching after speaking finishes. */
  resumeWakeMode() {
    this._clearRequestTimer();
    this.mode = 'wake';
    this._newRecognizer();
  }

  // Open vocabulary in both modes — the full vosk-model-en-us-0.22 model
  // (needed for materially better accuracy than the small model on short/
  // unusual words) doesn't support Vosk's grammar/runtime-graph constraint
  // feature at all ("Runtime graphs are not supported by this model"), so
  // wake-word matching is done by substring-matching wakeWord against the
  // free transcript (see _onAudio/_triggerWake) instead of constraining
  // the recognizer itself.
  _newRecognizer() {
    if (this.recognizer) {
      try { this.recognizer.free(); } catch (_) { /* noop */ }
    }
    this.recognizer = new vosk.Recognizer({ model: this.model, sampleRate: SAMPLE_RATE });
  }

  _onAudio(data) {
    if (this.mode === 'paused') return;

    const isFinal = this.recognizer.acceptWaveform(data);
    const text = isFinal
      ? (this.recognizer.result().alternatives?.[0]?.text || '').trim()
      : (this.recognizer.partialResult().partial || '').trim();

    if (this.mode === 'wake') {
      if (text) {
        this.emit('partial', text);
        if (text.toLowerCase().includes(this.wakeWord)) this._triggerWake();
      }
      return;
    }

    if (this.mode === 'request') {
      if (text) {
        this.emit('partial', text);
        this._requestText = text;
        this._armRequestSilenceTimer();
      }
      // Fast path: a genuine finalized result with real content ends the
      // request immediately. Not depended on — the silence timer is the
      // real completion signal (see class doc comment).
      if (isFinal && text) this._finishRequest();
    }
  }

  /** Wake word recognized — switch to capturing the follow-up request. */
  _triggerWake() {
    this.emit('wake');
    this.mode = 'request';
    this._requestText = '';
    this._newRecognizer();
    this._armRequestSilenceTimer();
  }

  _armRequestSilenceTimer() {
    clearTimeout(this._requestSilenceTimer);
    this._requestSilenceTimer = setTimeout(() => {
      if (this.mode === 'request') this._finishRequest();
    }, REQUEST_SILENCE_MS);
  }

  _clearRequestTimer() {
    clearTimeout(this._requestSilenceTimer);
    this._requestSilenceTimer = null;
  }

  _finishRequest() {
    this._clearRequestTimer();
    const text = this._requestText;
    this._requestText = '';
    this.mode = 'wake';
    this._newRecognizer();
    // Always emit, even with an empty string — the agent needs this signal
    // to reset UI state back to idle either way. If nothing was heard, the
    // user can just say the wake word again.
    this.emit('utterance', text);
  }
}

module.exports = { WakeWordListener, SAMPLE_RATE };
