# nouchka-storefront

Checkout service of the Nouchka online shop. Nouchka makes handmade ceramic tableware
(workshop near Paris, showroom in Brooklyn) and sells it on Shopify and wholesale to hotels.

The Shopify checkout posts its payload to this service, which computes the order totals
(subtotal, shipping, VAT, total). All amounts are in cents.

## VAT rules

Nouchka is a French seller. For each order, the VAT rate depends on where it ships:

- Consumers in the EU pay the standard VAT rate of the destination country.
- Businesses in another EU country that provide a valid VAT ID pay no VAT (reverse charge).
- Orders shipped outside the EU pay no VAT.

VAT IDs are only checked for format, offline (`src/checkout/vat-id.ts`).

## Running the tests

Node 24 or later is required: the TypeScript sources run as they are, there is no build step
and no dependency to install.

```sh
npm test
```
