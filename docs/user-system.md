# 用户系统说明

## 1. 系统概览

拾光市集用户系统负责用户身份、登录会话、微信账号绑定和角色权限管理。

当前支持：

- 手机号 + 短信验证码登录
- 微信小程序登录
- Access Token / Refresh Token 会话机制
- 多会话管理与主动登出
- 普通用户和管理员角色
- 管理员专属增长分析权限

## 2. 用户信息模型

用户主表为 `users`，定义在 `infra/migrations/001_users.sql`，角色字段由 `infra/migrations/009_user_roles.sql` 扩展。

| 字段 | 类型 | 说明 |
|---|---|---|
| `user_id` | `VARCHAR(26)` | 用户内部主键，使用 ULID |
| `phone` | `VARCHAR(20)` | 手机号，可为空且唯一 |
| `nickname` | `VARCHAR(64)` | 用户昵称 |
| `avatar_url` | `TEXT` | 用户头像 |
| `role` | `VARCHAR(20)` | 用户角色，当前为 `user` 或 `admin` |
| `created_at` | `TIMESTAMPTZ` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | 更新时间 |

角色约束：

```sql
role VARCHAR(20) NOT NULL DEFAULT 'user'
CHECK (role IN ('user', 'admin'))
```

新注册用户默认是普通用户。管理员身份绑定到数据库中的 `user_id + role`，而不是硬编码手机号。

## 3. 当前用户 DTO

登录成功和 `/api/auth/me` 返回的用户信息经过 `authService.toUserDto` 转换：

```ts
interface User {
  userId: string;
  phone: string | null;
  nickname: string | null;
  avatarUrl: string | null;
  role: 'user' | 'admin';
  createdAt: string;
}
```

前端通过 `AuthContext` 保存当前用户：

```ts
const { user, isAuthenticated } = useAuth();
```

其中：

- `user`：当前登录用户，未登录时为 `null`
- `isAuthenticated`：是否存在有效登录用户
- `user.role`：判断是否为管理员

## 4. 登录方式

### 4.1 手机号登录

流程：

```text
输入手机号
  ↓
POST /api/auth/sms/send
  ↓
输入短信验证码
  ↓
POST /api/auth/sms/login
  ↓
查找 users.phone
  ├── 已存在：使用已有用户
  └── 不存在：创建普通用户
  ↓
签发 Access Token 和 Refresh Token
```

手机号必须符合中国大陆手机号格式。手机号在 `users` 表中具有唯一约束。

### 4.2 微信登录

流程：

```text
微信 code
  ↓
微信 jscode2session
  ↓
获取 openid / unionId
  ↓
查找 wechat_bindings.openid
  ├── 已绑定：获取关联用户
  └── 未绑定：创建用户并建立绑定
  ↓
签发 Access Token 和 Refresh Token
```

微信登录用户不一定有手机号，因此手机号字段允许为空。微信身份保存在 `wechat_bindings` 表中，不直接作为用户主键。

## 5. 会话与令牌

用户登录后获得：

- `accessToken`：有效期 15 分钟，用于访问 API
- `refreshToken`：有效期 7 天，用于刷新 Access Token

刷新令牌不会以明文保存在数据库，而是保存哈希值：

```text
refreshToken
  ↓ SHA-256
refresh_token_hash
```

会话表为 `user_sessions`，支持：

- 一个用户拥有多个登录会话
- Refresh Token 轮换
- 主动撤销会话
- 过期会话失效

退出登录接口为：

```http
POST /api/auth/logout
```

## 6. API 接口

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| `POST` | `/api/auth/sms/send` | 无需登录 | 发送短信验证码 |
| `POST` | `/api/auth/sms/login` | 无需登录 | 手机号登录 |
| `POST` | `/api/auth/wechat/login` | 无需登录 | 微信登录 |
| `POST` | `/api/auth/refresh` | 无需登录 | 刷新令牌 |
| `POST` | `/api/auth/logout` | 通过 Refresh Token | 注销会话 |
| `GET` | `/api/auth/me` | 需要登录 | 获取当前用户 |

成功响应统一使用：

```json
{
  "ok": true,
  "data": {}
}
```

## 7. 权限模型

当前角色：

| 角色 | 说明 |
|---|---|
| `user` | 普通用户，可使用 Feed、商品、购物车、订单和 AI 导购 |
| `admin` | 管理员，拥有普通用户权限，并可访问增长分析数据 |

推荐的权限判断流程：

```text
Bearer Access Token
  ↓
requireAuth
  ↓
解析 userId
  ↓
查询 users.role
  ↓
requireAdmin
  ├── admin → 继续处理请求
  └── user → 403 FORBIDDEN
```

增长分析接口：

```http
GET /api/analytics/dashboard?days=7
```

该接口应使用管理员权限中间件。前端也应仅对 `user.role === 'admin'` 的用户展示增长分析入口；但前端隐藏入口不能替代后端鉴权。

## 8. 管理员初始化建议

不建议把管理员手机号写入代码、前端或 `.env`。手机号可能变化，微信登录用户也可能没有手机号。

推荐通过数据库维护管理员角色：

```sql
UPDATE users
SET role = 'admin', updated_at = NOW()
WHERE user_id = '<目标用户 ID>';
```

取消管理员权限：

```sql
UPDATE users
SET role = 'user', updated_at = NOW()
WHERE user_id = '<目标用户 ID>';
```

生产环境应通过受控的运维脚本、数据库管理流程或后续管理员后台执行上述操作，并记录变更审计。

## 9. 相关代码和数据库文件

- `infra/migrations/001_users.sql`：用户主表
- `infra/migrations/002_auth.sql`：会话和微信绑定表
- `infra/migrations/009_user_roles.sql`：角色字段和约束
- `apps/api/src/routes/auth.js`：认证路由
- `apps/api/src/services/authService.js`：登录、用户 DTO 和令牌流程
- `apps/api/src/repositories/userRepository.js`：用户查询和创建
- `apps/api/src/middleware/auth.js`：Access Token 校验
- `apps/web/src/contexts/AuthContext.tsx`：Web 当前用户状态
- `packages/shared/src/index.ts`：共享 `User` 类型

