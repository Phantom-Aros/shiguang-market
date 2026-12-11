import { query } from '../db/postgres.js';

export async function findByLocalProductId(localProductId) {
  const result = await query(
    `SELECT local_product_id, shopify_product_gid, shopify_variant_gid, shopify_handle
     FROM shopify_product_mappings
     WHERE local_product_id = $1`,
    [localProductId],
  );
  return result.rows[0] ?? null;
}

export async function findByShopifyProductId(shopifyProductId) {
  const result = await query(
    `SELECT local_product_id, shopify_product_gid, shopify_variant_gid, shopify_handle
     FROM shopify_product_mappings
     WHERE shopify_product_gid = $1`,
    [shopifyProductId],
  );
  return result.rows[0] ?? null;
}

/** REST Webhook 的 variant_id 或完整 Variant GID */
export async function findByShopifyVariantId(variantId) {
  const gid = String(variantId).startsWith('gid://')
    ? String(variantId)
    : `gid://shopify/ProductVariant/${variantId}`;
  const result = await query(
    `SELECT local_product_id, shopify_product_gid, shopify_variant_gid, shopify_handle
     FROM shopify_product_mappings
     WHERE shopify_variant_gid = $1`,
    [gid],
  );
  return result.rows[0] ?? null;
}
