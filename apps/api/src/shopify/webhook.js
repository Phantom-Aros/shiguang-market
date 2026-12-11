import crypto from 'node:crypto';
import { query } from '../db/postgres.js';
import { env } from '../env.js';
import { logger } from '../logger.js';
import { processWebhookEvent } from './webhookService.js';

export function verifyShopifyHmac(rawBody, signature, secret = env.shopifyWebhookSecret) {
  if (!signature || !secret) return false;
  const digest = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('base64');
  const expected = Buffer.from(digest);
  const actual = Buffer.from(signature);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/**
 * @param {{ eventId: string; topic: string; rawBody: Buffer; hmac: string | undefined }} input
 */
export async function receiveWebhook({ eventId, topic, rawBody, hmac }) {
  if (!verifyShopifyHmac(rawBody, hmac)) {
    const error = new Error('Shopify Webhook 签名校验失败');
    error.status = 401;
    throw error;
  }

  const payload = JSON.parse(rawBody.toString('utf8'));

  const result = await query(
    `INSERT INTO shopify_webhook_events (event_id, topic, payload)
     VALUES ($1, $2, $3)
     ON CONFLICT (event_id) DO NOTHING
     RETURNING event_id`,
    [eventId, topic, payload],
  );

  if (result.rowCount === 0) {
    return { duplicate: true };
  }

  logger.info({ eventId, topic }, 'Shopify webhook received');

  try {
    await processWebhookEvent(eventId);
  } catch (err) {
    logger.error({ err, eventId, topic }, 'Shopify webhook 处理失败');
  }

  return { duplicate: false };
}