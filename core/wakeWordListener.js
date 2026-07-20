const { EventEmitter } = require('events');
// vosk-koffi: koffi-based bindings, ships real prebuilt binaries (no
// node-gyp/MSVC compile step required). API matches the original 'vosk'
// package except result() returns { alternatives: [{ text, ... }] }
// instead of { text }.
const vosk = require('vosk-koffi');
const mic = require('mic');

const SAMPLE_RATE = 16000;

/**
 * Continuous local speech-to-text over the mic using native Vosk.
 * Two recognizer modes, swapped in place so audio is never dropped:
 *  - 'wake'    listening for the persona's wake word
 *  - 'request' capturing the follow-up utterance after wake word triggers
 *
 * Vosk's own endpointer marks a finalized result (acceptWaveform() === true)
 * when it detects a pause, which is what drives both wake-word triggering
 * and follow-up utterance capture below.
 *
 * Events: 'wake', 'partial' (string), 'utterance' (string), 'error'
 */
class WakeWordListener extends EventEmitter {
  constructor({ modelPath, wakeWord }) {
    super();
    this.modelPath = modelPath;
    this.wakeWord = wakeWord.toLowerCase();
    this.model = null;
    this.recognizer = null;
    this.micInstance = null;
    this.micInputStream = null;
    this.mode = 'wake'; // 'wake' | 'request' | 'paused'
    this.started = false;
  }

  start() {
    if (this.started) return;
    vosk.setLogLevel(-1);
    this.model = new vosk.Model(this.modelPath);
    this._newRecognizer();

    // `mic` picks the capture binary per `process.platform` internally:
    // sox (waveaudio) on Windows, sox/rec on macOS, arecord on Linux.
    // `device` is only read on the Linux/arecord branch — Windows/macOS
    // always capture from the OS default input regardless of this value.
    this.micInstance = mic({
      rate: String(SAMPLE_RATE),
      channels: '1',
      bitwidth: '16',
      encoding: 'signed-integer',
      device: 'default',
    });
    this.micInputStream = this.micInstance.getAudioStream();
    this.micInputStream.on('data', (data) => this._onAudio(data));
    this.micInputStream.on('error', (err) => this.emit('error', err));
    this.micInstance.start();
    this.started = true;
  }

  stop() {
    if (!this.started) return;
    try { this.micInstance.stop(); } catch (_) { /* already stopped */ }
    try { this.recognizer.free(); } catch (_) { /* already freed */ }
    try { this.model.free(); } catch (_) { /* already freed */ }
    this.started = false;
  }

  /** Suspend wake-word matching (e.g. while a response is being spoken). */
  pause() {
    this.mode = 'paused';
  }

  /** Resume wake-word matching after speaking finishes. */
  resumeWakeMode() {
    this._newRecognizer();
    this.mode = 'wake';
  }

  _newRecognizer() {
    if (this.recognizer) {
      try { this.recognizer.free(); } catch (_) { /* noop */ }
    }
    this.recognizer = new vosk.Recognizer({ model: this.model, sampleRate: SAMPLE_RATE });
  }

  _onAudio(data) {
    if (this.mode === 'paused') return;

    const isFinal = this.recognizer.acceptWaveform(data);
    if (!isFinal) {
      const partial = (this.recognizer.partialResult().partial || '').trim();
      if (partial) this.emit('partial', partial);
      return;
    }

    const text = (this.recognizer.result().alternatives?.[0]?.text || '').trim();
    if (this.mode === 'wake') {
      this._checkForWakeWord(text);
    } else if (this.mode === 'request') {
      this._newRecognizer();
      this.mode = 'wake';
      if (text) this.emit('utterance', text);
      // If nothing was heard, fall back to wake mode silently — the user
      // can just say the wake word again.
    }
  }

  _checkForWakeWord(text) {
    if (!text) return;
    const lower = text.toLowerCase();
    const idx = lower.indexOf(this.wakeWord);
    if (idx === -1) return;

    const after = text.slice(idx + this.wakeWord.length).trim();
    this.emit('wake');
    this._newRecognizer();

    if (after) {
      // Wake word and request were spoken in the same breath.
      this.mode = 'wake';
      this.emit('utterance', after);
    } else {
      // Wake word alone — capture the next finalized phrase as the request.
      this.mode = 'request';
    }
  }
}

module.exports = { WakeWordListener, SAMPLE_RATE };
