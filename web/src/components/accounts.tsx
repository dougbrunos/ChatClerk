import { PlusIcon } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useConfirm } from '@/components/confirm.tsx'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api, type Account } from '@/lib/api.ts'
import { useText, type Text } from '@/lib/i18n.ts'
import { useAttempt } from '@/lib/use-attempt.ts'

const ROLES: Record<Account['role'], Text> = { agent: 'Attendant', admin: 'Administrator' }

/** Who can open the dashboard. Unlike the contacts, every change applies at once. */
export function Accounts({ active }: { active: boolean }) {
  const { t } = useText()
  const attempt = useAttempt()
  const confirm = useConfirm()
  const [accounts, setAccounts] = useState<Account[]>([])
  const [editing, setEditing] = useState<Account>()
  const [open, setOpen] = useState(false)

  const load = async () => setAccounts(await api.accounts())
  useEffect(() => { if (active) void attempt(load) }, [active])

  const edit = (account?: Account) => { setEditing(account); setOpen(true) }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const fields = { username: String(data.get('username')).trim().toLowerCase(), name: String(data.get('name')).trim(), role: data.get('role') as Account['role'], password: String(data.get('password')) }
    return attempt(async () => {
      await (editing ? api.editAccount({ ...fields, id: editing.id, password: fields.password || undefined }) : api.addAccount(fields))
      setOpen(false)
      await load()
    })
  }

  const remove = (account: Account) => attempt(async () => {
    if (!await confirm({ title: 'Remove this access?', description: 'The person is signed out right away. The replies they sent stay in the conversations.', action: 'Remove', destructive: true })) return
    await api.removeAccount(account.id)
    await load()
  })

  return (
    <section className="grid gap-3 border-t pt-6">
      <div className="grid gap-1">
        <h3 className="text-base font-semibold">{t('Dashboard access')}</h3>
        <p className="text-muted-foreground">{t('Attendants read and answer conversations. Administrators do everything. The admin user always exists, with the password from the .env file.')}</p>
      </div>
      {accounts.length > 0 && (
        <ul className="rounded-xl border bg-card px-4">
          {accounts.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 border-b py-3 last:border-b-0">
              <span className="grid min-w-32 flex-1"><span className="font-medium wrap-anywhere">{a.name}</span><span className="text-muted-foreground">{a.username}, {t(ROLES[a.role])}</span></span>
              <Button variant="outline" size="sm" aria-label={`${t('Edit')} ${a.name}`} onClick={() => edit(a)}>{t('Edit')}</Button>
              <Button variant="destructive" size="sm" aria-label={`${t('Remove')} ${a.name}`} onClick={() => remove(a)}>{t('Remove')}</Button>
            </li>
          ))}
        </ul>
      )}
      <Button variant="outline" size="lg" className="justify-self-start" onClick={() => edit()}><PlusIcon />{t('Add person')}</Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false}>
          <form key={editing?.id} onSubmit={submit} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{t(editing ? 'Edit access' : 'Add person')}</DialogTitle>
              <DialogDescription>{t('Customers see the name before each message this person sends from the dashboard.')}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="accountName">{t('Name')}</Label>
              <Input id="accountName" name="name" required maxLength={60} autoComplete="off" placeholder="Maria Joaquina" defaultValue={editing?.name} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="accountUsername">{t('Username')}</Label>
              <Input id="accountUsername" name="username" required minLength={3} maxLength={30} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="maria" aria-describedby="accountUsernameHint" defaultValue={editing?.username} />
              <p id="accountUsernameHint" className="text-muted-foreground">{t('Used to sign in. Letters without accents, numbers, dots, dashes and underscores.')}</p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="accountPassword">{t(editing ? 'New password (empty keeps the current one)' : 'Password')}</Label>
              <Input id="accountPassword" name="password" type="password" required={!editing} minLength={8} maxLength={200} autoComplete="new-password" aria-describedby="accountPasswordHint" />
              <p id="accountPasswordHint" className="text-muted-foreground">{t('At least 8 characters.')}</p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="accountRole">{t('Access')}</Label>
              <Select name="role" defaultValue={editing?.role ?? 'agent'}>
                <SelectTrigger id="accountRole" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent position="popper">{(['agent', 'admin'] as const).map((role) => <SelectItem key={role} value={role}>{t(ROLES[role])}</SelectItem>)}</SelectContent>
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
