# 增长分析模块

增长分析模块位于 Web 主站的 `/analytics` 路由，用于查看拾光市集的运营转化数据和 Web Vitals。页面使用 ECharts 绘制趋势、漏斗和性能指标图表。

## 功能与入口

- 入口：登录后进入“我的” → “增长分析”
- 路由：`/analytics`
- 权限：仅管理员可访问
- 时间范围：最近 7、14、30 天
- 图表：
  - 行为趋势：曝光、点击、详情浏览、加购、下单
  - 转化漏斗：按当前时间范围汇总各阶段事件
  - Web Vitals：LCP、INP、CLS、FCP、TTFB 的平均值和 P75

页面组件位于：

```text
apps/web/src/pages/AnalyticsDashboard.tsx
apps/web/src/components/analytics/
├── TrendChart.tsx
├── FunnelChart.tsx
└── VitalsChart.tsx
```

## 数据流

```text
analytics_events / client_metrics
        ↓
GET /api/analytics/dashboard?days=7
        ↓
api.analytics.dashboard(days)
        ↓
useAnalyticsDashboard(days)
        ↓
AnalyticsDashboardPage
        ↓
ECharts 图表组件
```

接口由 `apps/api/src/routes/analytics.js` 提供，返回：

```ts
interface AnalyticsDashboard {
  funnel: AnalyticsDashboardDay[];
  vitals: VitalsSummaryItem[];
}
```

`funnel` 按天返回以下字段：

```ts
{
  date: string;
  feed_expose: number;
  feed_click: number;
  detail_view: number;
  add_cart: number;
  order_submit: number;
}
```

## ECharts 实现说明

Web 端依赖：

- `echarts`
- `echarts-for-react`

图表通过 `ReactECharts` 渲染，并使用 `notMerge` 和 `lazyUpdate` 更新配置。页面本身通过 React Router `lazy` 懒加载，因此 ECharts 不会进入首页首屏资源。

趋势图使用 category X 轴和多条 smooth line series：

```tsx
<ReactECharts
  option={{
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: data.map((item) => item.date.slice(5)) },
    yAxis: { type: 'value', minInterval: 1 },
    series: [{ name: '曝光', type: 'line', data: values }],
  }}
  notMerge
  lazyUpdate
/>
```

漏斗图先将每日数据按事件字段累加，再传给 ECharts 的 `funnel` series。Web Vitals 使用双柱状图对比平均值和 P75。

## API 与权限

前端 API 客户端方法：

```ts
api.analytics.dashboard(days)
```

后端增长分析接口必须经过 `requireAdmin` 权限校验。管理员身份应绑定数据库用户的 `userId` 和 `role`，不建议在前端或代码中硬编码手机号。

推荐的用户角色模型：

```sql
role VARCHAR(20) NOT NULL DEFAULT 'user'
CHECK (role IN ('user', 'admin'))
```

普通用户请求接口应返回 `403 FORBIDDEN`，前端页面同时隐藏普通用户的增长分析入口。

## 新增或相关文件

- `apps/web/src/pages/AnalyticsDashboard.tsx`
- `apps/web/src/pages/AnalyticsDashboard.module.css`
- `apps/web/src/components/analytics/TrendChart.tsx`
- `apps/web/src/components/analytics/FunnelChart.tsx`
- `apps/web/src/components/analytics/VitalsChart.tsx`
- `apps/web/src/hooks/useAnalyticsDashboard.ts`
- `packages/api-client/src/index.ts`
- `packages/shared/src/analytics/types.ts`
- `apps/api/src/routes/analytics.js`
- `docs/growth-analytics.md`

## 验证

```bash
npm run lint
npm run build
```

构建后应能看到独立的 `AnalyticsDashboard` chunk，说明 ECharts 已按页面拆分加载。
