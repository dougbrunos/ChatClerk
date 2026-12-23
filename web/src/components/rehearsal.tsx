import { useRef, useState, type FormEvent } from 'react'
import { MessageList } from '@/components/message-list.tsx'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, type RehearsalMessage } from '@/lib/api.ts'
import { useText } from '@/lib/i18n.ts'
import { useAttempt } from '@/lib/use-attempt.ts'

export function Rehearsal() {
  const { t } = useText()
  const attempt = useAttempt()
  const [messages, setMessages] = useState<RehearsalMessage[]>([])
  const [handoff, setHandoff] = useState<string>()
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const round = useRef(0) // "Start over" makes a reply still on its way irrelevant

  async function send(e: FormEvent) {
    e.preventDefault()
    const text = question.trim()
    if (!text || busy) return
    const current = round.current
    const history: RehearsalMessage[] = [...messages, { author: 'customer', text }]
    setMessages(history); setHandoff(undefined); setQuestion(''); setBusy(true)
    await attempt(async () => {
      try {
        const r = await api.simulate(history.slice(-30))
        if (current !== round.current) return
        if (r.reply) setMessages([...history, { author: 'bot', text: r.reply }])
        if (r.handoff) setHandoff(r.reason)
      } catch (error) {
        if (current === round.current) { setMessages(messages); setQuestion(text) }
        throw error
      }
    })
    setBusy(false)
  }

  return (
    <Card>
      <CardHeader><CardTitle><h2>{t('Chat with the bot without using WhatsApp')}</h2></CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!messages.length && <p className="text-muted-foreground">{t('Write a message as if you were a customer.')}</p>}
        <MessageList messages={messages} role="log" aria-label={t('Messages')}
          footer={handoff !== undefined && <p className="font-medium text-destructive">{t('Would call the team')}. {t('Reason')}: {handoff}</p>} />
        <form onSubmit={send} className="flex flex-wrap items-end gap-2">
          <div className="grid min-w-60 flex-1 gap-2">
            <Label htmlFor="question">{t('Customer message')}</Label>
            <Input id="question" required maxLength={4000} autoComplete="off" value={question} onChange={(e) => setQuestion(e.target.value)} />
          </div>
          <Button type="submit" disabled={busy}>{busy ? t('Replying…') : t('Send')}</Button>
          <Button type="button" variant="outline" onClick={() => { round.current++; setMessages([]); setHandoff(undefined) }}>{t('Start over')}</Button>
        </form>
      </CardContent>
    </Card>
  )
}
