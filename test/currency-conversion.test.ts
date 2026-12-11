import assert from 'node:assert/strict'
import { test } from 'node:test'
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

for (const { base, quotes, total } of cases) {
  test(`converts a ${base} invoice with one request for both target rates`, async () => {
    const invoice: Invoice = {
      sourceCurrency: base,
      currencyEvidence: base,
      lineItems: [{ description: 'Support', amounts: [{ label: 'Line total', amount: '100.00' }] }],
      summaryAmounts: [{ label: 'Subtotal', amount: '100.00' }],
      total: '100.00',
    }
    const original = structuredClone(invoice)
    let requestCount = 0
    const exchangeRates = await fetchRates(base, async (input) => {
      requestCount++
      const url = new URL(String(input))
      assert.equal(url.origin + url.pathname, 'https://api.frankfurter.dev/v2/rates')
      assert.equal(url.searchParams.get('base'), base)
      assert.deepEqual(url.searchParams.get('quotes')?.split(',').sort(), quotes.map(({ quote }) => quote).sort())
      return Response.json(quotes.map((quote) => ({ base, ...quote })))
    })

    const result = convertInvoice(invoice, exchangeRates)
    assert.equal(requestCount, 1)
    assert.deepEqual(result.total, total)
    assert.deepEqual(result.lineItems, [{ description: 'Support', amounts: [{ label: 'Line total', values: total }] }])
    assert.deepEqual(result.summaryAmounts, [{ label: 'Subtotal', values: total }])
    assert.deepEqual(result.exchangeRates, { provider: 'Frankfurter', base, quotes })
    assert.equal(result.sourceCurrency, base)
    assert.deepEqual(invoice, original)
  })
}

test('preserves fractional unit prices and converts the printed total directly', () => {
  const invoice: Invoice = {
    sourceCurrency: 'EUR',
    currencyEvidence: 'EUR',
    lineItems: [{ description: 'Usage', amounts: [{ label: 'Rate', amount: '0.00002919' }] }],
    summaryAmounts: [{ label: 'Discount', amount: '-1.00' }],
    total: '12',
  }
  const result = convertInvoice(invoice, {
    provider: 'Frankfurter',
    base: 'EUR',
    quotes: [{ quote: 'USD', rate: 1.005, date: '2026-12-11' }, { quote: 'GBP', rate: 0.8, date: '2026-12-11' }],
  })

  assert.deepEqual(result.lineItems[0].amounts[0].values, { USD: '0.00002934', EUR: '0.00002919', GBP: '0.00002335' })
  assert.deepEqual(result.summaryAmounts[0].values, { USD: '-1.01', EUR: '-1.00', GBP: '-0.80' })
  assert.deepEqual(result.total, { USD: '12.06', EUR: '12', GBP: '9.60' })
})

test('rejects incomplete or invalid rate sets', async () => {
  const usd = { base: 'EUR', quote: 'USD', rate: 1.2, date: '2026-12-11' }
  const gbp = { base: 'EUR', quote: 'GBP', rate: 0.8, date: '2026-12-11' }
  for (const payload of [[usd], [usd, usd], [usd, { ...gbp, base: 'USD' }], [usd, { ...gbp, rate: 0 }]]) {
    await assert.rejects(fetchRates('EUR', async () => Response.json(payload)), { code: 'INVALID_RATES' })
  }
  await assert.rejects(fetchRates('EUR', async () => new Response('invalid JSON')), { code: 'INVALID_RATES' })
})

test('reports rate limiting and unavailable rates', async () => {
  await assert.rejects(fetchRates('EUR', async () => new Response(null, { status: 429 })), { code: 'RATE_LIMITED' })
  await assert.rejects(fetchRates('EUR', async () => new Response(null, { status: 503 })), { code: 'RATES_UNAVAILABLE' })
  await assert.rejects(fetchRates('EUR', async () => { throw new TypeError('fetch failed') }), { code: 'RATES_UNAVAILABLE' })
})
