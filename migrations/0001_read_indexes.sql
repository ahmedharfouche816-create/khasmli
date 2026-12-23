-- فهارس مسارات القراءة في D1
--
-- مهم: الجدول عنده فهارس بالفعل من شغل سابق:
--   idx_disc      products(disc DESC)
--   idx_cat_disc  products(cat, disc DESC)
--   idx_type      products(type)
--   idx_tnorm     products(tnorm)
--   + autoindex على id (المفتاح الأساسي)
-- فمش بنكررها هنا. اللي ناقص فعلاً هو الترتيب بالسعر وترتيب الانخفاض،
-- والاتنين بيطلعوا في EXPLAIN QUERY PLAN كـ SCAN + USE TEMP B-TREE FOR ORDER BY.

-- الترتيب بالسعر: ORDER BY price ASC (زر الترتيب «الأرخص»)
CREATE INDEX IF NOT EXISTS idx_products_price ON products(price);

-- قسم «أكبر انخفاض في السعر»: ORDER BY (old - price) DESC
CREATE INDEX IF NOT EXISTS idx_products_save ON products((old - price) DESC);
