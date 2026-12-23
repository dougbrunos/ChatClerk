import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { createAssistant, normalize, type Incoming, type Reply } from '../src/assistant.ts'
import { openDatabase, type Settings } from '../src/database.ts'

const CUSTOMER = '5549999998888'
const TEAM = '5549911112222'

function scenario(settings: Partial<Settings> = {}, think: () => Promise<Reply> | Reply = () => ok('Hello!'), transcribe?: () => Promise<string>) {
  const db = openDatabase(':memory:')
  db.saveSettings({ mode: 'on', testNumbers: [], teamNumber: TEAM, groups: [], language: 'pt', dailyLimit: 0, model: 'sonnet', ...settings })
  const sent: string[] = [], alerts: string[] = [], alertIds: string[] = [], alerted: string[] = [], seen: string[][] = [], images: (string | undefined)[] = [], chats: (string | undefined)[] = []
  let n = 0
  const failure = { send: false, notify: '' }
  const files = new Map<string, Buffer>()
  const store = { save: (id: string, data: Buffer) => void files.set(id, data), read: (id: string) => files.get(id), remove: (id: string) => void files.delete(id) }
  const assistant = createAssistant(db, async (h, chat) => { seen.push(h.map((m) => m.text)); images.push(...h.map((m) => m.image?.data)); chats.push(chat); return think() }, {
    newId: () => `bot-${++n}`,
    async send(_jid, text) { if (failure.send) throw new Error('disconnected'); sent.push(text) },
    async typing() {},
    async notify(number, text, id) { if (failure.notify === number) throw new Error('not on WhatsApp'); alerted.push(number); alerts.push(text); alertIds.push(id) },
  }, store, { waitMs: 10, transcribe })
  const receive = (text: string, extra: Partial<Incoming> = {}) => assistant.receive({
    id: `m-${++n}`, chat: CUSTOMER, jid: `${CUSTOMER}@s.whatsapp.net`, name: 'Ana', author: 'customer', text, sent_at: Date.now(), ...extra })
  return { alerted, files, db, assistant, sent, alerts, alertIds, seen, images, chats, failure, receive }
}
const ok = (reply: string): Reply => ({ reply, handoff: false, reason: '' })

test('groups consecutive messages into one reply', async () => {
  const c = scenario()
  c.receive('hi'); c.receive('how are you?')
  await sleep(50)
  assert.deepEqual(c.seen, [['hi', 'how are you?']])
  assert.deepEqual(c.chats, [CUSTOMER]) // usage is recorded under this chat
  assert.deepEqual(c.sent, ['Hello!'])
})

test('off, not on the test list or team number: neither replies nor stores', async () => {
  for (const a of [{ mode: 'off' }, { mode: 'test', testNumbers: ['5511900000000'] }, { teamNumber: CUSTOMER }, { groups: [{ id: 1, name: 'Bia', number: CUSTOMER, topics: 'x', members: [] }] }] as const) {
    const c = scenario(a as Partial<Settings>)
    c.receive('hi')
    await sleep(40)
    assert.deepEqual([c.sent, c.db.list()], [[], []])
  }
})

test('test mode serves the alert number, and the alert echo does not count as a team reply', async () => {
  const c = scenario({ mode: 'test', testNumbers: [CUSTOMER], teamNumber: CUSTOMER },
    () => ({ reply: 'I will call someone.', handoff: true, reason: 'quote' }))
  c.receive('how much is it?')
  await sleep(40)
  c.receive(c.alerts[0]!, { id: c.alertIds[0]!, author: 'team' })
  assert.equal(c.sent.length, 1)
  assert.equal(c.db.conversation(CUSTOMER)!.reason, 'quote')
  assert.equal(c.db.history(CUSTOMER).length, 2)
})

test('test mode recognizes Brazilian phones with and without the ninth digit', async () => {
  assert.equal(normalize('+55 (49) 99999-8888'), normalize('554999998888'))
  const c = scenario({ mode: 'test', testNumbers: [CUSTOMER] })
  c.receive('hi', { chat: '554999998888' })
  await sleep(40)
  assert.equal(c.sent.length, 1)
})

test('a team reply from the phone silences the bot, even while Claude is thinking', async () => {
  const c = scenario({}, async () => { await sleep(40); return ok('too late') })
  c.receive('hi')
  await sleep(25)
  c.receive('Hi, this is Bia', { author: 'team' })
  c.receive('thanks')
  await sleep(100)
  assert.deepEqual(c.sent, [])
})

test('a reply from the dashboard is sent, silences the bot and is not duplicated by its echo', async () => {
  const c = scenario({}, async () => { await sleep(40); return ok('too late') })
  c.receive('hi')
  await sleep(25)
  await c.assistant.sendAsTeam(CUSTOMER, 'Hi, this is Bia', undefined, { id: 1, name: 'Bia' })
  const saved = c.db.history(CUSTOMER).at(-1)!
  c.receive(saved.text, { id: saved.id, author: 'team' })
  c.receive('thanks')
  await sleep(100)
  assert.deepEqual(c.sent, ['*Bia* : Hi, this is Bia'])
  assert.deepEqual(c.db.history(CUSTOMER).map((m) => m.author), ['customer', 'team', 'customer'])
  assert.equal(c.db.history(CUSTOMER)[1]!.sender, 'Bia') // the echo doesn't erase who replied
})

test('a dashboard reply that fails is reported and not kept as sent', async () => {
  const c = scenario()
  c.db.touch(CUSTOMER, 'j')
  c.failure.send = true
  await assert.rejects(c.assistant.sendAsTeam(CUSTOMER, 'hi'), /disconnected/)
  await assert.rejects(c.assistant.sendAsTeam('000', 'hi'), /not found/)
  assert.equal(c.db.history(CUSTOMER).length, 0)
})

test('the echo of its own message does not count as a team reply', async () => {
  const c = scenario()
  c.receive('hi')
  await sleep(40)
  const echo = c.db.history(CUSTOMER).at(-1)!
  c.receive(echo.text, { id: echo.id, author: 'team' })
  c.receive('and the price?')
  await sleep(40)
  assert.equal(c.sent.length, 2)
})

test('a handoff alerts the team and pauses; so does a Claude failure', async () => {
  for (const think of [() => ({ reply: 'I will call someone.', handoff: true, reason: 'quote' }), () => { throw new Error('limit') }]) {
    const c = scenario({}, think)
    const original = console.error; console.error = () => {}
    c.receive('I want a quote')
    await sleep(40)
    c.receive('hello?')
    await sleep(40)
    console.error = original
    assert.equal(c.alerts.length, 1)
    assert.equal(c.seen.length, 1)
  }
})

test('alerts the group of the conversation, or the team number when there is none or it fails', async () => {
  const SALES = '5549933334444'
  const groups = [{ id: 7, name: 'Sales', number: SALES, topics: 'quotes', members: [] }]
  for (const [group, broken, expected] of [['Sales', '', [SALES]], ['Sales', SALES, [TEAM]], [undefined, '', [TEAM]], ['Removed', '', [TEAM]]] as const) {
    const c = scenario({ groups }, () => ({ reply: 'I will call someone.', handoff: true, reason: 'quote', group }))
    c.failure.notify = broken
    const original = console.error; console.error = () => {}
    c.receive('I want a quote')
    await sleep(40)
    console.error = original
    assert.deepEqual(c.alerted, expected)
  }
})

test('team alerts use the chosen language', async () => {
  for (const [language, expected] of [['pt', /precisa de atendimento\.\nMotivo: o robô não soube/], ['en', /needs assistance\.\nReason: the bot didn't know/]] as const) {
    const c = scenario({ language }, () => ({ reply: '', handoff: true, reason: '' }))
    c.receive('hi')
    await sleep(40)
    assert.match(c.alerts[0]!, expected)
  }
})

test('a failed send is not kept in the history as sent', async () => {
  const c = scenario()
  c.failure.send = true
  const original = console.error; console.error = () => {}
  c.receive('hi')
  await sleep(40)
  console.error = original
  assert.deepEqual(c.db.history(CUSTOMER).map((m) => m.author), ['customer'])
  assert.equal(c.alerts.length, 1)
})

test('a message that arrives during a reply gets a new round', async () => {
  const c = scenario({}, async () => { await sleep(40); return ok('sure') })
  c.receive('hi')
  await sleep(25)
  c.receive('one more thing')
  await sleep(150)
  assert.equal(c.sent.length, 2)
})

test('an old message is stored but not answered', async () => {
  const c = scenario()
  c.receive('hi', { sent_at: Date.now() - 3_600_000 })
  await sleep(40)
  assert.equal(c.sent.length, 0)
  assert.equal(c.db.list().length, 1)
})

test('stops after 20 replies in one hour', async () => {
  const c = scenario()
  c.db.touch(CUSTOMER, 'j')
  for (let i = 0; i < 20; i++) c.db.save({ id: `x${i}`, chat: CUSTOMER, author: 'bot', text: 'a', sent_at: Date.now() })
  c.receive('hi')
  await sleep(40)
  assert.equal(c.sent.length, 0)
  assert.equal(c.alerts.length, 1)
})

test('a request for help stays until a person acts, even after the pause ends', async () => {
  const c = scenario()
  c.db.touch(CUSTOMER, 'j')
  c.db.pause(CUSTOMER, Date.now() - 1, 'quote')
  c.receive('hello?')
  await sleep(40)
  assert.equal(c.sent.length, 1) // the bot is back, but nobody has handled the request yet
  assert.equal(c.db.conversation(CUSTOMER)!.reason, 'quote')
  await c.assistant.sendAsTeam(CUSTOMER, 'Hi, this is Bia')
  assert.equal(c.db.conversation(CUSTOMER)!.reason, '')
})

test('messages that arrived while off are flagged with a single alert, unless the team already replied', async () => {
  const c = scenario()
  const old = Date.now() - 3_600_000
  c.receive('hi', { sent_at: old }); c.receive('anyone?', { sent_at: old + 1 })
  c.receive('hi', { chat: '5511900000001', sent_at: old })
  c.receive('hi', { chat: '5511900000002', sent_at: old }); c.receive('Bia here', { chat: '5511900000002', sent_at: old + 1, author: 'team' })
  await sleep(40)
  assert.deepEqual([c.alerts.length, c.sent.length], [1, 0])
  assert.match(c.alerts[0]!, /^ChatClerk: 2 conversas/)
  assert.deepEqual(c.db.list().map((x) => !!x.reason), [true, true, false])
  c.receive('still there?') // the bot answers with the whole history, so nothing is pending
  await sleep(40)
  assert.equal(c.db.conversation(CUSTOMER)!.reason, '')
})

test('the daily limit counts tests too and hands over instead of spending more', async () => {
  const c = scenario({ dailyLimit: 1 })
  c.db.addUsage({ model: 'haiku', cost: 5, input: 1, output: 1 }, Date.now() - 25 * 3_600_000)
  c.db.addUsage({ model: 'haiku', cost: 0.9, input: 1, output: 1 })
  c.receive('hi')
  await sleep(40)
  assert.equal(c.seen.length, 1)
  c.db.addUsage({ model: 'haiku', cost: 0.1, input: 1, output: 1 })
  c.receive('hi again')
  await sleep(40)
  assert.equal(c.seen.length, 1)
  assert.match(c.alerts[0]!, /limite diário/)
})

test('erasing a conversation leaves nothing behind, even while Claude is thinking', async () => {
  const c = scenario({}, async () => {
    await sleep(40)
    c.db.addUsage({ chat: CUSTOMER, model: 'haiku', cost: 1, input: 1, output: 1 })
    return { reply: 'too late', handoff: true, reason: 'x' }
  })
  c.receive('hi')
  c.db.addUsage({ chat: CUSTOMER, model: 'haiku', cost: 1, input: 1, output: 1 })
  await sleep(25)
  c.assistant.forget(CUSTOMER)
  await sleep(60)
  assert.deepEqual([c.sent, c.alerts, c.db.list(), c.db.history(CUSTOMER)], [[], [], [], []])
  assert.deepEqual(c.db.usageSince(0).conversations.map((x) => [x.chat, x.cost]), [['', 2]])
})

test('unanswered questions are kept once, with how often they came up', async () => {
  const c = scenario({}, () => ({ reply: 'I will ask.', handoff: true, reason: 'x', missing: 'Do you deliver?' }))
  c.receive('do you deliver?'); c.receive('do you?', { chat: '5511900000001' })
  await sleep(50)
  assert.deepEqual(c.db.gaps().map((g) => [g.question, g.times]), [['Do you deliver?', 2]])
})

test('images reach Claude and audio becomes text; media that fails to arrive does not stop the reply', async () => {
  const media = (type: string, content?: string) => ({ media: type, load: async () => { if (!content) throw new Error('gone'); return Buffer.from(content) } })
  const c = scenario({}, undefined, async () => 'how much is it?')
  const original = console.error; console.error = () => {}
  c.receive('[image]', media('image/jpeg', 'photo')); c.receive('[image]', media('image/jpeg')); c.receive('[audio]', media('audio/ogg', 'voice'))
  await sleep(40)
  console.error = original
  assert.deepEqual(c.images, [Buffer.from('photo').toString('base64'), undefined, undefined])
  assert.deepEqual(c.db.history(CUSTOMER).map((m) => [m.text, m.media]),
    [['[image]', 'image/jpeg'], ['[image]', ''], ['[audio] how much is it?', 'audio/ogg'], ['Hello!', '']])
  const without = scenario()
  without.receive('[audio]', media('audio/ogg', 'voice'))
  await sleep(40)
  assert.deepEqual(without.seen, [['[audio]']])
})

test('media is kept while the team is handling it, and erased with the conversation', async () => {
  const c = scenario()
  c.receive('Hi, this is Bia', { author: 'team' })
  c.receive('[image]', { id: 'slow', media: 'image/jpeg', load: async () => { await sleep(20); return Buffer.from('photo') } })
  assert.equal(String(await c.assistant.file('slow')), 'photo') // waits for the download
  c.receive('[image]', { id: 'late', media: 'image/jpeg', load: async () => { await sleep(20); return Buffer.from('photo') } })
  c.assistant.forget(CUSTOMER)
  await sleep(40)
  assert.equal(c.files.size, 0)
})

test('the team sends images and voice; a failure leaves nothing behind', async () => {
  const c = scenario()
  c.db.touch(CUSTOMER, 'j')
  const image = { image: Buffer.from('photo'), thumbnail: '', width: 1, height: 1 }
  await c.assistant.sendAsTeam(CUSTOMER, 'look', image)
  await c.assistant.sendAsTeam(CUSTOMER, '', { voice: Buffer.from('voice') })
  const saved = c.db.history(CUSTOMER)
  assert.deepEqual(saved.map((m) => [m.author, m.text, m.media]), [['team', '[image] look', 'image/jpeg'], ['team', '[audio]', 'audio/ogg; codecs=opus']])
  assert.deepEqual(saved.map((m) => String(c.files.get(m.id))), ['photo', 'voice'])
  assert.deepEqual(c.sent, ['look', ''])
  c.failure.send = true
  await assert.rejects(c.assistant.sendAsTeam(CUSTOMER, '', image))
  assert.deepEqual([c.db.history(CUSTOMER).length, c.files.size], [2, 2])
})

test('the name goes with the text and in captions, but not with voice', async () => {
  const c = scenario()
  c.db.touch(CUSTOMER, 'j')
  const image = { image: Buffer.from('photo'), thumbnail: '', width: 1, height: 1 }
  await c.assistant.sendAsTeam(CUSTOMER, 'hi', undefined, { id: 1, name: 'Maria Joaquina' })
  await c.assistant.sendAsTeam(CUSTOMER, 'look', image, { id: 1, name: 'Maria Joaquina' })
  await c.assistant.sendAsTeam(CUSTOMER, '', image, { id: 1, name: 'Maria Joaquina' })
  await c.assistant.sendAsTeam(CUSTOMER, '', { voice: Buffer.from('voice') }, { id: 1, name: 'Maria Joaquina' })
  await c.assistant.sendAsTeam(CUSTOMER, 'hi') // the admin user has no name
  assert.deepEqual(c.sent, ['*Maria Joaquina* : hi', '*Maria Joaquina* : look', '*Maria Joaquina*', '', 'hi'])
  assert.equal(c.db.history(CUSTOMER)[0]!.text, 'hi') // the dashboard shows the name by itself
})

test('the bot sorts conversations, but never over what a person chose', async () => {
  const groups = ['North', 'South'].map((name, i) => ({ id: i + 1, name, number: '', topics: name, members: [] }))
  let group: string | undefined = 'North'
  const c = scenario({ groups }, () => ({ ...ok('sure'), group }))
  const say = async () => { c.receive('hi'); await sleep(40); return c.db.conversation(CUSTOMER)!.group_id }
  assert.equal(await say(), 1)
  group = undefined
  assert.equal(await say(), 1) // not sure this time: keeps what it knew
  group = 'South'
  assert.equal(await say(), 2)
  c.db.setGroup(CUSTOMER, 1, true)
  assert.equal(await say(), 1)
  c.db.setGroup(CUSTOMER, 0, true)
  assert.equal(await say(), 2) // back to "no group", the bot picks again
  c.db.saveSettings({ ...c.db.settings(), groups: [groups[0]!] })
  assert.equal(c.db.conversation(CUSTOMER)!.group_id, 0)
})

test('shows who took over, until the bot or the phone answers', async () => {
  const c = scenario()
  c.receive('hi', { author: 'customer' })
  c.db.addAccount({ username: 'bia', name: 'Bia', role: 'agent' }, 'x')
  await c.assistant.sendAsTeam(CUSTOMER, 'hello', undefined, { id: 1, name: 'Bia' })
  assert.equal(c.db.list()[0]!.handler_name, 'Bia')
  c.receive('from the phone', { author: 'team' })
  assert.equal(c.db.list()[0]!.handler_name, '')
})
