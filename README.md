# Invoice Reader

The TypeScript CLI reads one PDF invoice through Claude and prints its line items, monetary amounts, grand total, and source currency as JSON.

## Run locally

Use Node.js 22.18 or later. Install the dependencies with `yarn install` and set `ANTHROPIC_API_KEY` in your environment or in a `.env` file at the project root.

```dotenv
ANTHROPIC_API_KEY=your-key-here
```

```sh
yarn extract sample-invoices/sample-invoice-03.pdf
yarn typecheck
```

The default model is `claude-sonnet-5-5`. Set `ANTHROPIC_MODEL` to use another Claude model that supports PDFs and structured output. The CLI accepts PDFs up to 10 MiB and sends the file to Anthropic. It prints validated JSON to stdout and errors to stderr with exit status 1.

Amounts are decimal strings in the detected source currency. The CLI supports USD, EUR, and GBP, and reports an error when the currency is ambiguous or unsupported.
