const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const mic = require('mic');

const SAMPLE_RATE = 16000;

/**
 * Cross-platform mic capture, selectable input device.
 *
 * The `mic` npm package hardcodes its Windows branch to spawn
 * `sox -t waveaudio default ...` — there's no way to pass a device through
 * its own options object on Windows (only its Linux/arecord branch reads
 * `device`). Since this app's actual demo hardware is Windows and often has
 * several input devices (headset, onboard array, webcam mic), device
 * selection matters, so Windows bypasses `mic` and spawns `sox` directly
 * with a configurable device index/name instead.
 *
 * SoX's waveaudio driver (see `sox -V6 ... -t waveaudio "x" -p` stderr for
 * the enumerated list) accepts: "default", a numeric device index (0, 1,
 * 2, ...), or a case-insensitive prefix of the device's registered name.
 */
function createMicCapture({ device } = {}) {
  if (process.platform === 'win32') {
    return new WindowsSoxCapture(device || 'default');
  }
  return new McPackageCapture(device);
}

class WindowsSoxCapture extends EventEmitter {
  constructor(device) {
    super();
    this.device = device;
    this.proc = null;
  }

  getAudioStream() {
    return this;
  }

  start() {
    // sox arg order matters: format flags apply to whichever file/stream
    // token comes NEXT, so the input (-t waveaudio) must come first for the
    // format flags below to bind to the output, resampling/downmixing the
    // device's native format (e.g. 48kHz stereo) down to 16kHz mono.
    //
    // Critical: output is `-t raw -`, NOT `-p`. `-p` is shorthand for SoX's
    // own native piped container format (a header + framing), not
    // headerless raw PCM — piping that straight into Vosk's acceptWaveform
    // (which expects raw samples) silently corrupts every sample. Verified
    // empirically: `-p` measured ~1.9x the expected byte rate (extra
    // channel + header overhead); `-t raw -` measures ~1.0x, matching true
    // 16kHz mono 16-bit PCM.
    this.proc = spawn(
      'sox',
      [
        '-q', // suppress sox's normal status/progress output on stderr
        '-t', 'waveaudio', this.device,
        '-b', '16',
        '--endian', 'little',
        '-c', '1',
        '-r', String(SAMPLE_RATE),
        '-e', 'signed-integer',
        '-t', 'raw', '-',
        // Boost quiet mic signal — the `-l` limiter clips-safely rather
        // than distorting, so this is safe to leave on even for a mic
        // that's already at a reasonable level. Streaming-safe (no
        // full-signal lookahead needed, unlike e.g. `gain -n` normalize).
        'gain', '-l', '6',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    this.proc.stdout.on('data', (chunk) => this.emit('data', chunk));
    this.proc.stderr.on('data', (chunk) => {
      const text = chunk.toString().trim();
      if (text) this.emit('error', new Error(`sox: ${text}`));
    });
    this.proc.on('error', (err) => this.emit('error', err));
  }

  stop() {
    if (this.proc) {
      this.proc.kill();
      this.proc = null;
    }
  }
}

class McPackageCapture {
  constructor(device) {
    this.instance = mic({
      rate: String(SAMPLE_RATE),
      channels: '1',
      bitwidth: '16',
      encoding: 'signed-integer',
      device: device || 'default',
    });
  }

  getAudioStream() {
    return this.instance.getAudioStream();
  }

  start() {
    this.instance.start();
  }

  stop() {
    try { this.instance.stop(); } catch (_) { /* already stopped */ }
  }
}

module.exports = { createMicCapture, SAMPLE_RATE };
