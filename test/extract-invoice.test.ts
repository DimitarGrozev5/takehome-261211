import Anthropic from '@anthropic-ai/sdk'
import { expect, test, vi } from 'vitest'
import { extractInvoice, MAX_PDF_BYTES, type Invoice } from '../src/extract-invoice.ts'

const pdf = Buffer.from('%PDF-1.7\n%%EOF')
const model = 'claude-sonnet-5-5'
const invoice: Invoice = {
  sourceCurrency: 'EUR',
  currencyEvidence: '€25.00',
  lineItems: [{
    description: 'Support',
    amounts: [{ label: 'Unit price', amount: '25.00' }, { label: 'Line total', amount: '50.00' }],
  }],
  itemTotals: [{ description: 'Support', amount: '50.00', calculated: false }],
  summaryAmounts: [{ label: 'Tax', amount: '10.00' }],
  total: '60.00',
  totalOrigin: 'printed',
}
const draft = {
  documentStatus: 'invoice',
  sourceCurrency: 'eur',
  currencyEvidence: invoice.currencyEvidence,
  lineItems: [{
    description: 'Support',
    itemRole: 'item',
    amounts: [
      { label: 'Unit price', amount: '25.00', isLineTotal: false },
      { label: 'Line total', amount: '50.00', isLineTotal: true },
    ],
  }],
  summaryAmounts: invoice.summaryAmounts,
  total: invoice.total,
  lineTotalsCoverInvoice: false,
}

function mockAnthropic() {
  const fetch = vi.fn<typeof globalThis.fetch>()
  const client = new Anthropic({ apiKey: 'test-key', baseURL: 'https://anthropic.invalid', maxRetries: 0, fetch })
  return { client, fetch }
}

function claudeMessage(text: string, stopReason = 'end_turn') {
  return Response.json({
    id: 'msg_mock',
    role: 'assistant',
    type: 'message',
    model,
    stop_reason: stopReason,
    stop_sequence: null,
    content: [{ type: 'text', text }],
    usage: { input_tokens: 100, output_tokens: 100 },
  })
}

test('sends the original PDF as a document and returns a validated invoice', async () => {
  const { client, fetch } = mockAnthropic()
  fetch.mockResolvedValue(claudeMessage(JSON.stringify(draft)))

  await expect(extractInvoice(pdf, { client, model })).resolves.toEqual(invoice)
  expect(fetch).toHaveBeenCalledTimes(1)
  const [url, options] = fetch.mock.calls[0]
  expect(new URL(String(url)).pathname).toBe('/v1/messages')
  expect(options?.method).toBe('POST')
  expect(JSON.parse(String(options?.body))).toMatchObject({
    model,
    output_config: { format: { type: 'json_schema' } },
    messages: [{ role: 'user', content: [
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf.toString('base64') } },
      { type: 'text', text: expect.any(String) },
    ] }],
  })
})

test('rejects invalid and oversized inputs before calling Anthropic', async () => {
  const { client, fetch } = mockAnthropic()
  await expect(extractInvoice(Buffer.from('not a PDF'), { client })).rejects.toMatchObject({ code: 'INVALID_PDF' })
  await expect(extractInvoice(Buffer.alloc(MAX_PDF_BYTES + 1), { client })).rejects.toMatchObject({ code: 'PDF_TOO_LARGE' })
  expect(fetch).not.toHaveBeenCalled()
})

test.each(['$', '$25.00'])('accepts USD with %s as the only currency evidence', async (currencyEvidence) => {
  const { client, fetch } = mockAnthropic()
  fetch.mockResolvedValue(claudeMessage(JSON.stringify({ ...draft, sourceCurrency: 'USD', currencyEvidence })))

  await expect(extractInvoice(pdf, { client })).resolves.toEqual({ ...invoice, sourceCurrency: 'USD', currencyEvidence })
})

test('calculates the missing grand total from the five line totals on invoice 01', async () => {
  const { client, fetch } = mockAnthropic()
  const lineItems = [
    { description: 'Item 1', unitPrice: '4', total: '12.00' },
    { description: 'Item 2', unitPrice: '23', total: '46.00' },
    { description: 'Some other thing', unitPrice: '1', total: '1.00' },
    { description: 'Test', unitPrice: '22', total: '220.00' },
    { description: 'Test Item', unitPrice: '33', total: '363.00' },
  ].map(({ description, unitPrice, total }) => ({
    description,
    itemRole: 'item',
    amounts: [
      { label: 'Unit Price', amount: unitPrice, isLineTotal: false },
      { label: 'Total', amount: total, isLineTotal: true },
    ],
  }))
  fetch.mockResolvedValue(claudeMessage(JSON.stringify({
    ...draft,
    sourceCurrency: 'USD',
    currencyEvidence: '$',
    lineItems,
    summaryAmounts: [{ label: 'Subtotal', amount: '0.00' }, { label: 'Total Tax', amount: '0.00' }],
    total: null,
    lineTotalsCoverInvoice: true,
  })))

  await expect(extractInvoice(pdf, { client })).resolves.toMatchObject({
    sourceCurrency: 'USD',
    total: '642.00',
    totalOrigin: 'calculated',
    itemTotals: lineItems.map(({ description, amounts }) => ({
      description,
      amount: amounts[1].amount,
      calculated: false,
    })),
  })
})

test('applies each related discount once and preserves every printed row', async () => {
  const { client, fetch } = mockAnthropic()
  const lineItems = [
    { description: 'Cached Egress GB', itemRole: 'item', amount: '0.02' },
    { description: 'Usage detail', itemRole: 'detail', amount: '0.02' },
    { description: 'Discount', itemRole: 'adjustment', amount: '-0.02' },
    { description: 'Pro Plan', itemRole: 'item', amount: '25.00' },
  ].map(({ description, itemRole, amount }) => ({
    description, itemRole, amounts: [{ label: 'Amount', amount, isLineTotal: true }],
  }))
  fetch.mockResolvedValue(claudeMessage(JSON.stringify({
    ...draft, lineItems, total: '25.00',
  })))

  await expect(extractInvoice(pdf, { client })).resolves.toMatchObject({
    total: '25.00',
    itemTotals: [
      { description: 'Cached Egress GB', amount: '0.00', calculated: true },
      { description: 'Pro Plan', amount: '25.00', calculated: false },
    ],
    lineItems: lineItems.map(({ description, amounts }) => ({
      description,
      amounts: amounts.map(({ label, amount }) => ({ label, amount })),
    })),
  })
})

test.each([0, 2])('rejects a missing grand total with %i marked totals on one line', async (totalCount) => {
  const { client, fetch } = mockAnthropic()
  fetch.mockResolvedValue(claudeMessage(JSON.stringify({
    ...draft,
    lineItems: [{
      description: 'Support',
      itemRole: 'item',
      amounts: draft.lineItems[0].amounts.map((amount, index) => ({ ...amount, isLineTotal: index < totalCount })),
    }],
    summaryAmounts: [],
    total: null,
    lineTotalsCoverInvoice: true,
  })))

  await expect(extractInvoice(pdf, { client })).rejects.toMatchObject({ code: 'INCOMPLETE_INVOICE' })
})

test.each([
  { name: 'unknown currency', changes: { sourceCurrency: null, currencyEvidence: null }, code: 'UNKNOWN_CURRENCY' },
  { name: 'unsupported currency', changes: { sourceCurrency: 'CAD', currencyEvidence: 'CAD' }, code: 'UNSUPPORTED_CURRENCY' },
  { name: 'unreadable document', changes: { documentStatus: 'unreadable' }, code: 'UNREADABLE_PDF' },
  { name: 'non-invoice document', changes: { documentStatus: 'not_invoice' }, code: 'NOT_AN_INVOICE' },
  { name: 'missing grand total with tax outside the line totals', changes: { total: null }, code: 'INCOMPLETE_INVOICE' },
  { name: 'missing line items', changes: { lineItems: [] }, code: 'INCOMPLETE_INVOICE' },
  { name: 'missing line amounts', changes: { lineItems: [{ description: 'Support', itemRole: 'item', amounts: [] }] }, code: 'INCOMPLETE_INVOICE' },
  { name: 'invalid amount format', changes: { total: '€60.00' }, code: 'INVALID_RESPONSE' },
])('rejects a response with $name', async ({ changes, code }) => {
  const { client, fetch } = mockAnthropic()
  fetch.mockResolvedValue(claudeMessage(JSON.stringify({ ...draft, ...changes })))
  await expect(extractInvoice(pdf, { client })).rejects.toMatchObject({ code })
})

test('rejects malformed JSON', async () => {
  const { client, fetch } = mockAnthropic()
  fetch.mockResolvedValue(claudeMessage('{"total":'))
  await expect(extractInvoice(pdf, { client })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
})

test.each(['max_tokens', 'model_context_window_exceeded', 'refusal'])('rejects a Claude response stopped by %s', async (stopReason) => {
  const { client, fetch } = mockAnthropic()
  fetch.mockResolvedValue(claudeMessage(JSON.stringify(draft), stopReason))
  await expect(extractInvoice(pdf, { client })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
})

test.each([
  { status: 400, message: 'Could not process PDF', code: 'UNREADABLE_PDF' },
  { status: 401, message: 'Invalid API key', code: 'CONFIGURATION_ERROR' },
  { status: 429, message: 'Rate limit exceeded', code: 'RATE_LIMITED' },
  { status: 503, message: 'Service unavailable', code: 'ANTHROPIC_ERROR' },
])('maps Anthropic HTTP $status to $code', async ({ status, message, code }) => {
  const { client, fetch } = mockAnthropic()
  fetch.mockResolvedValue(Response.json({ type: 'error', error: { type: 'api_error', message } }, { status }))
  await expect(extractInvoice(pdf, { client })).rejects.toMatchObject({ code })
})

test('reports an Anthropic network failure', async () => {
  const { client, fetch } = mockAnthropic()
  fetch.mockRejectedValue(new TypeError('fetch failed'))
  await expect(extractInvoice(pdf, { client })).rejects.toMatchObject({ code: 'ANTHROPIC_ERROR' })
})
