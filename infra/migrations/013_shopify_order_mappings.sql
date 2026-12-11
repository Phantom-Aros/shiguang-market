CREATE TABLE IF NOT EXISTS shopify_order_mappings (
  local_order_id VARCHAR(26) PRIMARY KEY REFERENCES orders (order_id) ON DELETE CASCADE,
  shopify_order_id BIGINT NOT NULL UNIQUE,
  shopify_admin_graphql_id TEXT,
  shopify_order_name VARCHAR(50),
  financial_status VARCHAR(50),
  fulfillment_status VARCHAR(50),
  raw_snapshot JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shopify_order_mappings_shopify_order_id
  ON shopify_order_mappings (shopify_order_id);