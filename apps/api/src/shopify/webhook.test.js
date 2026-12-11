import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyShopifyHmac } from './webhook.js';

describe('verifyShopifyHmac', () => {
  it('校验 Shopify HMAC', () => {
    const secret = 'test-webhook-secret';
    const body = Buffer.from(JSON.stringify({ id: 1 }));
    const digest = crypto.createHmac('sha256', secret).update(body).digest('base64');

    expect(verifyShopifyHmac(body, digest, secret)).toBe(true);
    expect(verifyShopifyHmac(body, 'invalid', secret)).toBe(false);
  });
});