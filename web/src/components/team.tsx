import { PlusIcon, Trash2Icon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Accounts } from '@/components/accounts.tsx'
import { Bar } from '@/components/bar.tsx'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api, type Contact, type Settings, type State } from '@/lib/api.ts'
import { useText } from '@/lib/i18n.ts'
import { digits, formatPhone } from '@/lib/phone.ts'
import { useAttempt } from '@/lib/use-attempt.ts'

const MAX_CONTACTS = 20 // the server refuses more
type Fields = Pick<Settings, 'teamNumber' | 'contacts'>
const fieldsOf = ({ teamNumber, contacts }: Settings): Fields => ({
  teamNumber: formatPhone(teamNumber), contacts: contacts.map((c) => ({ ...c, number: formatPhone(c.number) })),
})
const settingsOf = ({ teamNumber, contacts }: Fields): Fields => ({
  teamNumber: digits(teamNumber), contacts: contacts.map((c) => ({ name: c.name.trim(), number: digits(c.number), topics: c.topics.trim() })),
})

/** Who gets an alert when a customer needs a person. */
export function Team({ active, state, refresh }: { active: boolean; state: State; refresh: () => Promise<void> }) {
  const { t } = useText()
  const attempt = useAttempt()
  const [fields, setFields] = useState(() => fieldsOf(state.settings))
  const { teamNumber, contacts } = fields
  const dirty = JSON.stringify(settingsOf(fields)) !== JSON.stringify(settingsOf(state.settings))

  const setContacts = (next: Contact[]) => setFields({ ...fields, contacts: next })
  const edit = (at: number, change: Partial<Contact>) => setContacts(contacts.map((c, i) => (i === at ? { ...c, ...change } : c)))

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
      <Bar title={t('Team')} detail={t('Who gets the alerts and who can open the dashboard.')} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-8 p-4 md:p-6">
          <form onSubmit={save} className="flex flex-col gap-8">
            <section className="grid gap-3">
              <div className="grid gap-1">
                <h3 className="text-base font-semibold">{t('Contacts by subject')}</h3>
                <p className="text-muted-foreground">{t('The bot picks the contact by what the customer needs. They reply from the dashboard or the connected phone.')}</p>
              </div>
              {contacts.map((c, i) => (
                <fieldset key={i} className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2">
                  <legend className="sr-only">{c.name || `${t('Contact')} ${i + 1}`}</legend>
                  <div className="grid gap-2">
                    <Label htmlFor={`contactName${i}`}>{t('Name or department')}</Label>
                    <Input id={`contactName${i}`} required maxLength={60} autoComplete="off" className="h-9" value={c.name} onChange={(e) => edit(i, { name: e.target.value })} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor={`contactNumber${i}`}>{t('WhatsApp number')}</Label>
                    <Input id={`contactNumber${i}`} required inputMode="tel" autoComplete="off" placeholder="+55 (49) 99999-8888" className="h-9" value={c.number} onChange={(e) => edit(i, { number: e.target.value })} />
                  </div>
                  <div className="grid gap-2 sm:col-span-2">
                    <Label htmlFor={`contactTopics${i}`}>{t('Subjects')}</Label>
                    <Textarea id={`contactTopics${i}`} required maxLength={300} rows={2} placeholder={t('E.g. quotes, prices and new orders')} value={c.topics} onChange={(e) => edit(i, { topics: e.target.value })} />
                  </div>
                  <Button type="button" variant="destructive" size="sm" className="justify-self-end sm:col-span-2" onClick={() => setContacts(contacts.filter((_, at) => at !== i))}><Trash2Icon />{t('Remove contact')}</Button>
                </fieldset>
              ))}
              <Button type="button" variant="outline" size="lg" className="justify-self-start" disabled={contacts.length >= MAX_CONTACTS} onClick={() => setContacts([...contacts, { name: '', number: '', topics: '' }])}><PlusIcon />{t('Add contact')}</Button>
            </section>

            <section className="grid gap-3 border-t pt-6">
              <div className="grid gap-1">
                <h3 className="text-base font-semibold"><label htmlFor="teamNumber">{t('Default number')}</label></h3>
                <p id="teamNumberHint" className="text-muted-foreground">{t('Gets the alert when no contact fits, and general ones, such as the spending limit. Without it, those only show in the dashboard.')}</p>
              </div>
              <Input id="teamNumber" inputMode="tel" autoComplete="off" placeholder="+55 (49) 99999-8888" className="h-9 max-w-sm" aria-describedby="teamNumberHint" value={teamNumber} onChange={(e) => setFields({ ...fields, teamNumber: e.target.value })} />
            </section>

            <p className="text-muted-foreground">{t('The bot does not reply to the numbers on this page, except in test mode if they are on the list.')}</p>
            <div className="flex items-center justify-end gap-3">
              <span role="status" className="text-muted-foreground">{dirty ? t('Unsaved changes') : ''}</span>
              <Button type="submit" size="lg" className="px-4" disabled={!dirty}>{t('Save contacts')}</Button>
            </div>
          </form>
          <Accounts active={active} />
        </div>
      </div>
    </div>
  )
}
