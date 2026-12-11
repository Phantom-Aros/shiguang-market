import { query } from '../db/postgres.js';

export async function findByUserId(userId) {
  const result = await query(
    `SELECT user_id, cart_gid, checkout_url
     FROM shopify_carts
     WHERE user_id = $1`,
    [userId],
  );
  return result.rows[0] ?? null;
}

export async function upsert(userId, cartGid, checkoutUrl = null) {
  const result = await query(
    `INSERT INTO shopify_carts (user_id, cart_gid, checkout_url)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE
       SET cart_gid = EXCLUDED.cart_gid,
           checkout_url = EXCLUDED.checkout_url,
           updated_at = NOW()
     RETURNING user_id, cart_gid, checkout_url`,
    [userId, cartGid, checkoutUrl],
  );
  return result.rows[0];
}

export async function updateCheckoutUrl(userId, checkoutUrl) {
  const result = await query(
    `UPDATE shopify_carts
     SET checkout_url = $2, updated_at = NOW()
     WHERE user_id = $1
     RETURNING user_id, cart_gid, checkout_url`,
    [userId, checkoutUrl],
  );
  return result.rows[0] ?? null;
}
