import { ArrowUpIcon } from 'lucide-react'
import { useId, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useText } from '@/lib/i18n.ts'

type Props = { label: string; value: string; onChange: (text: string) => void; onSend: () => void; busy: boolean; hint: string }

/** Message box with its send button. `hint` is the line below it. */
export function Composer({ label, value, onChange, onSend, busy, hint }: Props) {
  const { t } = useText()
  const id = useId()
  const send = (e: FormEvent) => {
    e.preventDefault()
    if (value.trim() && !busy) onSend()
  }

  return (
    <form onSubmit={send} className="shrink-0 px-4 pb-3 md:px-6">
      <div className="mx-auto grid max-w-3xl gap-2">
        <Label htmlFor={id} className="sr-only">{label}</Label>
        <div className="flex items-end gap-2 rounded-2xl border border-input bg-card p-1.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30">
          <Textarea id={id} rows={1} maxLength={4000} readOnly={busy} placeholder={label} aria-describedby={`${id}-hint`} value={value} onChange={(e) => onChange(e.target.value)}
            className="max-h-40 min-h-9 resize-none border-0 bg-transparent py-2 shadow-none focus-visible:ring-0 dark:bg-transparent"
            onKeyDown={(e) => {
              // Enter sends and Shift+Enter breaks the line, as in WhatsApp Web. Touch keyboards have no Shift+Enter.
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || matchMedia('(pointer: coarse)').matches) return
              send(e)
            }} />
          <Button type="submit" size="icon-lg" className="rounded-xl" aria-label={t('Send')} disabled={busy || !value.trim()}><ArrowUpIcon /></Button>
        </div>
        <p id={`${id}-hint`} className="text-center text-xs text-muted-foreground">{hint}</p>
      </div>
    </form>
  )
}
