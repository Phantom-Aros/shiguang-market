import { AppError } from '../middleware/errorHandler.js';
import { aiConfig } from '../config/ai.js';
import { buildGeneralSystemPrompt, buildProductSystemPrompt } from '../config/aiPrompts.js';
import * as aiRepository from '../repositories/aiRepository.js';
import * as productRepository from '../repositories/productRepository.js';
import * as llmService from './llmService.js';
import {
  buildAutoActivatedInstructionsPrompt,
  buildSkillCatalogPrompt,
  executeSkill,
  getToolSkills,
  loadSkills,
  prepareActivatedSkills,
  toLlmTools,
} from '../aiSkills/registry.js';

const MAX_TOOL_ROUNDS = 5;

/**
 * 正在进行中的生成任务：conversationId -> AbortController
 * 用于「显式停止」——不依赖 SSE 连接关闭（经过 dev 代理时连接关闭可能延迟）。
 * @type {Map<string, AbortController>}
 */
const activeGenerations = new Map();

/** @param {string} toolName */
function mapToolNameToCategory(toolName) {
  if (toolName === 'get_product_detail') return 'product_detail';
  return null;
}

/**
 * @param {string} userId
 * @param {{ productId?: string }} [input]
 */
export async function createConversation(userId, input = {}) {
  let title = '新对话';
  let productId = input.productId ?? null;

  if (productId) {
    const product = await productRepository.findById(productId);
    if (!product || product.status !== 'active') {
      throw new AppError('商品不存在', 'NOT_FOUND', 404);
    }
    title = `关于「${product.name}」的咨询`;
  }

  return aiRepository.createConversation(userId, { productId, title });
}

/**
 * @param {string} userId
 */
export async function listConversations(userId) {
  const items = await aiRepository.findConversationsByUserId(userId);
  return { items };
}

/**
 * @param {string} userId
 * @param {string} conversationId
 */
export async function getMessages(userId, conversationId) {
  const conversation = await aiRepository.findConversationById(conversationId);
  if (!conversation || conversation.user_id !== userId) {
    throw new AppError('会话不存在', 'NOT_FOUND', 404);
  }

  const items = await aiRepository.findMessagesByConversationId(conversationId);
  return { conversationId, items };
}

/**
 * @param {string} userId
 * @param {string} conversationId
 */
async function assertConversationOwner(userId, conversationId) {
  const conversation = await aiRepository.findConversationById(conversationId);
  if (!conversation || conversation.user_id !== userId) {
    throw new AppError('会话不存在', 'NOT_FOUND', 404);
  }
  return conversation;
}

/**
 * @param {object} conversation
 */
async function buildSystemPrompt(conversation) {
  if (!conversation.product_id) {
    return buildGeneralSystemPrompt();
  }

  const product = await productRepository.findById(conversation.product_id);
  if (!product) {
    return buildGeneralSystemPrompt();
  }

  return buildProductSystemPrompt(productRepository.mapProductRow(product));
}

/**
 * @param {import('express').Response} res
 */
function setupSse(res) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.socket?.setNoDelay?.(true);
}

/**
 * @param {import('express').Response} res
 * @param {{ type: string; data?: string }} event
 */
function writeSseEvent(res, event) {
  res.write(`data: ${JSON.stringify(event)}\n\n`);
  if (typeof res.flush === 'function') {
    res.flush();
  }
}

/**
 * @param {string} basePrompt
 * @param {import('../aiSkills/types.js').AiSkillDefinition[]} skills
 * @param {import('../aiSkills/types.js').AiSkillContext} skillCtx
 */
function buildSystemPromptWithSkills(basePrompt, skills, skillCtx) {
  const catalogPrompt = buildSkillCatalogPrompt(skills);
  const autoInstructions = buildAutoActivatedInstructionsPrompt(skills, skillCtx);
  return [basePrompt, catalogPrompt, autoInstructions].filter(Boolean).join('\n\n');
}

/**
 * agent 循环：流式 + tools，边生成边推送；遇 tool_call 则执行 handler 后继续
 * @param {{
 *   toolSkills: import('../aiSkills/types.js').AiSkillDefinition[];
 *   allSkills: import('../aiSkills/types.js').AiSkillDefinition[];
 *   systemPrompt: string;
 *   messages: Array<Record<string, unknown>>;
 *   skillCtx: import('../aiSkills/types.js').AiSkillContext;
 *   signal: AbortSignal;
 *   traceId?: string;
 *   logger?: import('pino').Logger;
 *   onToken?: (token: string) => void;
 *   onToolStatus?: (
 *     callId: string,
 *     category: 'product_detail',
 *     status: 'started' | 'succeeded' | 'failed',
 *   ) => void;
 * }} options
 * @returns {Promise<{ content: string }>}
 */
async function runSkillAgentLoop({
  toolSkills,
  allSkills,
  systemPrompt,
  messages,
  skillCtx,
  signal,
  traceId,
  logger = undefined,
  onToken,
  onToolStatus,
}) {
  const tools = toLlmTools(toolSkills);
  let chatMessages = [...messages];
  let instructionsPrompt = '';

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    if (signal.aborted) break;
    logger?.debug?.({ traceId, round, conversationId: skillCtx.conversationId }, 'AI agent round');

    const activeSystemPrompt = instructionsPrompt
      ? `${systemPrompt}\n\n${instructionsPrompt}`
      : systemPrompt;

    const hasToolResults = chatMessages.some((message) => message.role === 'tool');

    const result = await llmService.streamChatWithTools({
      systemPrompt: activeSystemPrompt,
      messages: chatMessages,
      tools,
      signal,
      onToken,
      toolChoice: hasToolResults ? 'none' : 'auto',
      traceId,
      log: logger,
    });

    if (!result.toolCalls.length) {
      return { content: result.content ?? '' };
    }

    chatMessages.push({
      role: 'assistant',
      content: result.content ?? '',
      tool_calls: result.toolCalls,
    });

    const skillNames = [...new Set(result.toolCalls.map((call) => call.function.name))];
    const activated = prepareActivatedSkills(allSkills, skillNames);
    if (activated.instructionsPrompt) {
      instructionsPrompt = [instructionsPrompt, activated.instructionsPrompt]
        .filter(Boolean)
        .join('\n\n');
    }

    for (const toolCall of result.toolCalls) {
      const skill = toolSkills.find((item) => item.name === toolCall.function.name);
      const category = mapToolNameToCategory(toolCall.function.name);

      if (category) {
        onToolStatus?.(toolCall.id, category, 'started');
      }
      logger?.info?.(
        { traceId, round, toolName: toolCall.function.name, toolCallId: toolCall.id },
        'AI tool started',
      );

      let toolResult;
      let toolFailed = false;
      if (!skill) {
        toolResult = { error: `Unknown tool: ${toolCall.function.name}` };
        toolFailed = true;
      } else {
        let args = {};
        try {
          args = JSON.parse(toolCall.function.arguments || '{}');
        } catch {
          args = {};
        }

        if (!args.productId && skillCtx.productId) {
          args.productId = skillCtx.productId;
        }

        try {
          toolResult = await executeSkill(skill, args, skillCtx);
        } catch (err) {
          toolResult = {
            error: err instanceof Error ? err.message : 'Tool execution failed',
          };
          toolFailed = true;
        }
      }

      chatMessages.push({
        role: 'tool',
        tool_call_id: toolCall.id,
        content: JSON.stringify(toolResult),
      });

      if (category) {
        onToolStatus?.(toolCall.id, category, toolFailed ? 'failed' : 'succeeded');
      }
      logger?.info?.(
        {
          traceId,
          round,
          toolName: toolCall.function.name,
          toolCallId: toolCall.id,
          status: toolFailed ? 'failed' : 'succeeded',
        },
        'AI tool finished',
      );
    }
  }

  const finalSystemPrompt = instructionsPrompt
    ? `${systemPrompt}\n\n${instructionsPrompt}`
    : systemPrompt;

  let content = '';
  for await (const token of llmService.streamChat({
    systemPrompt: finalSystemPrompt,
    messages: chatMessages,
    signal,
    traceId,
    log: logger,
  })) {
    if (signal.aborted) break;
    onToken?.(token);
    content += token;
  }

  return { content };
}

/**
 * @param {string} userId
 * @param {string} conversationId
 * @param {string} content
 * @param {import('express').Response} res
 * @param {AbortSignal} [signal]
 * @param {{ retry?: boolean }} [options]
 * @param {{ traceId?: string; logger?: import('pino').Logger }} [context]
 */
export async function streamChat(
  userId,
  conversationId,
  content,
  res,
  signal,
  options = {},
  context = {},
) {
  const { traceId, logger = undefined } = context;
  const log = logger;
  const startedAt = Date.now();
  const conversation = await assertConversationOwner(userId, conversationId);
  const trimmed = content.trim();
  const isRetry = options.retry === true;

  if (!trimmed) {
    throw new AppError('消息不能为空', 'VALIDATION_ERROR', 400);
  }

  // 尽早建立 SSE 连接并通知前端，避免等待 DB + LLM 首 token 期间无反馈
  setupSse(res);
  writeSseEvent(res, { type: 'thinking', traceId });
  log?.info?.({ traceId, userId, conversationId }, 'AI chat started');

  if (isRetry) {
    const existing = await aiRepository.findMessagesByConversationId(conversationId);
    const lastMessage = existing[existing.length - 1];
    if (!lastMessage || lastMessage.role !== 'user' || lastMessage.content !== trimmed) {
      throw new AppError('无法重试该消息', 'VALIDATION_ERROR', 400);
    }
  } else {
    await aiRepository.insertMessage({ conversationId, role: 'user', content: trimmed });
  }

  const history = await aiRepository.findMessagesByConversationId(conversationId);
  const chatMessages = history.map((m) => ({ role: m.role, content: m.content }));
  const baseSystemPrompt = await buildSystemPrompt(conversation);
  const skills = await loadSkills();
  const toolSkills = getToolSkills(skills);
  const useAgentLoop = toolSkills.length > 0 && !aiConfig.mock;

  const skillCtx = {
    userId,
    conversationId,
    productId: conversation.product_id,
  };

  const systemPrompt = skills.length > 0
    ? buildSystemPromptWithSkills(baseSystemPrompt, skills, skillCtx)
    : baseSystemPrompt;

  // 本地控制器：既响应客户端断连（signal），也响应显式停止接口
  const localController = new AbortController();
  const onExternalAbort = () => localController.abort();
  if (signal) {
    if (signal.aborted) localController.abort();
    else signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  activeGenerations.set(conversationId, localController);
  const localSignal = localController.signal;

  let fullContent = '';

  try {
    try {
      if (useAgentLoop) {
        const agentResult = await runSkillAgentLoop({
          toolSkills,
          allSkills: skills,
          systemPrompt,
          messages: chatMessages,
          skillCtx,
          signal: localSignal,
          onToken: (token) => {
            fullContent += token;
            writeSseEvent(res, { type: 'token', traceId, data: token });
          },
          logger: log,
          onToolStatus: (callId, category, status) => {
            writeSseEvent(res, {
              type: 'tool_status',
              traceId,
              data: { callId, category, status },
            });
          },
        });
        if (!fullContent) fullContent = agentResult.content;
      } else {
        for await (const token of llmService.streamChat({
          systemPrompt,
          messages: chatMessages,
          signal: localSignal,
          traceId,
          log,
        })) {
          if (localSignal.aborted) break;
          fullContent += token;
          writeSseEvent(res, { type: 'token', traceId, data: token });
        }
      }
    } catch (streamErr) {
      if (!localSignal.aborted) {
        throw streamErr;
      }
    }

    const saved = await saveAssistantMessage(conversationId, fullContent, localSignal.aborted);
    log?.info?.(
      {
        traceId,
        userId,
        conversationId,
        status: localSignal.aborted ? 'stopped' : 'completed',
        durationMs: Date.now() - startedAt,
        contentLength: fullContent.length,
      },
      'AI chat finished',
    );

    if (localSignal.aborted) {
      if (saved) {
        writeSseEvent(res, {
          type: 'stopped',
          traceId,
          data: { messageId: saved.messageId, conversationId },
        });
      }
    } else if (saved) {
      writeSseEvent(res, {
        type: 'done',
        traceId,
        data: { messageId: saved.messageId, conversationId },
      });
    } else {
      writeSseEvent(res, { type: 'done', traceId });
    }
  } catch (err) {
    log?.error?.({ traceId, userId, conversationId, err }, 'AI chat failed');
    writeSseEvent(res, {
      type: 'error',
      traceId,
      data: '生成失败，请稍后重试',
    });
  } finally {
    signal?.removeEventListener?.('abort', onExternalAbort);
    if (activeGenerations.get(conversationId) === localController) {
      activeGenerations.delete(conversationId);
    }
    res.end();
  }
}

/**
 * 显式停止指定会话正在进行的生成（不依赖 SSE 连接关闭）
 * @param {string} userId
 * @param {string} conversationId
 */
export async function stopGeneration(userId, conversationId, context = {}) {
  await assertConversationOwner(userId, conversationId);
  const controller = activeGenerations.get(conversationId);
  if (controller) {
    controller.abort();
    context.logger?.info?.(
      { traceId: context.traceId, userId, conversationId },
      'AI generation stop requested',
    );
    return { stopped: true };
  }
  return { stopped: false };
}

/**
 * @param {string} conversationId
 * @param {string} fullContent
 * @param {boolean} aborted
 */
async function saveAssistantMessage(conversationId, fullContent, aborted) {
  if (!fullContent) return null;

  const content = aborted ? `${fullContent}…` : fullContent;
  const saved = await aiRepository.insertMessage({
    conversationId,
    role: 'assistant',
    content,
  });
  await aiRepository.touchConversation(conversationId);
  return saved;
}

/**
 * 删除最后一条 assistant 消息（用于重试）
 * @param {string} userId
 * @param {string} conversationId
 */
export async function removeLastAssistantMessage(userId, conversationId) {
  await assertConversationOwner(userId, conversationId);
  const messages = await aiRepository.findMessagesByConversationId(conversationId);
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
  if (lastAssistant) {
    await aiRepository.deleteMessage(lastAssistant.messageId);
    return { removed: true, messageId: lastAssistant.messageId };
  }
  return { removed: false };
}
