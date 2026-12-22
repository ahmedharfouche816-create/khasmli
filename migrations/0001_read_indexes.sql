-- فهارس مسارات القراءة في D1
-- كل استعلام في المتجر كان بيمسح الجدول كله (104,253 صف) لأن مفيش فهارس.
-- الفهارس دي بتخلي الترتيب والفلترة يمشوا على الشجرة بدل المسح الكامل.
-- آمنة تتشغل أكتر من مرة (IF NOT EXISTS) ومبتغيّرش أي بيانات.

-- الترتيب الافتراضي في /browse وقسم «عروض اليوم»: ORDER BY disc DESC
CREATE INDEX IF NOT EXISTS idx_products_disc ON products(disc DESC);

-- فلتر القسم + الترتيب: WHERE cat = ? ORDER BY disc DESC
CREATE INDEX IF NOT EXISTS idx_products_cat_disc ON products(cat, disc DESC);

-- نطاق السعر والترتيب بالأرخص: WHERE price < ? / ORDER BY price ASC
CREATE INDEX IF NOT EXISTS idx_products_price ON products(price);

-- قسم «أكبر انخفاض في السعر»: ORDER BY (old - price) DESC
CREATE INDEX IF NOT EXISTS idx_products_save ON products((old - price) DESC);

-- فلتر النوع بعد ما يتعبّى: WHERE type = ? ORDER BY disc DESC
CREATE INDEX IF NOT EXISTS idx_products_type_disc ON products(type, disc DESC);
