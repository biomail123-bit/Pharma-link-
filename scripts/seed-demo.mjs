// Pharma Link — DEMO MODE seed.
// Creates clearly labelled sample data (is_demo = true) for local testing or a demo project.
// NEVER run this against the production database.
//
// Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/seed-demo.mjs
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}
if (process.env.CONFIRM_DEMO !== 'yes') {
  console.error('This inserts DEMO data. Re-run with CONFIRM_DEMO=yes to continue.');
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const PASSWORD = process.env.DEMO_PASSWORD || 'Demo#2026';

async function must(p) {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}

async function user({ email, phone, full_name }) {
  const list = await must(db.auth.admin.listUsers({ perPage: 1000 }));
  const found = list.users.find((u) => (email && u.email === email) || (phone && u.phone === phone.replace('+', '')));
  if (found) return found.id;
  const created = await must(db.auth.admin.createUser({
    email, phone, password: email ? PASSWORD : undefined,
    email_confirm: !!email, phone_confirm: !!phone, user_metadata: { full_name },
  }));
  await must(db.from('profiles').update({ full_name }).eq('id', created.user.id));
  return created.user.id;
}

const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();

async function main() {
  // Geography: one demo city with three areas (the admin adds real pilot areas in /admin/areas)
  const gov = await must(db.from('governorates').select('id').eq('name_ar', 'القاهرة').single());
  let city = (await must(db.from('cities').select('id').eq('name_ar', 'مدينة نصر'))).at(0);
  if (!city) city = await must(db.from('cities').insert({ governorate_id: gov.id, name_ar: 'مدينة نصر', name_en: 'Nasr City' }).select().single());
  const areaNames = ['الحي السابع', 'الحي الثامن', 'الحي العاشر'];
  const areas = {};
  for (const n of areaNames) {
    let a = (await must(db.from('areas').select('id').eq('city_id', city.id).eq('name_ar', n))).at(0);
    if (!a) a = await must(db.from('areas').insert({ city_id: city.id, name_ar: n }).select().single());
    areas[n] = a.id;
  }

  // Admin
  const adminId = await user({ email: 'admin@demo.pharmalink.test', full_name: 'مدير المنصة (تجريبي)' });
  await must(db.from('platform_admins').upsert({ user_id: adminId, role: 'super_admin' }));
  const supportId = await user({ email: 'support@demo.pharmalink.test', full_name: 'الدعم الفني (تجريبي)' });
  await must(db.from('platform_admins').upsert({ user_id: supportId, role: 'support' }));

  // Catalog
  const cats = Object.fromEntries((await must(db.from('categories').select('id,name_ar'))).map((c) => [c.name_ar, c.id]));
  const products = [
    ['بنادول أدفانس', 'Panadol Advance', 'باراسيتامول', '500 مجم', 'أقراص', '24 قرص', 'أدوية', 'otc', '6221000000011'],
    ['بنادول إكسترا', 'Panadol Extra', 'باراسيتامول + كافيين', '500/65 مجم', 'أقراص', '24 قرص', 'أدوية', 'otc', '6221000000012'],
    ['بنادول شراب للأطفال', 'Panadol Baby Syrup', 'باراسيتامول', '120 مجم/5 مل', 'شراب', '100 مل', 'الأم والطفل', 'otc', '6221000000013'],
    ['بروفين', 'Brufen', 'إيبوبروفين', '400 مجم', 'أقراص', '30 قرص', 'أدوية', 'otc', '6221000000021'],
    ['بروفين', 'Brufen', 'إيبوبروفين', '600 مجم', 'أقراص', '30 قرص', 'أدوية', 'otc', '6221000000022'],
    ['أوجمنتين', 'Augmentin', 'أموكسيسيلين + حمض الكلافولانيك', '1 جم', 'أقراص', '14 قرص', 'أدوية', 'prescription', '6221000000031'],
    ['أوجمنتين', 'Augmentin', 'أموكسيسيلين + حمض الكلافولانيك', '625 مجم', 'أقراص', '14 قرص', 'أدوية', 'prescription', '6221000000032'],
    ['كونجستال', 'Congestal', 'باراسيتامول + كلورفينامين + سودوإيفيدرين', '—', 'أقراص', '20 قرص', 'أدوية', 'otc', '6221000000041'],
    ['أوميبرازول', 'Omeprazole', 'أوميبرازول', '20 مجم', 'كبسولات', '14 كبسولة', 'أدوية', 'otc', '6221000000051'],
    ['فيتامين سي فوار', 'Vitamin C Effervescent', 'حمض الأسكوربيك', '1000 مجم', 'أقراص فوارة', '10 أقراص', 'فيتامينات ومكملات', 'supplement', '6221000000061'],
    ['فيتامين د3', 'Vitamin D3', 'كوليكالسيفيرول', '5000 وحدة', 'كبسولات', '30 كبسولة', 'فيتامينات ومكملات', 'supplement', '6221000000062'],
    ['أوميجا 3', 'Omega 3', 'زيت السمك', '1000 مجم', 'كبسولات جيلاتينية', '30 كبسولة', 'فيتامينات ومكملات', 'supplement', '6221000000063'],
    ['واقي شمس SPF 50', 'Sunscreen SPF 50', null, 'SPF 50', 'كريم', '50 مل', 'العناية بالبشرة', 'cosmetic', '6221000000071'],
    ['كريم مرطب للبشرة الجافة', 'Moisturizing Cream', null, '—', 'كريم', '200 مل', 'العناية بالبشرة', 'cosmetic', '6221000000072'],
    ['حفاضات أطفال مقاس 4', 'Baby Diapers Size 4', null, 'مقاس 4', 'حفاضات', '44 قطعة', 'الأم والطفل', 'other', '6221000000081'],
    ['جهاز قياس ضغط رقمي', 'Digital BP Monitor', null, '—', 'جهاز', '1 جهاز', 'مستلزمات طبية', 'medical_device', '6221000000091'],
    ['شرائط قياس السكر', 'Glucose Test Strips', null, '—', 'شرائط', '50 شريط', 'مستلزمات طبية', 'medical_device', '6221000000092'],
    ['غسول فم', 'Mouthwash', 'كلورهيكسيدين', '0.12%', 'محلول', '250 مل', 'العناية الشخصية', 'otc', '6221000000101'],
  ];
  const productIds = [];
  for (const [name_ar, name_en, ai, strength, form, pack, cat, rc, barcode] of products) {
    const row = { name_ar, name_en, brand: name_en, active_ingredient: ai, strength, dosage_form: form, pack_size: pack,
      category_id: cats[cat], regulatory_class: rc, barcode, is_demo: true, status: 'approved' };
    const p = await must(db.from('products').upsert(row, { onConflict: 'barcode' }).select('id').single());
    productIds.push(p.id);
  }

  // Pharmacies + owners
  const pharmacies = [
    { key: 'shefa', name_ar: 'صيدلية الشفاء (تجريبية)', email: 'shefa@demo.pharmalink.test', owner: 'د. أحمد سامي', area: 'الحي السابع',
      lat: 30.0561, lng: 31.3300, fee: 15, eta: 30, rating: [4.7, 3], delivery: true, methods: ['own_staff'] },
    { key: 'noor', name_ar: 'صيدلية النور (تجريبية)', email: 'noor@demo.pharmalink.test', owner: 'د. منى عادل', area: 'الحي الثامن',
      lat: 30.0490, lng: 31.3410, fee: 20, eta: 45, rating: [4.4, 2], delivery: true, methods: ['contracted_company'] },
    { key: 'rahma', name_ar: 'صيدلية الرحمة (تجريبية)', email: 'rahma@demo.pharmalink.test', owner: 'د. خالد فؤاد', area: 'الحي العاشر',
      lat: 30.0420, lng: 31.3560, fee: 25, eta: 60, rating: [0, 0], delivery: false, methods: [] },
    { key: 'salam', name_ar: 'صيدلية السلام (تجريبية)', email: 'salam@demo.pharmalink.test', owner: 'د. هبة يوسف', area: 'الحي السابع',
      lat: 30.0600, lng: 31.3250, fee: 10, eta: 25, rating: [0, 0], delivery: true, methods: ['own_staff', 'other'], pending: true },
  ];
  const plans = Object.fromEntries((await must(db.from('subscription_plans').select('id,code,price_monthly'))).map((p) => [p.code, p]));
  const hours = Object.fromEntries(['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'].map((d) => [d, { open: '09:00', close: '24:00' }]));
  const ph = {};
  for (const p of pharmacies) {
    const ownerId = await user({ email: p.email, full_name: p.owner });
    let row = (await must(db.from('pharmacies').select('id').eq('name_ar', p.name_ar))).at(0);
    if (!row) {
      row = await must(db.from('pharmacies').insert({
        name_ar: p.name_ar, license_number: 'DEMO-' + p.key.toUpperCase(), phone: '+20100000' + String(productIds.length).padStart(4, '0'),
        area_id: areas[p.area], address_line: p.area + '، شارع تجريبي', lat: p.lat, lng: p.lng,
        status: p.pending ? 'pending' : 'active', approved_at: p.pending ? null : new Date().toISOString(),
        working_hours: hours, pickup_enabled: true, delivery_enabled: p.delivery, delivery_fee: p.fee, delivery_eta_min: p.eta,
        free_delivery_min: p.key === 'noor' ? 300 : null, delivery_methods: p.methods,
        rating_avg: p.rating[0], rating_count: p.rating[1], is_demo: true, created_by: adminId,
        payment_methods: p.key === 'rahma' ? ['cash'] : ['cash', 'instapay', 'wallet'],
        instapay_address: p.key === 'rahma' ? null : p.key + '@instapay', wallet_number: p.key === 'rahma' ? null : '+201000009999',
      }).select('id').single());
      await must(db.from('pharmacy_staff').insert({ pharmacy_id: row.id, user_id: ownerId, role: 'owner' }));
      if (!p.pending) {
        const plan = p.key === 'shefa' ? plans.professional : plans.basic;
        await must(db.from('pharmacy_subscriptions').insert({
          pharmacy_id: row.id, plan_id: plan.id, status: p.key === 'shefa' ? 'active' : 'trial', price_monthly: plan.price_monthly,
          trial_ends_at: p.key === 'shefa' ? null : new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10),
          current_period_end: new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10),
        }));
      }
    }
    ph[p.key] = row.id;
  }
  // Delivery coverage beyond the home area
  await must(db.from('pharmacy_service_areas').upsert([
    { pharmacy_id: ph.shefa, area_id: areas['الحي الثامن'], delivery_fee: 20, eta_min: 40 },
    { pharmacy_id: ph.noor, area_id: areas['الحي السابع'], delivery_fee: 20, eta_min: 45 },
    { pharmacy_id: ph.noor, area_id: areas['الحي العاشر'], delivery_fee: 30, eta_min: 60 },
  ]));
  // a second staff member
  const staffId = await user({ email: 'shefa.staff@demo.pharmalink.test', full_name: 'محمد (موظف)' });
  await must(db.from('pharmacy_staff').upsert({ pharmacy_id: ph.shefa, user_id: staffId, role: 'staff' }));

  // Inventory with varied freshness so the comparison shows real differences
  const basePrices = [38, 52, 45, 31, 42, 118, 96, 27, 34, 55, 160, 210, 340, 185, 260, 1250, 390, 65];
  const plan = {
    shefa: { mult: 1.0, ages: [2, 2, 2, 5, 5, 3, 3, 2, 30, 2, 26, 4, 2, 50, 6, 2, 3, 8], qty: 12, skip: [] },
    noor: { mult: 0.96, ages: [24, 24, 30, 26, 28, 20, 22, 24, 25, 30, 24, 40, 26, 30, 28, 70, 26, 24], qty: null, skip: [15] },
    rahma: { mult: 0.93, ages: [5, 200, 210, 6, 6, 230, 240, 5, 6, 7, 200, 220, 230, 250, 6, 300, 8, 6], qty: 2, skip: [12, 13] },
  };
  for (const [k, cfg] of Object.entries(plan)) {
    const rows = productIds.map((pid, i) => ({
      pharmacy_id: ph[k], product_id: pid, price: Math.round(basePrices[i] * cfg.mult),
      quantity: k === 'shefa' && [3, 9].includes(i) ? 3 : cfg.qty, is_available: !(k === 'rahma' && i === 0), last_updated_at: hoursAgo(cfg.ages[i]), last_updated_by: null,
      // a few items expiring soon so the dashboard alerts have something to show
      expiry_date: k === 'shefa' ? new Date(Date.now() + ({ 4: 20, 7: 45 }[i] ?? 400) * 864e5).toISOString().slice(0, 10) : null,
    })).filter((_, i) => !cfg.skip.includes(i));
    await must(db.from('pharmacy_inventory').upsert(rows, { onConflict: 'pharmacy_id,product_id' }));
  }

  // Demo customer (logs in with phone OTP; local test code 123456)
  const custId = await user({ phone: '+201000000001', full_name: 'سارة محمود (تجريبي)' });
  const hasAddr = await must(db.from('customer_addresses').select('id').eq('customer_id', custId));
  if (!hasAddr.length) {
    await must(db.from('customer_addresses').insert([
      { customer_id: custId, label: 'المنزل', area_id: areas['الحي السابع'], address_line: 'شارع 12، عمارة 5', floor: '3', apartment: '9', landmark: 'بجوار المسجد', is_default: true },
      { customer_id: custId, label: 'العمل', area_id: areas['الحي الثامن'], address_line: 'المنطقة الإدارية، مبنى 2', is_default: false },
    ]));
  }
  await user({ phone: '+201000000002', full_name: 'عميل تجريبي ٢' });

  // Historical demo orders (delivered) so reports and ratings are not empty
  const existing = await must(db.from('orders').select('id').eq('customer_id', custId).eq('is_demo', true));
  if (!existing.length) {
    const prods = await must(db.from('products').select('id,name_ar,name_en,strength,dosage_form,pack_size,regulatory_class,barcode').in('id', productIds.slice(0, 3)));
    for (const [i, pk] of ['shefa', 'shefa', 'noor'].entries()) {
      const p = prods[i % prods.length];
      const price = basePrices[productIds.indexOf(p.id)];
      const created = hoursAgo(24 * (10 - i * 3));
      const o = await must(db.from('orders').insert({
        customer_id: custId, pharmacy_id: ph[pk], area_id: areas['الحي السابع'], fulfillment: 'pickup', status: 'delivered',
        customer_name: 'سارة محمود (تجريبي)', customer_phone: '+201000000001', subtotal_estimated: price * 2, subtotal_confirmed: price * 2,
        total_estimated: price * 2, total_confirmed: price * 2, is_demo: true, created_at: created,
        accepted_at: created, responded_at: new Date(Date.parse(created) + (4 + i * 3) * 60e3).toISOString(),
        completed_at: new Date(Date.parse(created) + 3600e3).toISOString(),
      }).select('id').single());
      await must(db.from('order_items').insert({ order_id: o.id, product_id: p.id, product_snapshot: p, quantity: 2,
        unit_price_estimated: price, unit_price_confirmed: price, is_available_confirmed: true }));
      await must(db.from('order_status_history').insert([
        { order_id: o.id, to_status: 'pending', actor_role: 'customer', actor_id: custId, created_at: created },
        { order_id: o.id, from_status: 'pending', to_status: 'accepted', actor_role: 'pharmacy', created_at: created },
        { order_id: o.id, from_status: 'accepted', to_status: 'preparing', actor_role: 'pharmacy', created_at: created },
        { order_id: o.id, from_status: 'preparing', to_status: 'ready_for_pickup', actor_role: 'pharmacy', created_at: created },
        { order_id: o.id, from_status: 'ready_for_pickup', to_status: 'delivered', actor_role: 'pharmacy', created_at: created },
      ]));
      await must(db.from('order_reviews').insert({ order_id: o.id, customer_id: custId, pharmacy_id: ph[pk], rating: [5, 4, 4][i],
        comment: ['خدمة سريعة', null, 'جيدة'][i] }));
    }
  }

  // A demo promotion (reviewed, labelled sponsored)
  const promos = await must(db.from('promotions').select('id').limit(1));
  if (!promos.length) {
    await must(db.from('promotions').insert({ type: 'sponsored_pharmacy', title_ar: 'توصيل مجاني للطلبات فوق 300 ج.م',
      body_ar: 'عرض تجريبي', pharmacy_id: ph.noor, starts_at: hoursAgo(24), ends_at: new Date(Date.now() + 30 * 864e5).toISOString(),
      status: 'active', compliance_reviewed: true, is_sponsored: true, offer_text: 'توصيل مجاني', compliance_note: 'عرض خدمة توصيل، لا يروج لدواء', created_by: adminId }));
    await must(db.from('promotions').insert([
      { type: 'featured_product', title_ar: 'خصم على واقي الشمس', pharmacy_id: ph.shefa, product_id: productIds[12], discount_percent: 15, offer_text: 'خصم 15%',
        starts_at: hoursAgo(24), ends_at: new Date(Date.now() + 20 * 864e5).toISOString(), status: 'active', compliance_reviewed: true, compliance_note: 'منتج تجميل', created_by: adminId },
      { type: 'featured_product', title_ar: 'خصم على الحفاضات', pharmacy_id: ph.shefa, product_id: productIds[14], discount_percent: 10, offer_text: 'خصم 10%',
        starts_at: hoursAgo(24), ends_at: new Date(Date.now() + 20 * 864e5).toISOString(), status: 'active', compliance_reviewed: true, compliance_note: 'مستلزمات أطفال', created_by: adminId },
    ]));
  }

  console.log('Demo data ready.');
  console.log('Admin:     admin@demo.pharmalink.test /', PASSWORD);
  console.log('Pharmacy:  shefa@demo.pharmalink.test /', PASSWORD, '(also noor@, rahma@, salam@ = pending approval)');
  console.log('Customer:  phone 01000000001, OTP 123456 (local test OTP)');
}

main().catch((e) => { console.error(e); process.exit(1); });
