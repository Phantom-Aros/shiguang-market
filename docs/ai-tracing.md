# AI 导购 traceID 链路

## 作用

每次 `POST /api/ai/conversations/:conversationId/chat` 请求都会生成一个独立的
`traceId`，用于关联一次完整的 AI 生成链路：

```
HTTP 请求 → SSE → agent/tool rounds → LLM 请求 → 前端埋点
```

`conversationId` 标识会话，`messageId` 标识落库消息，`traceId` 标识单次生成请求。
一次会话中的多次提问会拥有不同的 traceID。

## 获取 traceID

后端通过两种方式返回：

1. HTTP 响应头：`X-Trace-Id`
2. SSE JSON 事件顶层字段：`traceId`

例如：

```text
data: {"type":"thinking","traceId":"..."}
data: {"type":"token","traceId":"...","data":"您好"}
data: {"type":"done","traceId":"...","data":{"messageId":"...","conversationId":"..."}}
```

旧客户端可以忽略新增字段，不影响原有 SSE 事件解析。

## 日志检索

API 日志使用结构化字段，可按 `traceId` 检索：

```text
traceId="01..." conversationId="01..." userId="01..."
```

关键阶段包括：

- `AI chat started`
- `AI agent round`
- `AI tool started` / `AI tool finished`
- `AI chat finished`
- `AI chat failed`
- `AI generation stop requested`
- `LLM API error`

LLM 上游请求会带 `X-Trace-Id`（供应商是否保留该字段取决于供应商实现）。

## 前端埋点

Web 与小程序在一次聊天生命周期内保存 SSE 返回的 traceID，并附加到：

- `ai_chat_start`
- `ai_chat_complete`

停止、异常、重试等结果也复用该次请求已经收到的 traceID。

## 安全边界

日志不记录以下内容：

- system prompt、完整 messages
- Authorization、API Key、cookie、token
- 完整 tool arguments
- 上游模型错误响应原文

上游错误只保留状态码、供应商 request id 和截断后的摘要；客户端收到通用错误文案，并使用 traceID 供排查。
