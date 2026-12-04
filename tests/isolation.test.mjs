// Pharma Link — security and order-flow tests against a running Supabase (local or staging).
// Runs through the real API (PostgREST + Auth) as different users, so RLS is exercised exactly
// as the apps hit it. Requires the demo seed (scripts/seed-demo.mjs).
//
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

before(async () => {
  c.anon = mk();
  c.shefa = await emailLogin('shefa@demo.pharmalink.test');
  c.shefaStaff = await emailLogin('shefa.staff@demo.pharmalink.test');
  c.noor = await emailLogin('noor@demo.pharmalink.test');
  c.admin = await emailLogin('admin@demo.pharmalink.test');
  c.cust = await phoneLogin('+201000000001');
  c.cust2 = await phoneLogin('+201000000002');
  const phs = (await admin.from('pharmacies').select('id,name_ar')).data;
  ids.shefa = phs.find((p) => p.name_ar.startsWith('صيدلية الشفاء')).id;
  ids.noor = phs.find((p) => p.name_ar.startsWith('صيدلية النور')).id;
  ids.salam = phs.find((p) => p.name_ar.startsWith('صيدلية السلام')).id;
  ids.product = (await admin.from('products').select('id').eq('barcode', '6221000000011').single()).data.id;
  ids.addr = (await c.cust.from('customer_addresses').select('id').eq('is_default', true).single()).data.id;
});

test('anon and customers cannot read any pharmacy inventory table rows', async () => {
  for (const cl of [c.anon, c.cust]) {
    const { data } = await cl.from('pharmacy_inventory').select('*');
    assert.equal(data.length, 0);
  }
});

test('a pharmacy sees only its own inventory', async () => {
  const { data } = await c.shefa.from('pharmacy_inventory').select('pharmacy_id');
  assert.ok(data.length > 0);
  assert.ok(data.every((r) => r.pharmacy_id === ids.shefa));
});

test('a pharmacy cannot modify or insert another pharmacy inventory', async () => {
  const upd = await c.shefa.from('pharmacy_inventory').update({ price: 1 }).eq('pharmacy_id', ids.noor).select();
  assert.equal(upd.data.length, 0);
  const ins = await c.shefa.from('pharmacy_inventory').insert({ pharmacy_id: ids.noor, product_id: ids.product, price: 1 });
  assert.ok(ins.error, 'insert for another pharmacy must fail');
  const { data } = await admin.from('pharmacy_inventory').select('price').eq('pharmacy_id', ids.noor).eq('product_id', ids.product).single();
  assert.notEqual(Number(data.price), 1);
});

test('a pharmacy cannot read another pharmacy staff, subscriptions or inventory log', async () => {
  for (const t of ['pharmacy_staff', 'pharmacy_subscriptions', 'inventory_updates', 'subscription_payments']) {
    const { data } = await c.shefa.from(t).select('pharmacy_id').eq('pharmacy_id', ids.noor);
    assert.equal(data.length, 0, t);
  }
});

test('pending pharmacy is hidden from the public but visible to its owner and admin', async () => {
  const pub = await c.cust.from('pharmacies').select('id').eq('id', ids.salam);
  assert.equal(pub.data.length, 0);
  const adm = await c.admin.from('pharmacies').select('id').eq('id', ids.salam);
  assert.equal(adm.data.length, 1);
});

test('public comparison exposes price and freshness but never quantity', async () => {
  const { data, error } = await c.anon.rpc('get_product_offers', { p_product: ids.product });
  assert.ifError(error);
  assert.ok(data.length >= 2);
  assert.ok(!('quantity' in data[0]));
  assert.ok(data[0].last_updated_at && data[0].freshness);
});

test('pharmacy cannot change its own status or rating; staff cannot edit profile', async () => {
  const r1 = await c.shefa.from('pharmacies').update({ status: 'suspended' }).eq('id', ids.shefa);
  assert.ok(r1.error);
  const r2 = await c.shefa.from('pharmacies').update({ rating_avg: 5 }).eq('id', ids.shefa);
  assert.ok(r2.error);
  const r3 = await c.shefaStaff.from('pharmacies').update({ delivery_fee: 99 }).eq('id', ids.shefa).select();
  assert.equal(r3.data.length, 0);
  const r4 = await c.shefa.from('pharmacies').update({ delivery_fee: 15 }).eq('id', ids.shefa).select();
  assert.equal(r4.data.length, 1, 'owner can edit delivery fee');
});

test('pharmacy cannot read audit log; admin can', async () => {
  assert.equal((await c.shefa.from('audit_logs').select('id')).data.length, 0);
  assert.ok((await c.admin.from('audit_logs').select('id').limit(1)).data.length > 0);
});

test('full order flow with isolation and state machine', async () => {
  // place order at Noor (delivery, instapay)
  const placed = await c.cust.rpc('place_order', {
    p_pharmacy: ids.noor, p_fulfillment: 'delivery', p_items: [{ product_id: ids.product, quantity: 2 }],
    p_payment: 'instapay', p_address: ids.addr, p_note: 'اختبار',
  });
  assert.ifError(placed.error);
  const orderId = placed.data;

  // visibility
  assert.equal((await c.cust.from('orders').select('id').eq('id', orderId)).data.length, 1);
  assert.equal((await c.cust2.from('orders').select('id').eq('id', orderId)).data.length, 0, 'other customer');
  assert.equal((await c.shefa.from('orders').select('id').eq('id', orderId)).data.length, 0, 'other pharmacy');
  assert.equal((await c.shefa.from('order_items').select('id').eq('order_id', orderId)).data.length, 0);
  const o = (await c.noor.from('orders').select('*, order_items(*)').eq('id', orderId).single()).data;
  assert.equal(o.status, 'pending');
  assert.equal(o.payment_method, 'instapay');
  assert.ok(Number(o.total_estimated) > 0);

  // no direct writes to orders
  const direct = await c.cust.from('orders').update({ status: 'delivered' }).eq('id', orderId).select();
  assert.equal(direct.data.length, 0);

  // payment info hidden before acceptance
  assert.equal((await c.cust.rpc('get_order_payment_info', { p_order: orderId })).data, null);

  // wrong actors / transitions
  assert.ok((await c.shefa.rpc('set_order_status', { p_order: orderId, p_status: 'accepted', p_items: [] })).error, 'other pharmacy');
  assert.ok((await c.cust.rpc('set_order_status', { p_order: orderId, p_status: 'accepted' })).error, 'customer cannot accept');
  assert.ok((await c.noor.rpc('set_order_status', { p_order: orderId, p_status: 'delivered' })).error, 'skip states');
  assert.ok((await c.noor.rpc('set_order_status', { p_order: orderId, p_status: 'accepted' })).error, 'accept needs line confirmation');
  assert.ok((await c.noor.rpc('set_order_status', { p_order: orderId, p_status: 'rejected' })).error, 'reject needs reason');

  // accept with confirmed price change
  const items = o.order_items.map((i) => ({ id: i.id, is_available: true, unit_price: Number(i.unit_price_estimated) - 1 }));
  const acc = await c.noor.rpc('set_order_status', { p_order: orderId, p_status: 'accepted', p_items: items });
  assert.ifError(acc.error);
  assert.equal(Number(acc.data.subtotal_confirmed), items.reduce((s, i) => s + i.unit_price * 2, 0));

  // payment info now visible, customer reports transfer, pharmacy confirms
  const pay = await c.cust.rpc('get_order_payment_info', { p_order: orderId });
  assert.equal(pay.data.instapay_address, 'noor@instapay');
  assert.ifError((await c.cust.rpc('report_payment', { p_order: orderId, p_reference: 'TX123' })).error);
  assert.ok((await c.shefa.rpc('mark_payment_received', { p_order: orderId })).error, 'other pharmacy cannot confirm payment');
  assert.ifError((await c.noor.rpc('mark_payment_received', { p_order: orderId })).error);

  // delivery requires a delivery method; pickup states refused for delivery orders
  assert.ifError((await c.noor.rpc('set_order_status', { p_order: orderId, p_status: 'preparing' })).error);
  assert.ok((await c.noor.rpc('set_order_status', { p_order: orderId, p_status: 'ready_for_pickup' })).error);
  assert.ok((await c.noor.rpc('set_order_status', { p_order: orderId, p_status: 'out_for_delivery' })).error);
  assert.ifError((await c.noor.rpc('set_order_status', { p_order: orderId, p_status: 'out_for_delivery', p_delivery_method: 'contracted_company' })).error);
  assert.ok((await c.cust.rpc('set_order_status', { p_order: orderId, p_status: 'cancelled', p_note: 'late' })).error, 'customer cannot cancel after preparing');
  assert.ifError((await c.noor.rpc('set_order_status', { p_order: orderId, p_status: 'delivered' })).error);

  // audit trail
  const hist = (await c.cust.from('order_status_history').select('to_status').eq('order_id', orderId).order('created_at')).data.map((h) => h.to_status);
  assert.deepEqual(hist.filter((s, i) => s !== hist[i - 1]), ['pending', 'accepted', 'preparing', 'out_for_delivery', 'delivered']);

  // notifications reached the customer
  assert.ok((await c.cust.from('notifications').select('id').ilike('title', '%' + acc.data.order_number + '%')).data.length >= 3);

  // review only once delivered, only by owner
  assert.ok((await c.cust2.rpc('submit_review', { p_order: orderId, p_rating: 1 })).error);
  assert.ifError((await c.cust.rpc('submit_review', { p_order: orderId, p_rating: 5, p_comment: 'ممتاز' })).error);
});

test('reject flow offers alternatives without moving the order', async () => {
  const placed = await c.cust.rpc('place_order', {
    p_pharmacy: ids.shefa, p_fulfillment: 'pickup', p_items: [{ product_id: ids.product, quantity: 1 }],
  });
  assert.ifError(placed.error);
  assert.ifError((await c.shefa.rpc('set_order_status', { p_order: placed.data, p_status: 'rejected', p_note: 'نفد المخزون' })).error);
  const alt = await c.cust.rpc('get_order_alternatives', { p_order: placed.data });
  assert.ifError(alt.error);
  assert.ok(alt.data.length >= 1);
  assert.ok(alt.data.every((a) => a.pharmacy_id !== ids.shefa));
  const still = (await c.cust.from('orders').select('pharmacy_id,status').eq('id', placed.data).single()).data;
  assert.equal(still.pharmacy_id, ids.shefa);
  assert.equal(still.status, 'rejected');
});

test('customer can cancel while pending, with reason', async () => {
  const placed = await c.cust.rpc('place_order', { p_pharmacy: ids.shefa, p_fulfillment: 'pickup', p_items: [{ product_id: ids.product, quantity: 1 }] });
  assert.ok((await c.cust.rpc('set_order_status', { p_order: placed.data, p_status: 'cancelled' })).error, 'reason required');
  assert.ifError((await c.cust.rpc('set_order_status', { p_order: placed.data, p_status: 'cancelled', p_note: 'غيرت رأيي' })).error);
});

test('orders refused for unavailable payment method, pending pharmacy and out-of-area delivery', async () => {
  const rahma = (await admin.from('pharmacies').select('id').like('name_ar', 'صيدلية الرحمة%').single()).data.id;
  assert.ok((await c.cust.rpc('place_order', { p_pharmacy: rahma, p_fulfillment: 'pickup', p_items: [{ product_id: ids.product, quantity: 1 }], p_payment: 'wallet' })).error);
  assert.ok((await c.cust.rpc('place_order', { p_pharmacy: ids.salam, p_fulfillment: 'pickup', p_items: [{ product_id: ids.product, quantity: 1 }] })).error);
  assert.ok((await c.cust.rpc('place_order', { p_pharmacy: rahma, p_fulfillment: 'delivery', p_items: [{ product_id: ids.product, quantity: 1 }], p_address: ids.addr })).error);
  assert.ok((await c.anon.rpc('place_order', { p_pharmacy: ids.shefa, p_fulfillment: 'pickup', p_items: [{ product_id: ids.product, quantity: 1 }] })).error);
});

test('inventory change is stamped and logged with the user', async () => {
  const me = (await c.shefaStaff.auth.getUser()).data.user.id;
  const row = (await c.shefaStaff.from('pharmacy_inventory').select('id,price').eq('product_id', ids.product).single()).data;
  const r = await c.shefaStaff.from('pharmacy_inventory').update({ price: Number(row.price) + 1 }).eq('id', row.id).select().single();
  assert.ifError(r.error);
  assert.equal(r.data.last_updated_by, me);
  assert.ok(Date.now() - Date.parse(r.data.last_updated_at) < 60e3);
  const log = (await c.shefaStaff.from('inventory_updates').select('*').eq('inventory_id', row.id).order('created_at', { ascending: false }).limit(1)).data[0];
  assert.equal(log.updated_by, me);
  assert.equal(Number(log.price), Number(row.price) + 1);
});

test('pharmacy can only propose draft offers; prescription products cannot be promoted', async () => {
  const live = await c.shefa.from('promotions').insert({ type: 'featured_product', title_ar: 'x', pharmacy_id: ids.shefa,
    starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 864e5).toISOString(), status: 'active', compliance_reviewed: true });
  assert.ok(live.error);
  const rx = (await admin.from('products').select('id').eq('regulatory_class', 'prescription').limit(1).single()).data.id;
  const bad = await c.admin.from('promotions').insert({ type: 'featured_product', title_ar: 'rx', product_id: rx,
    starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 864e5).toISOString() });
  assert.ok(bad.error);
});

test('customers cannot read other profiles or escalate to admin', async () => {
  assert.equal((await c.cust.from('profiles').select('id')).data.length, 1);
  const me = (await c.cust.auth.getUser()).data.user.id;
  assert.ok((await c.cust.from('platform_admins').insert({ user_id: me, role: 'super_admin' })).error);
  assert.ok((await c.cust.from('profiles').update({ is_active: false }).eq('id', me)).error);
  assert.ok((await c.cust.rpc('admin_dashboard')).error);
});
