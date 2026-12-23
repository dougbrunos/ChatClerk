import { DatabaseSync } from 'node:sqlite'

export type Author = 'customer' | 'bot' | 'team'
/** `media` is the type of the image or audio that came with it, such as "image/jpeg"; empty when there is none. `sender` is who replied from the dashboard. */
export type Message = { id: string; chat: string; author: Author; text: string; sent_at: number; media?: string; sender?: string }
/** Someone who can open the dashboard, with the username. Customers see the name. Agents only handle conversations. */
export type Account = { id: number; username: string; name: string; role: 'admin' | 'agent' }
/** `group_id` is 0 without a group; `group_fixed` is 1 when a person chose it. `handler` is the account that took over, while paused. */
type Conversation = { chat: string; jid: string; name: string; paused_until: number; reason: string; group_id: number; group_fixed: number; handler: number }
type Mode = 'off' | 'test' | 'on'
export type Language = 'pt' | 'en'
/** Sorts conversations by unit, department or whatever suits the company. `topics` tells the AI when to use it, `number` gets its alerts and `members` are accounts. */
export type Group = { id: number; name: string; number: string; topics: string; members: number[] }
/** `teamNumber` gets the alerts of conversations whose group has no number. `dailyLimit` is in US dollars; 0 means no limit. */
export type Settings = { mode: Mode; testNumbers: string[]; teamNumber: string; groups: Group[]; language: Language; dailyLimit: number; model: string }

/** One call to the AI. Tests from the dashboard have no chat. The cost is an estimate, in US dollars. */
export type Call = { chat?: string; model: string; cost: number; input: number; output: number }
/** A question the knowledge couldn't answer. */
export type Gap = { id: number; question: string; times: number; asked_at: number }
type UsageTotal = { calls: number; cost: number; input: number; output: number }

const DEFAULTS: Settings = { mode: 'off', testNumbers: [], teamNumber: '', groups: [], language: 'en', dailyLimit: 0, model: 'sonnet' }

const ACCOUNTS = `CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL, password TEXT NOT NULL);`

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
      const { model: _, ...defaults } = DEFAULTS
      const settings: Omit<Settings, 'model'> = {
        ...defaults,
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

/** The first accounts had only a name: they keep the password and get a username, such as "maria.joaquina". */
function addUsernames(db: DatabaseSync) {
  const columns = db.prepare("SELECT name FROM pragma_table_info('accounts')").all().map((c) => c.name)
  if (!columns.length || columns.includes('username')) return
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`ALTER TABLE accounts RENAME TO old_accounts; ${ACCOUNTS}`)
    const taken = new Set(['admin'])
    for (const { id, name, role, password } of db.prepare('SELECT * FROM old_accounts').all() as { id: number; name: string; role: string; password: string }[]) {
      let username = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').slice(0, 24)
      if (username.length < 3 || taken.has(username)) username = `${username || 'user'}-${id}`
      taken.add(username)
      db.prepare('INSERT INTO accounts (id, username, name, role, password) VALUES (?, ?, ?, ?, ?)').run(id, username, name, role, password)
    }
    db.exec('DROP TABLE old_accounts; COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

/** Groups began as a list of contacts to alert. */
function groupsFromContacts(db: DatabaseSync) {
  const row = db.prepare('SELECT value FROM settings WHERE id = 1').get() as { value: string } | undefined
  const { contacts, ...settings } = JSON.parse(row?.value ?? '{}') as { contacts?: Omit<Group, 'id' | 'members'>[] }
  if (!contacts) return
  const groups = contacts.map((c, i): Group => ({ ...c, id: i + 1, members: [] }))
  db.prepare('UPDATE settings SET value = ? WHERE id = 1').run(JSON.stringify({ groups, ...settings }))
}

/** `model` is the AI in use until someone chooses one in the dashboard. */
export function openDatabase(file: string, model = DEFAULTS.model) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON')
  migrateFromPortuguese(db)
  addUsernames(db)
  db.exec(`
    ${ACCOUNTS}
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
    CREATE TABLE IF NOT EXISTS sessions (key TEXT PRIMARY KEY, account INTEGER NOT NULL, expires_at INTEGER NOT NULL);
  `)

  if (!db.prepare("SELECT 1 FROM pragma_table_info('messages') WHERE name = 'media'").get()) {
    db.exec("ALTER TABLE messages ADD COLUMN media TEXT NOT NULL DEFAULT ''")
  }

  if (!db.prepare("SELECT 1 FROM pragma_table_info('messages') WHERE name = 'sender'").get()) {
    db.exec("ALTER TABLE messages ADD COLUMN sender TEXT NOT NULL DEFAULT ''")
  }

  for (const column of ['group_id', 'group_fixed', 'handler']) {
    if (!db.prepare("SELECT 1 FROM pragma_table_info('conversations') WHERE name = ?").get(column)) {
      db.exec(`ALTER TABLE conversations ADD COLUMN ${column} INTEGER NOT NULL DEFAULT 0`)
    }
  }
  groupsFromContacts(db)

  // Calls recorded before this column existed don't say which model answered: they only count in the totals.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('usage') WHERE name = 'model'").get()) {
    db.exec("ALTER TABLE usage ADD COLUMN model TEXT NOT NULL DEFAULT ''")
  }

  const q = {
    conversation: db.prepare('SELECT * FROM conversations WHERE chat = ?'),
    touch: db.prepare(`INSERT INTO conversations (chat, jid, name) VALUES (?, ?, ?)
      ON CONFLICT (chat) DO UPDATE SET jid = excluded.jid, name = COALESCE(NULLIF(excluded.name, ''), name)`),
    save: db.prepare('INSERT OR IGNORE INTO messages (id, chat, author, text, sent_at, media, sender) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    remove: db.prepare('DELETE FROM messages WHERE id = ?'),
    setText: db.prepare('UPDATE messages SET text = ? WHERE id = ?'),
    message: db.prepare('SELECT * FROM messages WHERE id = ?'),
    dropMedia: db.prepare("UPDATE messages SET media = '' WHERE id = ?"),
    history: db.prepare(`SELECT * FROM (SELECT *, rowid AS n FROM messages WHERE chat = ?
      ORDER BY sent_at DESC, n DESC LIMIT ?) ORDER BY sent_at, n`),
    pause: db.prepare('UPDATE conversations SET paused_until = ?, reason = ?, handler = ? WHERE chat = ?'),
    replies: db.prepare("SELECT count(*) AS n FROM messages WHERE chat = ? AND author = 'bot' AND sent_at > ?"),
    list: db.prepare(`SELECT c.*, m.text AS last_text, m.author AS last_author, max(m.sent_at) AS sent_at, COALESCE(a.name, '') AS handler_name
      FROM conversations c JOIN messages m USING (chat) LEFT JOIN accounts a ON a.id = c.handler GROUP BY c.chat ORDER BY c.reason <> '' DESC, sent_at DESC LIMIT 200`),
    readSettings: db.prepare('SELECT value FROM settings WHERE id = 1'),
    saveSettings: db.prepare(`INSERT INTO settings (id, value) VALUES (1, ?)
      ON CONFLICT (id) DO UPDATE SET value = excluded.value`),
    addUsage: db.prepare('INSERT INTO usage (called_at, chat, model, cost, input, output) VALUES (?, ?, ?, ?, ?, ?)'),
    addGap: db.prepare(`INSERT INTO gaps (question, asked_at) VALUES (?, ?)
      ON CONFLICT (question) DO UPDATE SET times = times + 1, asked_at = excluded.asked_at`),
    gaps: db.prepare('SELECT * FROM gaps ORDER BY times DESC, asked_at DESC LIMIT 100'),
    removeGap: db.prepare('DELETE FROM gaps WHERE id = ?'),
    usageTotal: db.prepare(`SELECT count(*) AS calls, total(cost) AS cost, COALESCE(sum(input), 0) AS input, COALESCE(sum(output), 0) AS output
      FROM usage WHERE called_at >= $since AND (chat IS NULL) = $tests AND model = COALESCE($model, model)`),
    usageByModel: db.prepare(`SELECT model, count(*) AS calls, total(cost) AS cost, sum(input) AS input, sum(output) AS output
      FROM usage WHERE called_at >= ? AND model <> '' GROUP BY model ORDER BY cost DESC`),
    usageByChat: db.prepare(`SELECT u.chat, COALESCE(c.name, '') AS name, count(*) AS calls, total(u.cost) AS cost
      FROM usage u LEFT JOIN conversations c USING (chat)
      WHERE u.called_at >= $since AND u.chat IS NOT NULL AND u.model = COALESCE($model, u.model) GROUP BY u.chat ORDER BY cost DESC LIMIT 100`),
  }

  return {
    close: () => db.close(),
    conversation: (chat: string) => q.conversation.get(chat) as Conversation | undefined,
    touch: (chat: string, jid: string, name = '') => void q.touch.run(chat, jid, name),
    /** Returns false when the message already existed. */
    save: (m: Message) => q.save.run(m.id, m.chat, m.author, m.text, m.sent_at, m.media ?? '', m.sender ?? '').changes === 1,
    remove: (id: string) => void q.remove.run(id),
    setText: (id: string, text: string) => void q.setText.run(text, id),
    message: (id: string) => q.message.get(id) as Message | undefined,
    dropMedia: (id: string) => void q.dropMedia.run(id),
    history: (chat: string, limit = 30) => q.history.all(chat, limit) as unknown as Message[],
    /** `handler` is the account that took over from the dashboard, if any. */
    pause: (chat: string, until: number, reason: string, handler = 0) => void q.pause.run(until, reason, handler, chat),
    /** What the bot picks never replaces what a person chose. Without a group again, the bot may pick. */
    setGroup(chat: string, group: number, byPerson = false) {
      if (byPerson) db.prepare('UPDATE conversations SET group_id = ?, group_fixed = ? WHERE chat = ?').run(group, group ? 1 : 0, chat)
      else db.prepare('UPDATE conversations SET group_id = ? WHERE chat = ? AND group_fixed = 0').run(group, chat)
    },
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
    list: () => q.list.all() as unknown as (Conversation & { last_text: string; last_author: Author; sent_at: number; handler_name: string })[],
    addUsage(c: Call, at = Date.now()) {
      // The conversation may have been erased while the AI was thinking.
      const chat = c.chat === undefined ? null : q.conversation.get(c.chat) ? c.chat : ''
      q.addUsage.run(at, chat, c.model, c.cost, c.input, c.output)
    },
    /** With a model, only what that one answered; `models` always has them all. */
    usageSince: (since: number, model: string | null = null) => ({
      customers: q.usageTotal.get({ since, model, tests: 0 }) as UsageTotal,
      tests: q.usageTotal.get({ since, model, tests: 1 }) as UsageTotal,
      /** Customers and tests together: what each model costs. */
      models: q.usageByModel.all(since) as unknown as (UsageTotal & { model: string })[],
      conversations: q.usageByChat.all({ since, model }) as { chat: string; name: string; calls: number; cost: number }[],
    }),
    accounts: () => db.prepare('SELECT id, username, name, role FROM accounts ORDER BY name').all() as unknown as Account[],
    passwordOf: (id: number) => (db.prepare('SELECT password FROM accounts WHERE id = ?').get(id) as { password: string } | undefined)?.password,
    addAccount: ({ username, name, role }: Omit<Account, 'id'>, password: string) =>
      void db.prepare('INSERT INTO accounts (username, name, role, password) VALUES (?, ?, ?, ?)').run(username, name, role, password),
    editAccount({ id, username, name, role }: Account, password?: string) {
      db.prepare('UPDATE accounts SET username = ?, name = ?, role = ?, password = COALESCE(?, password) WHERE id = ?').run(username, name, role, password ?? null, id)
      if (password) db.prepare('DELETE FROM sessions WHERE account = ?').run(id)
    },
    removeAccount(id: number) {
      db.prepare('DELETE FROM sessions WHERE account = ?').run(id)
      db.prepare('DELETE FROM accounts WHERE id = ?').run(id)
      // SQLite may give this id to the next account, which must not inherit anything.
      db.prepare('UPDATE conversations SET handler = 0 WHERE handler = ?').run(id)
      const row = q.readSettings.get() as { value: string } | undefined
      if (!row) return
      const settings = JSON.parse(row.value) as Partial<Settings>
      settings.groups = settings.groups?.map((g) => ({ ...g, members: g.members.filter((m) => m !== id) }))
      q.saveSettings.run(JSON.stringify(settings))
    },
    addSession(key: string, account: number, expiresAt: number) {
      db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now())
      db.prepare('INSERT INTO sessions (key, account, expires_at) VALUES (?, ?, ?)').run(key, account, expiresAt)
    },
    sessionAccount: (key: string) =>
      (db.prepare('SELECT account FROM sessions WHERE key = ? AND expires_at > ?').get(key, Date.now()) as { account: number } | undefined)?.account,
    removeSession: (key: string) => void db.prepare('DELETE FROM sessions WHERE key = ?').run(key),
    settings: (): Settings => {
      const row = q.readSettings.get() as { value: string } | undefined
      return { ...DEFAULTS, model, ...(row && JSON.parse(row.value)) }
    },
    saveSettings(s: Settings) {
      q.saveSettings.run(JSON.stringify(s))
      db.prepare('UPDATE conversations SET group_id = 0, group_fixed = 0 WHERE group_id NOT IN (SELECT value FROM json_each(?))')
        .run(JSON.stringify(s.groups.map((g) => g.id)))
    },
  }
}

export type Database = ReturnType<typeof openDatabase>
