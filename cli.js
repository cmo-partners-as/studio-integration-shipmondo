#!/usr/bin/env node
// Shipmondo from the command line. Booking is a dry run unless you add --yes.
//   node cli.js carriers --to NO
//   node cli.js products --from NO --to NO --carrier post_nord
//   node cli.js service-points --product PN_MC --zip 0150 --city Oslo
//   node cli.js quote shipment.example.json
//   node cli.js book shipment.example.json            (prints what would be sent)
//   node cli.js book shipment.example.json --yes      (really books, and saves label-<id>.pdf)
//   node cli.js label <shipment id> --out label.pdf
//   node cli.js cancel <shipment id> --yes
import { readFileSync, writeFileSync } from 'node:fs';
import * as sm from './shipmondo.js';

const [cmd, ...rest] = process.argv.slice(2);
const flags = {}, pos = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) { const k = rest[i].slice(2); flags[k] = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : true; } else pos.push(rest[i]);
}
const show = (x) => console.log(JSON.stringify(x, null, 2));
const load = (file) => JSON.parse(readFileSync(file, 'utf8'));
const usage = () => { console.error(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 11).join('\n').replace(/^\/\/ ?/gm, '')); process.exit(1); };

try {
  if (cmd === 'carriers') show(await sm.carriers({ to: flags.to || 'NO', from: flags.from }));
  else if (cmd === 'products') {
    const list = await sm.products({ from: flags.from || 'NO', to: flags.to || 'NO', carrier: flags.carrier });
    for (const p of list) console.log(`${p.code}\t${p.carrier?.code || ''}\t${p.name}\tservicepoint=${p.service_point_required ? 'required' : p.service_point_available ? 'available' : 'no'}\trequired_services=${(p.required_services || []).map((s) => s.code).join(',') || '-'}`);
  } else if (cmd === 'service-points') {
    if (!flags.product || !flags.zip) usage();
    show(await sm.servicePoints({ product: flags.product, country: flags.country || 'NO', zipcode: flags.zip, city: flags.city, address: flags.address }));
  } else if (cmd === 'quote') {
    const s = load(pos[0] || usage());
    show(await sm.quote(s));
  } else if (cmd === 'book') {
    const s = load(pos[0] || usage());
    const body = sm.buildShipment(s);
    if (!flags.yes) { console.log('DRY RUN. Nothing was sent. Add --yes to book. Body:'); show(body); }
    else {
      const { shipment, labelPdf, reused } = await sm.book(body);
      console.log(`${reused ? 'Already booked' : 'Booked'}: shipment ${shipment.id}, package number ${shipment.pkg_no || (shipment.parcels?.[0]?.pkg_no) || '-'}, price ${shipment.price ?? '-'}`);
      if (labelPdf) { const f = `label-${shipment.id}.pdf`; writeFileSync(f, labelPdf); console.log(`Label saved: ${f}`); } else console.log('No label in the answer. Try: node cli.js label ' + shipment.id);
    }
  } else if (cmd === 'label') {
    const buf = await sm.labels(pos[0] || usage(), flags.format || 'a4_pdf');
    if (!buf) { console.error('No label found.'); process.exit(1); }
    const f = flags.out || `label-${pos[0]}.pdf`; writeFileSync(f, buf); console.log(`Saved ${f}`);
  } else if (cmd === 'cancel') {
    if (!flags.yes) { console.log(`DRY RUN. Would cancel shipment ${pos[0]}. Add --yes.`); } else show(await sm.cancel(pos[0] || usage()));
  } else usage();
} catch (e) {
  console.error(e.message + (e.ambiguous ? '\nThe request may or may not have reached Shipmondo. Check the Shipmondo account before booking again.' : ''));
  process.exit(1);
}
