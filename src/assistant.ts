import type { Author, Database, Message } from './database.ts'

export type Reply = { reply: string; handoff: boolean; reason: string }
/** Without a chat, it is a test from the dashboard. */
export type Responder = (history: Pick<Message, 'author' | 'text'>[], chat?: string) => Promise<Reply>
export type Incoming = Message & { jid: string; name?: string; author: Exclude<Author, 'bot'> }
export type Channel = {
  newId(): string
  send(jid: string, text: string, id: string): Promise<void>
  typing(jid: string): Promise<void>
  notify(number: string, text: string, id: string): Promise<void>
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** Older messages (ChatClerk was offline) are kept in the history but left to the team. */
const MAX_AGE = 10 * MINUTE
const MAX_PER_HOUR = 20
const MAX_CONCURRENT = 2

/** What the team reads. Customers get Claude's reply, in their own language. */
const TEXTS = {
  pt: {
    customer: 'Cliente', tooMany: 'muitas mensagens em uma hora', noAnswer: 'o robô não soube responder', failed: 'falha ao responder',
    alert: (who: string, reason: string) => `ChatClerk: ${who} precisa de atendimento.\nMotivo: ${reason}`,
  },
  en: {
    customer: 'Customer', tooMany: 'too many messages in one hour', noAnswer: "the bot didn't know how to reply", failed: 'failed to reply',
    alert: (who: string, reason: string) => `ChatClerk: ${who} needs assistance.\nReason: ${reason}`,
  },
}

/** Digits only and, in Brazil, without the ninth digit: WhatsApp uses both forms for the same phone. */
export function normalize(number: string) {
  return number.replace(/\D/g, '').replace(/^(55\d{2})9(\d{8})$/, '$1$2')
}

export function createAssistant(
  db: Database,
  respond: Responder,
  channel: Channel,
  { waitMs = 6000, pauseHours = 12 } = {},
) {
  const timers = new Map<string, NodeJS.Timeout>()
  const busy = new Set<string>()
  const queue: (() => void)[] = []
  const alerts = new Set<string>()
  let active = 0

  const texts = () => TEXTS[db.settings().language]
  const isPaused = (chat: string) => (db.conversation(chat)?.paused_until ?? 0) > Date.now()

  function serves(chat: string) {
    const s = db.settings()
    // In test mode the list wins, even if it includes the alert number: solo testers use the same one for both.
    if (s.mode === 'test') return s.testNumbers.some((n) => normalize(n) === normalize(chat))
    if (s.teamNumber && normalize(s.teamNumber) === normalize(chat)) return false
    return s.mode === 'on'
  }

  async function withSlot<T>(f: () => Promise<T>) {
    if (active >= MAX_CONCURRENT) await new Promise<void>((ok) => queue.push(ok))
    else active++
    try {
      return await f()
    } finally {
      const next = queue.shift()
      if (next) next()
      else active--
    }
  }

  function schedule(chat: string) {
    clearTimeout(timers.get(chat))
    timers.set(chat, setTimeout(() => {
      timers.delete(chat)
      handle(chat).catch((e) => console.error(`[${chat}]`, e))
    }, waitMs))
  }

  async function handOff(chat: string, reason: string) {
    db.pause(chat, Date.now() + pauseHours * HOUR, reason)
    const { teamNumber } = db.settings()
    if (!teamNumber) return
    const name = db.conversation(chat)?.name || texts().customer
    const id = channel.newId()
    alerts.add(id)
    await channel.notify(teamNumber, texts().alert(`${name} (${chat})`, reason), id)
      .catch((e) => console.error('Could not alert the team:', e))
  }

  async function handle(chat: string) {
    if (busy.has(chat) || isPaused(chat) || !serves(chat)) return
    busy.add(chat)
    let last: string | undefined
    try {
      if (db.repliesSince(chat, Date.now() - HOUR) >= MAX_PER_HOUR) {
        return await handOff(chat, texts().tooMany)
      }
      const history = db.history(chat)
      last = history.at(-1)?.id
      const jid = db.conversation(chat)!.jid
      channel.typing(jid).catch(() => {})

      const r = await withSlot(() => respond(history, chat))

      // The team may have replied, or the bot may have been turned off, while Claude was thinking.
      if (isPaused(chat) || !serves(chat)) return

      const text = r.reply.trim()
      if (text) {
        // Save before sending: the echo of this message must not look like a reply from the team.
        const id = channel.newId()
        db.save({ id, chat, author: 'bot', text, sent_at: Date.now() })
        try {
          await channel.send(jid, text, id)
        } catch (e) {
          db.remove(id)
          throw e
        }
      }
      if (r.handoff || !text) await handOff(chat, r.reason || texts().noAnswer)
    } catch (e) {
      console.error(`[${chat}] failed to reply:`, e)
      await handOff(chat, texts().failed)
    } finally {
      busy.delete(chat)
      // The customer wrote again while Claude was thinking: reply in a new round.
      const history = db.history(chat)
      const seen = history.findIndex((m) => m.id === last)
      if (last && history.slice(seen + 1).some((m) => m.author === 'customer')) schedule(chat)
    }
  }

  return {
    handOff,
    /** A person replies from the dashboard. Trying to send already takes over the conversation. */
    async sendAsTeam(chat: string, text: string) {
      const conversation = db.conversation(chat)
      if (!conversation) throw new Error('Conversation not found')
      clearTimeout(timers.get(chat))
      timers.delete(chat)
      db.pause(chat, Math.max(Date.now() + pauseHours * HOUR, conversation.paused_until), '')
      // Save before sending, so the echo is recognized as already stored.
      const id = channel.newId()
      db.save({ id, chat, author: 'team', text, sent_at: Date.now() })
      try {
        await channel.send(conversation.jid, text, id)
      } catch (e) {
        db.remove(id)
        throw e
      }
    },
    receive(m: Incoming) {
      if (alerts.delete(m.id)) return // echo of an alert sent by the bot itself
      // Conversations the bot doesn't serve aren't stored either.
      if (!serves(m.chat)) return
      db.touch(m.chat, m.jid, m.name)
      if (!db.save(m)) return
      if (m.author === 'team') {
        clearTimeout(timers.get(m.chat))
        timers.delete(m.chat)
        const until = Math.max(m.sent_at + pauseHours * HOUR, db.conversation(m.chat)!.paused_until)
        db.pause(m.chat, until, '')
        return
      }
      if (Date.now() - m.sent_at > MAX_AGE || isPaused(m.chat)) return
      schedule(m.chat)
    },
    /** On connect: picks up customers who were recently left without a reply. */
    resume() {
      for (const c of db.list()) {
        if (c.last_author === 'customer' && Date.now() - c.sent_at < MAX_AGE && !timers.has(c.chat)) schedule(c.chat)
      }
    },
    stop() {
      for (const t of timers.values()) clearTimeout(t)
      timers.clear()
    },
  }
}

export type Assistant = ReturnType<typeof createAssistant>
