import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Address, CheckoutPayload } from './types.ts';
import { vatRateFor } from './vat.ts';

const paris: Address = { country_code: 'FR', postal_code: '75011', city: 'Paris' };
const berlin: Address = { country_code: 'DE', postal_code: '10115', city: 'Berlin' };
const milan: Address = { country_code: 'IT', postal_code: '20121', city: 'Milano' };
const brooklyn: Address = { country_code: 'US', postal_code: '11211', city: 'Brooklyn' };

function order(address: Address, overrides: Partial<CheckoutPayload> = {}): CheckoutPayload {
  return {
    currency: 'EUR',
    line_items: [{ sku: 'plate-stoneware-27', quantity: 4, unit_price_cents: 3200 }],
    shipping_cents: 1200,
    shipping_address: address,
    customer: { email: 'orders@example.com' },
    ...overrides,
  };
}

describe('vatRateFor', () => {
  it('charges French VAT to a consumer in France', () => {
    assert.equal(vatRateFor(order(paris)), 20);
  });

  it('charges German VAT to a consumer in Germany', () => {
    assert.equal(vatRateFor(order(berlin)), 19);
  });

  it('does not charge VAT on orders shipped outside the EU', () => {
    assert.equal(vatRateFor(order(brooklyn)), 0);
  });
});

describe('vatRateFor, business buyers', () => {
  it('charges French VAT to a French business, even with a VAT ID', () => {
    const payload = order(paris, {
      customer: { email: 'compta@maison-lumiere.example', company: 'Maison Lumière' },
      buyer_vat_id: 'FR12345678901',
    });
    assert.equal(vatRateFor(payload), 20);
  });

  it('does not charge VAT to a German business with a valid VAT ID (NOU-139)', () => {
    const payload = order(berlin, {
      customer: { email: 'einkauf@hotel-spreeblick.example', company: 'Hotel Spreeblick GmbH' },
      buyer_vat_id: 'DE123456789',
    });
    assert.equal(vatRateFor(payload), 0);
  });

  it('does not charge VAT to an Italian business with a valid VAT ID (NOU-139)', () => {
    const payload = order(milan, {
      customer: { email: 'acquisti@albergo-duomo.example', company: 'Albergo Duomo S.r.l.' },
      buyer_vat_id: 'IT12345678901',
    });
    assert.equal(vatRateFor(payload), 0);
  });
});
