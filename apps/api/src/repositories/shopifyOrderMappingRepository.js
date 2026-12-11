import { query } from '../db/postgres.js';

export async function findByShopifyOrderId(shopifyOrderId) {
  const result = await query(
    `SELECT local_order_id, shopify_order_id, shopify_admin_graphql_id, shopify_order_name,
            financial_status, fulfillment_status
     FROM shopify_order_mappings
     WHERE shopify_order_id = $1`,
    [shopifyOrderId],
  );
  return result.rows[0] ?? null;
}

export async function upsertMapping(data) {
  const result = await query(
    `INSERT INTO shopify_order_mappings (
       local_order_id, shopify_order_id, shopify_admin_graphql_id, shopify_order_name,
       financial_status, fulfillment_status, raw_snapshot
     ) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (shopify_order_id) DO UPDATE
       SET financial_status = EXCLUDED.financial_status,
           fulfillment_status = EXCLUDED.fulfillment_status,
           raw_snapshot = EXCLUDED.raw_snapshot,
           updated_at = NOW()
     RETURNING local_order_id, shopify_order_id`,
    [
      data.localOrderId,
      data.shopifyOrderId,
      data.shopifyAdminGraphqlId ?? null,
      data.shopifyOrderName ?? null,
      data.financialStatus ?? null,
      data.fulfillmentStatus ?? null,
      data.rawSnapshot ?? null,
    ],
  );
  return result.rows[0];
}