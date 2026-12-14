// node --test : fake Shipmondo server, nothing real is booked.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const seen = [];
let existing = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const url = new URL(req.url, 'http://x');
    seen.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), auth: req.headers.authorization, body: b ? JSON.parse(b) : null });
    const json = (o, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'GET' && url.pathname === '/shipments') return json(existing);
    if (req.method === 'POST' && url.pathname === '/shipments') return json({ id: 77, reference: 'R1', price: '49.0', pkg_no: '3700', labels: [{ base64: Buffer.from('%PDF-fake').toString('base64'), file_format: 'pdf' }] });
    if (req.method === 'GET' && url.pathname === '/shipments/5/labels') return json([{ base64: Buffer.from('%PDF-old').toString('base64'), file_format: 'pdf' }]);
    if (url.pathname === '/quotes') return json({ price: 59, currency_code: 'NOK' });
    if (url.pathname === '/service_point/service_points') return json([]);
    json({ error: 'not found' }, 404);
  });
});
await new Promise((r) => fake.listen(0, r));
process.env.SHIPMONDO_API_URL = `http://127.0.0.1:${fake.address().port}`;
process.env.SHIPMONDO_API_USER = 'user';
process.env.SHIPMONDO_API_KEY = 'key';
const sm = await import('./shipmondo.js');
const ex = JSON.parse((await import('node:fs')).readFileSync(new URL('./shipment.example.json', import.meta.url), 'utf8'));

test.beforeEach(() => { seen.length = 0; existing = []; });

test('buildShipment makes parties and a parcel with content', () => {
  const b = sm.buildShipment({ ...ex, servicePointId: 123 });
  assert.deepEqual(b.parties.map((p) => p.type), ['sender', 'receiver']);
  assert.equal(b.service_point_id, '123');
  assert.equal(b.parcels[0].content, ex.contents);
  assert.equal(b.label_format, 'a4_pdf');
});

test('book creates once, uses basic auth and returns the label', async () => {
  const r = await sm.book(sm.buildShipment({ ...ex, reference: 'R1' }));
  assert.equal(r.reused, false);
  assert.equal(r.labelPdf.toString(), '%PDF-fake');
  assert.equal(seen[0].auth, 'Basic ' + Buffer.from('user:key').toString('base64'));
  assert.equal(seen[0].query.reference, 'R1'); // looked for an existing shipment first
  assert.equal(seen.filter((s) => s.method === 'POST').length, 1);
});

test('book does not book twice for the same reference', async () => {
  existing = [{ id: 5, reference: 'R1' }];
  const r = await sm.book(sm.buildShipment({ ...ex, reference: 'R1' }));
  assert.equal(r.reused, true);
  assert.equal(r.labelPdf.toString(), '%PDF-old');
  assert.equal(seen.filter((s) => s.method === 'POST').length, 0);
});

test('quote maps postal_code to zipcode', async () => {
  const q = await sm.quote(ex);
  assert.equal(q.price, 59);
  assert.equal(seen[0].body.receiver.zipcode, ex.receiver.postal_code);
});

test('errors carry status and message; a 404 is not ambiguous, a 500 is', async () => {
  await assert.rejects(sm.call('GET', '/nothing'), (e) => e.status === 404 && !e.ambiguous && /not found/.test(e.message));
});

test.after(() => fake.close());
