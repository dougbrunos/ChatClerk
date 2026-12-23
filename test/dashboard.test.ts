import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { openDatabase } from '../src/database.ts'
import { createDashboard } from '../src/dashboard.ts'
import { textOf } from '../src/whatsapp.ts'

const folder = mkdtempSync(join(tmpdir(), 'chatclerk-'))
const db = openDatabase(':memory:')
const dashboard = createDashboard({
  password: 'sec:ret', knowledge: folder, db,
  respond: async () => ({ reply: 'hi', handoff: false, reason: '' }),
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
})

test('validates settings', async () => {
  assert.equal((await put('/api/settings', { mode: 'on', testNumbers: ['123'], teamNumber: '', language: 'pt' })).status, 400)
  assert.equal(db.settings().mode, 'off')
  assert.equal((await put('/api/settings', { mode: 'test', testNumbers: ['5549999998888'], teamNumber: '', language: 'en' })).status, 200)
  assert.equal(db.settings().mode, 'test')
  assert.equal(db.settings().language, 'en')
  assert.equal((await put('/api/settings', { ...db.settings(), language: 'xx' })).status, 400)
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

test('every dashboard text has a Portuguese translation', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  const PT = new Function(`return ${html.match(/const PT = (\{[\s\S]*?\n\})/)![1]}`)() as Record<string, string>
  const body = html.slice(html.indexOf('<body>'), html.indexOf('<script>'))
  const texts = [
    ...body.matchAll(/>([^<]+)</g), ...body.matchAll(/(?:aria-label|alt)="([^"]+)"/g), ...html.matchAll(/\bt\('([^']+)'\)/g),
  ].map((m) => m[1]!).filter((s) => s.trim())
  const same = ['ChatClerk', 'Português', 'English', 'Idioma / Language']
  assert.ok(texts.length > 60)
  assert.deepEqual(texts.filter((s) => !PT[s] && !same.includes(s)), [])
})

test('reads text, captions and media; ignores reactions', () => {
  assert.equal(textOf({ message: { conversation: 'hi' } }), 'hi')
  assert.equal(textOf({ message: { ephemeralMessage: { message: { extendedTextMessage: { text: 'temporary' } } } } }), 'temporary')
  assert.equal(textOf({ message: { imageMessage: { caption: 'report' } } }), '[image] report')
  assert.equal(textOf({ message: { audioMessage: {} } }), '[audio]')
  assert.equal(textOf({ message: { reactionMessage: { text: '👍' } } }), undefined)
})
