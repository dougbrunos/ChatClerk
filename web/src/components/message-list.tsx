import { Fragment, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import type { Message } from '@/lib/api.ts'
import { useText, type Text } from '@/lib/i18n.ts'
import { cn } from '@/lib/utils'

const AUTHOR: Record<Message['author'], Text> = { customer: 'Customer', bot: 'Bot', team: 'Team' }
const BUBBLE: Record<Message['author'], string> = {
  customer: 'rounded-bl-sm bg-muted',
  bot: 'self-end rounded-br-sm bg-brand/10 dark:bg-brand/30',
  team: 'self-end rounded-br-sm bg-primary text-primary-foreground',
}

type Props = Omit<ComponentProps<'div'>, 'children'> & {
  messages: (Pick<Message, 'author' | 'text'> & Partial<Message>)[]
  footer?: ReactNode
}

export function MessageList({ messages, footer, ...props }: Props) {
  const { t, media, locale } = useText()
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { box.current!.scrollTop = box.current!.scrollHeight }, [messages, footer])

  const dayOf = (time?: number) => time ? new Date(time).toDateString() : ''

  return (
    <div ref={box} tabIndex={0} className="min-h-0 flex-1 overflow-y-auto px-4 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset md:px-6" {...props}>
      <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-end gap-1 py-4">
        {messages.map((m, i) => {
          const previous = messages[i - 1]
          const newDay = dayOf(m.sent_at) !== dayOf(previous?.sent_at)
          return (
            <Fragment key={m.id ?? i}>
              {newDay && (
                <p className="py-3 text-center text-xs font-medium text-muted-foreground">
                  {dayOf(m.sent_at) === dayOf(Date.now()) ? t('Today') : new Date(m.sent_at!).toLocaleDateString(locale, { dateStyle: 'long' })}
                </p>
              )}
              {(newDay || m.author !== previous?.author || m.sender !== previous?.sender) && (
                <p className={cn('mt-3 px-1 text-xs text-muted-foreground', m.author !== 'customer' && 'self-end')}>{t(AUTHOR[m.author])}{m.sender && `: ${m.sender}`}</p>
              )}
              <div className={cn('w-fit max-w-[85%] rounded-2xl px-3.5 py-2 leading-relaxed wrap-anywhere whitespace-pre-wrap md:max-w-[75%]', BUBBLE[m.author])}>
                {m.id && m.media ? <Media id={m.id} type={m.media} text={m.text} /> : media(m.text)}
                {m.sent_at && (
                  <time dateTime={new Date(m.sent_at).toISOString()} className="float-right mt-1.5 ml-3 text-xs tabular-nums opacity-70">
                    {new Date(m.sent_at).toLocaleTimeString(locale, { timeStyle: 'short' })}
                  </time>
                )}
              </div>
            </Fragment>
          )
        })}
        {footer}
      </div>
    </div>
  )
}

/** The image or audio of a message, with its caption or transcription. Falls back to the text when the file is gone. */
function Media({ id, type, text }: { id: string; type: string; text: string }) {
  const { t, media } = useText()
  const [missing, setMissing] = useState(false)
  if (missing) return media(text)
  const src = `/api/media?id=${encodeURIComponent(id)}`
  const caption = text.replace(/^\[[^\]]+\]\s*/, '')
  return (
    <>
      {type.startsWith('audio/')
        ? <audio controls preload="metadata" src={src} aria-label={t('Voice message')} onError={() => setMissing(true)} className="my-1 h-10 w-64 max-w-full" />
        // Fixed height, so the conversation doesn't jump when it loads.
        : <a href={src} target="_blank" rel="noreferrer" className="my-1 block h-56 w-fit max-w-full overflow-hidden rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            <img src={src} alt={caption || t('Image')} onError={() => setMissing(true)} className="h-full w-auto max-w-full object-cover" />
          </a>}
      {caption}
    </>
  )
}
