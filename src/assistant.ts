import type { Account, Author, Database, Message } from './database.ts'
import { VOICE, type MediaStore } from './media.ts'
import type { Transcriber } from './transcribe.ts'

/** `missing` is the question the knowledge doesn't answer, if that was the problem. `group` is the name of the one that suits the conversation. */
export type Reply = { reply: string; handoff: boolean; reason: string; missing?: string; group?: string }
export type Image = { mime: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'; data: string }
type Turn = Pick<Message, 'author' | 'text'> & { image?: Image }
/** Without a chat, it is a test from the dashboard. */
export type Responder = (history: Turn[], chat?: string) => Promise<Reply>
export type Incoming = Message & { jid: string; name?: string; author: Exclude<Author, 'bot'>; load?: () => Promise<Buffer> }
/** What the team attaches in the dashboard. The voice is already in WhatsApp's format. */
export type Attachment = { image: Buffer; thumbnail: string; width: number; height: number } | { voice: Buffer }
export type Channel = {
  newId(): string
  send(jid: string, text: string, id: string, attachment?: Attachment): Promise<void>
  typing(jid: string): Promise<void>
  notify(number: string, text: string, id: string): Promise<void>
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** Older messages (ChatClerk was offline) are kept in the history but left to the team. */
const MAX_AGE = 10 * MINUTE
const MAX_PER_HOUR = 20
const MAX_CONCURRENT = 2
const MAX_IMAGES = 3
/** Bytes the bot opens. The AI takes images of up to 5 MB once encoded; longer audio takes too long to transcribe. */
const MAX_OPEN = 3_500_000
const READABLE = /^image\/(jpeg|png|gif|webp)$/

/** What the team reads. Customers get the AI's reply, in their own language. */
const TEXTS = {
  pt: {
    customer: 'Cliente', tooMany: 'muitas mensagens em uma hora', noAnswer: 'o robô não soube responder', failed: 'falha ao responder',
    limit: 'limite diário de gasto atingido', missed: 'escreveu enquanto o ChatClerk estava desligado',
    missedAlert: (n: number) => `ChatClerk: ${n === 1 ? '1 conversa ficou' : `${n} conversas ficaram`} sem resposta enquanto o ChatClerk estava desligado. Veja no painel.`,
    alert: (who: string, reason: string) => `ChatClerk: ${who} precisa de atendimento.\nMotivo: ${reason}`,
  },
  en: {
    customer: 'Customer', tooMany: 'too many messages in one hour', noAnswer: "the bot didn't know how to reply", failed: 'failed to reply',
    limit: 'daily spending limit reached', missed: 'wrote while ChatClerk was off',
    missedAlert: (n: number) => `ChatClerk: ${n === 1 ? '1 conversation was' : `${n} conversations were`} left without a reply while ChatClerk was off. See the dashboard.`,
    alert: (who: string, reason: string) => `ChatClerk: ${who} needs assistance.\nReason: ${reason}`,
  },
}

/** Digits only and, in Brazil, without the ninth digit: WhatsApp uses both forms for the same phone. */
export function normalize(number: string) {
  return number.replace(/\D/g, '').replace(/^(55\d{2})9(\d{8})$/, '$1$2')
}

/** What the customer receives when someone replies from the dashboard: their name in bold, then the text. */
export const signed = (text: string, sender = '') => !sender ? text : text ? `*${sender}* : ${text}` : `*${sender}*`

export function createAssistant(
  db: Database,
  respond: Responder,
  channel: Channel,
  store: MediaStore,
  { waitMs = 6000, pauseHours = 12, transcribe }: { waitMs?: number; pauseHours?: number; transcribe?: Transcriber } = {},
) {
  const timers = new Map<string, NodeJS.Timeout>()
  const busy = new Set<string>()
  const queue: (() => void)[] = []
  const alerts = new Set<string>()
  const missed = new Set<string>()
  let missedTimer: NodeJS.Timeout | undefined
  const downloads = new Map<string, Promise<void>>()
  const transcribed = new Set<string>() // including the ones with nothing to hear
  let active = 0

  const texts = () => TEXTS[db.settings().language]
  const isPaused = (chat: string) => (db.conversation(chat)?.paused_until ?? 0) > Date.now()

  function serves(chat: string) {
    const s = db.settings()
    // In test mode the list wins, even if it includes the alert number: solo testers use the same one for both.
    if (s.mode === 'test') return s.testNumbers.some((n) => normalize(n) === normalize(chat))
    if ([s.teamNumber, ...s.groups.map((g) => g.number)].some((n) => n && normalize(n) === normalize(chat))) return false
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
    const conversation = db.conversation(chat)
    if (!conversation) return // erased in the meantime
    db.pause(chat, Date.now() + pauseHours * HOUR, reason)
    await alertTeam(texts().alert(`${conversation.name || texts().customer} (${chat})`, reason), conversation.group_id)
  }

  /** Alerts this group; if it has no number, or if that fails, the team number. */
  async function alertTeam(text: string, group?: number) {
    const { teamNumber, groups } = db.settings()
    const number = groups.find((g) => g.id === group)?.number
    for (const to of new Set([number, teamNumber])) {
      if (!to) continue
      const id = channel.newId()
      alerts.add(id)
      try {
        return await channel.notify(to, text, id)
      } catch (e) {
        console.error('Could not alert the team:', e)
      }
    }
  }

  /** The customer wrote while ChatClerk was off: too late for the bot, so the team must know. One alert for all of them. */
  function flagMissed(chat: string) {
    if (db.conversation(chat)!.reason || db.history(chat, 1)[0]!.author !== 'customer') return
    db.pause(chat, 0, texts().missed)
    missed.add(chat)
    clearTimeout(missedTimer)
    missedTimer = setTimeout(() => {
      const waiting = [...missed].filter((c) => db.conversation(c)?.reason).length
      missed.clear()
      if (waiting) void alertTeam(texts().missedAlert(waiting))
    }, waitMs)
  }

  /** Kept even when the bot stays quiet, so the team can see it in the dashboard. */
  function download(m: Incoming) {
    downloads.set(m.id, m.load!().then((data) => {
      if (db.message(m.id)) store.save(m.id, data) // the conversation may have been erased in the meantime
    }).catch((e) => {
      console.error('Could not download media:', e)
      db.dropMedia(m.id)
    }).finally(() => downloads.delete(m.id)))
  }

  async function file(id: string) {
    await downloads.get(id)
    return store.read(id)
  }

  /** Adds the images, and turns audio into text when there is a transcription service. */
  async function openMedia(history: Message[]): Promise<Turn[]> {
    const received = history.filter((m) => m.author === 'customer' && m.media)
    const images = received.filter((m) => READABLE.test(m.media!)).slice(-MAX_IMAGES)
    const audio = received.filter((m) => transcribe && m.media!.startsWith('audio/') && m.text === '[audio]' && !transcribed.has(m.id))
    return Promise.all(history.map(async (m) => {
      if (!images.includes(m) && !audio.includes(m)) return m
      const data = await file(m.id)
      if (!data || data.length > MAX_OPEN) return m
      if (images.includes(m)) return { ...m, image: { mime: m.media as Image['mime'], data: data.toString('base64') } }
      transcribed.add(m.id)
      try {
        const text = `${m.text} ${await transcribe!(data, m.media!)}`.trim().slice(0, 4000)
        db.setText(m.id, text)
        return { ...m, text }
      } catch (e) {
        console.error('Could not transcribe:', e)
        return m
      }
    }))
  }

  async function handle(chat: string) {
    if (busy.has(chat) || isPaused(chat) || !serves(chat)) return
    busy.add(chat)
    let last: string | undefined
    try {
      if (db.repliesSince(chat, Date.now() - HOUR) >= MAX_PER_HOUR) {
        return await handOff(chat, texts().tooMany)
      }
      const { dailyLimit } = db.settings()
      if (dailyLimit) {
        // The last 24 hours, not the calendar day: the server may be in another time zone.
        const { customers, tests } = db.usageSince(Date.now() - 24 * HOUR)
        if (customers.cost + tests.cost >= dailyLimit) return await handOff(chat, texts().limit)
      }
      const history = db.history(chat)
      last = history.at(-1)?.id
      const jid = db.conversation(chat)!.jid
      channel.typing(jid).catch(() => {})

      const r = await withSlot(async () => respond(await openMedia(history), chat))

      if (r.missing?.trim()) db.addGap(r.missing.trim().slice(0, 200))
      const group = db.settings().groups.find((g) => g.name === r.group)
      if (group) db.setGroup(chat, group.id)
      // The team may have replied, or the bot may have been turned off, while the AI was thinking.
      if (!db.conversation(chat) || isPaused(chat) || !serves(chat)) return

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
      // The bot has now read and answered what was missed. Other reasons wait for a person.
      else if ([TEXTS.pt.missed, TEXTS.en.missed].includes(db.conversation(chat)!.reason)) db.pause(chat, 0, '')
    } catch (e) {
      console.error(`[${chat}] failed to reply:`, e)
      await handOff(chat, texts().failed)
    } finally {
      busy.delete(chat)
      // The customer wrote again while the AI was thinking: reply in a new round.
      const history = db.history(chat)
      const seen = history.findIndex((m) => m.id === last)
      if (last && history.slice(seen + 1).some((m) => m.author === 'customer')) schedule(chat)
    }
  }

  return {
    /** A person replies from the dashboard. Trying to send already takes over the conversation. */
    async sendAsTeam(chat: string, text: string, attachment?: Attachment, by: Pick<Account, 'id' | 'name'> = { id: 0, name: '' }) {
      const conversation = db.conversation(chat)
      if (!conversation) throw new Error('Conversation not found')
      clearTimeout(timers.get(chat))
      timers.delete(chat)
      db.pause(chat, Math.max(Date.now() + pauseHours * HOUR, conversation.paused_until), '', by.id)
      // Save before sending, so the echo is recognized as already stored.
      const id = channel.newId()
      const voice = attachment && 'voice' in attachment
      db.save({
        id, chat, sender: by.name, author: 'team', sent_at: Date.now(),
        text: voice ? '[audio]' : attachment ? `[image] ${text}`.trim() : text,
        media: voice ? VOICE : attachment ? 'image/jpeg' : '',
      })
      try {
        if (attachment) store.save(id, 'voice' in attachment ? attachment.voice : attachment.image)
        await channel.send(conversation.jid, voice ? '' : signed(text, by.name), id, attachment) // voice messages can't carry text
      } catch (e) {
        db.remove(id)
        store.remove(id)
        throw e
      }
    },
    /** The image or audio of a message, waiting for it if it is still arriving. */
    file,
    /** Erases everything stored about a conversation. */
    forget(chat: string) {
      clearTimeout(timers.get(chat))
      timers.delete(chat)
      for (const m of db.history(chat, -1)) store.remove(m.id)
      db.forget(chat)
    },
    receive(m: Incoming) {
      if (alerts.delete(m.id)) return // echo of an alert sent by the bot itself
      // Conversations the bot doesn't serve aren't stored either.
      if (!serves(m.chat)) return
      db.touch(m.chat, m.jid, m.name)
      if (!db.save(m)) return
      if (m.load) download(m)
      if (m.author === 'team') {
        clearTimeout(timers.get(m.chat))
        timers.delete(m.chat)
        const until = Math.max(m.sent_at + pauseHours * HOUR, db.conversation(m.chat)!.paused_until)
        db.pause(m.chat, until, '')
        return
      }
      if (isPaused(m.chat)) return
      if (Date.now() - m.sent_at > MAX_AGE) return flagMissed(m.chat)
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
      clearTimeout(missedTimer)
    },
  }
}

export type Assistant = ReturnType<typeof createAssistant>
