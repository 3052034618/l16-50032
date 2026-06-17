export interface Span {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  serviceName: string;
  kind: string;
  startTime: number;
  duration: number;
  statusCode: number;
  httpStatusCode?: number;
  statusMessage?: string;
  attributes: Record<string, any>;
  events?: SpanEvent[];
  links?: SpanLink[];
  createdAt: number;
}

export interface SpanEvent {
  name: string;
  timestamp: number;
  attributes?: Record<string, any>;
}

export interface SpanLink {
  traceId: string;
  spanId: string;
  attributes?: Record<string, any>;
}

export interface Trace {
  traceId: string;
  spans: Span[];
  startTime: number;
  endTime: number;
  duration: number;
  serviceCount: number;
  spanCount: number;
  hasError: boolean;
  rootService?: string;
  rootOperation?: string;
}

export interface ServiceNode {
  name: string;
  callCount: number;
  errorCount: number;
  avgLatency: number;
  p99Latency: number;
}

export interface ServiceEdge {
  from: string;
  to: string;
  callCount: number;
  errorCount: number;
  avgLatency: number;
}

export interface TopologyData {
  nodes: ServiceNode[];
  edges: ServiceEdge[];
}

export interface LatencyPoint {
  timestamp: number;
  p50: number;
  p95: number;
  p99: number;
  count: number;
}

export interface AlertRule {
  id: string;
  name: string;
  type: 'error_rate' | 'latency';
  serviceName?: string;
  operation?: string;
  threshold: number;
  duration: number;
  enabled: boolean;
  notificationType: 'email' | 'webhook' | 'console';
  notificationTarget: string;
  createdAt: number;
  updatedAt: number;
}

export interface AlertEvent {
  id: string;
  ruleId: string;
  ruleName: string;
  type: 'error_rate' | 'latency';
  serviceName?: string;
  operation?: string;
  threshold: number;
  actualValue: number;
  startTime: number;
  endTime?: number;
  status: 'firing' | 'resolved';
}

export interface TraceQueryParams {
  serviceName?: string;
  operation?: string;
  statusCode?: number;
  httpStatusCodes?: number[];
  traceId?: string;
  startTime?: number;
  endTime?: number;
  limit?: number;
  offset?: number;
  hasError?: boolean;
  minDuration?: number;
  maxDuration?: number;
}

export interface TraceListResponse {
  traces: Trace[];
  total: number;
}
