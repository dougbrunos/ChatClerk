import {
  DisconnectReason, downloadMediaMessage, extractMessageContent, generateMessageIDV2, isLidUser, isPnUser, jidDecode,
  jidNormalizedUser, makeWASocket, useMultiFileAuthState, type WAMessage, type WASocket,
} from 'baileys'
import { rmSync } from 'node:fs'
import { pino } from 'pino'
import type { Channel, Incoming, Media } from './assistant.ts'

export type State = { connection: 'connecting' | 'qr' | 'connected' | 'replaced'; qr?: string; number?: string }

const MEDIA: Record<string, string> = {
  audioMessage: '[audio]', stickerMessage: '[sticker]', locationMessage: '[location]',
  contactMessage: '[contact]', contactsArrayMessage: '[contacts]',
}

const MAX_MEDIA = 3_500_000 // bytes; Claude takes images of up to 5 MB once encoded

/** Images Claude can see, and audio. */
export function mediaOf(msg: Pick<WAMessage, 'message'>): Omit<Media, 'load'> | undefined {
  const c = extractMessageContent(msg.message)
  const file = c?.imageMessage ?? c?.audioMessage
  if (!file || Number(file.fileLength ?? 0) > MAX_MEDIA) return
  const mime = file.mimetype ?? ''
  if (c?.audioMessage) return { type: 'audio', mime }
  if (/^image\/(jpeg|png|gif|webp)$/.test(mime)) return { type: 'image', mime }
}

/** Readable text of the message, or undefined for anything that isn't conversation (reaction, edit, poll...). */
export function textOf(msg: Pick<WAMessage, 'message'>): string | undefined {
  const c = extractMessageContent(msg.message)
  if (!c) return
  const text = c.conversation || c.extendedTextMessage?.text ||
    c.buttonsResponseMessage?.selectedDisplayText || c.listResponseMessage?.title
  if (text) return text.slice(0, 4000)
  const withCaption = (type: string, caption?: string | null) => `[${type}] ${caption ?? ''}`.trim().slice(0, 4000)
  if (c.imageMessage) return withCaption('image', c.imageMessage.caption)
  if (c.videoMessage) return withCaption('video', c.videoMessage.caption)
  if (c.documentMessage) return withCaption('document', c.documentMessage.caption || c.documentMessage.fileName)
  for (const [type, label] of Object.entries(MEDIA)) if (c[type as keyof typeof c]) return label
}

export function createWhatsApp(
  folder: string,
  on: { message(m: Incoming): void; connected(): void; sentText(id: string): string | undefined },
) {
  const logger = pino({ level: process.env.LOG_BAILEYS ?? 'silent' })
  let sock: WASocket | undefined
  let state: State = { connection: 'connecting' }
  let attempts = 0
  let closed = false

  async function translate(s: WASocket, m: WAMessage): Promise<Incoming | undefined> {
    const jid = m.key.remoteJid
    // Individual conversations only: no groups, status, channels or lists.
    if (!jid || !m.key.id || !(isPnUser(jid) || isLidUser(jid))) return
    const text = textOf(m)
    if (!text) return
    // WhatsApp may identify the same person by phone number or by LID; conversations use the phone number.
    const pn = [jid, m.key.remoteJidAlt].find((j) => isPnUser(j ?? undefined)) ??
      (await s.signalRepository.lidMapping.getPNForLID(jid))
    const media = m.key.fromMe ? undefined : mediaOf(m)
    return {
      id: m.key.id,
      chat: jidDecode(pn ?? undefined)?.user ?? jid,
      jid: jidNormalizedUser(jid),
      name: m.key.fromMe ? undefined : (m.pushName ?? undefined),
      author: m.key.fromMe ? 'team' : 'customer',
      text,
      sent_at: Number(m.messageTimestamp ?? 0) * 1000 || Date.now(),
      media: media && {
        ...media,
        load: () => downloadMediaMessage(m, 'buffer', { options: { signal: AbortSignal.timeout(30_000) } }, { logger, reuploadRequest: s.updateMediaMessage }),
      },
    }
  }

  async function connect() {
    if (closed) return
    // ponytail: credentials in files, fine for one number; many numbers call for a database.
    const { state: auth, saveCreds } = await useMultiFileAuthState(folder)
    const s = makeWASocket({
      auth,
      logger,
      markOnlineOnConnect: false, // the phone keeps getting notifications
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      getMessage: async ({ id }) => {
        const text = id ? on.sentText(id) : undefined
        return text ? { conversation: text } : undefined
      },
    })
    sock = s
    s.ev.on('creds.update', saveCreds)

    s.ev.on('messages.upsert', async ({ messages }) => {
      for (const m of messages) {
        try {
          const incoming = await translate(s, m)
          if (incoming) on.message(incoming)
        } catch (error) {
          console.error('Message ignored after an error:', error)
        }
      }
    })

    s.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
      if (qr) state = { connection: 'qr', qr }
      if (connection === 'open') {
        attempts = 0
        state = { connection: 'connected', number: jidDecode(s.user?.id)?.user }
        console.log('WhatsApp connected.')
        on.connected()
      }
      if (connection !== 'close') return
      const code = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode
      console.log(`WhatsApp disconnected (${code ?? 'no code'}).`)
      if (code === DisconnectReason.connectionReplaced) {
        // Another instance uses the same session: retrying would make them kick each other out forever.
        state = { connection: 'replaced' }
        return
      }
      state = { connection: 'connecting' }
      if (code === DisconnectReason.loggedOut) rmSync(folder, { recursive: true, force: true })
      const delay = code === DisconnectReason.restartRequired ? 0 : Math.min(2000 * 2 ** attempts++, 60_000)
      setTimeout(start, delay)
    })
  }

  function start() {
    connect().catch((e) => {
      console.error('Failed to connect:', e)
      setTimeout(start, Math.min(2000 * 2 ** attempts++, 60_000))
    })
  }

  function ready() {
    if (!sock || state.connection !== 'connected') throw new Error('WhatsApp disconnected')
    return sock
  }

  const channel: Channel = {
    newId: () => generateMessageIDV2(sock?.user?.id),
    async send(jid, text, id) {
      await ready().sendMessage(jid, { text }, { messageId: id })
    },
    async typing(jid) {
      await ready().sendPresenceUpdate('composing', jid)
    },
    async notify(number, text, id) {
      const s = ready()
      const [found] = (await s.onWhatsApp(number.replace(/\D/g, ''))) ?? []
      if (!found?.exists) throw new Error('the team number is not on WhatsApp')
      await s.sendMessage(found.jid, { text }, { messageId: id })
    },
  }

  return {
    channel,
    start,
    state: () => state,
    async logout() {
      await ready().logout()
    },
    close() {
      closed = true
      sock?.end(undefined)
    },
  }
}

export type WhatsApp = ReturnType<typeof createWhatsApp>
