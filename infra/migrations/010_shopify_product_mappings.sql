CREATE TABLE IF NOT EXISTS shopify_product_mappings (
  local_product_id VARCHAR(26) PRIMARY KEY REFERENCES products (product_id) ON DELETE CASCADE,
  shopify_product_gid TEXT NOT NULL UNIQUE,
  shopify_variant_gid TEXT NOT NULL UNIQUE,
  shopify_handle TEXT NOT NULL,
  inventory_idempotency_key UUID,
  sync_status VARCHAR(20) NOT NULL DEFAULT 'synced',
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
