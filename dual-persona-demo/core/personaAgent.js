const { EventEmitter } = require('events');
const { WakeWordListener } = require('./wakeWordListener');
const { OpenWebUiClient } = require('./openWebUiClient');

const STATES = ['idle', 'listening', 'thinking', 'speaking', 'error'];

/**
 * Persona-parameterized voice agent. Wires the wake-word listener to the
 * Open WebUI chat + TTS client and drives the idle -> listening -> thinking
 * -> speaking -> idle cycle.
 *
 * config: { personaName, wakeWord, modelId, ttsVoice, themeColor, voskModelPath, micDevice }
 * deps:   { baseUrl, apiToken }
 *
 * Audio *playback* is left to the caller (the renderer, which has a real
 * audio output path) — this emits an 'audio' event with the raw MP3/WAV
 * buffer and waits for confirmPlaybackDone() before resuming wake-word
 * listening, so the mic doesn't pick up the persona's own voice.
 */
class PersonaAgent extends EventEmitter {
  constructor(config, deps) {
    super();
    this.config = config;
    this.client = new OpenWebUiClient(deps);
    this.history = [];
    this.state = 'idle';

    this.listener = new WakeWordListener({
      modelPath: config.voskModelPath,
      wakeWord: config.wakeWord,
      micDevice: config.micDevice,
    });
    this.listener.on('wake', () => this._setState('listening'));
    this.listener.on('partial', (text) => this.emit('partial', text));
    this.listener.on('utterance', (text) => this._handleUtterance(text));
    this.listener.on('error', (err) => this._handleError(err));
  }

  start() {
    this.listener.start();
    this._setState('idle');
  }

  stop() {
    this.listener.stop();
  }

  /** Renderer calls this once it has finished playing the response audio. */
  confirmPlaybackDone() {
    this.listener.resumeWakeMode();
    this._setState('idle');
  }

  _setState(state) {
    this.state = state;
    this.emit('state', state);
  }

  async _handleUtterance(text) {
    if (!text) {
      // Wake word triggered but nothing followed (silence timeout) —
      // just go back to listening, no need to hit the backend.
      this._setState('idle');
      return;
    }

    this._setState('thinking');
    this.emit('transcript', text);

    try {
      this.history.push({ role: 'user', content: text });
      const reply = await this.client.chatCompletion({
        modelId: this.config.modelId,
        messages: this.history,
      });
      this.history.push({ role: 'assistant', content: reply });
      this.emit('response', reply);

      const audio = await this.client.textToSpeech({
        voice: this.config.ttsVoice,
        text: reply,
      });

      this.listener.pause();
      this._setState('speaking');
      this.emit('audio', audio);
      // Waits for confirmPlaybackDone() before listening resumes.
    } catch (err) {
      this._handleError(err);
    }
  }

  _handleError(err) {
    this.emit('error', err);
    this._setState('error');
    // Recover back to idle listening rather than dying silently.
    this.listener.resumeWakeMode();
    this._setState('idle');
  }
}

module.exports = { PersonaAgent, STATES };
