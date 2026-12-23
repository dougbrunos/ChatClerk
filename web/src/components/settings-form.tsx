import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Bar } from '@/components/bar.tsx'
import { useConfirm } from '@/components/confirm.tsx'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { alertsOn, alertsSupported, setAlerts } from '@/lib/alerts.ts'
import { api, isGemini, MODELS, type Settings, type State } from '@/lib/api.ts'
import { formatPhone, placeOf } from '@/lib/phone.ts'
import { useText, type Text } from '@/lib/i18n.ts'
import { useAttempt } from '@/lib/use-attempt.ts'

const MODES: [Settings['mode'], Text, Text][] = [
  ['off', 'Off', 'Replies to no one'],
  ['test', 'Testing', 'Replies only to the test numbers'],
  ['on', 'On', 'Replies to all individual conversations'],
]
const digits = (s: string) => s.replace(/\D/g, '')

export function SettingsForm({ state, refresh }: { state: State; refresh: () => Promise<void> }) {
  const { t, locale } = useText()
  const attempt = useAttempt()
  const confirm = useConfirm()
  const [mode, setMode] = useState(state.settings.mode)
  const [model, setModel] = useState(state.settings.model)
  const [testNumbers, setTestNumbers] = useState(state.settings.testNumbers.map(formatPhone).join('\n'))
  const [teamNumber, setTeamNumber] = useState(formatPhone(state.settings.teamNumber))

  const [dailyLimit, setDailyLimit] = useState(String(state.settings.dailyLimit || ''))
  const [alerts, setAlertsOn] = useState(alertsOn)

  const save = (e: FormEvent) => {
    e.preventDefault()
    return attempt(async () => {
      if (mode === 'on' && state.settings.mode !== 'on' && !await confirm({
        title: 'Turn the bot on for everyone?', description: 'It will reply to all individual conversations on this number.', action: 'Turn on',
      })) return
      await api.saveSettings({
        mode, testNumbers: testNumbers.split(/[\n,;]/).map(digits).filter(Boolean), teamNumber: digits(teamNumber), language: state.settings.language, dailyLimit: Number(dailyLimit), model,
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
            <Row title={<Label htmlFor="model">{t('AI that replies')}</Label>} hint={t('Applies from the next message, and to tests too.')} hintId="modelHint">
              <Select value={model} onValueChange={setModel}>
                <SelectTrigger id="model" aria-describedby="modelHint modelNote" className="h-9! w-full"><SelectValue /></SelectTrigger>
                <SelectContent position="popper">
                  {/* MODEL in .env may be one that isn't on the list. */}
                  {!MODELS.some((m) => m.id === state.settings.model) && <SelectItem value={state.settings.model}>{state.settings.model}</SelectItem>}
                  {MODELS.map(({ id, name }) => (
                    <SelectItem key={id} value={id} disabled={isGemini(id) && !state.geminiKey}>{name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p id="modelNote" className="mt-2 text-muted-foreground empty:hidden">
                {!state.geminiKey ? t('To use Gemini, put GEMINI_API_KEY in the .env file and restart ChatClerk.')
                  : isGemini(model) && t('Use a Google project with billing turned on. On the free plan, Google may use the conversations and have people read them.')}
              </p>
            </Row>
            <Row title={<Label htmlFor="testNumbers">{t('Test numbers')}</Label>} hint={t('One per line, with country and area code. E.g. +55 (49) 99999-8888')} hintId="testNumbersHint">
              <Textarea id="testNumbers" inputMode="tel" rows={3} aria-describedby="testNumbersHint" value={testNumbers} onChange={(e) => setTestNumbers(e.target.value)} />
            </Row>
            <Row title={<Label htmlFor="teamNumber">{t('Number that receives alerts')}</Label>} hint={t('Gets a message when someone needs assistance. The bot does not reply to this number, except in test mode if it is on the list.')} hintId="teamNumberHint">
              <Input id="teamNumber" inputMode="tel" className="h-9" aria-describedby="teamNumberHint" value={teamNumber} onChange={(e) => setTeamNumber(e.target.value)} />
            </Row>
            <Row title={<Label htmlFor="dailyLimit">{t('Daily spending limit, in US dollars')}</Label>} hint={t('Adds up the last 24 hours, including tests. Once reached, the bot calls the team instead of replying. Leave empty for no limit.')} hintId="dailyLimitHint">
              <Input id="dailyLimit" type="number" inputMode="decimal" min={0} max={100000} step="any" className="h-9" aria-describedby="dailyLimitHint" value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} />
            </Row>
            <div className="flex justify-end py-6"><Button type="submit" size="lg" className="px-4">{t('Save settings')}</Button></div>
          </form>
          <div className="border-t pt-4">
            <Row title={t('Alerts in this browser')} hint={t('Plays a sound and shows a notification when someone needs assistance, while the dashboard is open.')}>
              {alertsSupported ? (
                <Button variant="outline" size="lg" onClick={async () => {
                  const on = await setAlerts(!alerts)
                  setAlertsOn(on)
                  if (!on && !alerts) toast.error(t('The browser blocked notifications. Allow them in the site settings.'))
                }}>{alerts ? t('Turn off alerts') : t('Turn on alerts')}</Button>
              ) : <p className="text-muted-foreground">{t('Only available on the computer that runs ChatClerk or over https.')}</p>}
            </Row>
          </div>
          {state.connection === 'connected' && (
            <div className="border-t pt-4">
              <Row title={t('Connected number')} hint={t('To use another number, disconnect this one and scan the QR code again.')}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="grid">
                    <span className="font-medium tabular-nums">{formatPhone(state.number ?? '')}</span>
                    <span className="text-muted-foreground">{placeOf(state.number ?? '', locale)}</span>
                  </span>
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
