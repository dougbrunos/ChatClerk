import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Call } from '../src/database.ts'
import { MODELS, isGemini } from '../src/models.ts'
import { createResponder } from '../src/responder.ts'

const folder = mkdtempSync(join(tmpdir(), 'chatclerk-'))
mkdirSync(join(folder, 'knowledge'))
writeFileSync(join(folder, 'knowledge', 'company.md'), 'Open from 9 to 5')

const reply = { reply: 'From 9 to 5', handoff: false, reason: '', missing: '' }
const done = (text: string, status = 'completed') => Response.json({
  status, steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text }] }],
  usage: { total_input_tokens: 1000, total_cached_tokens: 400, total_output_tokens: 60, total_thought_tokens: 40 },
})

test('asks Gemini with the rules, knowledge and images, and records the cost', async (t) => {
  process.env.GEMINI_API_KEY = 'key'
  const calls: Call[] = []
  const answers = [new Response('busy', { status: 503 }), done(JSON.stringify(reply))]
  const fetched = t.mock.method(globalThis, 'fetch', async () => answers.shift()!)
  let model = 'gemini-3.5-flash-lite'
  const respond = createResponder(folder, () => ({ model, language: 'en', groups: [] }), (c) => calls.push(c))
  const ask = () => respond([{ author: 'customer', text: 'open?', image: { mime: 'image/png', data: 'aW1n' } }], '55')

  assert.deepEqual(await ask(), reply)
  assert.equal(fetched.mock.callCount(), 2)
  const { headers, body } = (fetched.mock.calls[1]!.arguments as unknown as [string, { headers: Record<string, string>; body: string }])[1]
  const sent = JSON.parse(body)
  assert.equal(headers['x-goog-api-key'], 'key')
  assert.equal(sent.store, false)
  assert.match(sent.system_instruction, /virtual assistant[\s\S]*Open from 9 to 5/)
  assert.match(sent.input[0].text, /"text":"open\?","image":1/)
  assert.deepEqual(sent.input.at(-1), { type: 'image', data: 'aW1n', mime_type: 'image/png' })
  assert.deepEqual(sent.response_format.schema.required, Object.keys(reply))
  // 600 new + 400 cached + 100 written, counting the thinking.
  assert.equal(calls[0]!.cost.toFixed(9), ((600 * 0.3 + 400 * 0.03 + 100 * 2.5) / 1e6).toFixed(9))
  assert.deepEqual([calls[0]!.chat, calls[0]!.model, calls[0]!.input, calls[0]!.output], ['55', 'gemini-3.5-flash-lite', 1000, 100])

  answers.push(done('{"reply":', 'incomplete'), done(''), new Response('bad key', { status: 400 }))
  await assert.rejects(ask, /incomplete/)
  await assert.rejects(ask, /without a reply/)
  await assert.rejects(ask, /400 bad key/)
  assert.equal(calls.length, 3)

  // Every Gemini on the list has a price; others are refused before spending anything.
  for ({ id: model } of MODELS.filter((m) => isGemini(m.id))) {
    answers.push(done(JSON.stringify(reply)))
    await ask()
  }
  model = 'gemini-other'
  await assert.rejects(ask, /unknown model/)
  delete process.env.GEMINI_API_KEY
  await assert.rejects(ask, /GEMINI_API_KEY/)
})

test('the AI picks a group, without ever seeing the numbers', async (t) => {
  process.env.GEMINI_API_KEY = 'key'
  let picked = ' sales '
  const fetched = t.mock.method(globalThis, 'fetch', async () => done(JSON.stringify({ ...reply, handoff: true, group: picked })))
  const groups = [{ id: 1, name: 'Sales', number: '5549933334444', topics: 'quotes', members: [] }]
  const respond = createResponder(folder, () => ({ model: 'gemini-3.5-flash-lite', language: 'en', groups }), () => {})
  const ask = () => respond([{ author: 'customer', text: 'a quote, please' }], '5549988887777')
  assert.equal((await ask()).group, 'Sales')
  const { body } = (fetched.mock.calls[0]!.arguments as unknown as [string, { body: string }])[1]
  assert.match(JSON.parse(body).system_instruction, /"name":"Sales","use":"quotes"/)
  assert.ok(JSON.parse(body).response_format.schema.required.includes('group'))
  assert.match(JSON.parse(body).input[0].text, /area code 49/)
  assert.doesNotMatch(body, /5549933334444|88887777/)
  picked = 'Nobody'
  assert.equal((await ask()).group, undefined)
  delete process.env.GEMINI_API_KEY
})
