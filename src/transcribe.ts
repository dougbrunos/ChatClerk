export type Transcriber = (audio: Buffer, mime: string) => Promise<string>

/** Any service with OpenAI's transcription format works, including one running on this machine. Without a URL, audio stays closed. */
export function createTranscriber(url?: string, key?: string, model = 'whisper-1', language?: string): Transcriber | undefined {
  if (!url) return
  return async (audio, mime) => {
    const body = new FormData()
    body.set('model', model)
    if (language) body.set('language', language)
    body.set('file', new Blob([new Uint8Array(audio)], { type: mime }), 'audio.ogg')
    if (!key) { // the Whisper in compose.yml: by default it skips parts of the speech and hears words in silence
      body.set('without_timestamps', 'false')
      body.set('response_format', 'verbose_json')
    }
    const r = await fetch(`${url.replace(/\/$/, '')}/audio/transcriptions`, {
      method: 'POST', body, headers: key ? { authorization: `Bearer ${key}` } : {},
      signal: AbortSignal.timeout(180_000), // long messages take a while without a graphics card
    })
    if (!r.ok) throw new Error(`transcription service answered ${r.status}`)
    const { text = '', segments } = (await r.json()) as { text?: string; segments?: { text: string; no_speech_prob: number }[] }
    // 0.6 is Whisper's own threshold for "nobody is speaking".
    return (segments ? segments.filter((s) => s.no_speech_prob <= 0.6).map((s) => s.text).join('') : text).trim()
  }
}
