// Pharma Link — "request from the nearest available pharmacy" flow, through the real API.
//   node --test tests/
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PASSWORD = process.env.DEMO_PASSWORD || 'Demo#2026';
const mk = () => createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });
const c = {};
const ids = {};

async function emailLogin(email) {
  const cl = mk();
  const { error } = await cl.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw error;
  return cl;
}
async function phoneLogin(phone) {
  const cl = mk();
  let r = await cl.auth.signInWithOtp({ phone });
  for (let i = 0; r.error?.code === 'over_sms_send_rate_limit' && i < 5; i++) {
    await new Promise((ok) => setTimeout(ok, 2500)); // local auth allows one SMS per 2 s per number
    r = await cl.auth.signInWithOtp({ phone });
  }
  if (r.error) throw r.error;
  r = await cl.auth.verifyOtp({ phone, token: '123456', type: 'sms' });
  if (r.error) throw r.error;
  return cl;
}
const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

before(async () => {
  c.shefa = await emailLogin('shefa@demo.pharmalink.test');
  c.noor = await emailLogin('noor@demo.pharmalink.test');
  c.cust = await phoneLogin('+201000000001');
  c.cust2 = await phoneLogin('+201000000002');
  const phs = (await admin.from('pharmacies').select('id,name_ar')).data;
  ids.shefa = phs.find((p) => p.name_ar.startsWith('صيدلية الشفاء')).id;
  ids.noor = phs.find((p) => p.name_ar.startsWith('صيدلية النور')).id;
  ids.product = (await admin.from('products').select('id').eq('barcode', '6221000000011').single()).data.id;
  ids.addr = (await c.cust.from('customer_addresses').select('id').eq('is_default', true).single()).data.id;
  // clean slate for this customer
  await admin.from('order_requests').update({ status: 'cancelled' }).in('status', ['open', 'offered']);
});

const send = (extra = {}) => c.cust.rpc('create_order_request', {
  p_fulfillment: 'delivery', p_items: [{ product_id: ids.product, quantity: 2 }], p_payment: 'cash', p_address: ids.addr, ...extra,
});
const offer = (cl, ph, req, price, avail = true) => cl.rpc('offer_on_request', {
  p_request: req.id, p_pharmacy: ph,
  p_items: req.items.map((i) => ({ item_id: i.id, is_available: avail, unit_price: price })),
});
const nearby = async (cl, ph) => ok(await cl.rpc('pharmacy_nearby_requests', { p_pharmacy: ph }));

test('request goes to every nearby pharmacy; first to confirm holds it; customer approves the one shown', async () => {
  const id = ok(await send());
  assert.ok(ok(await c.cust.rpc('request_reach', { p_request: id })) >= 2);

  const shefaView = (await nearby(c.shefa, ids.shefa)).find((r) => r.id === id);
  const noorView = (await nearby(c.noor, ids.noor)).find((r) => r.id === id);
  assert.ok(shefaView && noorView, 'both nearby pharmacies see it');
  assert.equal(shefaView.customer_name, undefined);
  assert.equal(JSON.stringify(shefaView).includes('01000000001'), false, 'no phone leaked');
  // pharmacies cannot read the table directly
  assert.equal(ok(await c.shefa.from('order_requests').select('*')).length, 0);
  // another customer cannot see it
  assert.equal(ok(await c.cust2.from('order_requests').select('*').eq('id', id)).length, 0);

  assert.equal(ok(await offer(c.shefa, ids.shefa, shefaView, 50)).status, 'offered');
  const late = await offer(c.noor, ids.noor, noorView, 40);
  assert.ok(late.error, 'second pharmacy cannot take it');
  assert.equal((await nearby(c.noor, ids.noor)).some((r) => r.id === id), false);

  // customer cannot confirm a pharmacy different from the one shown
  assert.ok((await c.cust.rpc('respond_to_request_offer', { p_request: id, p_pharmacy: ids.noor, p_accept: true })).error);
  const shown = ok(await c.cust.rpc('get_request_offer', { p_request: id }));
  assert.equal(shown.pharmacy_id, ids.shefa);
  assert.equal(Number(shown.subtotal), 100);

  // customer says no -> back to the others, shefa no longer sees it
  assert.equal(ok(await c.cust.rpc('respond_to_request_offer', { p_request: id, p_pharmacy: ids.shefa, p_accept: false })).status, 'open');
  assert.equal((await nearby(c.shefa, ids.shefa)).some((r) => r.id === id), false);
  const again = (await nearby(c.noor, ids.noor)).find((r) => r.id === id);
  assert.ok(again);
  ok(await offer(c.noor, ids.noor, again, 45));
  const res = ok(await c.cust.rpc('respond_to_request_offer', { p_request: id, p_pharmacy: ids.noor, p_accept: true }));
  assert.equal(res.status, 'confirmed');

  const order = ok(await c.noor.from('orders').select('status, pharmacy_id, subtotal_confirmed, customer_phone, request_id').eq('id', res.order_id).single());
  assert.equal(order.status, 'accepted');
  assert.equal(order.pharmacy_id, ids.noor);
  assert.equal(Number(order.subtotal_confirmed), 90);
  assert.equal(order.request_id, id);
  assert.equal(ok(await c.shefa.from('orders').select('id').eq('id', res.order_id)).length, 0);
});

test('pharmacy "not available" passes it on; over the max total waits for the customer; pharmacy can withdraw', async () => {
  const id = ok(await send({ p_max_total: 200 }));
  const s = (await nearby(c.shefa, ids.shefa)).find((r) => r.id === id);
  ok(await c.shefa.rpc('decline_request', { p_request: id, p_pharmacy: ids.shefa }));
  assert.equal((await nearby(c.shefa, ids.shefa)).some((r) => r.id === id), false);
  assert.ok(s);
  // over the max -> waits for the customer
  const n = (await nearby(c.noor, ids.noor)).find((r) => r.id === id);
  const over = ok(await offer(c.noor, ids.noor, n, 150));
  assert.equal(over.status, 'offered');
  ok(await c.noor.rpc('decline_request', { p_request: id, p_pharmacy: ids.noor })); // withdraw
  const r = ok(await c.cust.from('order_requests').select('status').eq('id', id).single());
  assert.ok(['open', 'expired'].includes(r.status));
});

test('max total within the limit confirms automatically', async () => {
  const id = ok(await send({ p_max_total: 200 }));
  const s = (await nearby(c.shefa, ids.shefa)).find((r) => r.id === id);
  const res = ok(await offer(c.shefa, ids.shefa, s, 60));
  assert.equal(res.status, 'confirmed');
  const o = ok(await c.cust.from('orders').select('status,total_confirmed').eq('id', res.order_id).single());
  assert.equal(o.status, 'accepted');
});

test('customer can cancel an open request; pharmacies stop seeing it', async () => {
  const id = ok(await send());
  ok(await c.cust.rpc('cancel_order_request', { p_request: id }));
  assert.equal((await nearby(c.shefa, ids.shefa)).some((r) => r.id === id), false);
});
