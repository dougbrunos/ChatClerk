import { ArrowUpIcon, MicIcon, PaperclipIcon, SquareIcon, Trash2Icon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { fromImage, fromRecording, type Attachment } from '@/lib/attachment.ts'
import { useText } from '@/lib/i18n.ts'
import { useAttempt } from '@/lib/use-attempt.ts'

type Props = {
  label: string; value: string; onChange: (text: string) => void; onSend: () => void; busy: boolean; hint: string
  attachment?: Attachment
  /** Without it, only text can be sent. */
  onAttach?: (attachment?: Attachment) => void
}

/** Browsers only give the microphone to https pages and to this same machine. */
const canRecord = !!navigator.mediaDevices && 'MediaRecorder' in window

/** Message box with its send button. `hint` is the line below it. */
export function Composer({ label, value, onChange, onSend, busy, hint, attachment, onAttach }: Props) {
  const { t } = useText()
  const attempt = useAttempt()
  const id = useId()
  const picker = useRef<HTMLInputElement>(null)
  const recorder = useRef<MediaRecorder>(undefined)
  const [seconds, setSeconds] = useState<number>() // while recording
  const recording = seconds !== undefined
  const isVoice = !!attachment && 'recording' in attachment

  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; release() }
  }, [])
  useEffect(() => {
    if (!recording) return
    const timer = setInterval(() => setSeconds((s) => s! + 1), 1000)
    return () => clearInterval(timer)
  }, [recording])

  /** Turns the microphone off and forgets the recording. */
  function release() {
    if (recorder.current) recorder.current.onstop = null
    recorder.current?.stream.getTracks().forEach((track) => track.stop())
    recorder.current = undefined
  }

  const record = () => attempt(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => { throw new Error('Allow the microphone in the site settings') })
    // The conversation may have been closed while the browser asked for permission.
    if (!mounted.current) return stream.getTracks().forEach((track) => track.stop())
    const current = recorder.current = new MediaRecorder(stream)
    const chunks: Blob[] = []
    current.ondataavailable = (e) => chunks.push(e.data)
    current.onstop = () => {
      release()
      setSeconds(undefined)
      void attempt(async () => onAttach!(await fromRecording(new Blob(chunks, { type: current.mimeType }))))
    }
    current.start()
    setSeconds(0)
  })

  const addImage = (files?: FileList | null) => {
    const image = [...files ?? []].find((f) => f.type.startsWith('image/'))
    if (!image || !onAttach || busy || recording) return false
    void attempt(async () => onAttach(await fromImage(image)))
    return true
  }

  const ready = !recording && !busy && (!!attachment || !!value.trim())
  const send = (e: FormEvent) => {
    e.preventDefault()
    if (ready) onSend()
  }

  return (
    <form onSubmit={send} className="shrink-0 px-4 pb-3 md:px-6"
      onDragOver={(e) => { if (onAttach) e.preventDefault() }} onDrop={(e) => { if (onAttach) { e.preventDefault(); addImage(e.dataTransfer.files) } }}>
      <div className="mx-auto grid max-w-3xl gap-2">
        <Label htmlFor={id} className="sr-only">{label}</Label>
        <div className="rounded-2xl border border-input bg-card p-1.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30">
          {attachment && (
            <div className="flex items-end gap-2 p-1.5">
              {isVoice
                ? <audio controls src={attachment.url} aria-label={t('Your recording')} className="h-10 min-w-0 flex-1" />
                : <img src={attachment.url} alt={t('Image to send')} className="max-h-40 min-w-0 rounded-lg object-contain" />}
              <Button type="button" variant="ghost" size="icon-lg" aria-label={t('Remove attachment')} title={t('Remove attachment')} disabled={busy} onClick={() => onAttach!()}><Trash2Icon /></Button>
            </div>
          )}
          <div className="flex items-end gap-1">
            {onAttach && !recording && !isVoice && <>
              <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => { addImage(e.target.files); e.target.value = '' }} />
              <Button type="button" variant="ghost" size="icon-lg" className="rounded-xl" aria-label={t('Attach image')} title={t('Attach image')} disabled={busy} onClick={() => picker.current!.click()}><PaperclipIcon /></Button>
            </>}
            {recording ? (
              <div className="flex min-h-9 flex-1 items-center gap-2 px-2.5">
                <span aria-hidden className="size-2.5 rounded-full bg-destructive motion-safe:animate-pulse" />
                <span role="status">{t('Recording…')}</span>
                <span className="text-muted-foreground tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
                <Button type="button" variant="ghost" size="lg" className="ml-auto" onClick={() => { release(); setSeconds(undefined) }}>{t('Cancel')}</Button>
              </div>
            ) : isVoice ? <span className="flex-1" /> : (
              <Textarea id={id} rows={1} maxLength={attachment ? 1000 : 4000} readOnly={busy} placeholder={attachment ? t('Caption (optional)') : label} aria-describedby={`${id}-hint`} value={value} onChange={(e) => onChange(e.target.value)}
                className="max-h-40 min-h-9 min-w-0 flex-1 resize-none border-0 bg-transparent py-2 shadow-none focus-visible:ring-0 dark:bg-transparent"
                onPaste={(e) => { if (addImage(e.clipboardData.files)) e.preventDefault() }}
                onKeyDown={(e) => {
                  // Enter sends and Shift+Enter breaks the line, as in WhatsApp Web. Touch keyboards have no Shift+Enter.
                  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || matchMedia('(pointer: coarse)').matches) return
                  send(e)
                }} />
            )}
            {recording
              ? <Button type="button" size="icon-lg" className="rounded-xl" aria-label={t('Finish recording')} title={t('Finish recording')} onClick={() => recorder.current?.stop()}><SquareIcon className="fill-current" /></Button>
              : onAttach && canRecord && !attachment && <Button type="button" variant="ghost" size="icon-lg" className="rounded-xl" aria-label={t('Record voice message')} title={t('Record voice message')} disabled={busy} onClick={record}><MicIcon /></Button>}
            {!recording && <Button type="submit" size="icon-lg" className="rounded-xl" aria-label={t('Send')} disabled={!ready}><ArrowUpIcon /></Button>}
          </div>
        </div>
        <p id={`${id}-hint`} className="text-center text-xs text-muted-foreground">{hint}</p>
      </div>
    </form>
  )
}
