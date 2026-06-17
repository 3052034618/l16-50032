import fs from 'fs';
import path from 'path';
import { Span, Trace, AlertRule, AlertEvent, TraceQueryParams, TopologyData, LatencyPoint, ServiceNode, ServiceEdge } from './types';

const DATA_DIR = path.join(__dirname, '..', 'data');
const SPANS_PREFIX = 'spans-';
const ALERTS_FILE = path.join(DATA_DIR, 'alerts.json');
const RETENTION_DAYS = 7;

const spansByPartition = new Map<string, Span[]>();
let alertRules: AlertRule[] = [];
let alertEvents: AlertEvent[] = [];

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getPartitionKey(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getPartitionFile(partitionKey: string): string {
  return path.join(DATA_DIR, `${SPANS_PREFIX}${partitionKey}.json`);
}

function listPartitionFiles(): string[] {
  if (!fs.existsSync(DATA_DIR)) return [];
  return fs.readdirSync(DATA_DIR)
    .filter(f => f.startsWith(SPANS_PREFIX) && f.endsWith('.json'))
    .sort();
}

function parsePartitionKey(filename: string): string {
  return filename.substring(SPANS_PREFIX.length, filename.length - 5);
}

function isPartitionExpired(partitionKey: string, retentionDays: number): boolean {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - retentionDays);
  const cutoffKey = getPartitionKey(Math.floor(cutoff.getTime() / 1000));
  return partitionKey < cutoffKey;
}

function getAllSpans(): Span[] {
  const all: Span[] = [];
  for (const list of spansByPartition.values()) {
    all.push(...list);
  }
  return all;
}

export function initDatabase() {
  ensureDataDir();
  loadAllPartitions();
  loadAlerts();
  setInterval(saveDirtyPartitions, 30000);
  setInterval(saveAlerts, 10000);
}

const dirtyPartitions = new Set<string>();

function loadAllPartitions() {
  const files = listPartitionFiles();
  let totalLoaded = 0;
  for (const file of files) {
    const key = parsePartitionKey(file);
    if (isPartitionExpired(key, RETENTION_DAYS)) {
      try {
        fs.unlinkSync(path.join(DATA_DIR, file));
        console.log(`[Database] Deleted expired partition: ${key}`);
      } catch (e) {}
      continue;
    }
    try {
      const content = fs.readFileSync(path.join(DATA_DIR, file), 'utf-8');
      const list: Span[] = JSON.parse(content);
      spansByPartition.set(key, list);
      totalLoaded += list.length;
    } catch (e) {
      console.error(`[Database] Failed to load partition ${key}:`, e);
      spansByPartition.set(key, []);
    }
  }
  console.log(`[Database] Loaded ${totalLoaded} spans from ${spansByPartition.size} partitions`);
}

function saveDirtyPartitions() {
  for (const key of dirtyPartitions) {
    const list = spansByPartition.get(key);
    if (!list) continue;
    try {
      ensureDataDir();
      fs.writeFileSync(getPartitionFile(key), JSON.stringify(list));
    } catch (e) {
      console.error(`[Database] Failed to save partition ${key}:`, e);
    }
  }
  dirtyPartitions.clear();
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

function addSpanToPartition(span: Span) {
  const key = getPartitionKey(span.startTime);
  if (!spansByPartition.has(key)) {
    spansByPartition.set(key, []);
  }
  spansByPartition.get(key)!.push(span);
  dirtyPartitions.add(key);
}

export function insertSpan(span: Span): void {
  const all = getAllSpans();
  const idx = all.findIndex(s => s.traceId === span.traceId && s.spanId === span.spanId);
  if (idx >= 0) {
    all[idx] = span;
  } else {
    addSpanToPartition(span);
  }
}

export function insertSpans(spanList: Span[]): void {
  const all = getAllSpans();
  const existingKeys = new Set(all.map(s => `${s.traceId}:${s.spanId}`));
  for (const span of spanList) {
    const key = `${span.traceId}:${span.spanId}`;
    if (existingKeys.has(key)) {
      const idx = all.findIndex(s => s.traceId === span.traceId && s.spanId === span.spanId);
      if (idx >= 0) {
        all[idx] = span;
        const partKey = getPartitionKey(span.startTime);
        dirtyPartitions.add(partKey);
      }
    } else {
      addSpanToPartition(span);
      existingKeys.add(key);
    }
  }
}

export function getTraceById(traceId: string): Trace | null {
  const traceSpans = getAllSpans()
    .filter(s => s.traceId === traceId)
    .sort((a, b) => a.startTime - b.startTime);
  if (traceSpans.length === 0) return null;

  const spansMs = traceSpans.map(s => ({ ...s, duration: s.duration * 1000 }));
  const startTimes = traceSpans.map(s => s.startTime);
  const endTimes = traceSpans.map(s => s.startTime + s.duration);
  const services = new Set(traceSpans.map(s => s.serviceName));
  const hasError = traceSpans.some(s => s.statusCode === 2);
  const rootSpan = traceSpans.find(s => !s.parentSpanId) || traceSpans[0];

  return {
    traceId,
    spans: spansMs,
    startTime: Math.min(...startTimes),
    endTime: Math.max(...endTimes),
    duration: (Math.max(...endTimes) - Math.min(...startTimes)) * 1000,
    serviceCount: services.size,
    spanCount: traceSpans.length,
    hasError,
    rootService: rootSpan?.serviceName,
    rootOperation: rootSpan?.name,
  };
}

export function queryTraces(params: TraceQueryParams): { traces: Trace[]; total: number } {
  const all = getAllSpans();
  const traceMap = new Map<string, Span[]>();

  for (const span of all) {
    if (params.traceId && span.traceId !== params.traceId) continue;
    if (params.serviceName && span.serviceName !== params.serviceName) continue;
    if (params.operation && !span.name.includes(params.operation)) continue;
    if (params.statusCode !== undefined && span.statusCode !== params.statusCode) continue;
    if (params.httpStatusCodes && params.httpStatusCodes.length > 0) {
      if (!span.httpStatusCode || !params.httpStatusCodes.includes(span.httpStatusCode)) continue;
    }
    if (params.startTime && span.startTime < params.startTime) continue;
    if (params.endTime && span.startTime > params.endTime) continue;
    if (params.minDuration && span.duration * 1000 < params.minDuration) continue;
    if (params.maxDuration && span.duration * 1000 > params.maxDuration) continue;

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
    const traceSpans = traceMap.get(id)!.sort((a, b) => a.startTime - b.startTime);
    const spansMs = traceSpans.map(s => ({ ...s, duration: s.duration * 1000 }));
    const startTimes = traceSpans.map(s => s.startTime);
    const endTimes = traceSpans.map(s => s.startTime + s.duration);
    const services = new Set(traceSpans.map(s => s.serviceName));
    const hasError = traceSpans.some(s => s.statusCode === 2);
    const rootSpan = traceSpans.find(s => !s.parentSpanId) || traceSpans[0];

    return {
      traceId: id,
      spans: spansMs,
      startTime: Math.min(...startTimes),
      endTime: Math.max(...endTimes),
      duration: (Math.max(...endTimes) - Math.min(...startTimes)) * 1000,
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
  const filtered = getAllSpans().filter(s => {
    if (startTime && s.startTime < startTime) return false;
    if (endTime && s.startTime > endTime) return false;
    return true;
  });

  const serviceStats = new Map<string, { callCount: number; errorCount: number; totalLatencyMs: number; latenciesMs: number[] }>();

  for (const span of filtered) {
    if (!serviceStats.has(span.serviceName)) {
      serviceStats.set(span.serviceName, { callCount: 0, errorCount: 0, totalLatencyMs: 0, latenciesMs: [] });
    }
    const stats = serviceStats.get(span.serviceName)!;
    const durMs = span.duration * 1000;
    stats.callCount++;
    if (span.statusCode === 2) stats.errorCount++;
    stats.totalLatencyMs += durMs;
    stats.latenciesMs.push(durMs);
  }

  const parentChild = new Map<string, { callCount: number; errorCount: number; totalLatencyMs: number }>();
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
      parentChild.set(key, { callCount: 0, errorCount: 0, totalLatencyMs: 0 });
    }
    const stats = parentChild.get(key)!;
    stats.callCount++;
    if (span.statusCode === 2) stats.errorCount++;
    stats.totalLatencyMs += span.duration * 1000;
  }

  const nodes: ServiceNode[] = [];
  for (const [name, stats] of serviceStats) {
    const sorted = stats.latenciesMs.sort((a, b) => a - b);
    const p99Index = Math.floor(sorted.length * 0.99);
    nodes.push({
      name,
      callCount: stats.callCount,
      errorCount: stats.errorCount,
      avgLatency: stats.callCount > 0 ? stats.totalLatencyMs / stats.callCount : 0,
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
      avgLatency: stats.callCount > 0 ? stats.totalLatencyMs / stats.callCount : 0,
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
  const filtered = getAllSpans().filter(s => {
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
    buckets.get(bucket)!.push(span.duration * 1000);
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
  const set = new Set(getAllSpans().map(s => s.serviceName));
  return Array.from(set).sort();
}

export function getOperations(serviceName?: string): string[] {
  const set = new Set<string>();
  for (const span of getAllSpans()) {
    if (serviceName && span.serviceName !== serviceName) continue;
    set.add(span.name);
  }
  return Array.from(set).sort();
}

export function getHttpStatusCodes(): number[] {
  const set = new Set<number>();
  for (const span of getAllSpans()) {
    if (typeof span.httpStatusCode === 'number') {
      set.add(span.httpStatusCode);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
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
  let deletedCount = 0;
  const keysToDelete: string[] = [];
  for (const key of spansByPartition.keys()) {
    if (isPartitionExpired(key, retentionDays)) {
      keysToDelete.push(key);
    }
  }
  for (const key of keysToDelete) {
    const list = spansByPartition.get(key);
    if (list) deletedCount += list.length;
    spansByPartition.delete(key);
    dirtyPartitions.delete(key);
    try {
      const file = getPartitionFile(key);
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch (e) {}
    console.log(`[Database] Cleaned up partition: ${key}`);
  }
  return deletedCount;
}
