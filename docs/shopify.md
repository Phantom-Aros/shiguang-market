# Shopify 接入说明

本文记录拾光市集与 Shopify 的对接方式：商品导入、Provider 开关、商品读取、购物车、订单 Webhook。
本地 Feed、用户、AI 与分析仍走自建服务；商品与交易可按模块切换 `local` / `shopify`。

## 分阶段总览

| 阶段 | 能力 | 典型配置 |
|------|------|----------|
| 预备 | 本地商品导入 Shopify + `shopify_product_mappings` | 仅 Admin API |
| 第一阶段 | 统一 Commerce Provider，路由不改 | 默认全 `local` |
| 第二阶段 | Storefront 读商品，本地 `product_id` 映射 | `PRODUCT_PROVIDER=shopify` |
| 第三阶段 | Shopify Cart + `checkoutUrl` | `CART_PROVIDER=shopify` |
| 第四阶段 | 订单 Webhook → 本地订单镜像 | `ORDER_PROVIDER` 仍可为 `local` |

---

## 预备：商品导入 Shopify

本文以下章节先说明将本地商品写入 Shopify 的数据结构、执行方式和回滚注意事项。

## 目标

Shopify 作为可选的商品与交易服务，本地服务仍然保留。当前迁移只实现：

```text
本地 products 表 → Shopify Product / Product Variant
```

Feed、AI 导购、增长分析和本地用户体系不参与本次迁移。

## 数据映射

| 本地字段 | Shopify 字段 | 说明 |
|---|---|---|
| `product_id` | 映射表 `local_product_id` | 本地商品唯一 ID |
| `name` | `Product.title` | 商品名称 |
| `description` | `Product.descriptionHtml` | 商品描述 |
| `price` | `ProductVariant.price` | 当前售价 |
| `original_price` | `ProductVariant.compareAtPrice` | 划线价 |
| `stock` | Inventory available quantity | 商品库存 |
| `status=active` | `Product.status=ACTIVE` | 上架状态 |
| 其他状态 | `Product.status=DRAFT` | 暂不公开 |

当前一个本地商品对应 Shopify 的一个 Product 和一个默认 Variant：

```text
products.product_id
        ↓
Shopify Product
        ↓
Shopify ProductVariant
        ↓
Shopify InventoryItem
```

## 映射表

迁移文件：

```text
infra/migrations/010_shopify_product_mappings.sql
```

映射表保存：

- 本地商品 ID
- Shopify Product GID
- Shopify Variant GID
- Shopify Handle
- 同步状态
- 最近一次错误

映射表的作用是避免后续同步依赖商品名称，也为增量更新和失败重试提供基础。

## 配置

在本地 `.env` 中配置真实值；不要把 Token 写入 `.env.example` 或提交到 Git：

```env
SHOPIFY_STORE_DOMAIN=your-store.myshopify.com
SHOPIFY_ADMIN_TOKEN=
SHOPIFY_API_VERSION=2025-01
SHOPIFY_LOCATION_ID=
```

其中：

- `SHOPIFY_STORE_DOMAIN`：开发店铺域名
- `SHOPIFY_ADMIN_TOKEN`：仅后端使用的 Admin API Token
- `SHOPIFY_API_VERSION`：Shopify Admin GraphQL API 版本
- `SHOPIFY_LOCATION_ID`：库存要写入的 Shopify Location ID

Admin API 至少需要：

```text
read_products
write_products
read_inventory
write_inventory
```

## 执行方式

先执行数据库迁移：

```bash
npm --workspace=api run migrate
```

查看将要导入的商品，不调用 Shopify API：

```bash
npm --workspace=api run shopify:import-products -- --dry-run
```

正式导入：

```bash
npm --workspace=api run shopify:import-products
```

脚本位置：

```text
apps/api/src/scripts/import-shopify-products.js
```

Shopify API 客户端：

```text
apps/api/src/shopify/adminClient.js
```

## 导入流程

```text
查询本地 products
        ↓
创建 Shopify Product
        ↓
获取默认 Variant
        ↓
更新售价和划线价
        ↓
设置 Variant 库存
        ↓
记录导入结果
```

脚本会逐条处理商品。单个商品失败时会记录错误并继续处理后续商品。

## 当前限制

当前版本是基础导入脚本，存在以下限制：

1. 暂未使用映射表跳过已导入商品，重复执行可能创建重复商品。
2. 暂未导入 `cover_url` 图片。
3. 一个本地商品只支持一个 Shopify Variant。
4. 价格展示依赖第二阶段 DTO 转换；未映射商品无法走 Shopify 商品/Cart。
5. 库存与订单的反向同步见第三、四阶段；双向库存 Webhook 尚未实现。

因此正式批量导入前，建议先导入少量测试商品并在 Shopify 后台核对。

## 回滚策略

本次导入不会删除或修改本地商品，因此本地服务可以继续使用。

如果 Shopify 导入结果不正确：

1. 在 Shopify 后台删除测试商品。
2. 清理对应的 `shopify_product_mappings` 记录。
3. 修正脚本后重新导入。

不要直接删除本地 `products` 数据。

## 后续可完善项

导入与同步方面仍可加强：

1. 导入脚本幂等（重复执行只更新、不重复建品）。
2. 同步 `cover_url` / 多图到 Shopify。
3. 本地商品价格、库存变更后的增量推送。
4. 库存 Webhook 双向同步。

---

## 第一阶段：Provider 抽象

目标：前端与路由只认一套 API，具体实现由环境变量选择，不把 Shopify Token 暴露给浏览器。

### 结构

```text
GET /api/products/*
        ↓
routes/products.js
        ↓
getProductProvider()   ← apps/api/src/commerce/provider.js
        ├── local  → commerce/local/productProvider.js  → products 表
        └── shopify → commerce/shopify/productProvider.js → Storefront API
```

购物车同理（第三阶段）：`getCartProvider()` → `local/cartProvider` 或 `shopify/cartProvider`。

### 环境变量

```env
PRODUCT_PROVIDER=local   # 或 shopify
CART_PROVIDER=local
ORDER_PROVIDER=local
```

`NODE_ENV=test` 时强制使用 `local`，避免集成测试依赖 Shopify。

模板见根目录 `.env.example`。非法取值会在 API 启动时报错。

### 代码位置

```text
apps/api/src/commerce/provider.js
apps/api/src/commerce/local/productProvider.js
apps/api/src/commerce/shopify/productProvider.js
apps/api/src/env.js                      # 读取 PROVIDER_* 开关
```

第一阶段完成后，默认配置与改造前行为一致，仅增加可切换的扩展点。

---

## 第二阶段：Shopify 商品读取与本地 ID 映射

目标：在 `PRODUCT_PROVIDER=shopify` 时，商品数据来自 Shopify，但 **URL 与 Feed 仍使用本地 `product_id`**，前端与 `packages/shared` 类型无需感知 GID。

### 数据流

```text
Feed / 详情请求 product_id（ULID）
        ↓
shopify_product_mappings.local_product_id
        ↓
shopify_product_gid / shopify_handle
        ↓
Storefront API product / productByHandle
        ↓
统一 ProductDetail DTO（productId 写回本地 ID）
```

列表接口 `GET /api/products/samples` 会按 Shopify 商品查询，并通过 `shopify_product_gid` 反查映射表，尽量把返回里的 `productId` 恢复为本地 ID。未映射到的商品仍可能返回 Shopify GID（仅发生在未导入映射的测试数据上）。

### 配置

除预备章节中的 Admin 配置外，需要 **Storefront** 令牌（只放在服务端 `.env`）：

```env
SHOPIFY_STORE_DOMAIN=your-store.myshopify.com
SHOPIFY_STOREFRONT_TOKEN=
SHOPIFY_API_VERSION=2025-01

PRODUCT_PROVIDER=shopify
CART_PROVIDER=local
ORDER_PROVIDER=local
```

Storefront API 需具备读商品权限（开发店自定义 App 中勾选 Storefront API 相应 scope）。

**前置条件**：对应商品已执行 `shopify:import-products`，且 `shopify_product_mappings` 中有记录。否则按本地 ID 查询会得到 404 或无法解析。

### 金额单位

Shopify 返回价为「元」小数；项目内 `Price` 与订单金额使用 **分**。`shopify/productProvider.js` 会做 `× 100` 转换，与 seed 中 `products.price` 一致。

### 相关代码

```text
apps/api/src/shopify/storefrontClient.js
apps/api/src/commerce/shopify/productProvider.js
apps/api/src/repositories/shopifyProductMappingRepository.js
infra/migrations/010_shopify_product_mappings.sql
```

### 验证步骤

1. `npm --workspace=api run migrate`，确认映射表有数据。
2. 设置 `PRODUCT_PROVIDER=shopify` 与 `SHOPIFY_STOREFRONT_TOKEN`，重启 API。
3. 从 Feed 取一个本地 `productId`，请求：

   ```bash
   curl "http://localhost:3000/api/products/<本地 productId>"
   ```

   期望：`ok: true`，`data.productId` 仍为本地 ULID，名称/价格与 Shopify 后台一致（价格展示为元时需除以 100）。
4. `PRODUCT_PROVIDER=local` 重启后，同一 ID 应仍从本地库读取，用于回归。

此阶段 **不要** 打开 `CART_PROVIDER=shopify`，购物车与下单仍走本地，避免未完成 Variant 映射时破坏交易链路。

---

## 第三阶段：Shopify Cart

启用 Shopify 购物车：

```env
PRODUCT_PROVIDER=shopify
CART_PROVIDER=shopify
ORDER_PROVIDER=local
```

执行数据库迁移后，用户会在 `shopify_carts` 表中映射到 Shopify Cart ID：

```bash
npm --workspace=api run migrate
```

购物车接口仍保持原有路径不变。Shopify 方案会额外返回：

```json
{
  "checkoutUrl": "https://...",
  "provider": "shopify"
}
```

删除购物车项请使用 query 传递 `itemId`（Shopify Cart Line GID 含 `gid://`，不能放在 URL 路径里）：

```http
DELETE /api/cart/items?itemId=gid%3A%2F%2Fshopify%2FCartLine%2F...
```

`@shiguang/api-client` 的 `cart.removeItem` 已按此方式调用。本地 ULID 的 `itemId` 同样走 query，路径参数版 `DELETE /api/cart/items/:itemId` 仍保留兼容。

## 第四阶段：Shopify 订单 Webhook

结账完成后，通过 Webhook 将 Shopify 订单同步到本地 `orders` 表，供订单列表与增长分析使用。

### 配置

```env
SHOPIFY_WEBHOOK_SECRET=
```

在 Shopify 后台或 Partner 中注册 Webhook，回调地址：

```text
POST https://<你的 API 域名>/api/webhooks/shopify
```

建议订阅：

```text
orders/create
orders/paid
orders/updated
orders/cancelled
```

执行迁移（含 `shopify_order_mappings`）：

```bash
npm --workspace=api run migrate
```

### 用户关联

Shopify Cart 会写入自定义属性：

```text
shiguang_user_id = <本地 user_id>
```

Checkout 完成后，该属性会进入订单 `note_attributes`，用于把 Shopify 订单绑定到本地用户。
若缺少该字段，Webhook 仍会入库事件，但不会创建本地订单镜像。

### 前端结账

当购物车 `provider` 为 `shopify` 且存在 `checkoutUrl` 时，结算页会显示「前往 Shopify 结账」，
不再调用本地 `POST /api/orders`。支付成功后依赖 Webhook 同步订单。

### 验证

1. 登录并加购（`CART_PROVIDER=shopify`）。
2. 结算页跳转 Shopify Checkout 并完成支付（开发店可用 Bogus Gateway）。
3. 查看 `shopify_webhook_events` 是否有 `processed` 记录。
4. 调用 `GET /api/orders`，应出现对应本地订单。
5. `shopify_order_mappings` 中有 Shopify 订单 ID 与 `local_order_id` 映射。

本地开发可使用 ngrok 等将 `/api/webhooks/shopify` 暴露给 Shopify。
