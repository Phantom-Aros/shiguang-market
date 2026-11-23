import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import { ok } from '../utils/response.js';
import { aiConfig } from '../config/ai.js';
import * as aiService from '../services/aiService.js';

const router = Router();

const createConversationSchema = z.object({
  productId: z.string().min(1).optional(),
});

const chatSchema = z.object({
  content: z.string().min(1).max(2000),
  retry: z.boolean().optional(),
});

const aiChatLimiter = createRateLimiter({
  keyPrefix: 'ai:chat',
  windowSec: aiConfig.rateLimit.windowSec,
  max: aiConfig.rateLimit.max,
  keyFn: (req) => req.userId ?? req.ip ?? 'unknown',
});

router.post(
  '/conversations',
  requireAuth,
  validate(createConversationSchema),
  async (req, res, next) => {
    try {
      const data = await aiService.createConversation(req.userId, req.body);
      ok(res, data, 201);
    } catch (err) {
      next(err);
    }
  },
);

router.get('/conversations', requireAuth, async (req, res, next) => {
  try {
    const data = await aiService.listConversations(req.userId);
    ok(res, data);
  } catch (err) {
    next(err);
  }
});

router.get('/conversations/:conversationId/messages', requireAuth, async (req, res, next) => {
  try {
    const data = await aiService.getMessages(req.userId, req.params.conversationId);
    ok(res, data);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/conversations/:conversationId/chat',
  requireAuth,
  aiChatLimiter,
  validate(chatSchema),
  async (req, res, next) => {
    try {
      const controller = new AbortController();
      const traceId = req.id;
      res.setHeader('X-Trace-Id', traceId);
      req.on('close', () => controller.abort());

      await aiService.streamChat(
        req.userId,
        req.params.conversationId,
        req.body.content,
        res,
        controller.signal,
        { retry: req.body.retry },
        { traceId, logger: req.log },
      );
    } catch (err) {
      if (!res.headersSent) {
        next(err);
      }
    }
  },
);

router.post(
  '/conversations/:conversationId/chat/stop',
  requireAuth,
  async (req, res, next) => {
    try {
      const traceId = req.id;
      res.setHeader('X-Trace-Id', traceId);
      const data = await aiService.stopGeneration(
        req.userId,
        req.params.conversationId,
        { traceId, logger: req.log },
      );
      ok(res, data);
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  '/conversations/:conversationId/messages/last-assistant',
  requireAuth,
  async (req, res, next) => {
    try {
      const data = await aiService.removeLastAssistantMessage(
        req.userId,
        req.params.conversationId,
      );
      ok(res, data);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
