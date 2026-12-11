import { afterEach, expect, test, vi } from 'vitest'
import { convertInvoice } from '../src/convert-invoice.ts'
import { uploadInvoice } from '../web/src/invoice-api.ts'

const pdf = new File(['%PDF-1.7'], 'invoice.pdf', { type: 'application/pdf' })
const converted = convertInvoice({
  sourceCurrency: 'EUR',
  currencyEvidence: '€25.00',
  lineItems: [{ description: 'Support', amounts: [{ label: 'Price', amount: '25.00' }] }],
  summaryAmounts: [],
  total: '25.00',
  totalOrigin: 'calculated',
}, {
  provider: 'Frankfurter',
  base: 'EUR',
  quotes: [
    { quote: 'USD', rate: 1.2, date: '2026-12-11' },
    { quote: 'GBP', rate: 0.8, date: '2026-12-11' },
  ],
})

afterEach(() => vi.unstubAllGlobals())

test('accepts a converted invoice from the API', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(converted)))

  await expect(uploadInvoice(pdf)).resolves.toEqual(converted)
})

test.each([
  { name: 'wrong JSON shape', payload: { ok: true } },
  { name: 'unreadable amount', payload: { ...converted, total: { ...converted.total, EUR: '€25.00' } } },
])('returns a retryable error for HTTP 200 with $name', async ({ payload }) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(payload)))

  await expect(uploadInvoice(pdf)).rejects.toMatchObject({
    message: 'The invoice service returned an unreadable response. Try again.',
    retryable: true,
  })
})
