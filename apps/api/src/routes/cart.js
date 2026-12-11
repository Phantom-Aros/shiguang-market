import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { ok } from '../utils/response.js';
import { getCartProvider } from '../commerce/provider.js';

const router = Router();

const upsertItemSchema = z.object({
  productId: z.string().min(1, '商品 ID 不能为空'),
  quantity: z.number().int().min(0, '数量不能为负数'),
});

const removeItemQuerySchema = z.object({
  itemId: z.string().min(1, '购物车项 ID 不能为空'),
});

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const data = await getCartProvider().getCart(req.userId);
    ok(res, data);
  } catch (err) {
    next(err);
  }
});

router.put('/items', requireAuth, validate(upsertItemSchema), async (req, res, next) => {
  try {
    const data = await getCartProvider().upsertItem(req.userId, req.body);
    ok(res, data);
  } catch (err) {
    next(err);
  }
});

/** Shopify Cart Line GID 含 `//`，不能放在路径参数中 */
router.delete('/items', requireAuth, validate(removeItemQuerySchema, 'query'), async (req, res, next) => {
  try {
    const { itemId } = req.validatedQuery;
    const data = await getCartProvider().removeItem(req.userId, itemId);
    ok(res, data);
  } catch (err) {
    next(err);
  }
});

router.delete('/items/:itemId', requireAuth, async (req, res, next) => {
  try {
    const data = await getCartProvider().removeItem(req.userId, req.params.itemId);
    ok(res, data);
  } catch (err) {
    next(err);
  }
});

export default router;
