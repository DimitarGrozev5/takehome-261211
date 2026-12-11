import { expect, test, vi } from 'vitest'
import { convertInvoice } from '../src/convert-invoice.ts'
import type { Currency } from '../src/currencies.ts'
import { fetchRates, type ExchangeRates } from '../src/exchange-rates.ts'
import type { Invoice } from '../src/extract-invoice.ts'

const cases: {
  base: Currency
  quotes: ExchangeRates['quotes']
  total: Record<Currency, string>
}[] = [
  {
    base: 'USD',
    quotes: [{ quote: 'GBP', rate: 0.8, date: '2026-12-10' }, { quote: 'EUR', rate: 0.9, date: '2026-12-11' }],
    total: { USD: '100.00', EUR: '90.00', GBP: '80.00' },
  },
  {
    base: 'EUR',
    quotes: [{ quote: 'GBP', rate: 0.8, date: '2026-12-10' }, { quote: 'USD', rate: 1.2, date: '2026-12-11' }],
    total: { USD: '120.00', EUR: '100.00', GBP: '80.00' },
  },
  {
    base: 'GBP',
    quotes: [{ quote: 'EUR', rate: 1.1, date: '2026-12-10' }, { quote: 'USD', rate: 1.25, date: '2026-12-11' }],
    total: { USD: '125.00', EUR: '110.00', GBP: '100.00' },
  },
]

test.each(cases)('converts a $base invoice with one request for both target rates', async ({ base, quotes, total }) => {
  const invoice: Invoice = {
    sourceCurrency: base,
    currencyEvidence: base,
    lineItems: [{ description: 'Support', amounts: [{ label: 'Line total', amount: '100.00' }] }],
    summaryAmounts: [{ label: 'Subtotal', amount: '100.00' }],
    total: '100.00',
    totalOrigin: 'printed',
  }
  const original = structuredClone(invoice)
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(quotes.map((quote) => ({ base, ...quote }))))
  const exchangeRates = await fetchRates(base, request)

  const result = convertInvoice(invoice, exchangeRates)
  expect(request).toHaveBeenCalledTimes(1)
  const url = new URL(String(request.mock.calls[0][0]))
  expect(url.origin + url.pathname).toBe('https://api.frankfurter.dev/v2/rates')
  expect(url.searchParams.get('base')).toBe(base)
  expect(url.searchParams.get('quotes')?.split(',').sort()).toEqual(quotes.map(({ quote }) => quote).sort())
  expect(result.total).toEqual(total)
  expect(result.lineItems).toEqual([{ description: 'Support', amounts: [{ label: 'Line total', values: total }] }])
  expect(result.summaryAmounts).toEqual([{ label: 'Subtotal', values: total }])
  expect(result.exchangeRates).toEqual({ provider: 'Frankfurter', base, quotes })
  expect(result.sourceCurrency).toBe(base)
  expect(invoice).toEqual(original)
})

test('preserves fractional unit prices and converts the printed total directly', () => {
  const invoice: Invoice = {
    sourceCurrency: 'EUR',
    currencyEvidence: 'EUR',
    lineItems: [{ description: 'Usage', amounts: [{ label: 'Rate', amount: '0.00002919' }] }],
    summaryAmounts: [{ label: 'Discount', amount: '-1.00' }],
    total: '12',
    totalOrigin: 'printed',
  }
  const result = convertInvoice(invoice, {
    provider: 'Frankfurter',
    base: 'EUR',
    quotes: [{ quote: 'USD', rate: 1.005, date: '2026-12-11' }, { quote: 'GBP', rate: 0.8, date: '2026-12-11' }],
  })

  expect(result.lineItems[0].amounts[0].values).toEqual({ USD: '0.00002934', EUR: '0.00002919', GBP: '0.00002335' })
  expect(result.summaryAmounts[0].values).toEqual({ USD: '-1.01', EUR: '-1.00', GBP: '-0.80' })
  expect(result.total).toEqual({ USD: '12.06', EUR: '12', GBP: '9.60' })
})

test('rejects incomplete or invalid rate sets', async () => {
  const usd = { base: 'EUR', quote: 'USD', rate: 1.2, date: '2026-12-11' }
  const gbp = { base: 'EUR', quote: 'GBP', rate: 0.8, date: '2026-12-11' }
  for (const payload of [[usd], [usd, usd], [usd, { ...gbp, base: 'USD' }], [usd, { ...gbp, rate: 0 }]]) {
    await expect(fetchRates('EUR', async () => Response.json(payload))).rejects.toMatchObject({ code: 'INVALID_RATES' })
  }
  await expect(fetchRates('EUR', async () => new Response('invalid JSON'))).rejects.toMatchObject({ code: 'INVALID_RATES' })
})

test('reports rate limiting and unavailable rates', async () => {
  await expect(fetchRates('EUR', async () => new Response(null, { status: 429 }))).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  await expect(fetchRates('EUR', async () => new Response(null, { status: 503 }))).rejects.toMatchObject({ code: 'RATES_UNAVAILABLE' })
  await expect(fetchRates('EUR', async () => { throw new TypeError('fetch failed') })).rejects.toMatchObject({ code: 'RATES_UNAVAILABLE' })
})
