import { env } from '../env.js';

function getShopifyConfig() {
  if (!env.shopifyStoreDomain || !env.shopifyAdminToken) {
    throw new Error(
      'Shopify 配置缺失，请设置 SHOPIFY_STORE_DOMAIN 和 SHOPIFY_ADMIN_TOKEN',
    );
  }

  return {
    endpoint: `https://${env.shopifyStoreDomain}/admin/api/${env.shopifyApiVersion}/graphql.json`,
    token: env.shopifyAdminToken,
  };
}

export async function shopifyAdminQuery(query, variables = {}) {
  const { endpoint, token } = getShopifyConfig();
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': token,
    },
    body: JSON.stringify({ query, variables }),
  });

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`Shopify API 请求失败（HTTP ${response.status}）`);
  }
  if (!body || body.errors?.length) {
    throw new Error(
      `Shopify GraphQL 错误：${body?.errors?.map((error) => error.message).join('; ') ?? '未知错误'}`,
    );
  }

  return body.data;
}

export async function createProduct(product) {
  const data = await shopifyAdminQuery(
    `mutation CreateProduct($input: ProductInput!) {
      productCreate(input: $input) {
        product {
          id
          handle
          variants(first: 1) { nodes { id } }
        }
        userErrors { field message }
      }
    }`,
    {
      input: {
        title: product.name,
        descriptionHtml: product.description ?? '',
        status: product.status === 'active' ? 'ACTIVE' : 'DRAFT',
        tags: ['shiguang-import'],
      },
    },
  );

  const result = data.productCreate;
  if (result.userErrors.length) {
    throw new Error(result.userErrors.map((error) => error.message).join('; '));
  }
  return result.product;
}

export async function updateVariant(variantId, product) {
  const data = await shopifyAdminQuery(
    `query VariantProduct($id: ID!) {
      productVariant(id: $id) { product { id } }
    }`,
    { id: variantId },
  );
  const productId = data.productVariant?.product?.id;
  if (!productId) throw new Error('无法获取 Shopify Product ID');

  return updateVariants(productId, [{ id: variantId, product }]);
}

export async function updateVariants(productId, variants) {
  const data = await shopifyAdminQuery(
    `mutation UpdateVariants($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) {
        productVariants { id inventoryItem { id } }
        userErrors { field message }
      }
    }`,
    {
      productId,
      variants: variants.map(({ id, product }) => ({
        id,
        price: String(product.price),
        compareAtPrice: product.original_price ? String(product.original_price) : null,
      })),
    },
  );

  const result = data.productVariantsBulkUpdate;
  if (result.userErrors.length) {
    throw new Error(result.userErrors.map((error) => error.message).join('; '));
  }
  return result.productVariants[0];
}

export async function setInventory(inventoryItemId, quantity, idempotencyKey) {
  if (!env.shopifyLocationId) {
    throw new Error('缺少 SHOPIFY_LOCATION_ID，无法设置库存');
  }
  if (!idempotencyKey) {
    throw new Error('缺少库存同步幂等键');
  }

  const data = await shopifyAdminQuery(
    `mutation SetInventory($input: InventorySetQuantitiesInput!, $idempotencyKey: String!) {
      inventorySetQuantities(input: $input) @idempotent(key: $idempotencyKey) {
        userErrors { field message }
      }
    }`,
    {
      idempotencyKey,
      input: {
        name: 'available',
        reason: 'correction',
        quantities: [
          {
            inventoryItemId,
            quantity,
            locationId: env.shopifyLocationId,
            changeFromQuantity: null,
          },
        ],
      },
    },
  );

  const result = data.inventorySetQuantities;
  if (result.userErrors.length) {
    throw new Error(result.userErrors.map((error) => error.message).join('; '));
  }
}
