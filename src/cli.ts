import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { loadEnvFile } from 'node:process'
import { convertInvoice } from './convert-invoice.ts'
import { fetchRates } from './exchange-rates.ts'
import { extractInvoice, MAX_PDF_BYTES } from './extract-invoice.ts'

async function main(args: string[]): Promise<void> {
  const convert = args[0] === '--convert'
  const usage = `Usage: yarn ${convert ? 'convert' : 'extract'} <invoice.pdf>`
  const paths = convert ? args.slice(1) : args
  if (paths[0] === '--') paths.shift()
  if (paths.length === 1 && (paths[0] === '--help' || paths[0] === '-h')) {
    console.log(usage)
    return
  }
  if (paths.length !== 1) throw new Error(usage)

  const [file] = paths
  const info = await stat(file).catch(() => {
    throw new Error(`Could not open "${file}". Check the path and file permissions.`)
  })
  if (!info.isFile()) throw new Error(`"${file}" is not a regular file.`)
  if (info.size > MAX_PDF_BYTES) throw new Error('Choose a PDF no larger than 10 MiB.')
  const pdf = await readFile(file).catch(() => {
    throw new Error(`Could not read "${file}". Check the file permissions.`)
  })

  if (existsSync('.env')) loadEnvFile()
  const invoice = await extractInvoice(pdf)
  const result = convert ? convertInvoice(invoice, await fetchRates(invoice.sourceCurrency)) : invoice
  console.log(JSON.stringify(result, null, 2))
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Invoice processing failed.')
  process.exitCode = 1
})
