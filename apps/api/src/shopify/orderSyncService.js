import { withTransaction } from '../db/postgres.js';
import { logger } from '../logger.js';
import * as mappingRepository from '../repositories/shopifyProductMappingRepository.js';
import * as orderMappingRepository from '../repositories/shopifyOrderMappingRepository.js';
import * as orderRepository from '../repositories/orderRepository.js';
import * as productRepository from '../repositories/productRepository.js';

const log = logger.child({ name: 'shopify-order-sync' });

const USER_ATTRIBUTE_KEY = 'shiguang_user_id';

function shopifyMoneyToMinor(amount) {
  const value = Number.parseFloat(String(amount ?? '0'));
  if (Number.isNaN(value)) return 0;
  return Math.round(value * 100);
}

function extractUserId(order) {
  const notes = order.note_attributes ?? [];
  for (const attr of notes) {
    if (attr.name === USER_ATTRIBUTE_KEY && attr.value) {
      return String(attr.value);
    }
  }
  const attrs = order.custom_attributes ?? order.attributes ?? [];
  for (const attr of attrs) {
    if (attr.key === USER_ATTRIBUTE_KEY && attr.value) {
      return String(attr.value);
    }
  }
  return null;
}

function mapFinancialStatus(financialStatus) {
  const paidStates = new Set(['paid', 'partially_paid']);
  const cancelledStates = new Set(['refunded', 'voided']);
  if (paidStates.has(financialStatus)) return 'paid';
  if (cancelledStates.has(financialStatus)) return 'cancelled';
  return 'pending';
}

async function resolveLineItem(lineItem) {
  const mapping = lineItem.variant_id
    ? await mappingRepository.findByShopifyVariantId(lineItem.variant_id)
    : null;
  const localProductId = mapping?.local_product_id ?? null;
  let product = localProductId ? await productRepository.findById(localProductId) : null;

  const name = lineItem.name ?? lineItem.title ?? product?.name ?? 'Shopify 商品';
  const coverUrl = product?.cover_url ?? null;
  const price = shopifyMoneyToMinor(lineItem.price);
  const quantity = lineItem.quantity ?? 1;

  if (!localProductId) {
    return null;
  }

  return {
    productId: localProductId,
    productName: name,
    productCoverUrl: coverUrl,
    price,
    quantity,
  };
}

export async function syncOrderFromWebhook(orderPayload) {
  const shopifyOrderId = Number(orderPayload.id);
  if (!shopifyOrderId) {
    throw new Error('Shopify 订单缺少 id');
  }

  const existing = await orderMappingRepository.findByShopifyOrderId(shopifyOrderId);
  if (existing) {
    await orderMappingRepository.upsertMapping({
      localOrderId: existing.local_order_id,
      shopifyOrderId,
      shopifyAdminGraphqlId: orderPayload.admin_graphql_api_id ?? null,
      shopifyOrderName: orderPayload.name ?? null,
      financialStatus: orderPayload.financial_status ?? null,
      fulfillmentStatus: orderPayload.fulfillment_status ?? null,
      rawSnapshot: orderPayload,
    });
    await updateLocalOrderStatus(existing.local_order_id, orderPayload.financial_status);
    return { localOrderId: existing.local_order_id, created: false };
  }

  const userId = extractUserId(orderPayload);
  if (!userId) {
    log.warn({ shopifyOrderId }, 'Shopify 订单缺少 shiguang_user_id，跳过本地镜像创建');
    return { localOrderId: null, created: false, skipped: true };
  }

  const lineItems = orderPayload.line_items ?? [];
  const resolvedItems = (await Promise.all(lineItems.map(resolveLineItem))).filter(Boolean);
  if (resolvedItems.length === 0) {
    log.warn({ shopifyOrderId }, 'Shopify 订单行项目无法映射到本地商品，跳过');
    return { localOrderId: null, created: false, skipped: true };
  }
  const totalAmount =
    shopifyMoneyToMinor(orderPayload.total_price) ||
    resolvedItems.reduce((sum, item) => sum + item.price * item.quantity, 0);

  const targetStatus = mapFinancialStatus(orderPayload.financial_status ?? 'pending');

  const localOrderId = await withTransaction(async (client) => {
    const orderRow = await orderRepository.createOrder(client, { userId, totalAmount });
    const orderId = orderRow.order_id;

    for (const item of resolvedItems) {
      await orderRepository.createOrderItem(client, {
        orderId,
        productId: item.productId,
        productName: item.productName,
        productCoverUrl: item.productCoverUrl,
        price: item.price,
        quantity: item.quantity,
      });
    }

    if (targetStatus === 'paid') {
      await orderRepository.markPaid(client, orderId);
      await orderRepository.createShopifyPayment(client, { orderId, amount: totalAmount });
    } else if (targetStatus === 'cancelled') {
      await orderRepository.markCancelled(client, orderId);
    }

    return orderId;
  });

  await orderMappingRepository.upsertMapping({
    localOrderId,
    shopifyOrderId,
    shopifyAdminGraphqlId: orderPayload.admin_graphql_api_id ?? null,
    shopifyOrderName: orderPayload.name ?? null,
    financialStatus: orderPayload.financial_status ?? null,
    fulfillmentStatus: orderPayload.fulfillment_status ?? null,
    rawSnapshot: orderPayload,
  });

  log.info({ shopifyOrderId, localOrderId, userId }, 'Shopify 订单已同步到本地');
  return { localOrderId, created: true };
}

async function updateLocalOrderStatus(localOrderId, financialStatus) {
  const target = mapFinancialStatus(financialStatus ?? 'pending');
  if (target === 'pending') return;

  await withTransaction(async (client) => {
    const order = await orderRepository.lockByIdForUpdate(client, localOrderId);
    if (!order) return;

    if (target === 'paid' && order.status === 'pending') {
      await orderRepository.markPaid(client, localOrderId);
      await orderRepository.createShopifyPayment(client, {
        orderId: localOrderId,
        amount: order.total_amount,
      });
    } else if (target === 'cancelled' && order.status === 'pending') {
      await orderRepository.markCancelled(client, localOrderId);
    }
  });
}