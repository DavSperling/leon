/** Payload posted by the storefront checkout. Amounts are in cents. */

export interface Address {
  /** ISO 3166-1 alpha-2, e.g. "DE". */
  country_code: string;
  postal_code: string;
  city: string;
}

export interface LineItem {
  sku: string;
  quantity: number;
  unit_price_cents: number;
}

export interface Customer {
  email: string;
  company?: string;
  /** @deprecated Sent by the legacy checkout, before the Shopify migration. */
  vat_number?: string;
}

export interface CheckoutPayload {
  currency: 'EUR';
  line_items: LineItem[];
  shipping_cents: number;
  shipping_address: Address;
  customer: Customer;
  /** VAT ID entered by a business buyer in the new Shopify checkout. */
  buyer_vat_id?: string;
}
