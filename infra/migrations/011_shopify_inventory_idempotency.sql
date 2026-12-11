ALTER TABLE shopify_product_mappings
  ADD COLUMN IF NOT EXISTS inventory_idempotency_key UUID;
