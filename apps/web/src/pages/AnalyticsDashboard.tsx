import { useMemo, useState } from 'react';
import { Loading } from '@shiguang/ui';
import type { AnalyticsDashboardDay } from '@shiguang/shared';
import { useAnalyticsDashboard } from '../hooks/useAnalyticsDashboard';
import { FunnelChart } from '../components/analytics/FunnelChart';
import { TrendChart } from '../components/analytics/TrendChart';
import { VitalsChart } from '../components/analytics/VitalsChart';
import styles from './AnalyticsDashboard.module.css';

const RANGE_OPTIONS = [7, 14, 30] as const;

function sum(data: AnalyticsDashboardDay[], key: keyof AnalyticsDashboardDay) {
  return data.reduce((total, item) => total + Number(item[key]), 0);
}

export function AnalyticsDashboardPage() {
  const [days, setDays] = useState<number>(7);
  const query = useAnalyticsDashboard(days);

  const metrics = useMemo(() => {
    const data = query.data?.funnel ?? [];
    return [
      ['总曝光', sum(data, 'feed_expose')],
      ['总点击', sum(data, 'feed_click')],
      ['加购次数', sum(data, 'add_cart')],
      ['下单次数', sum(data, 'order_submit')],
    ];
  }, [query.data?.funnel]);

  if (query.isLoading) return <Loading tip="加载增长数据…" block />;

  if (query.isError || !query.data) {
    return <p className={styles.empty}>增长数据加载失败，请稍后重试。</p>;
  }

  const hasFunnelData = query.data.funnel.length > 0;

  return (
    <section className={styles.page}>
      <div className={styles.toolbar}>
        <p>查看最近一段时间的运营表现</p>
        <select
          className={styles.select}
          value={days}
          aria-label="数据时间范围"
          onChange={(event) => setDays(Number(event.target.value))}
        >
          {RANGE_OPTIONS.map((option) => (
            <option key={option} value={option}>
              最近 {option} 天
            </option>
          ))}
        </select>
      </div>

      <div className={styles.metrics}>
        {metrics.map(([label, value]) => (
          <div className={styles.metric} key={label}>
            <span className={styles.metricLabel}>{label}</span>
            <strong className={styles.metricValue}>{value.toLocaleString('zh-CN')}</strong>
          </div>
        ))}
      </div>

      {!hasFunnelData && query.data.vitals.length === 0 ? (
        <p className={styles.empty}>当前时间范围暂无运营数据。</p>
      ) : (
        <div className={styles.charts}>
          {hasFunnelData && (
            <>
              <div className={`${styles.panel} ${styles.panelWide}`}>
                <h2>行为趋势</h2>
                <TrendChart data={query.data.funnel} />
              </div>
              <div className={styles.panel}>
                <h2>转化漏斗</h2>
                <FunnelChart data={query.data.funnel} />
              </div>
            </>
          )}
          {query.data.vitals.length > 0 && (
            <div className={styles.panel}>
              <h2>Web Vitals</h2>
              <VitalsChart data={query.data.vitals} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
