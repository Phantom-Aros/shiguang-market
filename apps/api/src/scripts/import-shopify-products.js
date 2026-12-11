import { query, pool } from '../db/postgres.js';
import { logger } from '../logger.js';
import { createProduct, setInventory, updateVariant } from '../shopify/adminClient.js';
import { randomUUID } from 'node:crypto';

const log = logger.child({ name: 'import-shopify-products' });
const dryRun = process.argv.includes('--dry-run');

async function getProducts() {
  const result = await query(
    `SELECT product_id, name, description, price, original_price, stock, status
     FROM products
     ORDER BY created_at ASC`,
  );
  return result.rows;
}

async function getMapping(productId) {
  const result = await query(
    `SELECT local_product_id, shopify_product_gid, shopify_variant_gid,
            inventory_idempotency_key
     FROM shopify_product_mappings
     WHERE local_product_id = $1`,
    [productId],
  );
  return result.rows[0] ?? null;
}

async function saveMapping(product, shopifyProduct, variant) {
  await query(
    `INSERT INTO shopify_product_mappings (
      local_product_id, shopify_product_gid, shopify_variant_gid, shopify_handle,
      inventory_idempotency_key
     )
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (local_product_id) DO UPDATE SET
       shopify_product_gid = EXCLUDED.shopify_product_gid,
       shopify_variant_gid = EXCLUDED.shopify_variant_gid,
       shopify_handle = EXCLUDED.shopify_handle,
       inventory_idempotency_key = COALESCE(
         shopify_product_mappings.inventory_idempotency_key,
         EXCLUDED.inventory_idempotency_key
       ),
       sync_status = 'synced',
       last_error = NULL,
       updated_at = NOW()`,
    [
      product.product_id,
      shopifyProduct.id,
      variant.id,
      shopifyProduct.handle,
      variant.inventoryIdempotencyKey,
    ],
  );
}

async function ensureInventoryIdempotencyKey(productId, currentKey) {
  if (currentKey) return currentKey;
  const key = randomUUID();
  await query(
    `UPDATE shopify_product_mappings
     SET inventory_idempotency_key = $2, updated_at = NOW()
     WHERE local_product_id = $1`,
    [productId, key],
  );
  return key;
}

async function importProduct(product) {
  if (dryRun) {
    log.info(
      { productId: product.product_id, name: product.name },
      'dry-run: would import product',
    );
    return;
  }

  let mapping = null;
  try {
    mapping = await getMapping(product.product_id);
  } catch (error) {
    if (!String(error?.message ?? '').includes('shopify_product_mappings')) throw error;
    log.warn('shopify_product_mappings 表不存在，继续执行导入；请先运行 npm --workspace=api run migrate');
  }
  const shopifyProduct = mapping
    ? {
        id: mapping.shopify_product_gid,
        handle: mapping.shopify_handle,
        variants: { nodes: [{ id: mapping.shopify_variant_gid }] },
      }
    : await createProduct(product);
  const variant = shopifyProduct.variants.nodes[0];
  if (!variant) {
    throw new Error('Shopify 商品未返回默认 Variant');
  }

  const updatedVariant = await updateVariant(variant.id, product);
  const inventoryItemId = updatedVariant.inventoryItem?.id;
  if (!inventoryItemId) throw new Error('Shopify 商品未返回 Inventory Item');
  const inventoryIdempotencyKey = mapping
    ? await ensureInventoryIdempotencyKey(
        product.product_id,
        mapping.inventory_idempotency_key,
      )
    : randomUUID();
  await setInventory(inventoryItemId, product.stock, inventoryIdempotencyKey);
  const mappingVariant = {
    ...updatedVariant,
    inventoryIdempotencyKey,
  };
  try {
    await saveMapping(product, shopifyProduct, mappingVariant);
  } catch (error) {
    if (!String(error?.message ?? '').includes('shopify_product_mappings')) throw error;
    log.warn({ productId: product.product_id }, '映射表不存在，已完成 Shopify 导入但未保存映射');
  }

  log.info(
    {
      productId: product.product_id,
      shopifyProductId: shopifyProduct.id,
      shopifyVariantId: updatedVariant.id,
    },
    'product imported',
  );
}

async function main() {
  const products = await getProducts();
  log.info({ count: products.length, dryRun }, 'products found');
  let failedCount = 0;

  for (const product of products) {
    try {
      await importProduct(product);
    } catch (error) {
      failedCount += 1;
      log.error({ err: error, productId: product.product_id }, 'product import failed');
      try {
        await query(
          `UPDATE shopify_product_mappings
           SET sync_status = 'failed', last_error = $2, updated_at = NOW()
           WHERE local_product_id = $1`,
          [product.product_id, error instanceof Error ? error.message : String(error)],
        );
      } catch (mappingError) {
        log.error({ err: mappingError, productId: product.product_id }, 'failed to record import error');
      }
    }
  }

  if (failedCount > 0) {
    throw new Error(`${failedCount} 个商品导入失败`);
  }
}

main()
  .catch((error) => {
    log.fatal({ err: error }, 'Shopify product import failed');
    process.exitCode = 1;
  })
  .finally(() => pool.end());
