import { PlusIcon, Trash2Icon } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Accounts } from '@/components/accounts.tsx'
import { Bar } from '@/components/bar.tsx'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api, type Account, type Group, type Settings, type State } from '@/lib/api.ts'
import { useText } from '@/lib/i18n.ts'
import { digits, formatPhone } from '@/lib/phone.ts'
import { useAttempt } from '@/lib/use-attempt.ts'

const MAX_GROUPS = 30 // the server refuses more
type Fields = Pick<Settings, 'teamNumber' | 'groups'>
const fieldsOf = ({ teamNumber, groups }: Settings): Fields => ({
  teamNumber: formatPhone(teamNumber), groups: groups.map((g) => ({ ...g, number: formatPhone(g.number) })),
})

/** How conversations are sorted, who gets the alerts and who can open the dashboard. */
export function Team({ active, state, refresh }: { active: boolean; state: State; refresh: () => Promise<void> }) {
  const { t } = useText()
  const attempt = useAttempt()
  const [fields, setFields] = useState(() => fieldsOf(state.settings))
  const { teamNumber, groups } = fields
  const [accounts, setAccounts] = useState<Account[]>()
  const loadAccounts = async () => setAccounts(await api.accounts())
  useEffect(() => { if (active) void attempt(loadAccounts) }, [active])

  const settingsOf = ({ teamNumber, groups }: Fields): Fields => ({
    teamNumber: digits(teamNumber), groups: groups.map((g) => ({
      id: g.id, name: g.name.trim(), number: digits(g.number), topics: g.topics.trim(),
      members: g.members.filter((id) => !accounts || accounts.some((a) => a.id === id)).sort((a, b) => a - b), // without the ones just removed below
    })),
  })
  const dirty = JSON.stringify(settingsOf(fields)) !== JSON.stringify(settingsOf(state.settings))

  const setGroups = (next: Group[]) => setFields({ ...fields, groups: next })
  const edit = (at: number, change: Partial<Group>) => setGroups(groups.map((g, i) => (i === at ? { ...g, ...change } : g)))

  const save = (e: FormEvent) => {
    e.preventDefault()
    return attempt(async () => {
      await api.saveSettings({ ...state.settings, ...settingsOf(fields) })
      toast.success(t('Saved. It applies from the next message.'))
      await refresh()
    })
  }

  return (
    <div className="flex h-full flex-col">
      <Bar title={t('Team')} detail={t('How conversations are sorted, who gets the alerts and who can open the dashboard.')} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-8 p-4 md:p-6">
          <form onSubmit={save} className="flex flex-col gap-8">
            <section className="grid gap-3">
              <div className="grid gap-1">
                <h3 className="text-base font-semibold">{t('Groups')}</h3>
                <p className="text-muted-foreground">{t('Units, departments or whatever suits your case. The bot sorts each conversation by what the customer says, and anyone can change it. Everyone still sees all conversations.')}</p>
              </div>
              {groups.map((g, i) => (
                <fieldset key={g.id} className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2">
                  <legend className="sr-only">{g.name || `${t('Group')} ${i + 1}`}</legend>
                  <div className="grid gap-2">
                    <Label htmlFor={`groupName${i}`}>{t('Name')}</Label>
                    <Input id={`groupName${i}`} required maxLength={60} autoComplete="off" className="h-9" value={g.name} onChange={(e) => edit(i, { name: e.target.value })} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor={`groupNumber${i}`}>{t('Number that gets the alerts (optional)')}</Label>
                    <Input id={`groupNumber${i}`} inputMode="tel" autoComplete="off" placeholder="+55 (49) 99999-8888" className="h-9" value={g.number} onChange={(e) => edit(i, { number: e.target.value })} />
                  </div>
                  <div className="grid gap-2 sm:col-span-2">
                    <Label htmlFor={`groupTopics${i}`}>{t('When to use it')}</Label>
                    <Textarea id={`groupTopics${i}`} required maxLength={300} rows={2} placeholder={t('E.g. customers of the downtown store, or quotes and new orders')} value={g.topics} onChange={(e) => edit(i, { topics: e.target.value })} />
                  </div>
                  {!!accounts?.length && (
                    <div role="group" aria-labelledby={`groupMembers${i}`} className="grid gap-2 sm:col-span-2">
                      <p id={`groupMembers${i}`} className="font-medium">{t('People')}</p>
                      <div className="flex flex-wrap gap-x-4 gap-y-2">
                        {accounts.map((a) => (
                          <label key={a.id} className="flex cursor-pointer items-center gap-2">
                            <input type="checkbox" className="size-4 accent-brand" checked={g.members.includes(a.id)}
                              onChange={(e) => edit(i, { members: e.target.checked ? [...g.members, a.id] : g.members.filter((id) => id !== a.id) })} />
                            {a.name}
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                  <Button type="button" variant="destructive" size="sm" className="justify-self-end sm:col-span-2" onClick={() => setGroups(groups.filter((_, at) => at !== i))}><Trash2Icon />{t('Remove group')}</Button>
                </fieldset>
              ))}
              <Button type="button" variant="outline" size="lg" className="justify-self-start" disabled={groups.length >= MAX_GROUPS} onClick={() => setGroups([...groups, { id: Date.now(), name: '', number: '', topics: '', members: [] }])}><PlusIcon />{t('Add group')}</Button>
            </section>

            <section className="grid gap-3 border-t pt-6">
              <div className="grid gap-1">
                <h3 className="text-base font-semibold"><label htmlFor="teamNumber">{t('Default number')}</label></h3>
                <p id="teamNumberHint" className="text-muted-foreground">{t('Gets the alert when the conversation has no group or its group has no number. Without it, those only show in the dashboard.')}</p>
              </div>
              <Input id="teamNumber" inputMode="tel" autoComplete="off" placeholder="+55 (49) 99999-8888" className="h-9 max-w-sm" aria-describedby="teamNumberHint" value={teamNumber} onChange={(e) => setFields({ ...fields, teamNumber: e.target.value })} />
            </section>

            <p className="text-muted-foreground">{t('The bot does not reply to the numbers on this page, except in test mode if they are on the list.')}</p>
            <div className="flex items-center justify-end gap-3">
              <span role="status" className="text-muted-foreground">{dirty ? t('Unsaved changes') : ''}</span>
              <Button type="submit" size="lg" className="px-4" disabled={!dirty}>{t('Save groups')}</Button>
            </div>
          </form>
          <Accounts accounts={accounts ?? []} load={loadAccounts} />
        </div>
      </div>
    </div>
  )
}
