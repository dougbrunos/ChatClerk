import { DatabaseSync } from 'node:sqlite'

export type Author = 'customer' | 'bot' | 'team'
/** `media` is the type of the image or audio that came with it, such as "image/jpeg"; empty when there is none. */
export type Message = { id: string; chat: string; author: Author; text: string; sent_at: number; media?: string }
type Conversation = { chat: string; jid: string; name: string; paused_until: number; reason: string }
type Mode = 'off' | 'test' | 'on'
export type Language = 'pt' | 'en'
/** `dailyLimit` is in US dollars; 0 means no limit. */
export type Settings = { mode: Mode; testNumbers: string[]; teamNumber: string; language: Language; dailyLimit: number }

/** One call to Claude. Tests from the dashboard have no chat. The cost is an estimate, in US dollars. */
export type Call = { chat?: string; cost: number; input: number; output: number }
/** A question the knowledge couldn't answer. */
export type Gap = { id: number; question: string; times: number; asked_at: number }
type UsageTotal = { calls: number; cost: number; input: number; output: number }

const DEFAULTS: Settings = { mode: 'off', testNumbers: [], teamNumber: '', language: 'pt', dailyLimit: 0 }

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
        ...DEFAULTS,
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
  db.exec('PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON')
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
    CREATE TABLE IF NOT EXISTS usage (
      id INTEGER PRIMARY KEY, called_at INTEGER NOT NULL, chat TEXT,
      cost REAL NOT NULL, input INTEGER NOT NULL, output INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS usage_called_at ON usage (called_at);
    CREATE TABLE IF NOT EXISTS gaps (
      id INTEGER PRIMARY KEY, question TEXT NOT NULL UNIQUE, times INTEGER NOT NULL DEFAULT 1, asked_at INTEGER NOT NULL);
  `)

  if (!db.prepare("SELECT 1 FROM pragma_table_info('messages') WHERE name = 'media'").get()) {
    db.exec("ALTER TABLE messages ADD COLUMN media TEXT NOT NULL DEFAULT ''")
  }

  const q = {
    conversation: db.prepare('SELECT * FROM conversations WHERE chat = ?'),
    touch: db.prepare(`INSERT INTO conversations (chat, jid, name) VALUES (?, ?, ?)
      ON CONFLICT (chat) DO UPDATE SET jid = excluded.jid, name = COALESCE(NULLIF(excluded.name, ''), name)`),
    save: db.prepare('INSERT OR IGNORE INTO messages (id, chat, author, text, sent_at, media) VALUES (?, ?, ?, ?, ?, ?)'),
    remove: db.prepare('DELETE FROM messages WHERE id = ?'),
    setText: db.prepare('UPDATE messages SET text = ? WHERE id = ?'),
    message: db.prepare('SELECT * FROM messages WHERE id = ?'),
    dropMedia: db.prepare("UPDATE messages SET media = '' WHERE id = ?"),
    history: db.prepare(`SELECT * FROM (SELECT *, rowid AS n FROM messages WHERE chat = ?
      ORDER BY sent_at DESC, n DESC LIMIT ?) ORDER BY sent_at, n`),
    pause: db.prepare('UPDATE conversations SET paused_until = ?, reason = ? WHERE chat = ?'),
    replies: db.prepare("SELECT count(*) AS n FROM messages WHERE chat = ? AND author = 'bot' AND sent_at > ?"),
    list: db.prepare(`SELECT c.*, m.text AS last_text, m.author AS last_author, max(m.sent_at) AS sent_at
      FROM conversations c JOIN messages m USING (chat) GROUP BY c.chat ORDER BY c.reason <> '' DESC, sent_at DESC LIMIT 200`),
    readSettings: db.prepare('SELECT value FROM settings WHERE id = 1'),
    saveSettings: db.prepare(`INSERT INTO settings (id, value) VALUES (1, ?)
      ON CONFLICT (id) DO UPDATE SET value = excluded.value`),
    addUsage: db.prepare('INSERT INTO usage (called_at, chat, cost, input, output) VALUES (?, ?, ?, ?, ?)'),
    addGap: db.prepare(`INSERT INTO gaps (question, asked_at) VALUES (?, ?)
      ON CONFLICT (question) DO UPDATE SET times = times + 1, asked_at = excluded.asked_at`),
    gaps: db.prepare('SELECT * FROM gaps ORDER BY times DESC, asked_at DESC LIMIT 100'),
    removeGap: db.prepare('DELETE FROM gaps WHERE id = ?'),
    usageTotal: db.prepare(`SELECT count(*) AS calls, total(cost) AS cost, COALESCE(sum(input), 0) AS input, COALESCE(sum(output), 0) AS output
      FROM usage WHERE called_at >= ? AND (chat IS NULL) = ?`),
    usageByChat: db.prepare(`SELECT u.chat, COALESCE(c.name, '') AS name, count(*) AS calls, total(u.cost) AS cost
      FROM usage u LEFT JOIN conversations c USING (chat)
      WHERE u.called_at >= ? AND u.chat IS NOT NULL GROUP BY u.chat ORDER BY cost DESC LIMIT 100`),
  }

  return {
    close: () => db.close(),
    conversation: (chat: string) => q.conversation.get(chat) as Conversation | undefined,
    touch: (chat: string, jid: string, name = '') => void q.touch.run(chat, jid, name),
    /** Returns false when the message already existed. */
    save: (m: Message) => q.save.run(m.id, m.chat, m.author, m.text, m.sent_at, m.media ?? '').changes === 1,
    remove: (id: string) => void q.remove.run(id),
    setText: (id: string, text: string) => void q.setText.run(text, id),
    message: (id: string) => q.message.get(id) as Message | undefined,
    dropMedia: (id: string) => void q.dropMedia.run(id),
    history: (chat: string, limit = 30) => q.history.all(chat, limit) as unknown as Message[],
    pause: (chat: string, until: number, reason: string) => void q.pause.run(until, reason, chat),
    repliesSince: (chat: string, since: number) => (q.replies.get(chat, since) as { n: number }).n,
    /** Erases a conversation. What it cost stays in the totals, without saying whose it was. */
    forget(chat: string) {
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare('DELETE FROM messages WHERE chat = ?').run(chat)
        db.prepare('DELETE FROM conversations WHERE chat = ?').run(chat)
        db.prepare("UPDATE usage SET chat = '' WHERE chat = ?").run(chat)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    addGap: (question: string) => void q.addGap.run(question, Date.now()),
    gaps: () => q.gaps.all() as unknown as Gap[],
    removeGap: (id: number) => void q.removeGap.run(id),
    /** Those needing assistance come first. */
    list: () => q.list.all() as unknown as (Conversation & { last_text: string; last_author: Author; sent_at: number })[],
    addUsage(c: Call, at = Date.now()) {
      // The conversation may have been erased while Claude was thinking.
      const chat = c.chat === undefined ? null : q.conversation.get(c.chat) ? c.chat : ''
      q.addUsage.run(at, chat, c.cost, c.input, c.output)
    },
    usageSince: (since: number) => ({
      customers: q.usageTotal.get(since, 0) as UsageTotal,
      tests: q.usageTotal.get(since, 1) as UsageTotal,
      conversations: q.usageByChat.all(since) as { chat: string; name: string; calls: number; cost: number }[],
    }),
    settings: (): Settings => {
      const row = q.readSettings.get() as { value: string } | undefined
      return row ? { ...DEFAULTS, ...JSON.parse(row.value) } : DEFAULTS
    },
    saveSettings: (s: Settings) => void q.saveSettings.run(JSON.stringify(s)),
  }
}

export type Database = ReturnType<typeof openDatabase>
