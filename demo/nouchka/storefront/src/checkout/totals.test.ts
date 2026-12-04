import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeTotals } from './totals.ts';
import type { CheckoutPayload } from './types.ts';

function order(country_code: string, city: string, postal_code: string): CheckoutPayload {
  return {
    currency: 'EUR',
    line_items: [
      { sku: 'plate-stoneware-27', quantity: 4, unit_price_cents: 3200 },
      { sku: 'bowl-celadon-15', quantity: 2, unit_price_cents: 1800 },
    ],
    shipping_cents: 1200,
    shipping_address: { country_code, postal_code, city },
    customer: { email: 'orders@example.com' },
  };
}

describe('computeTotals', () => {
  it('adds German VAT on goods and shipping for a consumer in Germany', () => {
    assert.deepEqual(computeTotals(order('DE', 'Hamburg', '20095')), {
      subtotalCents: 16400,
      shippingCents: 1200,
      vatRate: 19,
      vatCents: 3344,
      totalCents: 20944,
    });
  });

  it('adds no VAT on an export to the US', () => {
    const totals = computeTotals(order('US', 'Brooklyn', '11211'));
    assert.equal(totals.vatCents, 0);
    assert.equal(totals.totalCents, 17600);
  });
});
