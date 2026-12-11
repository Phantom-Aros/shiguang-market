import { env } from '../env.js';

function getShopifyConfig() {
  if (!env.shopifyStoreDomain || !env.shopifyStorefrontToken) {
    throw new Error(
      'Shopify Storefront 配置缺失，请设置 SHOPIFY_STORE_DOMAIN 和 SHOPIFY_STOREFRONT_TOKEN',
    );
  }

  return {
    endpoint: `https://${env.shopifyStoreDomain}/api/${env.shopifyApiVersion}/graphql.json`,
    token: env.shopifyStorefrontToken,
  };
}

export async function shopifyStorefrontQuery(query, variables = {}) {
  const { endpoint, token } = getShopifyConfig();
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Storefront-Access-Token': token,
    },
    body: JSON.stringify({ query, variables }),
  });

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body?.errors?.map((error) => error.message).join('; ');
    throw new Error(
      `Shopify Storefront API 请求失败（HTTP ${response.status}）${detail ? `：${detail}` : ''}`,
    );
  }
  if (!body || body.errors?.length) {
    throw new Error(
      `Shopify Storefront GraphQL 错误：${body?.errors?.map((error) => error.message).join('; ') ?? '未知错误'}`,
    );
  }

  return body.data;
}
