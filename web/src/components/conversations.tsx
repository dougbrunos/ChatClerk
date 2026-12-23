import { ArrowLeftIcon, BotIcon, HeadsetIcon, MessagesSquareIcon, PowerOffIcon, SearchIcon, Trash2Icon, TriangleAlertIcon, UserIcon, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Bar } from '@/components/bar.tsx'
import { useConfirm } from '@/components/confirm.tsx'
import { Composer } from '@/components/composer.tsx'
import { Hex } from '@/components/hex.tsx'
import { MessageList } from '@/components/message-list.tsx'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api, groupOf, isMember, isMine, needsHelp, isPaused, type Conversation, type Message, type Settings, type State } from '@/lib/api.ts'
import { formatPhone, placeOf } from '@/lib/phone.ts'
import type { Attachment } from '@/lib/attachment.ts'
import { useText, type Text } from '@/lib/i18n.ts'
import { useAttempt } from '@/lib/use-attempt.ts'
import { cn } from '@/lib/utils'

const EMPTY: Record<Settings['mode'], Text> = {
  off: 'The bot is off. In Settings, choose Testing or On.',
  test: 'In test mode, only messages sent by the test numbers to the connected number appear here.',
  on: 'Messages that arrive from now on appear here.',
}
const STEPS: Text[] = ['Open WhatsApp on the phone', 'Tap Linked devices, then Link a device', 'Point the phone at this code']

/** Who is handling the conversation sets the color of its hexagon. */
const VIEWS = [['mine', 'Mine'], ['none', 'No group'], ['all', 'All']] as const
type Status = { text: Text; icon: LucideIcon; hex: string; line?: string }
const HELP: Status = { text: 'Needs assistance', icon: TriangleAlertIcon, hex: 'bg-destructive dark:text-black', line: 'font-medium text-destructive' }
const TEAM: Status = { text: 'Team is handling it', icon: HeadsetIcon, hex: 'bg-primary text-primary-foreground' }
const BOT: Status = { text: 'Bot is handling it', icon: BotIcon, hex: 'bg-brand' }
const OFF: Status = { text: 'Bot is off', icon: PowerOffIcon, hex: 'bg-muted text-muted-foreground' }

export function Conversations({ state, refresh }: { state: State; refresh: () => Promise<void> }) {
  const { t, media, locale } = useText()
  const [chat, setChat] = useState<string>()
  const [drafts, setDrafts] = useState<Record<string, Draft>>({}) // one per conversation, so switching never loses text
  const { conversations, settings, qr } = state
  const [search, setSearch] = useState('')
  const [onlyHelp, setOnlyHelp] = useState(false)
  const { groups } = settings
  const [view, setView] = useState<(typeof VIEWS)[number][0]>(() => isMember(state) ? 'mine' : 'all')
  const inView = (c: Conversation, id: typeof view) => !groups.length || id === 'all' || (id === 'mine' ? isMine(c, state) : !groupOf(c, state))
  const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const digits = /^[\d\s()+-]+$/.test(search) ? search.replace(/\D/g, '') : ''
  // ponytail: looks at names, numbers and last messages of the 200 latest; search the database if people need the whole history.
  const shown = conversations.filter((c) => inView(c, view) && (!onlyHelp || needsHelp(c)) &&
    (plain(`${c.name} ${media(c.last_text)} ${groupOf(c, state)?.name ?? ''}`).includes(plain(search.trim())) || (!!digits && `${c.chat} ${formatPhone(c.chat).replace(/\D/g, '')}`.includes(digits))))
  const selected = conversations.find((c) => c.chat === chat)
  const mustConnect = !!qr
  useEffect(() => { if (mustConnect) setChat(undefined) }, [mustConnect]) // makes room for the code

  const statusOf = (c: Conversation) => needsHelp(c) ? HELP : isPaused(c) ? TEAM : settings.mode === 'off' ? OFF : BOT
  const when = (time: number) => new Date(time).toDateString() === new Date().toDateString()
    ? new Date(time).toLocaleTimeString(locale, { timeStyle: 'short' })
    : new Date(time).toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })

  if (!conversations.length) {
    return qr ? <Connect qr={qr} /> : <Empty title={t('No conversations yet.')} text={t(EMPTY[settings.mode])} />
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto md:grid md:grid-cols-[20rem_minmax(0,1fr)] md:overflow-hidden">
      <section className={cn('flex min-h-0 flex-col md:border-r', selected && 'hidden md:flex')}>
        <Bar title={t('Conversations')}>
          <Button variant="outline" size="lg" aria-pressed={onlyHelp} className="aria-pressed:border-destructive aria-pressed:bg-destructive/10 aria-pressed:text-destructive" onClick={() => setOnlyHelp(!onlyHelp)}>
            <TriangleAlertIcon />{t('Need help')}
          </Button>
        </Bar>
        <div className="relative shrink-0 px-3 pt-3">
          <SearchIcon aria-hidden className="absolute top-5.5 left-6 size-4 text-muted-foreground" />
          <Input type="search" className="h-9 pl-9" aria-label={t('Search conversations')} placeholder={t('Search conversations')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {groups.length > 0 && (
          <div role="group" aria-label={t('Show')} className="flex shrink-0 gap-1 px-3 pt-2">
            {VIEWS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}
                className="flex flex-auto items-center justify-center gap-1.5 rounded-lg px-2 whitespace-nowrap py-1.5 text-muted-foreground outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted aria-pressed:font-medium aria-pressed:text-foreground">
                {t(label)}<span className="text-xs tabular-nums">{conversations.filter((c) => inView(c, id)).length}</span>
              </button>
            ))}
          </div>
        )}
        {!shown.length && <p role="status" className="p-6 text-center text-muted-foreground">{t('No conversation found.')}</p>}
        <ul aria-label={t('Conversations')} className="min-h-0 flex-1 overflow-y-auto p-2">
          {shown.map((c) => {
            const status = statusOf(c)
            return (
              <li key={c.chat}>
                <button type="button" aria-pressed={c.chat === chat} onClick={() => setChat(c.chat)}
                  className="flex w-full items-center gap-3 rounded-xl p-2.5 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted">
                  <Hex className={status.hex}>{initials(c.name) || <UserIcon />}</Hex>
                  <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-0.5">
                    <span className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate font-medium">{c.name || formatPhone(c.chat)}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">{when(c.sent_at)}</span>
                    </span>
                    <span className="truncate text-xs text-muted-foreground empty:hidden">
                      {groupOf(c, state) && <span className="font-medium text-foreground">{groupOf(c, state)!.name}{placeOf(c.chat, locale, true) && ' · '}</span>}{placeOf(c.chat, locale, true)}
                    </span>
                    <span className="truncate text-muted-foreground">{media(c.last_text)}</span>
                    <span className={cn('flex items-center gap-1 text-xs text-muted-foreground', status.line)}>
                      <status.icon aria-hidden className="size-3.5 shrink-0" />
                      <span className="truncate">{status === TEAM && c.handler_name ? `${c.handler_name} ${t('is handling it')}` : t(status.text)}</span>
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>
      {selected
        ? <Thread key={selected.chat} conversation={selected} status={statusOf(selected)} refresh={refresh} close={() => setChat(undefined)} mustConnect={mustConnect} canDelete={state.account.role === 'admin'} groups={groups}
            draft={drafts[selected.chat] ?? { text: '' }} setDraft={(change) => setDrafts((all) => ({ ...all, [selected.chat]: { ...(all[selected.chat] ?? { text: '' }), ...change } }))} />
        : qr ? <Connect qr={qr} />
        : <div className="hidden md:block"><Empty title={t('Choose a conversation.')} text={t('You can read the history, reply and take over from the bot.')} /></div>}
    </div>
  )
}

const initials = (name: string) => (name.match(/\p{L}+/gu) ?? []).slice(0, 2).map((word) => word[0]!.toUpperCase()).join('')

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="grid h-full place-content-center justify-items-center gap-2 p-6 text-center">
      <Hex className="mb-2 size-16 bg-muted text-brand [&_svg]:size-7"><MessagesSquareIcon /></Hex>
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <p className="max-w-sm text-muted-foreground">{text}</p>
    </div>
  )
}

function Connect({ qr }: { qr: string }) {
  const { t } = useText()
  return (
    <div className="grid min-h-full place-content-center gap-8 p-6 lg:grid-cols-[auto_20rem] lg:items-center lg:gap-12">
      <img src={qr} width={280} height={280} alt={t('QR code to connect WhatsApp')} className="order-last w-full max-w-70 rounded-2xl border bg-white p-2 lg:order-none" />
      <div className="grid max-w-sm gap-5">
        <h2 className="text-2xl font-semibold tracking-tight">{t('Connect WhatsApp')}</h2>
        <ol className="grid gap-3">
          {STEPS.map((step, i) => (
            <li key={step} className="flex items-center gap-3"><Hex className="size-8 text-xs">{i + 1}</Hex>{t(step)}</li>
          ))}
        </ol>
        <p className="text-muted-foreground">{t("Use a separate number, never your company's main one.")}</p>
      </div>
    </div>
  )
}

type Draft = { text: string; attachment?: Attachment }
type ThreadProps = {
  conversation: Conversation; status: Status; refresh: () => Promise<void>; close: () => void; mustConnect: boolean; canDelete: boolean; groups: Settings['groups']
  draft: Draft; setDraft: (change: Partial<Draft>) => void
}

function Thread({ conversation: c, status, refresh, close, mustConnect, canDelete, groups, draft, setDraft }: ThreadProps) {
  const { t, locale } = useText()
  const attempt = useAttempt()
  const confirm = useConfirm()
  const [messages, setMessages] = useState<Message[]>([])
  const [sending, setSending] = useState(false)
  const withTeam = isPaused(c) || needsHelp(c)

  useEffect(() => {
    let current = true
    void attempt(async () => {
      const next = await api.messages(c.chat)
      if (current) setMessages(next)
    })
    return () => { current = false }
  }, [c.chat, c.sent_at, c.last_text, c.paused_until])

  const forget = () => attempt(async () => {
    if (!await confirm({
      title: 'Delete this conversation?', description: 'Messages, name and number are erased from ChatClerk for good. The conversation stays on WhatsApp.', action: 'Delete', destructive: true,
    })) return
    await api.forget(c.chat)
    setDraft({ text: '' })
    attach()
    await refresh()
  })

  function attach(attachment?: Attachment) {
    if (draft.attachment) URL.revokeObjectURL(draft.attachment.url)
    setDraft({ attachment })
  }

  async function send() {
    setSending(true)
    await attempt(async () => {
      const { text, attachment } = draft
      await api.send(c.chat, text.trim(), attachment)
      if (!attachment || 'image' in attachment) setDraft({ text: '' }) // voice has no caption: the text is still to be sent
      attach()
    })
    await refresh() // even a failed attempt takes over the conversation
    setSending(false)
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <Bar title={c.name || formatPhone(c.chat)} detail={[c.name && formatPhone(c.chat), placeOf(c.chat, locale)].filter(Boolean).join(', ')}
        before={<>
          <Button variant="ghost" size="icon-lg" aria-label={t('Back')} className={cn('-ml-2', !mustConnect && 'md:hidden')} onClick={close}><ArrowLeftIcon /></Button>
          <Hex className={cn('hidden sm:grid', status.hex)}><status.icon /></Hex>
        </>}>
        {canDelete && <Button variant="ghost" size="icon-lg" aria-label={t('Delete conversation')} title={t('Delete conversation')} onClick={forget}><Trash2Icon /></Button>}
        <Button variant={withTeam ? 'default' : 'outline'} size="lg" onClick={() => attempt(async () => { await (withTeam ? api.resume(c.chat) : api.pause(c.chat)); await refresh() })}>
          {withTeam ? t('Return to bot') : t('Take over')}
        </Button>
      </Bar>
      {groups.length > 0 && (
        <div className="flex shrink-0 items-center gap-2 border-b px-4 py-2 text-muted-foreground md:px-6">
          <label htmlFor="group">{t('Group')}</label>
          <Select value={String(groups.some((g) => g.id === c.group_id) ? c.group_id : 0)} onValueChange={(id) => attempt(async () => { await api.setGroup(c.chat, Number(id)); await refresh() })}>
            <SelectTrigger id="group" size="sm" className="max-w-60 text-foreground"><SelectValue /></SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="0">{t('No group')}</SelectItem>
              {groups.map((g) => <SelectItem key={g.id} value={String(g.id)}>{g.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {status === TEAM && c.handler_name && <span className="min-w-0 truncate">{c.handler_name} {t('is handling it')}</span>}
        </div>
      )}
      {needsHelp(c) && (
        <p className="flex shrink-0 gap-2 border-b bg-destructive/10 px-4 py-2.5 text-destructive md:px-6">
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" /><span><strong className="font-semibold">{t('Needs assistance')}:</strong> {c.reason}</span>
        </p>
      )}
      <MessageList messages={messages} role="region" aria-label={t('Messages')} />
      <Composer label={t('Reply to the customer')} value={draft.text} onChange={(text) => setDraft({ text })} onSend={send} busy={sending} attachment={draft.attachment} onAttach={attach}
        hint={sending ? t('Sending…') : t('When you reply, here or from your phone, the bot stays quiet in this conversation for 12 hours.')} />
    </section>
  )
}
