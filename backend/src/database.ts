import fs from 'fs';
import path from 'path';
import { Span, Trace, AlertRule, AlertEvent, TraceQueryParams, TopologyData, LatencyPoint, ServiceNode, ServiceEdge } from './types';

const DATA_DIR = path.join(__dirname, '..', 'data');
const SPANS_FILE = path.join(DATA_DIR, 'spans.json');
const ALERTS_FILE = path.join(DATA_DIR, 'alerts.json');
const RETENTION_DAYS = 7;

let spans: Span[] = [];
let alertRules: AlertRule[] = [];
let alertEvents: AlertEvent[] = [];

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function initDatabase() {
  ensureDataDir();
  loadSpans();
  loadAlerts();
  setInterval(saveSpans, 30000);
  setInterval(saveAlerts, 10000);
}

function loadSpans() {
  try {
    if (fs.existsSync(SPANS_FILE)) {
      const data = fs.readFileSync(SPANS_FILE, 'utf-8');
      spans = JSON.parse(data);
      console.log(`[Database] Loaded ${spans.length} spans from disk`);
    }
  } catch (e) {
    console.error('[Database] Failed to load spans:', e);
    spans = [];
  }
}

function saveSpans() {
  try {
    ensureDataDir();
    fs.writeFileSync(SPANS_FILE, JSON.stringify(spans));
  } catch (e) {
    console.error('[Database] Failed to save spans:', e);
  }
}

function loadAlerts() {
  try {
    if (fs.existsSync(ALERTS_FILE)) {
      const data = fs.readFileSync(ALERTS_FILE, 'utf-8');
      const parsed = JSON.parse(data);
      alertRules = parsed.rules || [];
      alertEvents = parsed.events || [];
      console.log(`[Database] Loaded ${alertRules.length} rules, ${alertEvents.length} events`);
    }
  } catch (e) {
    console.error('[Database] Failed to load alerts:', e);
    alertRules = [];
    alertEvents = [];
  }
}

function saveAlerts() {
  try {
    ensureDataDir();
    fs.writeFileSync(ALERTS_FILE, JSON.stringify({ rules: alertRules, events: alertEvents }));
  } catch (e) {
    console.error('[Database] Failed to save alerts:', e);
  }
}

export function insertSpan(span: Span): void {
  const idx = spans.findIndex(s => s.traceId === span.traceId && s.spanId === span.spanId);
  if (idx >= 0) {
    spans[idx] = span;
  } else {
    spans.push(span);
  }
}

export function insertSpans(spanList: Span[]): void {
  const keySet = new Set(spans.map(s => `${s.traceId}:${s.spanId}`));
  for (const span of spanList) {
    const key = `${span.traceId}:${span.spanId}`;
    if (keySet.has(key)) {
      const idx = spans.findIndex(s => s.traceId === span.traceId && s.spanId === span.spanId);
      if (idx >= 0) spans[idx] = span;
    } else {
      spans.push(span);
      keySet.add(key);
    }
  }
}

export function getTraceById(traceId: string): Trace | null {
  const traceSpans = spans.filter(s => s.traceId === traceId).sort((a, b) => a.startTime - b.startTime);
  if (traceSpans.length === 0) return null;

  const startTimes = traceSpans.map(s => s.startTime);
  const endTimes = traceSpans.map(s => s.startTime + s.duration);
  const services = new Set(traceSpans.map(s => s.serviceName));
  const hasError = traceSpans.some(s => s.statusCode === 2);
  const rootSpan = traceSpans.find(s => !s.parentSpanId) || traceSpans[0];

  return {
    traceId,
    spans: traceSpans,
    startTime: Math.min(...startTimes),
    endTime: Math.max(...endTimes),
    duration: Math.max(...endTimes) - Math.min(...startTimes),
    serviceCount: services.size,
    spanCount: traceSpans.length,
    hasError,
    rootService: rootSpan?.serviceName,
    rootOperation: rootSpan?.name,
  };
}

export function queryTraces(params: TraceQueryParams): { traces: Trace[]; total: number } {
  const traceMap = new Map<string, Span[]>();

  for (const span of spans) {
    if (params.traceId && span.traceId !== params.traceId) continue;
    if (params.serviceName && span.serviceName !== params.serviceName) continue;
    if (params.operation && !span.name.includes(params.operation)) continue;
    if (params.statusCode !== undefined && span.statusCode !== params.statusCode) continue;
    if (params.startTime && span.startTime < params.startTime) continue;
    if (params.endTime && span.startTime > params.endTime) continue;
    if (params.minDuration && span.duration < params.minDuration) continue;
    if (params.maxDuration && span.duration > params.maxDuration) continue;

    if (!traceMap.has(span.traceId)) {
      traceMap.set(span.traceId, []);
    }
    traceMap.get(span.traceId)!.push(span);
  }

  if (params.hasError !== undefined) {
    for (const [traceId, traceSpans] of traceMap) {
      const hasErr = traceSpans.some(s => s.statusCode === 2);
      if (hasErr !== params.hasError) {
        traceMap.delete(traceId);
      }
    }
  }

  const traceIds = Array.from(traceMap.keys()).sort((a, b) => {
    const aStart = Math.min(...traceMap.get(a)!.map(s => s.startTime));
    const bStart = Math.min(...traceMap.get(b)!.map(s => s.startTime));
    return bStart - aStart;
  });

  const total = traceIds.length;
  const limit = params.limit || 20;
  const offset = params.offset || 0;
  const pagedIds = traceIds.slice(offset, offset + limit);

  const traces: Trace[] = pagedIds.map(id => {
    const traceSpans = traceMap.get(id)!;
    const startTimes = traceSpans.map(s => s.startTime);
    const endTimes = traceSpans.map(s => s.startTime + s.duration);
    const services = new Set(traceSpans.map(s => s.serviceName));
    const hasError = traceSpans.some(s => s.statusCode === 2);
    const rootSpan = traceSpans.find(s => !s.parentSpanId) || traceSpans[0];

    return {
      traceId: id,
      spans: traceSpans.sort((a, b) => a.startTime - b.startTime),
      startTime: Math.min(...startTimes),
      endTime: Math.max(...endTimes),
      duration: Math.max(...endTimes) - Math.min(...startTimes),
      serviceCount: services.size,
      spanCount: traceSpans.length,
      hasError,
      rootService: rootSpan?.serviceName,
      rootOperation: rootSpan?.name,
    };
  });

  return { traces, total };
}

export function getTopologyData(startTime?: number, endTime?: number): TopologyData {
  const filtered = spans.filter(s => {
    if (startTime && s.startTime < startTime) return false;
    if (endTime && s.startTime > endTime) return false;
    return true;
  });

  const serviceStats = new Map<string, { callCount: number; errorCount: number; totalLatency: number; latencies: number[] }>();

  for (const span of filtered) {
    if (!serviceStats.has(span.serviceName)) {
      serviceStats.set(span.serviceName, { callCount: 0, errorCount: 0, totalLatency: 0, latencies: [] });
    }
    const stats = serviceStats.get(span.serviceName)!;
    stats.callCount++;
    if (span.statusCode === 2) stats.errorCount++;
    stats.totalLatency += span.duration;
    stats.latencies.push(span.duration);
  }

  const parentChild = new Map<string, { callCount: number; errorCount: number; totalLatency: number }>();
  const spanMap = new Map<string, Span>();
  for (const span of filtered) {
    spanMap.set(`${span.traceId}:${span.spanId}`, span);
  }

  for (const span of filtered) {
    if (!span.parentSpanId) continue;
    const parent = spanMap.get(`${span.traceId}:${span.parentSpanId}`);
    if (!parent) continue;
    if (parent.serviceName === span.serviceName) continue;

    const key = `${parent.serviceName}->${span.serviceName}`;
    if (!parentChild.has(key)) {
      parentChild.set(key, { callCount: 0, errorCount: 0, totalLatency: 0 });
    }
    const stats = parentChild.get(key)!;
    stats.callCount++;
    if (span.statusCode === 2) stats.errorCount++;
    stats.totalLatency += span.duration;
  }

  const nodes: ServiceNode[] = [];
  for (const [name, stats] of serviceStats) {
    const sorted = stats.latencies.sort((a, b) => a - b);
    const p99Index = Math.floor(sorted.length * 0.99);
    nodes.push({
      name,
      callCount: stats.callCount,
      errorCount: stats.errorCount,
      avgLatency: stats.callCount > 0 ? stats.totalLatency / stats.callCount : 0,
      p99Latency: sorted[p99Index] || 0,
    });
  }

  const edges: ServiceEdge[] = [];
  for (const [key, stats] of parentChild) {
    const [from, to] = key.split('->');
    edges.push({
      from,
      to,
      callCount: stats.callCount,
      errorCount: stats.errorCount,
      avgLatency: stats.callCount > 0 ? stats.totalLatency / stats.callCount : 0,
    });
  }

  return { nodes, edges };
}

export function getLatencyTrend(
  serviceName?: string,
  operation?: string,
  startTime?: number,
  endTime?: number,
  intervalSeconds: number = 300
): LatencyPoint[] {
  const filtered = spans.filter(s => {
    if (serviceName && s.serviceName !== serviceName) return false;
    if (operation && !s.name.includes(operation)) return false;
    if (startTime && s.startTime < startTime) return false;
    if (endTime && s.startTime > endTime) return false;
    return true;
  });

  const buckets = new Map<number, number[]>();
  for (const span of filtered) {
    const bucket = Math.floor(span.startTime / intervalSeconds) * intervalSeconds;
    if (!buckets.has(bucket)) {
      buckets.set(bucket, []);
    }
    buckets.get(bucket)!.push(span.duration);
  }

  const result: LatencyPoint[] = [];
  for (const [bucket, durations] of buckets) {
    const sorted = durations.sort((a, b) => a - b);
    const p50 = sorted[Math.floor(sorted.length * 0.5)] || 0;
    const p95 = sorted[Math.floor(sorted.length * 0.95)] || 0;
    const p99 = sorted[Math.floor(sorted.length * 0.99)] || 0;

    result.push({
      timestamp: bucket,
      p50,
      p95,
      p99,
      count: durations.length,
    });
  }

  result.sort((a, b) => a.timestamp - b.timestamp);
  return result;
}

export function getServices(): string[] {
  const set = new Set(spans.map(s => s.serviceName));
  return Array.from(set).sort();
}

export function getOperations(serviceName?: string): string[] {
  const set = new Set<string>();
  for (const span of spans) {
    if (serviceName && span.serviceName !== serviceName) continue;
    set.add(span.name);
  }
  return Array.from(set).sort();
}

export function getAlertRules(): AlertRule[] {
  return [...alertRules].sort((a, b) => b.createdAt - a.createdAt);
}

export function createAlertRule(rule: Omit<AlertRule, 'id' | 'createdAt' | 'updatedAt'>): AlertRule {
  const id = `rule_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const now = Date.now();
  const newRule: AlertRule = { ...rule, id, createdAt: now, updatedAt: now };
  alertRules.push(newRule);
  saveAlerts();
  return newRule;
}

export function updateAlertRule(id: string, updates: Partial<AlertRule>): AlertRule | null {
  const idx = alertRules.findIndex(r => r.id === id);
  if (idx < 0) return null;
  alertRules[idx] = { ...alertRules[idx], ...updates, updatedAt: Date.now() };
  saveAlerts();
  return alertRules[idx];
}

export function deleteAlertRule(id: string): boolean {
  const idx = alertRules.findIndex(r => r.id === id);
  if (idx < 0) return false;
  alertRules.splice(idx, 1);
  saveAlerts();
  return true;
}

export function getAlertEvents(status?: string, limit?: number): AlertEvent[] {
  let result = [...alertEvents];
  if (status) {
    result = result.filter(e => e.status === status);
  }
  result.sort((a, b) => b.startTime - a.startTime);
  if (limit) {
    result = result.slice(0, limit);
  }
  return result;
}

export function createAlertEvent(event: Omit<AlertEvent, 'id'>): AlertEvent {
  const id = `alert_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const newEvent: AlertEvent = { ...event, id };
  alertEvents.push(newEvent);
  saveAlerts();
  return newEvent;
}

export function updateAlertEventStatus(id: string, status: 'firing' | 'resolved', endTime?: number): boolean {
  const idx = alertEvents.findIndex(e => e.id === id);
  if (idx < 0) return false;
  alertEvents[idx].status = status;
  if (endTime) alertEvents[idx].endTime = endTime;
  saveAlerts();
  return true;
}

export function cleanupOldData(retentionDays: number = RETENTION_DAYS): number {
  const cutoffTime = Math.floor(Date.now() / 1000) - retentionDays * 24 * 60 * 60;
  const beforeCount = spans.length;
  spans = spans.filter(s => s.startTime >= cutoffTime);
  const deleted = beforeCount - spans.length;
  if (deleted > 0) saveSpans();
  return deleted;
}
