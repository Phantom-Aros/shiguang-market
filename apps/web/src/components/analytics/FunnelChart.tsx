import ReactECharts from 'echarts-for-react';
import type { AnalyticsDashboardDay } from '@shiguang/shared';
import styles from './AnalyticsChart.module.css';

const STEPS = [
  ['曝光', 'feed_expose'],
  ['点击', 'feed_click'],
  ['详情', 'detail_view'],
  ['加购', 'add_cart'],
  ['下单', 'order_submit'],
] as const;

export function FunnelChart({ data }: { data: AnalyticsDashboardDay[] }) {
  const totals = STEPS.map(([name, key]) => ({
    name,
    value: data.reduce((sum, item) => sum + item[key], 0),
  }));

  return (
    <ReactECharts
      className={styles.chart}
      option={{
        tooltip: { trigger: 'item', formatter: '{b}: {c}' },
        series: [
          {
            type: 'funnel',
            left: '8%',
            top: 12,
            bottom: 12,
            width: '84%',
            min: 0,
            max: Math.max(totals[0]?.value ?? 0, 1),
            minSize: '12%',
            maxSize: '100%',
            sort: 'descending',
            gap: 4,
            label: { show: true, position: 'inside' },
            emphasis: { label: { fontSize: 14 } },
            data: totals,
          },
        ],
      }}
      notMerge
      lazyUpdate
    />
  );
}
