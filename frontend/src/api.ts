import axios from 'axios';
import type {
  Trace,
  TraceListResponse,
  TraceQueryParams,
  TopologyData,
  LatencyPoint,
  AlertRule,
  AlertEvent,
} from './types';

const api = axios.create({
  baseURL: '/api',
  timeout: 30000,
});

export async function getTrace(traceId: string): Promise<Trace> {
  const response = await api.get(`/traces/${traceId}`);
  return response.data;
}

export async function listTraces(params: TraceQueryParams): Promise<TraceListResponse> {
  const reqParams: any = { ...params };
  if (params.httpStatusCodes && params.httpStatusCodes.length > 0) {
    reqParams.httpStatusCodes = params.httpStatusCodes.join(',');
  }
  const response = await api.get('/traces', { params: reqParams });
  return response.data;
}

export async function getHttpStatusCodes(): Promise<number[]> {
  const response = await api.get('/http-status-codes');
  return response.data;
}

export async function getTopology(startTime?: number, endTime?: number): Promise<TopologyData> {
  const response = await api.get('/topology', { params: { startTime, endTime } });
  return response.data;
}

export async function getLatencyTrend(
  serviceName?: string,
  operation?: string,
  startTime?: number,
  endTime?: number,
  interval?: number
): Promise<LatencyPoint[]> {
  const response = await api.get('/latency-trend', {
    params: { serviceName, operation, startTime, endTime, interval },
  });
  return response.data;
}

export async function getServices(): Promise<string[]> {
  const response = await api.get('/services');
  return response.data;
}

export async function getOperations(serviceName?: string): Promise<string[]> {
  const response = await api.get('/operations', { params: { serviceName } });
  return response.data;
}

export async function getAlertRules(): Promise<AlertRule[]> {
  const response = await api.get('/alert-rules');
  return response.data;
}

export async function createAlertRule(rule: Omit<AlertRule, 'id' | 'createdAt' | 'updatedAt'>): Promise<AlertRule> {
  const response = await api.post('/alert-rules', rule);
  return response.data;
}

export async function updateAlertRule(id: string, updates: Partial<AlertRule>): Promise<AlertRule> {
  const response = await api.put(`/alert-rules/${id}`, updates);
  return response.data;
}

export async function deleteAlertRule(id: string): Promise<void> {
  await api.delete(`/alert-rules/${id}`);
}

export async function getAlertEvents(status?: string, limit?: number): Promise<AlertEvent[]> {
  const response = await api.get('/alert-events', { params: { status, limit } });
  return response.data;
}

export default api;
