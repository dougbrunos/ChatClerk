import { useEffect, useState } from 'react'
import { Bar } from '@/components/bar.tsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, type Usage as UsageData } from '@/lib/api.ts'
import { formatPhone } from '@/lib/phone.ts'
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

  const month = periods?.[2]
  const highest = Math.max(...(month?.conversations.map((c) => c.cost) ?? []))
  const rows: [Text, (p: UsageData) => string][] = [
    ['Calls to Claude', (p) => count(p.customers.calls)],
    ['Average per call', (p) => p.customers.calls ? money(p.customers.cost / p.customers.calls) : '–'],
    ['Tokens read', (p) => count(p.customers.input)],
    ['Tokens written', (p) => count(p.customers.output)],
    ['Tests, not included above', (p) => money(p.tests.cost)],
  ]

  return (
    <div className="flex h-full flex-col">
      <Bar title={t('Usage')} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!periods || !month ? <p className="p-6 text-muted-foreground">{t('Loading…')}</p> : (
          <div className="mx-auto flex max-w-4xl flex-col gap-10 p-4 md:p-6">
            <section className="grid gap-4">
              {/* One table instead of a card per period: the point is to compare them. */}
              <table className="w-full text-right tabular-nums [&_td]:py-2.5 [&_td]:pl-2 [&_th]:py-2.5 [&_th]:font-normal [&_th]:text-muted-foreground">
                <thead>
                  <tr><td />{PERIODS.map((period) => <th key={period} scope="col" className="pl-2">{t(period)}</th>)}</tr>
                </thead>
                <tbody className="[&_tr]:border-t">
                  <tr>
                    <th scope="row" className="text-left">{t('Cost')}</th>
                    {periods.map((p, i) => <td key={i} className="text-sm font-semibold tracking-tight sm:py-5! sm:text-2xl lg:text-3xl">{money(p.customers.cost)}</td>)}
                  </tr>
                  {rows.map(([label, value]) => (
                    <tr key={label}><th scope="row" className="text-left">{t(label)}</th>{periods.map((p, i) => <td key={i}>{value(p)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
              <p className="max-w-prose text-muted-foreground">
                {month.apiKey
                  ? t('Estimates in US dollars. The official bill is in the Anthropic Console.')
                  : t('No API key is set, so ChatClerk uses the Claude account logged in on this machine. On a subscription these amounts are not charged: they show what the same usage would cost through the API.')}
              </p>
            </section>
            <section className="grid gap-3">
              <h3 className="text-base font-semibold">{t('By conversation, this month')}</h3>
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
                        <TableCell className="w-full max-w-0 py-3">
                          <span className="block truncate">{c.name || formatPhone(c.chat) || t('Deleted conversations')}</span>
                          <span aria-hidden className="mt-1.5 block h-1.5 rounded-full bg-brand" style={{ width: `${highest ? (c.cost / highest) * 100 : 0}%` }} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{count(c.calls)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(c.cost)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              <p className="max-w-prose text-muted-foreground">{t('Every call sends all of Knowledge and the recent messages, so long pages make every reply more expensive.')}</p>
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
