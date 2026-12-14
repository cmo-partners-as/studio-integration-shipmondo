# Shipmondo shipments and labels

Node.js code for the Shipmondo API v3: list carriers and products, find the nearest service point or parcel locker, get a price, book a shipment and save the label as a PDF. Booking is a dry run until you add `--yes`.

Part of the CMO Studio integrations catalog. MIT licensed, no dependencies, Node.js 22 or newer.

## When to use it

You run a webshop or booking system and want labels from your own code instead of clicking in a dashboard. Shipmondo is one account that reaches many carriers (PostNord, Bring and more) with one API. We book our own parcels this way after payment.

## Setup

1. Make a Shipmondo account. Create API credentials: Shipmondo > Settings > Integrations > API (an API user and an API key).
2. Test in the sandbox first: https://shipmondo.dev/docs/sandbox . It needs its own sandbox account, with its own credentials.
3. Copy `.env.example` to `.env`, fill it in, then load it: `set -a; source .env; set +a`.
4. Copy `shipment.example.json` and put in your own sender, receiver and parcel. Weight is in grams, sizes in cm.

## Run locally

```bash
node cli.js carriers --to NO
node cli.js products --from NO --to NO --carrier post_nord      # find product codes that work for your account
node cli.js service-points --product PN_MC --zip 0150 --city Oslo
node cli.js quote shipment.example.json
node cli.js book shipment.example.json                          # dry run: prints the request body
node cli.js book shipment.example.json --yes                    # books and saves label-<id>.pdf
node cli.js label <shipment id>
npm test                                                         # fake server, books nothing
```

## What to know

- Auth is HTTP Basic: API user as the user name, API key as the password.
- `own_agreement: false` books on Shipmondo's agreement; `true` uses your own carrier agreement. The request needs `product_code`, `service_codes` (can be an empty string), `own_agreement` and `parcels`, and `parties` with a `sender` and a `receiver`.
- Product codes and required services depend on your account and route. Run `products` and use what it returns. Some products require a service point; then pass `service_point_id` or set `automatic_select_service_point` to true.
- `reference` is printed on the label when the carrier allows it. `book` looks up the reference first, so running it twice does not make two shipments.
- If the network drops during booking, the error is marked "ambiguous": the shipment may exist. Look for the reference in Shipmondo before you book again.
- The label comes back in the booking answer when you send `label_format` (this code uses `a4_pdf`), or from `GET /shipments/{id}/labels`.
- Shipments cost real money in production. Use the sandbox until the flow is right, and never run `--yes` in a loop.

## Deploy on CMO Studio

This is a library and command line tool, not a web app, so it has no Deploy button. Browse the template gallery at https://studio.cmopartners.co/templates/ . To use it in a CMO Studio project, copy `shipmondo.js` into your app, set the two variables in the project settings and call `book` from server code after an order is paid.

## For AI agents

- Files to adapt: `shipmondo.js` (all API calls; `buildShipment` and `book` are the ones you will wire into an order flow) and `cli.js` (for manual use). `shipment.example.json` shows the input shape.
- Set `SHIPMONDO_API_USER` and `SHIPMONDO_API_KEY` in CMO Studio with `request_env_values` (the person pastes them, you never see or copy them), then check with `list_env`. Optional: `SHIPMONDO_API_URL` for the sandbox.
- Pitfalls:
  - Never copy credentials from any MCP config or chat. Ask for them with `request_env_values`.
  - Do not book from a page load or a retry loop. Book once per paid order, keyed by the order reference.
  - Check the receiver has a name, street, postal code and city before booking; the carrier rejects incomplete addresses.
  - Weight must be in grams (an integer) and sizes in cm. Wrong units give the wrong price or a rejection.
  - Keep label files private; they contain the customer's address.

## Docs this example is written from

- Official OpenAPI spec (endpoints, fields, basic auth, production and sandbox servers): https://app.shipmondo.com/api/public/v3/openapi.json
- Developer docs: https://shipmondo.dev , sandbox: https://shipmondo.dev/docs/sandbox , credentials: https://shipmondo.dev/docs/getting-started

## Credit

Built by CMO Partners. **Used in:** [Badstueshop](https://badstueshop.no/).
