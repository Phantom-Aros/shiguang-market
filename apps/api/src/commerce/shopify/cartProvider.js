import { AppError } from '../../middleware/errorHandler.js';
import * as mappingRepository from '../../repositories/shopifyProductMappingRepository.js';
import * as cartRepository from '../../repositories/shopifyCartRepository.js';
import * as shopifyCart from '../../shopify/cartClient.js';

const USER_ATTRIBUTE_KEY = 'shiguang_user_id';

function shopifyMoneyToMinor(amount) {
  const value = Number.parseFloat(String(amount ?? '0'));
  if (Number.isNaN(value)) return 0;
  return Math.round(value * 100);
}

async function mapCart(cart) {
  const items = await Promise.all(
    (cart?.lines?.nodes ?? []).map(async (line) => {
      const variant = line.merchandise;
      const productMapping = await mappingRepository.findByShopifyProductId(variant.product.id);
      const localProductId = productMapping?.local_product_id ?? variant.product.id;
      const unitPrice = shopifyMoneyToMinor(variant.price.amount);
      return {
        itemId: line.id,
        productId: localProductId,
        quantity: line.quantity,
        product: {
          productId: localProductId,
          name: variant.product.title,
          coverUrl: variant.product.featuredImage?.url ?? null,
          price: unitPrice,
          originalPrice: null,
          stock: 0,
          status: 'active',
        },
        subtotal: unitPrice * line.quantity,
        createdAt: null,
      };
    }),
  );

  return {
    items,
    totalAmount: shopifyMoneyToMinor(cart?.cost?.totalAmount?.amount ?? 0),
    itemCount: cart?.totalQuantity ?? 0,
    checkoutUrl: cart?.checkoutUrl ?? null,
    provider: 'shopify',
  };
}

async function ensureUserAttribute(cart, userId) {
  const attributes = [{ key: USER_ATTRIBUTE_KEY, value: userId }];
  return shopifyCart.updateCartAttributes(cart.id, attributes);
}

async function getOrCreateCart(userId, lines = []) {
  const existing = await cartRepository.findByUserId(userId);
  if (existing) {
    const cart = await shopifyCart.getCart(existing.cart_gid);
    if (cart) {
      const withUser = await ensureUserAttribute(cart, userId);
      await cartRepository.updateCheckoutUrl(userId, withUser.checkoutUrl);
      return withUser;
    }
  }

  const cart = await shopifyCart.createCart(lines);
  const withUser = await ensureUserAttribute(cart, userId);
  await cartRepository.upsert(userId, withUser.id, withUser.checkoutUrl);
  return withUser;
}

async function resolveVariant(productId) {
  if (productId.startsWith('gid://shopify/ProductVariant/')) {
    return productId;
  }

  const mapping = await mappingRepository.findByLocalProductId(productId);
  if (!mapping?.shopify_variant_gid) {
    throw new AppError('商品尚未同步到 Shopify', 'SHOPIFY_VARIANT_MAPPING_REQUIRED', 400);
  }
  return mapping.shopify_variant_gid;
}

export async function getCart(userId) {
  const cart = await getOrCreateCart(userId);
  return await mapCart(cart);
}

export async function upsertItem(userId, input) {
  const variantId = await resolveVariant(input.productId);
  const current = await getOrCreateCart(userId);
  const existing = current.lines.nodes.find(
    (line) => line.merchandise.id === variantId,
  );

  let cart;
  if (existing) {
    cart = input.quantity <= 0
      ? await shopifyCart.removeLines(current.id, [existing.id])
      : await shopifyCart.updateLines(current.id, [
          { id: existing.id, quantity: input.quantity },
        ]);
  } else if (input.quantity > 0) {
    cart = await shopifyCart.addLines(current.id, [
      { merchandiseId: variantId, quantity: input.quantity },
    ]);
  } else {
    cart = current;
  }

  const withUser = await ensureUserAttribute(cart, userId);
  await cartRepository.updateCheckoutUrl(userId, withUser.checkoutUrl);
  return await mapCart(withUser);
}

export async function removeItem(userId, itemId) {
  const current = await getOrCreateCart(userId);
  const line = current.lines.nodes.find((item) => item.id === itemId);
  if (!line) {
    throw new AppError('购物车项不存在或已失效', 'NOT_FOUND', 404);
  }
  const cart = await shopifyCart.removeLines(current.id, [itemId]);
  const withUser = await ensureUserAttribute(cart, userId);
  await cartRepository.updateCheckoutUrl(userId, withUser.checkoutUrl);
  return await mapCart(withUser);
}
