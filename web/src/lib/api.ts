import type { Attachment } from './attachment.ts'
import type { Reply } from '../../../src/assistant.ts'
import type { Account, Database, Gap, Group, Message, Settings } from '../../../src/database.ts'
import type { Rates } from '../../../src/rates.ts'
import type { State as WhatsAppState } from '../../../src/whatsapp.ts'

export { CURRENCIES, type Currency } from '../../../src/rates.ts'
export { MODELS, isGemini } from '../../../src/models.ts'
export type { Account, Gap, Group, Message, Settings }
export type Conversation = ReturnType<Database['list']>[number]
export const isPaused = (c: Conversation) => c.paused_until > Date.now()
/** Until someone replies or returns it to the bot, even if the pause has ended. */
export const needsHelp = (c: Conversation) => !!c.reason
export type State = WhatsAppState & { account: Account; settings: Settings; geminiKey: boolean; conversations: Conversation[] }
export const groupOf = (c: Conversation, state: State) => state.settings.groups.find((g) => g.id === c.group_id)
export const isMember = (state: State) => state.settings.groups.some((g) => g.members.includes(state.account.id))
/** In one of my groups, or I took it over. */
export const isMine = (c: Conversation, state: State) =>
  !!groupOf(c, state)?.members.includes(state.account.id) || (!!c.handler && c.handler === state.account.id && isPaused(c))
/** Worth alerting me: mine, or nobody's in particular. People in no group hear about everything. */
export const concernsMe = (c: Conversation, state: State) => !isMember(state) || isMine(c, state) || !groupOf(c, state)?.members.length
export type Usage = ReturnType<Database['usageSince']> & { model: string; apiKey: boolean }
export type KnowledgeFile = { name: string; content: string }
export type RehearsalMessage = { author: 'customer' | 'bot'; text: string }

export class SignedOut extends Error {}

async function call<T = unknown>(method: string, route: string, data?: unknown): Promise<T> {
  const r = await fetch(`/api/${route}`, {
    method, headers: { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data),
  })
  const body = await r.json()
  if (r.status === 401) throw new SignedOut(body.error)
  if (!r.ok) throw new Error(body.error)
  return body
}

export const api = {
  signIn: (username: string, password: string) => call('POST', 'sign-in', { username, password }),
  signOut: () => call('POST', 'sign-out', {}),
  accounts: () => call<Account[]>('GET', 'accounts'),
  addAccount: (account: Omit<Account, 'id'> & { password: string }) => call('POST', 'account', account),
  editAccount: (account: Account & { password?: string }) => call('PUT', 'account', account),
  removeAccount: (id: number) => call('DELETE', 'account', { id }),
  state: () => call<State>('GET', 'state'),
  messages: (chat: string) => call<Message[]>('GET', `messages?chat=${encodeURIComponent(chat)}`),
  usage: (since: number, model?: string) => call<Usage>('GET', `usage?since=${since}${model ? `&model=${encodeURIComponent(model)}` : ''}`),
  rates: () => call<Rates>('GET', 'rates'),
  saveSettings: (settings: Settings) => call('PUT', 'settings', settings),
  send(chat: string, text: string, attachment?: Attachment) {
    if (!attachment) return call('POST', 'send', { chat, text })
    const { url: _, ...file } = attachment
    return call('POST', 'send', 'recording' in file ? { chat, text: '', ...file } : { chat, text, image: file })
  },
  pause: (chat: string) => call('POST', 'pause', { chat }),
  resume: (chat: string) => call('POST', 'resume', { chat }),
  setGroup: (chat: string, group: number) => call('POST', 'group', { chat, group }),
  forget: (chat: string) => call('POST', 'forget', { chat }),
  gaps: () => call<Gap[]>('GET', 'gaps'),
  removeGap: (id: number) => call('DELETE', 'gap', { id }),
  logout: () => call('POST', 'logout', {}),
  simulate: (history: RehearsalMessage[]) => call<Reply>('POST', 'simulate', { history }),
  files: () => call<KnowledgeFile[]>('GET', 'files'),
  saveFile: (file: KnowledgeFile) => call('PUT', 'file', file),
  removeFile: (name: string) => call('DELETE', 'file', { name }),
}
