# Invoice Reader

Invoice Reader extracts monetary amounts from one PDF invoice through Claude and shows them in USD, EUR, and GBP. The React app uses the same conversion pipeline as the CLI.

## Run locally

Use Node.js 22.18 or later. Install the dependencies with `yarn install` and set `ANTHROPIC_API_KEY` in your environment or in a `.env` file at the project root.

```dotenv
ANTHROPIC_API_KEY=your-key-here
```

Start Express with `yarn start:api` in one terminal and Vite with `yarn dev:web` in another. Open the URL printed by Vite and choose a PDF. Vite proxies upload requests to port 3000 by default. If Express uses a different port, set `INVOICE_API_URL` to its base URL before starting Vite.

Run `yarn build:web` to build the frontend into `dist/web`.

## CLI and checks

```sh
yarn extract sample-invoices/sample-invoice-03.pdf
yarn convert sample-invoices/sample-invoice-03.pdf
yarn test
yarn typecheck
```

Use the path to your own PDF if you do not have the local sample invoice.

The default model is `claude-sonnet-5-5`. Set `ANTHROPIC_MODEL` to use another Claude model that supports PDFs and structured output. The CLI accepts PDFs up to 10 MiB and sends the file to Anthropic. It prints validated JSON to stdout and errors to stderr with exit status 1.

Amounts are decimal strings in the detected source currency. A bare `$` means USD when the invoice gives no other currency indication. The CLI supports USD, EUR, and GBP, and reports an error when the currency is ambiguous or unsupported.

`yarn convert` fetches the latest published reference rates for both target currencies in one Frankfurter request. It returns each line amount, summary amount, and the invoice total in USD, EUR, and GBP. If the printed grand total is missing and the final line amounts cover the full invoice, the app sums those amounts and labels the result “Calculated from line items.” The `totalOrigin` field indicates whether the total was printed or calculated. Source amounts keep their original precision. Converted values have at least two decimal places and keep extra places for amounts such as fractional unit prices. The `exchangeRates` field records the provider, rates, and their dates.

## Upload API

Start the local Express server with `yarn start:api`. It listens at `http://127.0.0.1:3000` by default. Set `PORT` to choose another port.

```sh
curl -F "file=@sample-invoices/sample-invoice-03.pdf" http://127.0.0.1:3000/api/invoices/convert
```

The endpoint accepts one PDF of up to 10 MiB in the `file` field. A successful response contains the same converted invoice JSON as `yarn convert`. Errors use the HTTP status and an `error` object containing a `code` and a user-facing `message`.
