-- Pharma Link reference data (safe for production).
-- Areas for the pilot are added by the admin in /admin/areas. Demo data: scripts/seed-demo.mjs.

insert into public.subscription_plans (code, name_ar, price_monthly, trial_days, max_products, features) values
  ('basic',        'أساسية',   199, 30, 500,  '["حتى 500 منتج","استقبال الطلبات","تقارير أساسية"]'),
  ('professional', 'احترافية', 349, 30, 2000, '["حتى 2000 منتج","استقبال الطلبات","تقارير شهرية","حتى 5 موظفين"]'),
  ('premium',      'مميزة',    499, 30, null, '["منتجات بلا حد","موظفين بلا حد","تقارير متقدمة","أولوية الدعم"]')
on conflict (code) do nothing;

insert into public.governorates (name_ar, name_en) values
  ('القاهرة','Cairo'),('الجيزة','Giza'),('الإسكندرية','Alexandria'),('القليوبية','Qalyubia'),
  ('الدقهلية','Dakahlia'),('الشرقية','Sharqia'),('الغربية','Gharbia'),('المنوفية','Monufia'),
  ('البحيرة','Beheira'),('كفر الشيخ','Kafr El Sheikh'),('دمياط','Damietta'),('بورسعيد','Port Said'),
  ('الإسماعيلية','Ismailia'),('السويس','Suez'),('الفيوم','Faiyum'),('بني سويف','Beni Suef'),
  ('المنيا','Minya'),('أسيوط','Asyut'),('سوهاج','Sohag'),('قنا','Qena'),('الأقصر','Luxor'),
  ('أسوان','Aswan'),('البحر الأحمر','Red Sea'),('الوادي الجديد','New Valley'),('مطروح','Matrouh'),
  ('شمال سيناء','North Sinai'),('جنوب سيناء','South Sinai')
on conflict (name_ar) do nothing;

insert into public.categories (name_ar, name_en, icon, sort) values
  ('أدوية', 'Medicines', 'pill', 1),
  ('فيتامينات ومكملات', 'Vitamins & supplements', 'vitamin', 2),
  ('العناية بالبشرة', 'Skin care', 'drop', 3),
  ('الأم والطفل', 'Mother & baby', 'baby', 4),
  ('العناية الشخصية', 'Personal care', 'care', 5),
  ('مستلزمات طبية', 'Medical supplies', 'kit', 6);
