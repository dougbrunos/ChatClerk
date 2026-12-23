import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Bar } from '@/components/bar.tsx'
import { useConfirm } from '@/components/confirm.tsx'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api, type Settings, type State } from '@/lib/api.ts'
import { useText, type Text } from '@/lib/i18n.ts'
import { useAttempt } from '@/lib/use-attempt.ts'

const MODES: [Settings['mode'], Text, Text][] = [
  ['off', 'Off', 'Replies to no one'],
  ['test', 'Testing', 'Replies only to the test numbers'],
  ['on', 'On', 'Replies to all individual conversations'],
]
const digits = (s: string) => s.replace(/\D/g, '')

export function SettingsForm({ state, refresh }: { state: State; refresh: () => Promise<void> }) {
  const { t } = useText()
  const attempt = useAttempt()
  const confirm = useConfirm()
  const [mode, setMode] = useState(state.settings.mode)
  const [testNumbers, setTestNumbers] = useState(state.settings.testNumbers.join('\n'))
  const [teamNumber, setTeamNumber] = useState(state.settings.teamNumber)

  const save = (e: FormEvent) => {
    e.preventDefault()
    return attempt(async () => {
      if (mode === 'on' && state.settings.mode !== 'on' && !await confirm({
        title: 'Turn the bot on for everyone?', description: 'It will reply to all individual conversations on this number.', action: 'Turn on',
      })) return
      await api.saveSettings({
        mode, testNumbers: testNumbers.split(/[\n,;]/).map(digits).filter(Boolean), teamNumber: digits(teamNumber), language: state.settings.language,
      })
      toast.success(t('Settings saved.'))
      await refresh()
    })
  }

  const logout = () => attempt(async () => {
    if (!await confirm({ title: 'Disconnect this number?', description: 'You will need to scan the QR code again.', action: 'Disconnect', destructive: true })) return
    await api.logout()
    await refresh()
  })

  return (
    <div className="flex h-full flex-col">
      <Bar title={t('Settings')} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl p-4 md:p-6">
          <form onSubmit={save}>
            <fieldset aria-describedby="modeHint">
              <Row title={<legend className="contents">{t('Bot')}</legend>} hint={t('Who the bot replies to on WhatsApp.')} hintId="modeHint">
                <div className="grid gap-2">
                  {MODES.map(([id, label, description]) => (
                    <label key={id} className="flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 hover:bg-muted/50 has-checked:border-brand has-checked:bg-brand/5 has-focus-visible:ring-3 has-focus-visible:ring-ring/50 dark:has-checked:bg-brand/15">
                      <input type="radio" name="mode" value={id} checked={mode === id} onChange={() => setMode(id)} className="mt-0.5 size-4 shrink-0 accent-brand outline-none" />
                      <span className="grid gap-0.5"><span className="font-medium">{t(label)}</span><span className="text-muted-foreground">{t(description)}</span></span>
                    </label>
                  ))}
                </div>
              </Row>
            </fieldset>
            <Row title={<Label htmlFor="testNumbers">{t('Test numbers')}</Label>} hint={t('One per line, with country and area code. E.g. 5549999998888')} hintId="testNumbersHint">
              <Textarea id="testNumbers" inputMode="numeric" rows={3} aria-describedby="testNumbersHint" value={testNumbers} onChange={(e) => setTestNumbers(e.target.value)} />
            </Row>
            <Row title={<Label htmlFor="teamNumber">{t('Number that receives alerts')}</Label>} hint={t('Gets a message when someone needs assistance. The bot does not reply to this number, except in test mode if it is on the list.')} hintId="teamNumberHint">
              <Input id="teamNumber" inputMode="numeric" className="h-9" aria-describedby="teamNumberHint" value={teamNumber} onChange={(e) => setTeamNumber(e.target.value)} />
            </Row>
            <div className="flex justify-end py-6"><Button type="submit" size="lg" className="px-4">{t('Save settings')}</Button></div>
          </form>
          {state.connection === 'connected' && (
            <div className="border-t pt-4">
              <Row title={t('Connected number')} hint={t('To use another number, disconnect this one and scan the QR code again.')}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="font-medium tabular-nums">{state.number}</span>
                  <Button variant="destructive" size="lg" onClick={logout}>{t('Disconnect WhatsApp')}</Button>
                </div>
              </Row>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** What the setting is on the left, its control on the right. */
function Row({ title, hint, hintId, children }: { title: ReactNode; hint: string; hintId?: string; children: ReactNode }) {
  return (
    <div className="grid gap-3 border-b py-6 first:pt-2 last:border-b-0 md:grid-cols-[2fr_3fr] md:gap-10">
      <div className="grid content-start gap-1.5">
        <div className="font-medium">{title}</div>
        <p id={hintId} className="text-muted-foreground">{hint}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}
