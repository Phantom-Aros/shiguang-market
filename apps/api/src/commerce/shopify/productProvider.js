import { AppError } from '../../middleware/errorHandler.js';
import { shopifyStorefrontQuery } from '../../shopify/storefrontClient.js';
import * as mappingRepository from '../../repositories/shopifyProductMappingRepository.js';

const PRODUCT_FIELDS = `
  id
  handle
  title
  description
  descriptionHtml
  images(first: 20) {
    nodes { url altText }
  }
  featuredImage { url altText }
  priceRange {
    minVariantPrice { amount currencyCode }
  }
  compareAtPriceRange {
    minVariantPrice { amount currencyCode }
  }
  totalInventory
  availableForSale
`;

function shopifyMoneyToMinor(amount) {
  const value = Number.parseFloat(String(amount ?? '0'));
  if (Number.isNaN(value)) return 0;
  return Math.round(value * 100);
}

function mapProduct(product) {
  if (!product) return null;

  return {
    productId: product.id,
    name: product.title,
    description: product.description || product.descriptionHtml || '',
    coverUrl: product.featuredImage?.url ?? product.images?.nodes?.[0]?.url ?? null,
    images: product.images?.nodes ?? [],
    price: shopifyMoneyToMinor(product.priceRange.minVariantPrice.amount),
    originalPrice: product.compareAtPriceRange?.minVariantPrice?.amount
      ? shopifyMoneyToMinor(product.compareAtPriceRange.minVariantPrice.amount)
      : null,
    stock: product.totalInventory ?? 0,
    status: product.availableForSale ? 'active' : 'inactive',
    createdAt: null,
    provider: 'shopify',
    handle: product.handle,
    currency: product.priceRange.minVariantPrice.currencyCode,
  };
}

async function mapProductWithLocalId(product) {
  const mapped = mapProduct(product);
  if (!mapped) return null;

  const mapping = await mappingRepository.findByShopifyProductId(product.id);
  return mapping ? { ...mapped, productId: mapping.local_product_id } : mapped;
}

export async function listSamples(limit = 4) {
  const data = await shopifyStorefrontQuery(
    `query Products($first: Int!) {
      products(first: $first, sortKey: CREATED_AT) {
        nodes { ${PRODUCT_FIELDS} }
      }
    }`,
    { first: limit },
  );

  const items = await Promise.all(data.products.nodes.map(mapProductWithLocalId));
  return { items };
}

export async function getProduct(productId) {
  const mapping = await mappingRepository.findByLocalProductId(productId);
  const shopifyProductId = mapping?.shopify_product_gid ?? productId;
  const isGid = shopifyProductId.startsWith('gid://');
  const query = isGid
    ? `query Product($id: ID!) {
        product(id: $id) { ${PRODUCT_FIELDS} }
      }`
    : `query Product($handle: String!) {
        productByHandle(handle: $handle) { ${PRODUCT_FIELDS} }
      }`;
  const variables = isGid
    ? { id: shopifyProductId }
    : { handle: mapping?.shopify_handle ?? shopifyProductId };
  const data = await shopifyStorefrontQuery(query, variables);

  const product = data.product ?? data.productByHandle;
  const result = mapProduct(product);
  if (!result || result.status !== 'active') {
    throw new AppError('商品不存在', 'NOT_FOUND', 404);
  }
  return result;
}
