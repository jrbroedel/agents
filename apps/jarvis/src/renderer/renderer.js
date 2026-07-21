const statusEl = document.getElementById('status');
const transcriptEl = document.getElementById('transcript');
const player = document.getElementById('player');

const STATUS_TEXT = {
  idle: 'Idle — say “Jarvis”',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Speaking…',
  error: 'One moment…',
};

let currentState = 'idle';

function setState(state) {
  currentState = state;
  document.body.className = `state-${state}`;
  statusEl.textContent = STATUS_TEXT[state] || '';
  if (state === 'idle') transcriptEl.textContent = '';
}

window.agentBridge.onState(setState);

// Live feedback on what Vosk is actually hearing — both while idle
// (waiting for the wake word) and while listening (capturing the
// follow-up request). Without this there's no way to tell "not picking up
// anything" apart from "picking it up fine, just not shown yet".
window.agentBridge.onPartial((text) => {
  if (!text) return;
  if (currentState === 'idle') {
    transcriptEl.textContent = `hearing: “${text}”`;
  } else if (currentState === 'listening') {
    transcriptEl.textContent = `“${text}”`;
  }
});

window.agentBridge.onTranscript((text) => {
  transcriptEl.textContent = `“${text}”`;
});

window.agentBridge.onResponse((text) => {
  transcriptEl.textContent = text;
});

window.agentBridge.onAudio((base64) => {
  player.src = `data:audio/mpeg;base64,${base64}`;
  player.play().catch(() => {
    // Autoplay can be blocked before first user interaction on some
    // platforms; surface it as idle rather than hang the app.
    window.agentBridge.playbackDone();
  });
});

player.addEventListener('ended', () => {
  window.agentBridge.playbackDone();
});

window.agentBridge.onError(() => {
  transcriptEl.textContent = '';
});

setState('idle');
