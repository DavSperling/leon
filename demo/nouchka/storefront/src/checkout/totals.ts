import type { CheckoutPayload } from './types.ts';
import { vatRateFor } from './vat.ts';

export interface OrderTotals {
  subtotalCents: number;
  shippingCents: number;
  /** Percent. */
  vatRate: number;
  vatCents: number;
  totalCents: number;
}

/** Prices are excluding VAT. VAT applies to the goods and to the shipping. */
export function computeTotals(payload: CheckoutPayload): OrderTotals {
  const subtotalCents = payload.line_items.reduce(
    (sum, item) => sum + item.quantity * item.unit_price_cents,
    0,
  );
  const shippingCents = payload.shipping_cents;
  const vatRate = vatRateFor(payload);
  const vatCents = Math.round(((subtotalCents + shippingCents) * vatRate) / 100);
  return {
    subtotalCents,
    shippingCents,
    vatRate,
    vatCents,
    totalCents: subtotalCents + shippingCents + vatCents,
  };
}
