import { Router } from 'express';
import { receiveWebhook } from '../shopify/webhook.js';

const router = Router();

router.post('/', async (req, res) => {
  const eventId = req.get('X-Shopify-Webhook-Id') ?? req.get('X-Shopify-Event-Id');
  const topic = req.get('X-Shopify-Topic');
  const hmac = req.get('X-Shopify-Hmac-Sha256');

  if (!eventId || !topic) {
    res.status(400).send('Missing Shopify webhook headers');
    return;
  }

  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body ?? ''));

  try {
    await receiveWebhook({ eventId, topic, rawBody, hmac });
    res.status(200).send('OK');
  } catch (err) {
    const status = err?.status === 401 ? 401 : 500;
    res.status(status).send(err instanceof Error ? err.message : 'Webhook error');
  }
});

export default router;