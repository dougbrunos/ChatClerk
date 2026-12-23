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
const sent: string[][] = [], senders: (string | undefined)[] = []
const dashboard = createDashboard({
  password: 'sec:ret', knowledge: folder, db,
  respond: async () => ({ reply: 'hi', handoff: false, reason: '' }),
  assistant: { sendAsTeam: async (chat, text, file, sender) => { sent.push([chat, text, ...(file ? Object.keys(file) : [])]); senders.push(sender?.name) }, forget: (chat) => db.forget(chat), file: async (id) => id === 'gone' ? undefined : Buffer.from('0123456789') },
  whatsapp: { state: () => ({ connection: 'qr', qr: 'abc' }), logout: async () => {} },
})
let base = '', admin = ''
before(async () => {
  writeFileSync(join(folder, 'company.md'), 'a')
  await new Promise<void>((r) => dashboard.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(dashboard.address() as AddressInfo).port}`
  admin = await cookieOf('admin', 'sec:ret')
})
after(() => dashboard.close())

const request = (route: string, { cookie = admin, ...o }: RequestInit & { cookie?: string } = {}) =>
  fetch(base + route, { ...o, headers: { 'content-type': 'application/json', cookie, ...o.headers } })
const signIn = (username: string, password: string) => request('/api/sign-in', { method: 'POST', cookie: '', body: JSON.stringify({ username, password }) })
const cookieOf = async (name: string, password: string) => (await signIn(name, password)).headers.get('set-cookie')!.split(';')[0]!
const put = (route: string, d: unknown) => request(route, { method: 'PUT', body: JSON.stringify(d) })

test('requires signing in for all data', async () => {
  for (const r of ['/api/state', '/api/messages?chat=1', '/api/accounts', '/api/files']) {
    assert.equal((await fetch(base + r)).status, 401)
    assert.equal((await request(r, { cookie: 'chatclerk_session=wrong' })).status, 401)
    assert.equal((await request(r)).status, 200)
  }
  const cookie = (await signIn('Admin', 'sec:ret')).headers.get('set-cookie')!
  assert.match(cookie, /HttpOnly; SameSite=Strict/)
  const mine = cookie.split(';')[0]!
  assert.equal((await request('/api/sign-out', { method: 'POST', body: '{}', cookie: mine })).status, 200)
  assert.equal((await request('/api/state', { cookie: mine })).status, 401)
})

test('agents handle conversations and nothing else; changes to their account apply at once', async () => {
  const write = (method: string, body: unknown) => request('/api/account', { method, body: JSON.stringify(body) })
  const bia = { username: 'bia', name: 'Bia Souza', role: 'agent', password: 'long enough' }
  assert.deepEqual([(await write('POST', { ...bia, password: 'short' })).status, (await write('POST', { ...bia, username: 'ADMIN' })).status, (await write('POST', { ...bia, username: 'bia souza' })).status, (await write('POST', { ...bia, name: 'B*a' })).status], [400, 400, 400, 400])
  assert.equal((await write('POST', bia)).status, 200)
  assert.equal((await write('POST', { ...bia, username: 'Bia' })).status, 400)
  const [saved] = await (await request('/api/accounts')).json()
  assert.deepEqual(Object.keys(saved), ['id', 'username', 'name', 'role'])
  assert.doesNotMatch(db.passwordOf(saved.id)!, /long enough/)

  let cookie = await cookieOf('bia', 'long enough')
  const { teamNumber } = db.settings()
  db.saveSettings({ ...db.settings(), teamNumber: '5549911112222' })
  const state = await (await request('/api/state', { cookie })).json()
  assert.deepEqual([state.account.role, state.qr, state.settings.teamNumber], ['agent', undefined, ''])
  db.saveSettings({ ...db.settings(), teamNumber })
  const post = (route: string, method = 'POST') => request(route, { method, cookie, body: JSON.stringify({ chat: '55', text: 'hi' }) })
  assert.equal((await post('/api/send')).status, 200)
  assert.equal(senders.at(-1), 'Bia Souza')
  sent.length = 0
  const settings = db.settings()
  db.touch('55', 'j')
  db.saveSettings({ ...settings, groups: [{ id: 5, name: 'North', number: '5549933334444', topics: 'x', members: [] }] })
  const move = (group: number) => request('/api/group', { method: 'POST', cookie, body: JSON.stringify({ chat: '55', group }) })
  assert.deepEqual([(await move(5)).status, (await move(6)).status, db.conversation('55')!.group_id], [200, 400, 5])
  assert.equal((await (await request('/api/state', { cookie })).json()).settings.groups[0].number, '')
  db.saveSettings(settings)
  for (const [route, method] of [['settings', 'PUT'], ['forget', 'POST'], ['logout', 'POST'], ['simulate', 'POST'], ['file', 'PUT'], ['account', 'POST'], ['account', 'PUT']]) {
    assert.equal((await post(`/api/${route}`, method)).status, 403, route)
  }
  for (const route of ['usage?since=0', 'files', 'gaps', 'accounts']) assert.equal((await request(`/api/${route}`, { cookie })).status, 403, route)

  const { password: _, ...same } = { ...bia, id: saved.id }
  await write('PUT', { ...same, role: 'admin' })
  assert.equal((await request('/api/files', { cookie })).status, 200)
  await write('PUT', { ...same, password: 'another one' })
  assert.equal((await request('/api/state', { cookie })).status, 401)
  assert.equal((await signIn('Bia', 'long enough')).status, 401)
  cookie = await cookieOf('Bia', 'another one')
  await write('DELETE', { id: saved.id })
  assert.equal((await request('/api/state', { cookie })).status, 401)
  assert.equal((await signIn('Bia', 'another one')).status, 401)
})

test('locks an account after five wrong passwords, even all at once, without signing anyone out', async () => {
  const wrong = await Promise.all(Array.from({ length: 8 }, () => signIn('admin', 'wrong')))
  assert.deepEqual(wrong.map((r) => r.status).sort(), [401, 401, 401, 401, 401, 429, 429, 429])
  assert.equal((await signIn('admin', 'sec:ret')).status, 429)
  assert.equal((await request('/api/state')).status, 200)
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

test('sends images, but only real ones', async () => {
  const send = (image: string) => request('/api/send', { method: 'POST', body: JSON.stringify({ chat: '55', text: '', image: { image, thumbnail: '', width: 1, height: 1 } }) })
  assert.equal((await send(btoa('<svg/>'))).status, 400)
  assert.equal((await send(Buffer.from('ffd8ff00', 'hex').toString('base64'))).status, 200)
  assert.deepEqual(sent.at(-1), ['55', '', 'image', 'thumbnail', 'width', 'height'])
})

test('serves the media of a message, whole or in parts', async () => {
  db.touch('77', 'j')
  for (const [id, media] of [['voice', 'audio/ogg'], ['gone', 'image/jpeg'], ['text', '']] as const) db.save({ id, chat: '77', author: 'customer', text: 'x', sent_at: 1, media })
  const whole = await request('/api/media?id=voice')
  assert.deepEqual([whole.status, whole.headers.get('content-type'), await whole.text()], [200, 'audio/ogg', '0123456789'])
  const part = await request('/api/media?id=voice', { headers: { range: 'bytes=2-4' } })
  assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 2-4/10', '234'])
  for (const id of ['gone', 'text', 'other']) assert.equal((await request(`/api/media?id=${id}`)).status, 404)
  assert.equal((await fetch(`${base}/api/media?id=voice`)).status, 401)
  db.forget('77')
})

test('reports usage since a moment, with tests apart from customers', async () => {
  db.touch('55', 'j', 'Ana')
  const call = { model: 'haiku', cost: 0.01, input: 100, output: 10 }
  db.addUsage({ ...call, chat: '55' }, 1000)
  db.addUsage({ ...call, chat: '55' }, 2000)
  db.addUsage({ ...call, chat: '66', model: 'opus', cost: 0.5 }, 2000)
  db.addUsage(call, 2000)
  const usage = async (since: string) => (await request(`/api/usage?since=${since}`)).json()
  assert.deepEqual((await usage('2000')).customers, { calls: 2, cost: 0.51, input: 200, output: 20 })
  assert.deepEqual((await usage('0')).tests, { calls: 1, cost: 0.01, input: 100, output: 10 })
  assert.deepEqual((await usage('0')).conversations.map((c: { name: string; calls: number }) => [c.name, c.calls]), [['', 1], ['Ana', 2]])
  assert.deepEqual((await usage('0')).models.map((m: { model: string; calls: number; input: number }) => [m.model, m.calls, m.input]), [['opus', 1, 100], ['haiku', 3, 300]])
  const haiku = await usage('0&model=haiku')
  assert.deepEqual([haiku.customers.calls, haiku.tests.calls, haiku.conversations.length, haiku.models.length], [2, 1, 1, 2])
  assert.deepEqual((await usage('3000')).customers, { calls: 0, cost: 0, input: 0, output: 0 })
  assert.equal((await request('/api/usage?since=abc')).status, 400)
})

test('validates settings', async () => {
  assert.equal((await put('/api/settings', { mode: 'on', testNumbers: ['123'], teamNumber: '', groups: [], language: 'pt', dailyLimit: 0, model: 'sonnet' })).status, 400)
  assert.equal(db.settings().mode, 'off')
  assert.equal((await put('/api/settings', { mode: 'test', testNumbers: ['5549999998888'], teamNumber: '', groups: [], language: 'en', dailyLimit: 2.5, model: 'haiku' })).status, 200)
  assert.equal(db.settings().mode, 'test')
  assert.equal(db.settings().language, 'en')
  assert.equal((await put('/api/settings', { ...db.settings(), language: 'xx' })).status, 400)
  assert.equal((await put('/api/settings', { ...db.settings(), dailyLimit: -1 })).status, 400)
  const group = { id: 1, name: 'Sales', number: '5549933334444', topics: 'quotes', members: [] }
  const withGroups = async (...groups: unknown[]) => (await put('/api/settings', { ...db.settings(), groups })).status
  assert.deepEqual([await withGroups({ ...group, number: '1' }), await withGroups({ ...group, topics: ' ' }), await withGroups(group, { ...group, id: 2, name: 'sales' }), await withGroups(group, { ...group, name: 'x' }), await withGroups(group)], [400, 400, 400, 400, 200])
  assert.deepEqual(db.settings().groups, [group])
  const choose = async (model: string) => (await put('/api/settings', { ...db.settings(), model })).status
  delete process.env.GEMINI_API_KEY
  assert.deepEqual([await choose('gemini-3.8-flash'), await choose('--x'), await choose('opus')], [400, 400, 200])
  process.env.GEMINI_API_KEY = 'key'
  assert.equal(await choose('gemini-3.8-flash'), 200)
  assert.equal(db.settings().model, 'gemini-3.8-flash')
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
  }
  assert.equal((await request('/assets/..%2f..%2fpackage.json')).status, 404)
})

test('reads text, captions and media; ignores reactions', () => {
  assert.equal(textOf({ message: { conversation: 'hi' } }), 'hi')
  assert.equal(textOf({ message: { ephemeralMessage: { message: { extendedTextMessage: { text: 'temporary' } } } } }), 'temporary')
  assert.equal(textOf({ message: { imageMessage: { caption: 'report' } } }), '[image] report')
  assert.equal(textOf({ message: { audioMessage: {} } }), '[audio]')
  assert.equal(mediaOf({ message: { imageMessage: { mimetype: 'image/jpeg', fileLength: 10 } } }), 'image/jpeg')
  assert.equal(mediaOf({ message: { imageMessage: { mimetype: 'image/svg+xml' } } }), undefined)
  assert.equal(mediaOf({ message: { audioMessage: { mimetype: 'audio/ogg; codecs=opus', fileLength: 99_000_000 } } }), undefined)
  assert.equal(textOf({ message: { reactionMessage: { text: '👍' } } }), undefined)
})
