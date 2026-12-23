import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react'
import type { Message } from '@/lib/api.ts'
import { useText, type Text } from '@/lib/i18n.ts'
import { cn } from '@/lib/utils'

const AUTHOR: Record<Message['author'], Text> = { customer: 'Customer', bot: 'Bot', team: 'Team' }

type Props = Omit<ComponentProps<'div'>, 'children'> & {
  messages: (Pick<Message, 'author' | 'text'> & { sent_at?: number })[]
  footer?: ReactNode
}

export function MessageList({ messages, footer, className, ...props }: Props) {
  const { t, media, locale } = useText()
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { box.current!.scrollTop = box.current!.scrollHeight }, [messages, footer])

  return (
    <div ref={box} tabIndex={0} className={cn('flex max-h-[55vh] flex-col gap-2 overflow-y-auto rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50', className)} {...props}>
      {messages.map((m, i) => (
        <div key={i} className={cn('w-fit max-w-[80%] rounded-lg px-3 py-2 wrap-anywhere whitespace-pre-wrap', m.author === 'customer' ? 'bg-muted' : 'self-end bg-brand/10 dark:bg-brand/25')}>
          <p className="text-xs text-muted-foreground">
            {t(AUTHOR[m.author])}
            {m.sent_at && ` · ${new Date(m.sent_at).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}`}
          </p>
          {media(m.text)}
        </div>
      ))}
      {footer}
    </div>
  )
}
