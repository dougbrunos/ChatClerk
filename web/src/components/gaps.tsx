import { useState, type FormEvent } from 'react'
import { Bar } from '@/components/bar.tsx'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import type { Gap } from '@/lib/api.ts'
import { useText } from '@/lib/i18n.ts'

type Props = {
  gaps: Gap[]
  pages: { name: string; title: string }[]
  answer: (gap: Gap, page: string, question: string, text: string) => Promise<boolean>
  ignore: (gap: Gap) => void
}

/** Questions the bot couldn't answer, ready to become knowledge. */
export function Gaps({ gaps, pages, answer, ignore }: Props) {
  const { t, locale } = useText()
  const [gap, setGap] = useState<Gap>()
  const [open, setOpen] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const field = (name: string) => String(new FormData(e.currentTarget).get(name)).trim()
    const [question, text] = [field('question'), field('text')]
    if (!question || !text) return
    if (await answer(gap!, field('page'), question, text)) setOpen(false) // otherwise the text stays there
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <Bar title={t('Unanswered questions')} detail={t('What customers asked and Knowledge does not say.')} />
      <ul className="min-h-0 flex-1 overflow-y-auto px-4 md:px-6">
        {gaps.map((g) => (
          <li key={g.id} className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 border-b py-4">
            <div className="min-w-48 flex-1">
              <p className="font-medium wrap-anywhere">{g.question}</p>
              <p className="text-muted-foreground">
                {g.times > 1 && `${t('Times asked')}: ${g.times}. `}{t('Last time')}: {new Date(g.asked_at).toLocaleDateString(locale, { dateStyle: 'medium' })}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" size="lg" onClick={() => ignore(g)}>{t('Ignore')}</Button>
              <Button size="lg" disabled={!pages.length} onClick={() => { setGap(g); setOpen(true) }}>{t('Answer')}</Button>
            </div>
          </li>
        ))}
      </ul>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false}>
          <form key={gap?.id} onSubmit={submit} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{t('Add to Knowledge')}</DialogTitle>
              <DialogDescription>{t('The bot uses this answer from the next message.')}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="gapQuestion">{t('Question')}</Label>
              <Input id="gapQuestion" name="question" required maxLength={200} autoComplete="off" defaultValue={gap?.question} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="gapText">{t('What the bot should know')}</Label>
              <Textarea id="gapText" name="text" required autoFocus className="max-h-60 min-h-24" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="gapPage">{t('Page')}</Label>
              <Select name="page" defaultValue={pages[0]?.name}>
                <SelectTrigger id="gapPage" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent position="popper">{pages.map((p) => <SelectItem key={p.name} value={p.name}>{p.title}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <DialogClose asChild><Button type="button" variant="outline">{t('Cancel')}</Button></DialogClose>
              <Button type="submit">{t('Save')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  )
}
