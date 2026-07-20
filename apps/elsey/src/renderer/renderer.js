const statusEl = document.getElementById('status');
const transcriptEl = document.getElementById('transcript');
const player = document.getElementById('player');

const STATUS_TEXT = {
  idle: 'Ready — say “Elsey”',
  listening: 'Listening…',
  thinking: 'Working on it…',
  speaking: 'Speaking…',
  error: 'One moment…',
};

function setState(state) {
  document.body.className = `state-${state}`;
  statusEl.textContent = STATUS_TEXT[state] || '';
  if (state === 'idle') transcriptEl.textContent = '';
}

window.agentBridge.onState(setState);

window.agentBridge.onTranscript((text) => {
  transcriptEl.textContent = `“${text}”`;
});

window.agentBridge.onResponse((text) => {
  transcriptEl.textContent = text;
});

window.agentBridge.onAudio((base64) => {
  player.src = `data:audio/mpeg;base64,${base64}`;
  player.play().catch(() => {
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
