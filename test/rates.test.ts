import assert from 'node:assert/strict'
import { test } from 'node:test'
import { exchangeRates } from '../src/rates.ts'

test('keeps the exchange rates for hours, and the last ones when the service fails', async (t) => {
  t.mock.method(console, 'error', () => {})
  t.mock.timers.enable({ apis: ['Date'] })
  let answer = () => new Response('down', { status: 500 })
  const fetched = t.mock.method(globalThis, 'fetch', async () => answer())
  await assert.rejects(exchangeRates, /Could not get the exchange rate/)
  answer = () => Response.json([{ date: '2026-12-23', base: 'USD', quote: 'BRL', rate: 5.66 }, { date: 'x', quote: 'EUR', rate: 0 }, { date: 'x', quote: 'BTC', rate: 1 }])
  const expected = { BRL: { rate: 5.66, date: '2026-12-23' } }
  assert.deepEqual(await exchangeRates(), expected)
  await exchangeRates()
  assert.equal(fetched.mock.callCount(), 2)
  t.mock.timers.tick(7 * 3_600_000)
  answer = () => new Response('down', { status: 500 })
  assert.deepEqual(await exchangeRates(), expected)
  assert.equal(fetched.mock.callCount(), 3)
})
