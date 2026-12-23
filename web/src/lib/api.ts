import type { Attachment } from './attachment.ts'
import type { Reply } from '../../../src/assistant.ts'
import type { Contact, Database, Gap, Message, Settings } from '../../../src/database.ts'
import type { State as WhatsAppState } from '../../../src/whatsapp.ts'

export { MODELS, isGemini } from '../../../src/models.ts'
export type { Contact, Gap, Message, Settings }
export type Conversation = ReturnType<Database['list']>[number]
export const isPaused = (c: Conversation) => c.paused_until > Date.now()
/** Until someone replies or returns it to the bot, even if the pause has ended. */
export const needsHelp = (c: Conversation) => !!c.reason
export type State = WhatsAppState & { settings: Settings; geminiKey: boolean; conversations: Conversation[] }
export type Usage = ReturnType<Database['usageSince']> & { model: string; apiKey: boolean }
export type KnowledgeFile = { name: string; content: string }
export type RehearsalMessage = { author: 'customer' | 'bot'; text: string }

async function call<T = unknown>(method: string, route: string, data?: unknown): Promise<T> {
  const r = await fetch(`/api/${route}`, {
    method, headers: { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data),
  })
  const body = await r.json()
  if (!r.ok) throw new Error(body.error)
  return body
}

export const api = {
  state: () => call<State>('GET', 'state'),
  messages: (chat: string) => call<Message[]>('GET', `messages?chat=${encodeURIComponent(chat)}`),
  usage: (since: number, model?: string) => call<Usage>('GET', `usage?since=${since}${model ? `&model=${encodeURIComponent(model)}` : ''}`),
  saveSettings: (settings: Settings) => call('PUT', 'settings', settings),
  send(chat: string, text: string, attachment?: Attachment) {
    if (!attachment) return call('POST', 'send', { chat, text })
    const { url: _, ...file } = attachment
    return call('POST', 'send', 'recording' in file ? { chat, text: '', ...file } : { chat, text, image: file })
  },
  pause: (chat: string) => call('POST', 'pause', { chat }),
  resume: (chat: string) => call('POST', 'resume', { chat }),
  forget: (chat: string) => call('POST', 'forget', { chat }),
  gaps: () => call<Gap[]>('GET', 'gaps'),
  removeGap: (id: number) => call('DELETE', 'gap', { id }),
  logout: () => call('POST', 'logout', {}),
  simulate: (history: RehearsalMessage[]) => call<Reply>('POST', 'simulate', { history }),
  files: () => call<KnowledgeFile[]>('GET', 'files'),
  saveFile: (file: KnowledgeFile) => call('PUT', 'file', file),
  removeFile: (name: string) => call('DELETE', 'file', { name }),
}
