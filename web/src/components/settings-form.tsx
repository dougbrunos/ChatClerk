import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useConfirm } from '@/components/confirm.tsx'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { api, type Settings, type State } from '@/lib/api.ts'
import { useText, type Text } from '@/lib/i18n.ts'
import { useAttempt } from '@/lib/use-attempt.ts'

const MODES: [Settings['mode'], Text][] = [
  ['off', 'Off: replies to no one'], ['test', 'Test: only the numbers below'], ['on', 'On: replies to all individual conversations'],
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
    <Card>
      <CardHeader><CardTitle><h2>{t('Settings')}</h2></CardTitle></CardHeader>
      <CardContent className="flex flex-col items-start gap-6">
        <form onSubmit={save} className="flex w-full max-w-lg flex-col items-start gap-5">
          <div className="grid w-full gap-2">
            <Label htmlFor="mode">{t('Bot')}</Label>
            <Select value={mode} onValueChange={(next) => next && setMode(next as Settings['mode'])}>
              <SelectTrigger id="mode" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent position="popper">{MODES.map(([id, label]) => <SelectItem key={id} value={id}>{t(label)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid w-full gap-2">
            <Label htmlFor="testNumbers">{t('Test numbers')}</Label>
            <Textarea id="testNumbers" inputMode="numeric" aria-describedby="testNumbersHint" value={testNumbers} onChange={(e) => setTestNumbers(e.target.value)} />
            <p id="testNumbersHint" className="text-muted-foreground">{t('One per line, with country and area code. E.g. 5549999998888')}</p>
          </div>
          <div className="grid w-full gap-2">
            <Label htmlFor="teamNumber">{t('Number that receives alerts')}</Label>
            <Input id="teamNumber" inputMode="numeric" aria-describedby="teamNumberHint" value={teamNumber} onChange={(e) => setTeamNumber(e.target.value)} />
            <p id="teamNumberHint" className="text-muted-foreground">{t('Gets a message when someone needs assistance. The bot does not reply to this number, except in test mode if it is on the list.')}</p>
          </div>
          <Button type="submit">{t('Save settings')}</Button>
        </form>
        {state.connection === 'connected' && <Button variant="destructive" onClick={logout}>{t('Disconnect WhatsApp')}</Button>}
      </CardContent>
    </Card>
  )
}
