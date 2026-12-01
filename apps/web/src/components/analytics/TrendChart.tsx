import ReactECharts from 'echarts-for-react';
import type { AnalyticsDashboardDay } from '@shiguang/shared';
import styles from './AnalyticsChart.module.css';

const SERIES = [
  ['曝光', 'feed_expose', '#e07a5f'],
  ['点击', 'feed_click', '#3d405b'],
  ['详情', 'detail_view', '#81b29a'],
  ['加购', 'add_cart', '#f2cc8f'],
  ['下单', 'order_submit', '#6a8caf'],
] as const;

export function TrendChart({ data }: { data: AnalyticsDashboardDay[] }) {
  return (
    <ReactECharts
      className={styles.chart}
      option={{
        tooltip: { trigger: 'axis' },
        legend: { bottom: 0, type: 'scroll' },
        grid: { left: 40, right: 16, top: 20, bottom: 48 },
        xAxis: { type: 'category', data: data.map((item) => item.date.slice(5)) },
        yAxis: { type: 'value', minInterval: 1 },
        series: SERIES.map(([name, key, color]) => ({
          name,
          type: 'line',
          smooth: true,
          symbol: 'none',
          itemStyle: { color },
          data: data.map((item) => item[key]),
        })),
      }}
      notMerge
      lazyUpdate
    />
  );
}
