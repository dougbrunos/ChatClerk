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
  assert.deepEqual({ ...db.conversation('55') }, { chat: '55', jid: 'j', name: 'Ana', paused_until: 99, reason: 'orçamento' })
  assert.deepEqual(db.history('55').map((m) => [m.author, m.text, m.sent_at]), [['customer', 'oi', 1], ['bot', 'olá', 2], ['team', 'Bia', 3]])
  assert.deepEqual(db.settings(), { mode: 'test', testNumbers: ['5549999998888'], teamNumber: '5549911112222', contacts: [], language: 'pt', dailyLimit: 0, model: 'sonnet' })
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
