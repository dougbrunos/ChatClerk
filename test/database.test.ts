import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openDatabase } from '../src/database.ts'

test('migrates a 0.1.0 database, in Portuguese, without losing anything', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'chatclerk-')), 'old.db')
  const old = new DatabaseSync(file)
  old.exec(`
    CREATE TABLE conversas (chat TEXT PRIMARY KEY, jid TEXT NOT NULL, nome TEXT NOT NULL DEFAULT '',
      pausado_ate INTEGER NOT NULL DEFAULT 0, motivo TEXT NOT NULL DEFAULT '');
    CREATE TABLE mensagens (id TEXT PRIMARY KEY, chat TEXT NOT NULL REFERENCES conversas(chat),
      autor TEXT NOT NULL, texto TEXT NOT NULL, quando INTEGER NOT NULL);
    CREATE INDEX mensagens_chat ON mensagens (chat, quando);
    CREATE TABLE ajustes (id INTEGER PRIMARY KEY CHECK (id = 1), valor TEXT NOT NULL);
    INSERT INTO conversas VALUES ('55', 'j', 'Ana', 99, 'orçamento');
    INSERT INTO mensagens VALUES ('1', '55', 'cliente', 'oi', 1), ('2', '55', 'robo', 'olá', 2), ('3', '55', 'equipe', 'Bia', 3);
    INSERT INTO ajustes VALUES (1, '{"modo":"teste","numerosTeste":["5549999998888"],"numeroEquipe":"5549911112222"}');
  `)
  old.close()

  openDatabase(file).close()
  const db = openDatabase(file) // opening again must not migrate twice
  assert.deepEqual({ ...db.conversation('55') }, { chat: '55', jid: 'j', name: 'Ana', paused_until: 99, reason: 'orçamento', group_id: 0, group_fixed: 0, handler: 0 })
  assert.deepEqual(db.history('55').map((m) => [m.author, m.text, m.sent_at]), [['customer', 'oi', 1], ['bot', 'olá', 2], ['team', 'Bia', 3]])
  assert.deepEqual(db.settings(), { mode: 'test', testNumbers: ['5549999998888'], teamNumber: '5549911112222', groups: [], language: 'pt', dailyLimit: 0, model: 'sonnet' })
  assert.equal(db.save({ id: '4', chat: '55', author: 'bot', text: 'x', sent_at: 4 }), true)
  db.close()
})

test('starts in English and keeps the chosen language', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'chatclerk-')), 'new.db')
  let db = openDatabase(file)
  assert.equal(db.settings().language, 'en')
  db.saveSettings({ ...db.settings(), language: 'pt' })
  db.close()
  db = openDatabase(file)
  assert.equal(db.settings().language, 'pt')
  db.close()
})

test('the model from .env applies until one is chosen', () => {
  const db = openDatabase(':memory:', 'haiku')
  assert.equal(db.settings().model, 'haiku')
  const { model: _, ...old } = db.settings()
  db.saveSettings(old as ReturnType<typeof db.settings>) // saved before this setting existed
  assert.equal(db.settings().model, 'haiku')
  db.saveSettings({ ...old, model: 'opus' })
  assert.equal(db.settings().model, 'opus')
})

test('accounts that only had a name get a username and keep the rest', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'chatclerk-')), 'old.db')
  const old = new DatabaseSync(file)
  old.exec(`CREATE TABLE accounts (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, role TEXT NOT NULL, password TEXT NOT NULL);
    INSERT INTO accounts VALUES (3, 'Maria Joaquína', 'agent', 'x'), (4, 'maria joaquina', 'admin', 'y'), (5, 'Zé', 'agent', 'z')`)
  old.close()
  openDatabase(file).close()
  const db = openDatabase(file)
  assert.deepEqual(db.accounts().map((a) => [a.id, a.username, a.name, a.role]).sort(), [[3, 'maria.joaquina', 'Maria Joaquína', 'agent'], [4, 'maria.joaquina-4', 'maria joaquina', 'admin'], [5, 'ze-5', 'Zé', 'agent']])
  assert.equal(db.passwordOf(3), 'x')
  db.close()
})

test('usage recorded before models were keeps counting', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'chatclerk-')), 'old.db')
  const old = new DatabaseSync(file)
  old.exec(`CREATE TABLE usage (id INTEGER PRIMARY KEY, called_at INTEGER NOT NULL, chat TEXT, cost REAL NOT NULL, input INTEGER NOT NULL, output INTEGER NOT NULL);
    INSERT INTO usage (called_at, cost, input, output) VALUES (1, 2, 3, 4)`)
  old.close()
  const db = openDatabase(file)
  db.addUsage({ model: 'opus', cost: 1, input: 1, output: 1 })
  assert.deepEqual(db.usageSince(0).models.map((m) => [m.model, m.cost]), [['opus', 1]])
  assert.equal(db.usageSince(0).tests.cost, 3)
  db.close()
})

test('contacts become groups, and a removed account leaves its groups', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'chatclerk-')), 'old.db')
  let db = openDatabase(file, 'haiku')
  const contacts = [{ name: 'Sales', number: '5549933334444', topics: 'quotes' }]
  db.saveSettings({ mode: 'on', groups: [], contacts } as unknown as ReturnType<typeof db.settings>)
  db.close()
  const raw = new DatabaseSync(file)
  raw.exec("UPDATE settings SET value = json_remove(value, '$.groups')")
  raw.close()
  openDatabase(file).close()
  db = openDatabase(file, 'haiku')
  assert.deepEqual(db.settings().groups, [{ ...contacts[0], id: 1, members: [] }])
  assert.equal(db.settings().mode, 'on')
  db.addAccount({ username: 'bia', name: 'Bia', role: 'agent' }, 'x')
  db.touch('55', 'j')
  db.pause('55', 1, '', 1)
  const { model: _, ...settings } = db.settings()
  db.saveSettings({ ...settings, groups: settings.groups.map((g) => ({ ...g, members: [1, 2] })) } as ReturnType<typeof db.settings>)
  db.removeAccount(1)
  assert.deepEqual([db.settings().groups[0]!.members, db.conversation('55')!.handler, db.settings().model], [[2], 0, 'haiku'])
  db.close()
})
