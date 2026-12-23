import { BotIcon, RotateCcwIcon, TriangleAlertIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { Bar } from '@/components/bar.tsx'
import { Composer } from '@/components/composer.tsx'
import { Hex } from '@/components/hex.tsx'
import { MessageList } from '@/components/message-list.tsx'
import { Button } from '@/components/ui/button'
import { api, type RehearsalMessage } from '@/lib/api.ts'
import { useText } from '@/lib/i18n.ts'
import { useAttempt } from '@/lib/use-attempt.ts'

export function Rehearsal() {
  const { t } = useText()
  const attempt = useAttempt()
  const [messages, setMessages] = useState<RehearsalMessage[]>([])
  const [handoff, setHandoff] = useState<{ reason: string }>()
  const [group, setGroup] = useState<string>()
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const round = useRef(0) // "Start over" makes a reply still on its way irrelevant

  async function send() {
    const text = question.trim()
    const current = round.current
    const history: RehearsalMessage[] = [...messages, { author: 'customer', text }]
    setMessages(history); setHandoff(undefined); setQuestion(''); setBusy(true)
    await attempt(async () => {
      try {
        const r = await api.simulate(history.slice(-30))
        if (current !== round.current) return
        if (r.reply) setMessages([...history, { author: 'bot', text: r.reply }])
        if (r.handoff) setHandoff(r)
        if (r.group) setGroup(r.group) // like on WhatsApp, it stays until another one suits better
      } catch (error) {
        if (current === round.current) { setMessages(messages); setQuestion(text) }
        throw error
      }
    })
    setBusy(false)
  }

  return (
    <div className="flex h-full flex-col">
      <Bar title={t('Test the bot')} detail={t('Nothing here goes to WhatsApp.')}>
        <Button variant="outline" size="lg" disabled={!messages.length} onClick={() => { round.current++; setMessages([]); setHandoff(undefined); setGroup(undefined) }}><RotateCcwIcon />{t('Start over')}</Button>
      </Bar>
      <MessageList messages={messages} role="log" aria-label={t('Messages')} footer={
        !messages.length ? (
          <div className="m-auto grid justify-items-center gap-2 text-center">
            <Hex className="mb-2 size-16 [&_svg]:size-7"><BotIcon /></Hex>
            <p className="text-lg font-semibold tracking-tight">{t('Write a message as if you were a customer.')}</p>
            <p className="max-w-sm text-muted-foreground">{t('The bot replies with what is in Knowledge, exactly as it would on WhatsApp.')}</p>
          </div>
        ) : <>
          {group && <p className="mt-3 text-center text-xs text-muted-foreground">{t('Group')}: {group}</p>}
          {handoff !== undefined && <p className="mt-3 flex gap-2 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-destructive">
            <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" /><span><strong className="font-semibold">{t('Would call the team')}:</strong> {handoff.reason}</span>
          </p>}
        </>} />
      <Composer label={t('Customer message')} value={question} onChange={setQuestion} onSend={send} busy={busy}
        hint={busy ? t('Replying…') : t('Tests also use the AI and count in Usage.')} />
    </div>
  )
}
