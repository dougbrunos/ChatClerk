import { useEffect, useState, type FormEvent } from 'react'
import { MessageList } from '@/components/message-list.tsx'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api, type Conversation, type Message, type Settings, type State } from '@/lib/api.ts'
import { useText, type Text } from '@/lib/i18n.ts'
import { useAttempt } from '@/lib/use-attempt.ts'
import { cn } from '@/lib/utils'

const EMPTY: Record<Settings['mode'], Text> = {
  off: 'The bot is off. In Settings, choose Test or On.',
  test: 'In test mode, only messages sent by the test numbers to the connected number appear here.',
  on: 'Messages that arrive from now on appear here.',
}
const isPaused = (c: Conversation) => c.paused_until > Date.now()

export function Conversations({ state, refresh }: { state: State; refresh: () => Promise<void> }) {
  const { t, media } = useText()
  const [chat, setChat] = useState<string>()
  const [drafts, setDrafts] = useState<Record<string, string>>({}) // one per conversation, so switching never loses text
  const { conversations, settings, qr } = state
  const selected = conversations.find((c) => c.chat === chat)

  const statusOf = (c: Conversation): Text => isPaused(c)
    ? (c.reason ? 'Needs assistance' : 'Team is handling it')
    : settings.mode === 'off' ? 'Bot is off' : 'Bot is handling it'

  return (
    <div className="flex flex-col gap-4">
      {qr && (
        <Card>
          <CardHeader>
            <CardTitle>{t('Connect WhatsApp')}</CardTitle>
            <CardDescription>{t("On your phone: WhatsApp › Linked devices › Link a device. Use a separate number, never your company's main one.")}</CardDescription>
          </CardHeader>
          <CardContent><img src={qr} width={280} height={280} alt={t('QR code to connect WhatsApp')} className="rounded-lg bg-white" /></CardContent>
        </Card>
      )}
      {!conversations.length ? (
        <Card><CardContent className="text-muted-foreground">{t('No conversations yet.')} {t(EMPTY[settings.mode])}</CardContent></Card>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-[20rem_minmax(0,1fr)]">
          <ul aria-label={t('Conversations')} className="-m-1 flex max-h-[40vh] flex-col gap-1.5 overflow-y-auto p-1 md:max-h-[75vh]">
            {conversations.map((c) => (
              <li key={c.chat}>
                <Button variant="outline" aria-pressed={c.chat === chat} onClick={() => setChat(c.chat)}
                  className={cn('h-auto w-full flex-col items-stretch gap-1 px-3 py-2 text-left', c.chat === chat && 'border-primary dark:border-primary')}>
                  <span className="truncate">{c.name || c.chat}</span>
                  <span className="truncate font-normal text-muted-foreground">{media(c.last_text)}</span>
                  <Badge variant={isPaused(c) && c.reason ? 'destructive' : 'secondary'}>{t(statusOf(c))}</Badge>
                </Button>
              </li>
            ))}
          </ul>
          {selected
            ? <Thread key={selected.chat} conversation={selected} refresh={refresh}
                draft={drafts[selected.chat] ?? ''} setDraft={(text) => setDrafts((all) => ({ ...all, [selected.chat]: text }))} />
            : <Card><CardContent className="text-muted-foreground">{t('Choose a conversation.')}</CardContent></Card>}
        </div>
      )}
    </div>
  )
}

type ThreadProps = { conversation: Conversation; refresh: () => Promise<void>; draft: string; setDraft: (text: string) => void }

function Thread({ conversation: c, refresh, draft, setDraft }: ThreadProps) {
  const { t } = useText()
  const attempt = useAttempt()
  const [messages, setMessages] = useState<Message[]>([])
  const [sending, setSending] = useState(false)
  const paused = isPaused(c)

  useEffect(() => {
    let current = true
    void attempt(async () => {
      const next = await api.messages(c.chat)
      if (current) setMessages(next)
    })
    return () => { current = false }
  }, [c.chat, c.sent_at, c.last_text, c.paused_until])

  async function send(e?: FormEvent) {
    e?.preventDefault()
    const text = draft.trim()
    if (!text || sending) return
    setSending(true)
    await attempt(async () => {
      await api.send(c.chat, text)
      setDraft('')
    })
    await refresh() // even a failed attempt takes over the conversation
    setSending(false)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>{c.name || c.chat}</h2></CardTitle>
        {c.name && <CardDescription>{c.chat}</CardDescription>}
        <CardAction>
          <Button variant="outline" onClick={() => attempt(async () => { await (paused ? api.resume(c.chat) : api.pause(c.chat)); await refresh() })}>
            {paused ? t('Return to bot') : t('Take over conversation')}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {paused && c.reason && <p className="font-medium text-destructive">{t('Reason')}: {c.reason}</p>}
        <MessageList messages={messages} role="region" aria-label={t('Messages')} />
        <form onSubmit={send} className="grid gap-2">
          <Label htmlFor="reply">{t('Reply to the customer')}</Label>
          <div className="flex items-end gap-2">
            <Textarea id="reply" rows={1} maxLength={4000} readOnly={sending} className="max-h-40 min-h-8 py-1.5" value={draft} onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // Enter sends and Shift+Enter breaks the line, as in WhatsApp Web. Touch keyboards have no Shift+Enter.
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || matchMedia('(pointer: coarse)').matches) return
                e.preventDefault()
                void send()
              }} />
            <Button type="submit" disabled={sending || !draft.trim()}>{sending ? t('Sending…') : t('Send')}</Button>
          </div>
        </form>
      </CardContent>
      <CardFooter className="text-muted-foreground">{t('When you reply, here or from your phone, the bot stays quiet in this conversation for 12 hours.')}</CardFooter>
    </Card>
  )
}
