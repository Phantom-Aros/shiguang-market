import { useQuery } from '@tanstack/react-query';
import { api } from '@shiguang/api-client';

export const analyticsDashboardQueryKey = (days: number) => ['analytics-dashboard', days] as const;

export function useAnalyticsDashboard(days: number) {
  return useQuery({
    queryKey: analyticsDashboardQueryKey(days),
    queryFn: () => api.analytics.dashboard(days),
  });
}
