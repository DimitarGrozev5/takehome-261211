import type { ReactNode } from 'react'
import { CalendarDays, FileText } from 'lucide-react'
import { CURRENCIES, type Currency } from '../../src/currencies.ts'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import type { ConvertedInvoice } from './invoice-api.ts'

type Values = ConvertedInvoice['total']
type Amount = ConvertedInvoice['summaryAmounts'][number]
type Group = { description: string; amounts: Amount[] }

const currencySymbol: Record<Currency, string> = { USD: '$', EUR: '€', GBP: '£' }
const integerFormat = new Intl.NumberFormat('en-US')
const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' })

function formatAmount(value: string, currency: Currency) {
  const negative = value.startsWith('-')
  const [whole, fraction = ''] = (negative ? value.slice(1) : value).split('.')
  // Keep the API's decimal precision, including values beyond Number's safe range.
  return `${negative ? '−' : ''}${currencySymbol[currency]}${integerFormat.format(BigInt(whole))}.${fraction.padEnd(2, '0')}`
}

function CurrencyLabel({ currency, source, sourceLabel = 'From invoice' }: {
  currency: Currency
  source: Currency
  sourceLabel?: string
}) {
  const isSourceCurrency = currency === source
  return (
    <>
      <span className="block text-xs font-semibold tracking-wide">{currency}</span>
      <span className={cn('block text-xs font-normal', isSourceCurrency ? 'text-primary' : 'text-muted-foreground')}>
        {isSourceCurrency ? sourceLabel : 'Converted'}
      </span>
    </>
  )
}

function AmountGrid({ values, source, total = false, sourceLabel }: {
  values: Values
  source: Currency
  total?: boolean
  sourceLabel?: string
}) {
  return (
    <dl className={cn('grid grid-cols-3', total ? 'gap-2.5 sm:gap-4' : 'gap-1')}>
      {CURRENCIES.map((currency) => (
        <div
          key={currency}
          className={cn(
            'flex min-w-0 flex-col rounded-lg px-2',
            total ? 'border border-border py-2.5 sm:px-4 sm:py-4' : 'py-1.5',
            currency === source && (total ? 'border-primary/25 bg-accent' : 'bg-accent/70'),
          )}
        >
          <dt><CurrencyLabel currency={currency} source={source} sourceLabel={sourceLabel} /></dt>
          <dd className={cn(
            'mt-auto wrap-anywhere tabular-nums',
            total
              ? 'pt-2 text-base font-medium tracking-tight sm:text-2xl lg:text-3xl'
              : 'pt-1 text-[13px] text-muted-foreground',
            !total && currency === source && 'font-medium text-accent-foreground',
          )}>
            {formatAmount(values[currency], currency)}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function RateNote({ rates }: { rates: ConvertedInvoice['exchangeRates'] }) {
  const dates = [...new Set(rates.quotes.map(({ date }) => date))]
  const formatDate = (date: string) => dateFormat.format(new Date(date))
  const dateLabel = dates.length === 1
    ? formatDate(dates[0])
    : rates.quotes.map(({ quote, date }) => `${quote} ${formatDate(date)}`).join(' · ')

  return (
    <p className="mt-4 flex items-start gap-2 text-sm leading-5 text-muted-foreground">
      <CalendarDays className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>Latest {rates.provider} reference rates · {dateLabel}</span>
    </p>
  )
}

function InvoiceDetails({ groups, source }: { groups: Group[]; source: Currency }) {
  return (
    <>
      <div className="hidden overflow-hidden rounded-xl border border-border bg-card shadow-sm md:block">
        <Table aria-labelledby="breakdown-heading" className="table-fixed">
          <TableHeader>
            <TableRow className="border-border bg-card hover:bg-card">
              <TableHead scope="col" className="w-[43%] px-5 py-3 text-[13px] font-semibold">Description</TableHead>
              {CURRENCIES.map((currency) => (
                <TableHead
                  key={currency}
                  scope="col"
                  className={cn('px-4 py-3 text-right', currency === source && 'bg-accent')}
                >
                  <CurrencyLabel currency={currency} source={source} />
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          {groups.map((group, groupIndex) => (
            <TableBody key={groupIndex} className="border-t border-input/60">
              <TableRow className="border-0 bg-muted hover:bg-muted">
                <TableHead
                  scope="rowgroup"
                  colSpan={4}
                  className="h-auto wrap-break-word whitespace-normal px-5 py-3 text-[15px] leading-5 font-semibold"
                >
                  {group.description}
                </TableHead>
              </TableRow>
              {group.amounts.map(({ label, values }, amountIndex) => (
                <TableRow key={amountIndex} className="border-0 hover:bg-transparent">
                  <TableHead
                    scope="row"
                    className="h-auto wrap-break-word whitespace-normal py-0 pl-7 pr-4 text-[13px] leading-5 font-normal text-muted-foreground"
                  >
                    <span className="block border-l border-border py-1.5 pl-3">{label}</span>
                  </TableHead>
                  {CURRENCIES.map((currency) => (
                    <TableCell
                      key={currency}
                      className={cn(
                        'wrap-break-word whitespace-normal px-4 py-1.5 text-right text-[13px] leading-5 text-muted-foreground tabular-nums',
                        currency === source && 'bg-accent/70 font-medium text-accent-foreground',
                      )}
                    >
                      {formatAmount(values[currency], currency)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          ))}
        </Table>
      </div>

      <div className="space-y-3 md:hidden">
        {groups.map((group, groupIndex) => (
          <section key={groupIndex} className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
            <h3 className="wrap-break-word bg-muted px-4 py-3 text-[15px] leading-5 font-semibold">{group.description}</h3>
            <div className="divide-y divide-border/70 px-4">
              {group.amounts.map(({ label, values }, amountIndex) => (
                <div key={amountIndex} className="py-2.5">
                  <h4 className="mb-1 wrap-break-word pl-2 text-[13px] text-muted-foreground">{label}</h4>
                  <AmountGrid values={values} source={source} />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  )
}

function ItemTotals({ items, source }: { items: ConvertedInvoice['itemTotals']; source: Currency }) {
  const hasAdjustments = items.some(({ calculated, values }) => calculated && values !== null)

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <Table aria-labelledby="breakdown-heading" className="table-fixed">
        <TableHeader>
          <TableRow className="bg-muted hover:bg-muted">
            <TableHead scope="col" className="w-[36%] px-3 py-3 font-semibold sm:w-[43%] sm:px-5">Item</TableHead>
            {CURRENCIES.map((currency) => (
              <TableHead
                key={currency}
                scope="col"
                className={cn(
                  'whitespace-normal px-1.5 py-3 text-right sm:px-4',
                  currency === source && 'bg-accent',
                )}
              >
                <CurrencyLabel currency={currency} source={source} sourceLabel="Invoice currency" />
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map(({ description, values, calculated }, index) => (
            <TableRow key={index}>
              <TableHead scope="row" className="h-auto wrap-anywhere whitespace-normal px-3 py-3.5 leading-5 sm:px-5">
                {description}
                {!values && (
                  <span className="block text-xs font-normal text-muted-foreground">Final amount unavailable</span>
                )}
              </TableHead>
              {CURRENCIES.map((currency) => (
                <TableCell
                  key={currency}
                  aria-describedby={currency === source && calculated && values ? 'item-adjustments-note' : undefined}
                  className={cn(
                    'wrap-anywhere whitespace-normal px-1.5 py-3.5 text-right text-[13px] tabular-nums sm:px-4 sm:text-sm',
                    currency === source && 'bg-accent/70 font-medium',
                  )}
                >
                  {values ? formatAmount(values[currency], currency) : '—'}
                  {currency === source && calculated && values && <sup aria-hidden="true">*</sup>}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {hasAdjustments && (
        <p id="item-adjustments-note" className="border-t border-border px-3 py-2 text-xs text-muted-foreground sm:px-5">
          * Calculated after adjustments
        </p>
      )}
    </div>
  )
}

export function InvoiceResults({ invoice, filename, uploadControl }: {
  invoice: ConvertedInvoice
  filename: string
  uploadControl: ReactNode
}) {
  const { sourceCurrency, exchangeRates, lineItems, itemTotals, summaryAmounts, total, totalOrigin } = invoice
  const groups = summaryAmounts.length ? [...lineItems, { description: 'Invoice summary', amounts: summaryAmounts }] : lineItems

  return (
    <>
      <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Invoice details</h1>
          <p className="mt-2 flex items-start gap-2 text-sm text-muted-foreground">
            <FileText className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span className="wrap-anywhere">{filename}</span>
          </p>
        </div>
        {uploadControl}
      </div>

      <section aria-labelledby="total-heading" className="mt-6 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 id="total-heading" className="text-lg font-semibold">Invoice total</h2>
          <p className="text-sm text-muted-foreground">
            Detected currency <strong className="ml-1 font-semibold text-primary">{sourceCurrency}</strong>
          </p>
        </div>
        <AmountGrid
          values={total}
          source={sourceCurrency}
          total
          sourceLabel={totalOrigin === 'calculated' ? 'Calculated from line items' : 'From invoice'}
        />
        <RateNote rates={exchangeRates} />
      </section>

      {groups.length > 0 && (
        <section aria-labelledby="breakdown-heading" className="mt-7">
          <h2 id="breakdown-heading" className="mb-3 text-lg font-semibold">Invoice items</h2>
          {itemTotals.length ? (
            <>
              <ItemTotals items={itemTotals} source={sourceCurrency} />
              <details className="mt-4">
                <summary className="w-fit cursor-pointer rounded-sm text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-offset-4">
                  All printed amounts
                </summary>
                <div className="mt-3">
                  <InvoiceDetails groups={groups} source={sourceCurrency} />
                </div>
              </details>
            </>
          ) : (
            <InvoiceDetails groups={groups} source={sourceCurrency} />
          )}
        </section>
      )}
    </>
  )
}
