import type { VitalsSummaryItem } from '@shiguang/shared';
import { EChart } from './EChart';

export function VitalsChart({ data }: { data: VitalsSummaryItem[] }) {
  return (
    <EChart option={{
        tooltip: { trigger: 'axis' },
        legend: { bottom: 0 },
        grid: { left: 48, right: 16, top: 20, bottom: 48 },
        xAxis: { type: 'category', data: data.map((item) => item.name) },
        yAxis: { type: 'value', min: 0 },
        series: [
          { name: '平均值', type: 'bar', data: data.map((item) => item.avgValue) },
          { name: 'P75', type: 'bar', data: data.map((item) => item.p75Value) },
        ],
      }} />
  );
}
