import { query } from '../db/postgres.js';
import { logger } from '../logger.js';
import { syncOrderFromWebhook } from './orderSyncService.js';

const log = logger.child({ name: 'shopify-webhook' });

const ORDER_TOPICS = new Set([
  'orders/create',
  'orders/updated',
  'orders/paid',
  'orders/cancelled',
]);

export async function processWebhookEvent(eventId) {
  const result = await query(
    `SELECT event_id, topic, payload, status
     FROM shopify_webhook_events
     WHERE event_id = $1`,
    [eventId],
  );
  const row = result.rows[0];
  if (!row || row.status === 'processed') {
    return { skipped: true };
  }

  try {
    if (ORDER_TOPICS.has(row.topic)) {
      await syncOrderFromWebhook(row.payload);
    } else {
      log.info({ eventId, topic: row.topic }, 'Shopify webhook 已接收，暂无处理器');
    }

    await query(
      `UPDATE shopify_webhook_events
       SET status = 'processed', processed_at = NOW(), error_message = NULL
       WHERE event_id = $1`,
      [eventId],
    );
    return { processed: true };
  } catch (err) {
    await query(
      `UPDATE shopify_webhook_events
       SET status = 'failed', error_message = $2, processed_at = NOW()
       WHERE event_id = $1`,
      [eventId, err instanceof Error ? err.message : String(err)],
    );
    throw err;
  }
}