import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { openDatabase } from '../src/database.ts'
import { createDashboard } from '../src/dashboard.ts'
import { mediaOf, textOf } from '../src/whatsapp.ts'

const folder = mkdtempSync(join(tmpdir(), 'chatclerk-'))
const db = openDatabase(':memory:')
const sent: string[][] = []
const dashboard = createDashboard({
  password: 'sec:ret', knowledge: folder, db,
  respond: async () => ({ reply: 'hi', handoff: false, reason: '' }),
  assistant: { sendAsTeam: async (chat, text) => { sent.push([chat, text]) }, forget: (chat) => db.forget(chat) },
  whatsapp: { state: () => ({ connection: 'qr', qr: 'abc' }), logout: async () => {} },
})
let base = ''
before(async () => {
  writeFileSync(join(folder, 'company.md'), 'a')
  await new Promise<void>((r) => dashboard.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(dashboard.address() as AddressInfo).port}`
})
after(() => dashboard.close())

const request = (route: string, { password = 'sec:ret', ...o }: RequestInit & { password?: string } = {}) =>
  fetch(base + route, { ...o, headers: { 'content-type': 'application/json', authorization: `Basic ${btoa(`x:${password}`)}`, ...o.headers } })
const put = (route: string, d: unknown) => request(route, { method: 'PUT', body: JSON.stringify(d) })

test('requires the password everywhere', async () => {
  for (const r of ['/', '/api/state', '/api/messages?chat=1']) {
    assert.equal((await fetch(base + r)).status, 401)
    assert.equal((await request(r, { password: 'wrong' })).status, 401)
    assert.equal((await request(r)).status, 200)
  }
})

test('rejects forms from other sites', async () => {
  const r = await request('/api/logout', { method: 'POST', body: '{}', headers: { 'content-type': 'text/plain' } })
  assert.equal(r.status, 415)
})

test('files cannot escape the knowledge folder', async () => {
  for (const name of ['../outside.md', '/etc/x.md', 'a/b.md', '.md', 'x.txt']) {
    assert.equal((await put('/api/file', { name, content: 'x' })).status, 400, name)
  }
  assert.equal((await put('/api/file', { name: 'preços.md', content: 'b' })).status, 200)
  assert.equal(readFileSync(join(folder, 'preços.md'), 'utf8'), 'b')
  const remove = (name: string) => request('/api/file', { method: 'DELETE', body: JSON.stringify({ name }) })
  assert.equal((await remove('../outside.md')).status, 400)
  assert.equal((await remove('preços.md')).status, 200)
  assert.equal(existsSync(join(folder, 'preços.md')), false)
})

test('sends a reply, but never an empty one', async () => {
  const send = (text: string) => request('/api/send', { method: 'POST', body: JSON.stringify({ chat: '55', text }) })
  assert.equal((await send('  ')).status, 400)
  assert.equal((await send(' hi ')).status, 200)
  assert.deepEqual(sent, [['55', 'hi']])
})

test('reports usage since a moment, with tests apart from customers', async () => {
  db.touch('55', 'j', 'Ana')
  const call = { cost: 0.01, input: 100, output: 10 }
  db.addUsage({ ...call, chat: '55' }, 1000)
  db.addUsage({ ...call, chat: '55' }, 2000)
  db.addUsage({ ...call, chat: '66', cost: 0.5 }, 2000)
  db.addUsage(call, 2000)
  const usage = async (since: string) => (await request(`/api/usage?since=${since}`)).json()
  assert.deepEqual((await usage('2000')).customers, { calls: 2, cost: 0.51, input: 200, output: 20 })
  assert.deepEqual((await usage('0')).tests, { calls: 1, cost: 0.01, input: 100, output: 10 })
  assert.deepEqual((await usage('0')).conversations.map((c: { name: string; calls: number }) => [c.name, c.calls]), [['', 1], ['Ana', 2]])
  assert.deepEqual((await usage('3000')).customers, { calls: 0, cost: 0, input: 0, output: 0 })
  assert.equal((await request('/api/usage?since=abc')).status, 400)
})

test('validates settings', async () => {
  assert.equal((await put('/api/settings', { mode: 'on', testNumbers: ['123'], teamNumber: '', language: 'pt', dailyLimit: 0 })).status, 400)
  assert.equal(db.settings().mode, 'off')
  assert.equal((await put('/api/settings', { mode: 'test', testNumbers: ['5549999998888'], teamNumber: '', language: 'en', dailyLimit: 2.5 })).status, 200)
  assert.equal(db.settings().mode, 'test')
  assert.equal(db.settings().language, 'en')
  assert.equal((await put('/api/settings', { ...db.settings(), language: 'xx' })).status, 400)
  assert.equal((await put('/api/settings', { ...db.settings(), dailyLimit: -1 })).status, 400)
})

test('changing the language translates only unedited starter files', async () => {
  const template = (l: string, f: string) => readFileSync(new URL(`../templates/${l}/${f}`, import.meta.url), 'utf8')
  const settings = { ...db.settings(), language: 'pt' }
  await put('/api/settings', settings)
  writeFileSync(join(folder, 'company.md'), 'edited')
  writeFileSync(join(folder, 'instructions.md'), template('pt', 'instructions.md'))
  await put('/api/settings', { ...settings, language: 'en' })
  assert.equal(readFileSync(join(folder, 'company.md'), 'utf8'), 'edited')
  assert.equal(readFileSync(join(folder, 'instructions.md'), 'utf8'), template('en', 'instructions.md'))
})

test('serves the built page and its files, and nothing else', async () => {
  const html = await (await request('/')).text()
  const files = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]!)
  const types = { js: /javascript/, css: /css/, svg: /svg/ }
  assert.ok(files.length >= 3)
  for (const f of files) {
    const r = await request(f)
    assert.equal(r.status, 200, f)
    assert.match(r.headers.get('content-type')!, types[f.split('.').at(-1) as keyof typeof types])
    assert.equal((await fetch(base + f)).status, 401)
  }
  assert.equal((await request('/assets/..%2f..%2fpackage.json')).status, 404)
})

test('reads text, captions and media; ignores reactions', () => {
  assert.equal(textOf({ message: { conversation: 'hi' } }), 'hi')
  assert.equal(textOf({ message: { ephemeralMessage: { message: { extendedTextMessage: { text: 'temporary' } } } } }), 'temporary')
  assert.equal(textOf({ message: { imageMessage: { caption: 'report' } } }), '[image] report')
  assert.equal(textOf({ message: { audioMessage: {} } }), '[audio]')
  assert.deepEqual(mediaOf({ message: { imageMessage: { mimetype: 'image/jpeg', fileLength: 10 } } }), { type: 'image', mime: 'image/jpeg' })
  assert.equal(mediaOf({ message: { imageMessage: { mimetype: 'image/heic' } } }), undefined)
  assert.equal(mediaOf({ message: { audioMessage: { fileLength: 9_000_000 } } }), undefined)
  assert.equal(textOf({ message: { reactionMessage: { text: '👍' } } }), undefined)
})
