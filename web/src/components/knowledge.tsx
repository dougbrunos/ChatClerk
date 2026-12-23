import { useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useConfirm } from '@/components/confirm.tsx'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { api, type KnowledgeFile } from '@/lib/api.ts'
import { useText } from '@/lib/i18n.ts'
import { useAttempt } from '@/lib/use-attempt.ts'

export function Knowledge() {
  const { t, language } = useText()
  const attempt = useAttempt()
  const confirm = useConfirm()
  const [files, setFiles] = useState<KnowledgeFile[]>([])
  const [name, setName] = useState('')
  const [content, setContent] = useState('')
  const [creating, setCreating] = useState(false)

  const dirty = files.length > 0 && content !== files.find((f) => f.name === name)?.content
  const live = useRef({ dirty, name })
  live.current = { dirty, name }

  function show(file?: KnowledgeFile) {
    setName(file?.name ?? '')
    setContent(file?.content ?? '')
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

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const typed = String(new FormData(e.currentTarget).get('name')).trim().replace(/\.md$/, '').replace(/\s+/g, '-')
    if (!/^[\p{L}\p{N}_-]{1,60}$/u.test(typed)) return void toast.error(t('Something went wrong'), { description: t('Letters, numbers, hyphens and underscores. E.g. prices') })
    setCreating(false)
    if (!await mayLeave()) return
    const file = files.find((f) => f.name === `${typed}.md`) ?? { name: `${typed}.md`, content: '' }
    if (!files.includes(file)) setFiles([...files, file])
    show(file)
  }

  const save = () => attempt(async () => {
    await api.saveFile({ name, content })
    setFiles((all) => all.map((f) => (f.name === name ? { name, content } : f)))
    toast.success(t('File saved.'))
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>{t('What the bot knows')}</h2></CardTitle>
        <CardDescription>{t('The bot only answers from what is written here. Changes apply from the next message.')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex max-w-lg items-end gap-2">
          <div className="grid min-w-0 flex-1 gap-2">
            <Label htmlFor="file">{t('File')}</Label>
            <Select value={name} onValueChange={async (next) => { if (next && await mayLeave()) show(files.find((f) => f.name === next)) }}>
              <SelectTrigger id="file" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent position="popper">{files.map((f) => <SelectItem key={f.name} value={f.name}>{f.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <Button variant="outline" onClick={() => setCreating(true)}>{t('New file')}</Button>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="content">{t('Content')}</Label>
          <Textarea id="content" spellCheck disabled={!name} className="max-h-[60vh] min-h-80" value={content} onChange={(e) => setContent(e.target.value)} />
        </div>
        <Button className="self-start" disabled={!name} onClick={save}>{t('Save file')}</Button>
      </CardContent>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent showCloseButton={false}>
          <form onSubmit={create} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{t('New file')}</DialogTitle>
              <DialogDescription>{t('Letters, numbers, hyphens and underscores. E.g. prices')}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="newName">{t('File name')}</Label>
              <Input id="newName" name="name" required maxLength={63} autoComplete="off" />
            </div>
            <DialogFooter>
              <DialogClose asChild><Button type="button" variant="outline">{t('Cancel')}</Button></DialogClose>
              <Button type="submit">{t('Create file')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
