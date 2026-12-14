// Shipmondo public API v3 with fetch, no dependencies.
// OpenAPI spec: https://app.shipmondo.com/api/public/v3/openapi.json  (docs: https://shipmondo.dev)
// Auth: HTTP Basic with the API user and API key.
//
//   GET  /carriers                          list carriers for a receiver country
//   GET  /products                          list products and their required services
//   GET  /service_point/service_points      nearest pickup points or parcel lockers for a product
//   POST /quotes                            estimated price
//   GET  /shipments?reference=              find a shipment you already booked (use it to avoid double booking)
//   POST /shipments                         book; label_format makes the labels come back in the answer
//   GET  /shipments/{id}/labels             fetch labels again
//   PUT  /shipments/{id}/cancel             cancel

export class ShipmondoError extends Error {
  constructor(message, status, ambiguous) { super(message); this.status = status; this.ambiguous = !!ambiguous; }
}

const base = () => (process.env.SHIPMONDO_API_URL || 'https://app.shipmondo.com/api/public/v3').replace(/\/+$/, '');

export async function call(method, path, { query, body, timeout = 20_000 } = {}) {
  if (!process.env.SHIPMONDO_API_USER || !process.env.SHIPMONDO_API_KEY) throw new Error('SHIPMONDO_API_USER and SHIPMONDO_API_KEY must be set');
  const url = new URL(base() + path);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  const auth = Buffer.from(`${process.env.SHIPMONDO_API_USER}:${process.env.SHIPMONDO_API_KEY}`).toString('base64');
  let res;
  try {
    res = await fetch(url, {
      method, signal: AbortSignal.timeout(timeout),
      headers: { Authorization: `Basic ${auth}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    // Network error or timeout: we do not know if Shipmondo got the request. For a booking that matters ("ambiguous").
    throw new ShipmondoError(`Shipmondo did not answer (${e.name === 'TimeoutError' ? 'timeout' : e.message})`, 0, true);
  }
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    const msg = (json && (json.error || json.message || (Array.isArray(json.errors) && json.errors.join(', ')))) || text.slice(0, 200) || res.statusText;
    throw new ShipmondoError(`Shipmondo ${res.status}: ${String(msg).slice(0, 300)}`, res.status, res.status >= 500);
  }
  return json;
}

export const carriers = ({ to = 'NO', from } = {}) => call('GET', '/carriers', { query: { receiver_country_code: to, sender_country_code: from } });

export const products = ({ from = 'NO', to = 'NO', carrier, code } = {}) =>
  call('GET', '/products', { query: { sender_country_code: from, receiver_country_code: to, carrier_code: carrier, product_code: code, per_page: 100 } });

export const servicePoints = ({ product, country = 'NO', zipcode, city, address, quantity = 5 }) =>
  call('GET', '/service_point/service_points', { query: { product_code: product, country_code: country, zipcode, city, address, quantity } });

export const quote = ({ product_code, service_codes = '', sender, receiver, parcel }) => call('POST', '/quotes', {
  body: {
    product_code, service_codes,
    sender: { address1: sender.address1, zipcode: sender.postal_code, city: sender.city, country_code: sender.country_code },
    receiver: { address1: receiver.address1, zipcode: receiver.postal_code, city: receiver.city, country_code: receiver.country_code },
    parcels: [parcel],
  },
});

export async function findByReference(reference) {
  const list = await call('GET', '/shipments', { query: { reference, per_page: 5 } });
  return (Array.isArray(list) ? list : []).find((s) => s && s.reference === reference) || null;
}

// The shipment request body from a simple description. parties[] needs a sender and a receiver; each needs `type`.
export function buildShipment({ product_code, service_codes = '', own_agreement = false, reference, contents, sender, receiver, parcel, servicePointId, label_format = 'a4_pdf' }) {
  const body = {
    own_agreement, product_code, service_codes, reference, contents, label_format,
    parties: [{ type: 'sender', ...sender }, { type: 'receiver', ...receiver }],
    parcels: [{ quantity: 1, ...parcel, content: contents }],
  };
  if (servicePointId) body.service_point_id = String(servicePointId);
  return body;
}

export const createShipment = (body) => call('POST', '/shipments', { body, timeout: 30_000 });

// Labels come back as base64. Returns a Buffer, or null when there are none.
export async function labels(id, format = 'a4_pdf') {
  const list = await call('GET', `/shipments/${encodeURIComponent(id)}/labels`, { query: { label_format: format }, timeout: 15_000 });
  const l = (Array.isArray(list) ? list : []).find((x) => x && x.base64);
  return l ? Buffer.from(l.base64, 'base64') : null;
}

export const cancel = (id) => call('PUT', `/shipments/${encodeURIComponent(id)}/cancel`);

// Book once per reference. Returns { shipment, labelPdf (Buffer|null), reused }.
export async function book(shipmentBody) {
  const existing = await findByReference(shipmentBody.reference); // a second run must not make a second shipment
  if (existing) return { shipment: existing, labelPdf: await labels(existing.id, shipmentBody.label_format), reused: true };
  const shipment = await createShipment(shipmentBody);
  const first = Array.isArray(shipment.labels) && shipment.labels.find((l) => l && l.base64);
  const labelPdf = first ? Buffer.from(first.base64, 'base64') : await labels(shipment.id, shipmentBody.label_format);
  return { shipment, labelPdf, reused: false };
}
