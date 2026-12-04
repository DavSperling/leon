import type { CheckoutPayload } from './types.ts';
import { parseVatId } from './vat-id.ts';

const SELLER_COUNTRY = 'FR';

/** Standard VAT rates, in percent, of the EU countries we ship to. */
const STANDARD_RATES: Record<string, number> = {
  FR: 20,
  DE: 19,
  IT: 22,
  ES: 21,
  NL: 21,
  BE: 21,
};

/** True when a business in another EU country gave a valid VAT ID for the destination. */
function isReverseCharge(payload: CheckoutPayload, destination: string): boolean {
  if (destination === SELLER_COUNTRY) return false;
  const vatId = payload.customer.vat_number;
  if (!vatId) return false;
  return parseVatId(vatId)?.country === destination;
}

/** VAT rate in percent to apply to the order. */
export function vatRateFor(payload: CheckoutPayload): number {
  const destination = payload.shipping_address.country_code.toUpperCase();
  const rate = STANDARD_RATES[destination];
  // Not an EU country we ship to: export, no VAT.
  if (rate === undefined) return 0;
  return isReverseCharge(payload, destination) ? 0 : rate;
}
