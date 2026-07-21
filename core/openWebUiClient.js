/**
 * Thin client for the Open WebUI HTTP API. Persona-agnostic — every call
 * takes the model id / voice explicitly rather than assuming any default.
 */
class OpenWebUiClient {
  // Deliberately doesn't validate baseUrl/apiToken here: wake-word/mic
  // listening (core/wakeWordListener.js) has no dependency on Open WebUI
  // being configured and should keep working even if it isn't. Missing
  // config only surfaces as an error once a request is actually attempted.
  constructor({ baseUrl, apiToken }) {
    this.baseUrl = (baseUrl || '').replace(/\/+$/, '');
    this.apiToken = apiToken;
  }

  _assertConfigured() {
    if (!this.baseUrl) throw new Error('OPENWEBUI_BASE_URL is not set');
    if (!this.apiToken) throw new Error('OPENWEBUI_API_TOKEN is not set');
  }

  /**
   * Sends the conversation to Open WebUI's OpenAI-compatible chat endpoint.
   * The persona's system prompt, tools, and knowledge base are already
   * configured server-side on the Open WebUI Model — this only picks the
   * model id and forwards the message history.
   */
  async chatCompletion({ modelId, messages }) {
    this._assertConfigured();
    const res = await fetch(`${this.baseUrl}/api/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiToken}`,
      },
      body: JSON.stringify({ model: modelId, messages, stream: false }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`chatCompletion failed: ${res.status} ${res.statusText} ${body}`);
    }

    const data = await res.json();
    const reply = data?.choices?.[0]?.message?.content;
    if (typeof reply !== 'string') {
      throw new Error('chatCompletion: unexpected response shape');
    }
    return reply;
  }

  /**
   * Calls Open WebUI's TTS endpoint directly with an explicit voice.
   * The Model Editor's per-model voice field is not used — with the Azure
   * AI Speech engine it's silently ignored (open-webui/open-webui #15143).
   *
   * Route is /api/v1/audio/speech, not /api/audio/speech — confirmed
   * against Open WebUI's own source (backend/open_webui/main.py mounts
   * audio.router at prefix '/api/v1/audio', route is POST '/speech').
   * The unversioned path returns 405 Method Not Allowed rather than 404.
   */
  async textToSpeech({ voice, text }) {
    this._assertConfigured();
    if (!voice) throw new Error('textToSpeech: voice is required');
    const res = await fetch(`${this.baseUrl}/api/v1/audio/speech`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiToken}`,
      },
      body: JSON.stringify({ input: text, voice }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`textToSpeech failed: ${res.status} ${res.statusText} ${body}`);
    }

    const arrayBuffer = await res.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }
}

module.exports = { OpenWebUiClient };
