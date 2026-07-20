/**
 * Thin client for the Open WebUI HTTP API. Persona-agnostic — every call
 * takes the model id / voice explicitly rather than assuming any default.
 */
class OpenWebUiClient {
  constructor({ baseUrl, apiToken }) {
    if (!baseUrl) throw new Error('OpenWebUiClient: baseUrl is required');
    if (!apiToken) throw new Error('OpenWebUiClient: apiToken is required');
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiToken = apiToken;
  }

  /**
   * Sends the conversation to Open WebUI's OpenAI-compatible chat endpoint.
   * The persona's system prompt, tools, and knowledge base are already
   * configured server-side on the Open WebUI Model — this only picks the
   * model id and forwards the message history.
   */
  async chatCompletion({ modelId, messages }) {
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
   */
  async textToSpeech({ voice, text }) {
    if (!voice) throw new Error('textToSpeech: voice is required');
    const res = await fetch(`${this.baseUrl}/api/audio/speech`, {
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
