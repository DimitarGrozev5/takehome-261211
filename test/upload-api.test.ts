import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { createApp } from '../src/app.ts'
import { ExchangeRateError, fetchRates, type ExchangeRates } from '../src/exchange-rates.ts'
import { extractInvoice, InvoiceExtractionError, MAX_PDF_BYTES, type Invoice } from '../src/extract-invoice.ts'

vi.mock(import('../src/extract-invoice.ts'), async (original) => ({
  ...await original(),
  extractInvoice: vi.fn(),
}))

vi.mock(import('../src/exchange-rates.ts'), async (original) => ({
  ...await original(),
  fetchRates: vi.fn(),
}))

const pdfContents = '%PDF-1.7\n%%EOF'
const pdf = new Blob([pdfContents], { type: 'application/pdf' })
const invoice: Invoice = {
  sourceCurrency: 'EUR',
  currencyEvidence: 'EUR',
  lineItems: [{ description: 'Support', amounts: [{ label: 'Line total', amount: '100.00' }] }],
  itemTotals: [{ description: 'Support', amount: '100.00', calculated: false }],
  summaryAmounts: [{ label: 'Tax', amount: '10.00' }],
  total: '110.00',
  totalOrigin: 'printed',
}
const rates: ExchangeRates = {
  provider: 'Frankfurter',
  base: 'EUR',
  quotes: [{ quote: 'USD', rate: 1.2, date: '2026-12-11' }, { quote: 'GBP', rate: 0.8, date: '2026-12-11' }],
}

const extract = vi.mocked(extractInvoice)
const fetchExchangeRates = vi.mocked(fetchRates)
let server: Server
let url: string

beforeAll(async () => {
  server = createApp().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  url = `http://127.0.0.1:${port}/api/invoices/convert`
})

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  })
})

beforeEach(() => {
  extract.mockReset().mockResolvedValue(invoice)
  fetchExchangeRates.mockReset().mockResolvedValue(rates)
})

function uploadForm(file = pdf, field = 'file') {
  const form = new FormData()
  form.append(field, file, 'invoice.pdf')
  return form
}

async function expectError(response: Response, status: number, code: string, message: string) {
  expect(response.status).toBe(status)
  expect(response.headers.get('content-type')).toMatch(/^application\/json\b/)
  expect(await response.json()).toEqual({ error: { code, message } })
}

test('accepts a multipart PDF and returns all amounts converted by the shared pipeline', async () => {
  const response = await fetch(url, { method: 'POST', body: uploadForm() })
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    sourceCurrency: 'EUR',
    currencyEvidence: 'EUR',
    lineItems: [{ description: 'Support', amounts: [{ label: 'Line total', values: { EUR: '100.00', USD: '120.00', GBP: '80.00' } }] }],
    itemTotals: [{ description: 'Support', values: { EUR: '100.00', USD: '120.00', GBP: '80.00' }, calculated: false }],
    summaryAmounts: [{ label: 'Tax', values: { EUR: '10.00', USD: '12.00', GBP: '8.00' } }],
    exchangeRates: rates,
    total: { EUR: '110.00', USD: '132.00', GBP: '88.00' },
    totalOrigin: 'printed',
  })
  expect(extract).toHaveBeenCalledExactlyOnceWith(Buffer.from(pdfContents))
  expect(fetchExchangeRates).toHaveBeenCalledExactlyOnceWith('EUR')
})

test('rejects a multipart request without a file', async () => {
  const response = await fetch(url, { method: 'POST', body: new FormData() })
  await expectError(response, 400, 'MISSING_FILE', 'Choose a PDF to upload.')
  expect(extract).not.toHaveBeenCalled()
})

test('rejects a non-multipart request', async () => {
  const response = await fetch(url, { method: 'POST', body: 'not multipart' })
  await expectError(response, 400, 'INVALID_UPLOAD', 'Send the PDF in a multipart form field named file.')
  expect(extract).not.toHaveBeenCalled()
})

test('rejects a malformed multipart request', async () => {
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'multipart/form-data' }, body: 'missing boundary',
  })
  await expectError(response, 400, 'INVALID_UPLOAD', 'Upload exactly one PDF in the file field.')
  expect(extract).not.toHaveBeenCalled()
})

test('rejects an unexpected file field and multiple files', async () => {
  const wrongField = await fetch(url, { method: 'POST', body: uploadForm(pdf, 'invoice') })
  await expectError(wrongField, 400, 'INVALID_UPLOAD', 'Upload exactly one PDF in the file field.')

  const multiple = uploadForm()
  multiple.append('file', pdf, 'extra.pdf')
  const extraFile = await fetch(url, { method: 'POST', body: multiple })
  await expectError(extraFile, 400, 'INVALID_UPLOAD', 'Upload exactly one PDF in the file field.')
  expect(extract).not.toHaveBeenCalled()
})

test('accepts a PDF exactly at the limit and rejects an extra byte before extraction', async () => {
  const maxFile = new Blob([pdf, new Uint8Array(MAX_PDF_BYTES - pdf.size)], { type: 'application/pdf' })
  const withinLimit = await fetch(url, { method: 'POST', body: uploadForm(maxFile) })
  expect(withinLimit.status).toBe(200)
  await withinLimit.json()
  expect(extract.mock.calls[0][0]).toHaveLength(MAX_PDF_BYTES)

  const tooLarge = new Blob([maxFile, 'x'], { type: 'application/pdf' })
  const overLimit = await fetch(url, { method: 'POST', body: uploadForm(tooLarge) })
  await expectError(overLimit, 413, 'PDF_TOO_LARGE', 'Choose a PDF no larger than 10 MiB.')
  expect(extract).toHaveBeenCalledTimes(1)
})

test.each([
  { code: 'INVALID_PDF', status: 415, message: 'Choose a PDF.' },
  { code: 'UNREADABLE_PDF', status: 422, message: 'Try a clearer copy.' },
  { code: 'UNKNOWN_CURRENCY', status: 422, message: 'Could not identify the invoice currency.' },
  { code: 'UNSUPPORTED_CURRENCY', status: 422, message: 'This invoice uses CAD. Supported currencies are USD, EUR, and GBP.' },
  { code: 'ANTHROPIC_ERROR', status: 502, message: 'Claude could not process the invoice.' },
  { code: 'RATE_LIMITED', status: 503, message: 'Claude rate-limited the request.' },
] as const)('maps extraction error $code to HTTP $status', async ({ code, status, message }) => {
  extract.mockRejectedValueOnce(new InvoiceExtractionError(code, message))
  const response = await fetch(url, { method: 'POST', body: uploadForm() })
  await expectError(response, status, code, message)
  expect(fetchExchangeRates).not.toHaveBeenCalled()
})

test.each([
  { code: 'RATES_UNAVAILABLE', status: 502, message: 'Could not reach Frankfurter.' },
  { code: 'RATE_LIMITED', status: 503, message: 'Frankfurter rate-limited the request.' },
] as const)('maps Frankfurter error $code to HTTP $status', async ({ code, status, message }) => {
  fetchExchangeRates.mockRejectedValueOnce(new ExchangeRateError(code, message))
  const response = await fetch(url, { method: 'POST', body: uploadForm() })
  await expectError(response, status, code, message)
})

test.each([
  new InvoiceExtractionError('CONFIGURATION_ERROR', 'Private configuration details'),
  new Error('Private error details'),
])('returns a generic 500 for internal errors', async (error) => {
  extract.mockRejectedValueOnce(error)
  const response = await fetch(url, { method: 'POST', body: uploadForm() })
  await expectError(response, 500, 'INTERNAL_ERROR', 'Could not process the invoice. Try again.')
})
