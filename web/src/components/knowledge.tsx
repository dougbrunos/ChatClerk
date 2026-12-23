import { ArrowDownIcon, ArrowUpIcon, FileTextIcon, MessageCircleQuestionIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Bar } from '@/components/bar.tsx'
import { useConfirm } from '@/components/confirm.tsx'
import { Gaps } from '@/components/gaps.tsx'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api, type Gap, type KnowledgeFile } from '@/lib/api.ts'
import { useText } from '@/lib/i18n.ts'
import { addAnswer, fileNameFor, formatPage, moved, newItem, newTopic, parsePage, type Item, type Page, type Topic } from '@/lib/knowledge.ts'
import { useAttempt } from '@/lib/use-attempt.ts'

const titleOf = (f: KnowledgeFile) => parsePage(f.content).title || f.name.replace(/\.md$/, '')

/** The bot reads Markdown files; people see pages, topics and items. */
export function Knowledge({ active }: { active: boolean }) {
  const { t, language } = useText()
  const attempt = useAttempt()
  const confirm = useConfirm()
  const [files, setFiles] = useState<KnowledgeFile[]>([])
  const [name, setName] = useState('')
  const [page, setPage] = useState<Page>()
  const [open, setOpen] = useState<string[]>([])
  const [creating, setCreating] = useState(false)
  const [gaps, setGaps] = useState<Gap[]>([])
  const [viewingGaps, setViewingGaps] = useState(false)

  useEffect(() => { if (active) void attempt(async () => setGaps(await api.gaps())) }, [active])

  const saved = files.find((f) => f.name === name)?.content
  const dirty = !!page && saved !== undefined && formatPage(page) !== formatPage(parsePage(saved))
  const live = useRef({ dirty, name })
  live.current = { dirty, name }

  function show(file?: KnowledgeFile) {
    setName(file?.name ?? '')
    setPage(file && parsePage(file.content))
    setOpen([])
    setViewingGaps(false)
  }

  // Also on language change: the server translates starter files nobody has edited.
  useEffect(() => {
    void attempt(async () => {
      const next = await api.files()
      if (live.current.dirty) return
      setFiles(next)
      show(next.find((f) => f.name === live.current.name) ?? next[0])
    })
  }, [language])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [dirty])

  const mayLeave = async () => !dirty ||
    confirm({ title: 'Discard unsaved changes?', description: 'What you typed will be lost.', action: 'Discard', destructive: true })

  const setTopics = (change: (topics: Topic[]) => Topic[]) => setPage((p) => p && { ...p, topics: change(p.topics) })
  const editTopic = (id: number, change: Partial<Topic>) => setTopics((all) => all.map((x) => (x.id === id ? { ...x, ...change } : x)))

  async function removable(part: Item & { items?: Item[] }) {
    return !(part.title || part.text || part.items?.length) ||
      confirm({ title: 'Remove this?', description: 'It is only gone for good after you save.', action: 'Remove', destructive: true })
  }

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const title = String(new FormData(e.currentTarget).get('name')).trim()
    if (!title) return
    setCreating(false)
    if (!await mayLeave()) return
    const file = { name: fileNameFor(title, files.map((f) => f.name)), content: `# ${title}\n` }
    await attempt(async () => {
      await api.saveFile(file)
      setFiles((all) => [...all, file])
      show(file)
    })
  }

  const removePage = () => attempt(async () => {
    if (!await confirm({ title: 'Delete this page?', description: 'The bot forgets everything on it. This cannot be undone.', action: 'Delete', destructive: true })) return
    await api.removeFile(name)
    const rest = files.filter((f) => f.name !== name)
    setFiles(rest)
    show(rest[0])
  })

  const forgetGap = async (gap: Gap) => {
    await api.removeGap(gap.id)
    const rest = gaps.filter((g) => g.id !== gap.id)
    setGaps(rest)
    if (!rest.length) setViewingGaps(false)
  }

  async function answerGap(gap: Gap, pageName: string, question: string, text: string) {
    // The page being edited would later be saved over the answer.
    if (pageName === name && !await mayLeave()) return false
    let saved = false
    await attempt(async () => {
      const target = parsePage(files.find((f) => f.name === pageName)!.content)
      addAnswer(target, question, text, t('Frequently asked questions'))
      const file = { name: pageName, content: formatPage(target) }
      await api.saveFile(file)
      setFiles((all) => all.map((f) => (f.name === pageName ? file : f)))
      saved = true
      if (pageName === name) setPage(target)
      await forgetGap(gap)
      toast.success(t('Saved. It applies from the next message.'))
    })
    return saved
  }

  const save = () => attempt(async () => {
    // Without a title, the text would silently join the previous topic.
    const untitled = page!.topics.filter((x) => !x.title.trim() || x.items.some((i) => !i.title.trim()))
    if (untitled.length) {
      setOpen((all) => [...all, ...untitled.flatMap((x) => [x, ...x.items.filter((i) => !i.title.trim())]).map((x) => String(x.id))])
      return void toast.error(t('Give every topic and item a title.'))
    }
    const file = { name, content: formatPage(page!) }
    await api.saveFile(file)
    setFiles((all) => all.map((f) => (f.name === name ? file : f)))
    toast.success(t('Saved. It applies from the next message.'))
  })

  return (
    <div className="flex h-full flex-col md:grid md:grid-cols-[20rem_minmax(0,1fr)]">
      <section className="flex min-h-0 shrink-0 flex-col md:border-r">
        <Bar title={t('Knowledge')}>
          <Button variant="outline" size="lg" onClick={() => setCreating(true)}><PlusIcon />{t('New page')}</Button>
        </Bar>
        <ul aria-label={t('Pages')} className="flex shrink-0 gap-1 overflow-x-auto border-b p-2 md:min-h-0 md:shrink md:flex-col md:overflow-y-auto md:border-b-0">
          {gaps.length > 0 && (
            <li className="shrink-0">
              <button type="button" aria-pressed={viewingGaps} onClick={() => setViewingGaps(true)}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-pressed:bg-muted aria-pressed:font-medium">
                <MessageCircleQuestionIcon aria-hidden className="size-4 shrink-0 text-brand" />
                <span className="flex-1">{t('Unanswered questions')}</span>
                <span className="min-w-5 rounded-full bg-brand px-1.5 text-center text-xs leading-5 font-semibold text-white tabular-nums">{gaps.length}</span>
              </button>
            </li>
          )}
          {files.map((f) => (
            <li key={f.name} className="shrink-0">
              <button type="button" aria-pressed={!viewingGaps && f.name === name} onClick={async () => { if (f.name === name) setViewingGaps(false); else if (await mayLeave()) show(f) }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-pressed:bg-muted aria-pressed:font-medium aria-pressed:[&_svg]:text-brand">
                <FileTextIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="max-w-48 truncate md:max-w-none">{titleOf(f)}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-auto hidden p-6 text-muted-foreground md:block">{t('The bot only answers from what is written here. Write as you would explain it to a new colleague.')}</p>
      </section>

      {viewingGaps ? (
        <Gaps gaps={gaps} pages={files.map((f) => ({ name: f.name, title: titleOf(f) }))} answer={answerGap} ignore={(gap) => attempt(() => forgetGap(gap))} />
      ) : page && <section className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
        {page && <>
          <h2 className="text-2xl font-semibold tracking-tight">{titleOf(files.find((f) => f.name === name)!)}</h2>
          <div className="grid gap-2">
            <Label htmlFor="intro">{t('Introduction (optional)')}</Label>
            <Textarea id="intro" className="max-h-80" value={page.intro} onChange={(e) => setPage({ ...page, intro: e.target.value })} />
          </div>

          <section className="grid gap-2" aria-label={t('Topics')}>
            <h3 className="text-base font-semibold">{t('Topics')}</h3>
            <Accordion type="multiple" value={open} onValueChange={setOpen} className="gap-2">
              {page.topics.map((topic, at) => (
                <Part key={topic.id} part={topic} at={at} count={page.topics.length} move={(by) => setTopics((all) => moved(all, topic.id, by))} edit={(change) => editTopic(topic.id, change)}
                  remove={async () => { if (await removable(topic)) setTopics((all) => all.filter((x) => x.id !== topic.id)) }}>
                  <div className="grid gap-2">
                    <p className="font-medium">{t('Questions or items')}</p>
                    <p className="text-muted-foreground">{t('Use them to split the topic: one per question, branch, product...')}</p>
                    {topic.items.map((item, i) => (
                      <Part key={item.id} part={item} at={i} count={topic.items.length} move={(by) => editTopic(topic.id, { items: moved(topic.items, item.id, by) })} edit={(change) => editTopic(topic.id, { items: topic.items.map((x) => (x.id === item.id ? { ...x, ...change } : x)) })}
                        remove={async () => { if (await removable(item)) setTopics((all) => all.map((x) => (x.id === topic.id ? { ...x, items: x.items.filter((i) => i.id !== item.id) } : x))) }} />
                    ))}
                    <Button variant="outline" size="sm" className="justify-self-start" onClick={() => {
                      const item = newItem()
                      editTopic(topic.id, { items: [...topic.items, item] })
                      setOpen([...open, String(item.id)])
                    }}><PlusIcon />{t('Add question or item')}</Button>
                  </div>
                </Part>
              ))}
            </Accordion>
            <Button variant="outline" className="justify-self-start" onClick={() => {
              const topic = newTopic()
              setTopics((all) => [...all, topic])
              setOpen([...open, String(topic.id)])
            }}><PlusIcon />{t('Add topic')}</Button>
          </section>
        </>}
          </div>
        </div>
        <footer className="flex min-h-14 shrink-0 items-center gap-3 border-t px-4 py-2 md:px-6">
          <Button variant="ghost" size="icon-lg" aria-label={t('Delete page')} title={t('Delete page')} onClick={removePage}><Trash2Icon /></Button>
          <span role="status" className="ml-auto text-muted-foreground">{dirty ? t('Unsaved changes') : ''}</span>
          <Button size="lg" className="px-4" disabled={!dirty} onClick={save}>{t('Save')}</Button>
        </footer>
      </section>}

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent showCloseButton={false}>
          <form onSubmit={create} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{t('New page')}</DialogTitle>
              <DialogDescription>{t('A page groups topics on one subject. E.g. Prices and deadlines')}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="newName">{t('Page name')}</Label>
              <Input id="newName" name="name" required maxLength={60} autoComplete="off" />
            </div>
            <DialogFooter>
              <DialogClose asChild><Button type="button" variant="outline">{t('Cancel')}</Button></DialogClose>
              <Button type="submit">{t('Create page')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

type PartProps = { part: Item & { items?: Item[] }; edit: (change: Partial<Item>) => void; remove: () => void; at: number; count: number; move: (by: -1 | 1) => void; children?: React.ReactNode }

/** One collapsible topic or item. */
function Part({ part, edit, remove, at, count, move, children }: PartProps) {
  const { t } = useText()
  const empty = !part.text.trim() && !part.items?.length
  return (
    <AccordionItem value={String(part.id)} className="rounded-xl border bg-card px-4 not-last:border-b">
      <AccordionTrigger className="min-w-0 hover:no-underline">
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="truncate">{part.title || t('Untitled')}</span>
          <span className="truncate font-normal text-muted-foreground">
            {empty ? t('Empty: the bot will call the team') : [part.text.split('\n')[0], ...(part.items ?? []).map((i) => i.title)].filter(Boolean).join(', ')}
          </span>
        </span>
      </AccordionTrigger>
      <AccordionContent className="grid h-auto gap-4 pt-1 [&_p:not(:last-child)]:mb-0">
        <div className="grid gap-2">
          <Label htmlFor={`title-${part.id}`}>{t('Title')}</Label>
          <Input id={`title-${part.id}`} maxLength={200} autoComplete="off" value={part.title} onChange={(e) => edit({ title: e.target.value })} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`text-${part.id}`}>{t('What the bot should know')}</Label>
          <Textarea id={`text-${part.id}`} spellCheck className="max-h-96" value={part.text} onChange={(e) => edit({ text: e.target.value })} />
        </div>
        {children}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={at === 0} onClick={() => move(-1)}><ArrowUpIcon />{t('Move up')}</Button>
          <Button variant="outline" size="sm" disabled={at === count - 1} onClick={() => move(1)}><ArrowDownIcon />{t('Move down')}</Button>
          <Button variant="destructive" size="sm" className="ml-auto" onClick={remove}><Trash2Icon />{t(part.items ? 'Remove topic' : 'Remove item')}</Button>
        </div>
      </AccordionContent>
    </AccordionItem>
  )
}
