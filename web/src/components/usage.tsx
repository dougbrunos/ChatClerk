import { useEffect, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, type Usage as UsageData } from '@/lib/api.ts'
import { useText, type Text } from '@/lib/i18n.ts'
import { useAttempt } from '@/lib/use-attempt.ts'

const PERIODS: Text[] = ['Today', 'Last 7 days', 'This month']

/** Period starts in the browser's time zone: the server may run in another one (Docker uses UTC). */
function periodStarts() {
  const now = new Date()
  const day = (year: number, month: number, date: number) => new Date(year, month, date).getTime()
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()]
  return [day(y, m, d), day(y, m, d - 6), day(y, m, 1)]
}

/** `version` changes when there may be something new to load. */
export function Usage({ active, version }: { active: boolean; version: unknown }) {
  const { t, locale } = useText()
  const attempt = useAttempt()
  const [periods, setPeriods] = useState<UsageData[]>()

  useEffect(() => {
    if (!active) return
    let current = true
    void attempt(async () => {
      const next = await Promise.all(periodStarts().map(api.usage))
      if (current) setPeriods(next)
    })
    return () => { current = false }
  }, [active, version])

  // Most calls cost less than a cent.
  const money = (value: number) => new Intl.NumberFormat(locale, {
    style: 'currency', currency: 'USD', minimumFractionDigits: value > 0 && value < 1 ? 4 : 2,
  }).format(value)
  const count = (value: number) => new Intl.NumberFormat(locale).format(value)

  if (!periods) return <p className="text-muted-foreground">{t('Loading…')}</p>
  const month = periods[2]!

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground">
        {month.apiKey
          ? t('Estimates in US dollars. The official bill is in the Anthropic Console.')
          : t('No API key is set, so ChatClerk uses the Claude account logged in on this machine. On a subscription these amounts are not charged: they show what the same usage would cost through the API.')}
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        {periods.map((p, i) => (
          <Card key={PERIODS[i]}>
            <CardHeader>
              <CardDescription><h2>{t(PERIODS[i]!)}</h2></CardDescription>
              <CardTitle className="text-2xl tabular-nums">{money(p.customers.cost)}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 tabular-nums [&_dt]:text-muted-foreground">
                <dt>{t('Calls to Claude')}</dt><dd className="text-right">{count(p.customers.calls)}</dd>
                <dt>{t('Average per call')}</dt><dd className="text-right">{p.customers.calls ? money(p.customers.cost / p.customers.calls) : '–'}</dd>
                <dt>{t('Tokens read')}</dt><dd className="text-right">{count(p.customers.input)}</dd>
                <dt>{t('Tokens written')}</dt><dd className="text-right">{count(p.customers.output)}</dd>
                <dt>{t('Tests, not included above')}</dt><dd className="text-right">{money(p.tests.cost)}</dd>
              </dl>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle><h2>{t('By conversation, this month')}</h2></CardTitle>
          <CardDescription>{t('Every call sends all of Knowledge and the recent messages, so long pages make every reply more expensive.')}</CardDescription>
        </CardHeader>
        <CardContent>
          {!month.conversations.length ? <p className="text-muted-foreground">{t('Nothing recorded yet. Usage counts from this version on.')}</p> : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('Customer')}</TableHead>
                  <TableHead className="text-right">{t('Calls to Claude')}</TableHead>
                  <TableHead className="text-right">{t('Cost')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {month.conversations.map((c) => (
                  <TableRow key={c.chat}>
                    <TableCell className="max-w-40 truncate">{c.name || c.chat}</TableCell>
                    <TableCell className="text-right tabular-nums">{count(c.calls)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(c.cost)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
