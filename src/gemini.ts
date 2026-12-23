import { setTimeout as wait } from 'node:timers/promises'
import type { Question } from './responder.ts'

const URL = 'https://generativelanguage.googleapis.com/v1beta/interactions'
/** US dollars per million tokens, from https://ai.google.dev/gemini-api/docs/pricing: Google only reports tokens. */
const PRICES: Record<string, { input: number; cached: number; output: number }> = {
  'gemini-3.5-flash-lite': { input: 0.3, cached: 0.03, output: 2.5 },
  // Prices from January 1, 2027. Until then it costs half.
  'gemini-3.8-flash': { input: 1.5, cached: 0.15, output: 7.5 },
}

type Interaction = {
  status: string
  steps?: { type: string; content?: { type: string; text?: string }[] }[]
  usage?: { total_input_tokens?: number; total_cached_tokens?: number; total_output_tokens?: number; total_thought_tokens?: number }
}

export async function askGemini({ model, system, prompt, images, schema, abort: { signal }, spent }: Question): Promise<unknown> {
  const key = process.env.GEMINI_API_KEY
  if (!key) throw new Error('Gemini needs GEMINI_API_KEY in the .env file')
  const price = PRICES[model]
  // Without a price, the daily limit would never be reached.
  if (!price) throw new Error(`Gemini: unknown model ${model}`)

  const { $schema: _, ...answer } = schema
  const body = JSON.stringify({
    model,
    store: false, // otherwise Google keeps the conversation for weeks
    system_instruction: system,
    input: [{ type: 'text', text: prompt }, ...images.flatMap(({ mime, data }, i) => [
      { type: 'text', text: `Image ${i + 1}:` },
      { type: 'image', data, mime_type: mime },
    ])],
    response_format: { type: 'text', mime_type: 'application/json', schema: answer },
    generation_config: { thinking_level: 'low' },
  })

  for (let attempt = 1; ; attempt++) {
    const r = await fetch(URL, {
      method: 'POST', body, signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key, 'api-revision': '2026-05-20' },
    })
    if (!r.ok) {
      const text = await r.text()
      // Busy moments are common and short; giving up hands the customer to the team.
      if ((r.status === 429 || r.status >= 500) && attempt < 3) {
        await wait(attempt * 1000, undefined, { signal })
        continue
      }
      throw new Error(`Gemini: ${r.status} ${text.slice(0, 500)}`)
    }
    const { status, steps = [], usage = {} } = await r.json() as Interaction
    const { total_input_tokens: input = 0, total_cached_tokens: cached = 0 } = usage
    // Thinking is reported apart, but billed as output.
    const output = (usage.total_output_tokens ?? 0) + (usage.total_thought_tokens ?? 0)
    spent({ input, output, cost: ((input - cached) * price.input + cached * price.cached + output * price.output) / 1e6 })

    const text = steps.filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []).map((c) => c.text ?? '').join('')
    if (status !== 'completed') throw new Error(`Gemini: ${status}`)
    if (!text) throw new Error('Gemini finished without a reply')
    return JSON.parse(text)
  }
}
