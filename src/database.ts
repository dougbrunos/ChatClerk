import { DatabaseSync } from 'node:sqlite'

export type Author = 'customer' | 'bot' | 'team'
export type Message = { id: string; chat: string; author: Author; text: string; sent_at: number }
export type Conversation = { chat: string; jid: string; name: string; paused_until: number; reason: string }
export type Mode = 'off' | 'test' | 'on'
export type Language = 'pt' | 'en'
export type Settings = { mode: Mode; testNumbers: string[]; teamNumber: string; language: Language }

const DEFAULTS: Settings = { mode: 'off', testNumbers: [], teamNumber: '', language: 'pt' }

/** Databases created by 0.1.0 used Portuguese names. All or nothing: a failure leaves the old database intact. */
function migrateFromPortuguese(db: DatabaseSync) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'conversas'").get()) return
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`
      ALTER TABLE conversas RENAME TO conversations;
      ALTER TABLE conversations RENAME COLUMN nome TO name;
      ALTER TABLE conversations RENAME COLUMN pausado_ate TO paused_until;
      ALTER TABLE conversations RENAME COLUMN motivo TO reason;
      ALTER TABLE mensagens RENAME TO messages;
      ALTER TABLE messages RENAME COLUMN autor TO author;
      ALTER TABLE messages RENAME COLUMN texto TO text;
      ALTER TABLE messages RENAME COLUMN quando TO sent_at;
      DROP INDEX mensagens_chat;
      UPDATE messages SET author = CASE author WHEN 'cliente' THEN 'customer' WHEN 'robo' THEN 'bot' ELSE 'team' END;
      ALTER TABLE ajustes RENAME TO settings;
      ALTER TABLE settings RENAME COLUMN valor TO value;
    `)
    const row = db.prepare('SELECT value FROM settings WHERE id = 1').get() as { value: string } | undefined
    if (row) {
      const old = JSON.parse(row.value)
      const settings: Settings = {
        mode: ({ teste: 'test', ligado: 'on' } as Record<string, Mode>)[old.modo] ?? 'off',
        testNumbers: old.numerosTeste ?? [],
        teamNumber: old.numeroEquipe ?? '',
        language: old.idioma ?? 'pt',
      }
      db.prepare('UPDATE settings SET value = ? WHERE id = 1').run(JSON.stringify(settings))
    }
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

export function openDatabase(file: string) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL')
  migrateFromPortuguese(db)
  db.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      chat TEXT PRIMARY KEY, jid TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
      paused_until INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY, chat TEXT NOT NULL REFERENCES conversations(chat),
      author TEXT NOT NULL, text TEXT NOT NULL, sent_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS messages_chat ON messages (chat, sent_at);
    CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL);
  `)

  const q = {
    conversation: db.prepare('SELECT * FROM conversations WHERE chat = ?'),
    touch: db.prepare(`INSERT INTO conversations (chat, jid, name) VALUES (?, ?, ?)
      ON CONFLICT (chat) DO UPDATE SET jid = excluded.jid, name = COALESCE(NULLIF(excluded.name, ''), name)`),
    save: db.prepare('INSERT OR IGNORE INTO messages (id, chat, author, text, sent_at) VALUES (?, ?, ?, ?, ?)'),
    remove: db.prepare('DELETE FROM messages WHERE id = ?'),
    text: db.prepare('SELECT text FROM messages WHERE id = ?'),
    history: db.prepare(`SELECT * FROM (SELECT *, rowid AS n FROM messages WHERE chat = ?
      ORDER BY sent_at DESC, n DESC LIMIT ?) ORDER BY sent_at, n`),
    pause: db.prepare('UPDATE conversations SET paused_until = ?, reason = ? WHERE chat = ?'),
    replies: db.prepare("SELECT count(*) AS n FROM messages WHERE chat = ? AND author = 'bot' AND sent_at > ?"),
    list: db.prepare(`SELECT c.*, m.text AS last_text, m.author AS last_author, max(m.sent_at) AS sent_at
      FROM conversations c JOIN messages m USING (chat) GROUP BY c.chat ORDER BY sent_at DESC LIMIT 200`),
    readSettings: db.prepare('SELECT value FROM settings WHERE id = 1'),
    saveSettings: db.prepare(`INSERT INTO settings (id, value) VALUES (1, ?)
      ON CONFLICT (id) DO UPDATE SET value = excluded.value`),
  }

  return {
    close: () => db.close(),
    conversation: (chat: string) => q.conversation.get(chat) as Conversation | undefined,
    touch: (chat: string, jid: string, name = '') => void q.touch.run(chat, jid, name),
    /** Returns false when the message already existed. */
    save: (m: Message) => q.save.run(m.id, m.chat, m.author, m.text, m.sent_at).changes === 1,
    remove: (id: string) => void q.remove.run(id),
    text: (id: string) => (q.text.get(id) as { text: string } | undefined)?.text,
    history: (chat: string, limit = 30) => q.history.all(chat, limit) as unknown as Message[],
    pause: (chat: string, until: number, reason: string) => void q.pause.run(until, reason, chat),
    repliesSince: (chat: string, since: number) => (q.replies.get(chat, since) as { n: number }).n,
    list: () => q.list.all() as unknown as (Conversation & { last_text: string; last_author: Author; sent_at: number })[],
    settings: (): Settings => {
      const row = q.readSettings.get() as { value: string } | undefined
      return row ? { ...DEFAULTS, ...JSON.parse(row.value) } : DEFAULTS
    },
    saveSettings: (s: Settings) => void q.saveSettings.run(JSON.stringify(s)),
  }
}

export type Database = ReturnType<typeof openDatabase>
