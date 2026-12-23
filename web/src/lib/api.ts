import type { Reply } from '../../../src/assistant.ts'
import type { Database, Message, Settings } from '../../../src/database.ts'
import type { State as WhatsAppState } from '../../../src/whatsapp.ts'

export type { Message, Settings }
export type Conversation = ReturnType<Database['list']>[number]
export const isPaused = (c: Conversation) => c.paused_until > Date.now()
export const needsHelp = (c: Conversation) => isPaused(c) && !!c.reason
export type State = WhatsAppState & { settings: Settings; conversations: Conversation[] }
export type Usage = ReturnType<Database['usageSince']> & { apiKey: boolean }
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
  usage: (since: number) => call<Usage>('GET', `usage?since=${since}`),
  saveSettings: (settings: Settings) => call('PUT', 'settings', settings),
  send: (chat: string, text: string) => call('POST', 'send', { chat, text }),
  pause: (chat: string) => call('POST', 'pause', { chat }),
  resume: (chat: string) => call('POST', 'resume', { chat }),
  logout: () => call('POST', 'logout', {}),
  simulate: (history: RehearsalMessage[]) => call<Reply>('POST', 'simulate', { history }),
  files: () => call<KnowledgeFile[]>('GET', 'files'),
  saveFile: (file: KnowledgeFile) => call('PUT', 'file', file),
}
