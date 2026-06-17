import express from 'express';
import cors from 'cors';
import cron from 'node-cron';
import { initDatabase, getTraceById, queryTraces, getTopologyData, getLatencyTrend, getServices, getOperations, getHttpStatusCodes, getAlertRules, createAlertRule, updateAlertRule, deleteAlertRule, getAlertEvents, cleanupOldData } from './database';
import { processOTelData, processSimpleSpans } from './otelProcessor';
import { startAlertEngine } from './alertEngine';
import { TraceQueryParams } from './types';

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3002;
const RETENTION_DAYS = parseInt(process.env.RETENTION_DAYS || '7', 10);

app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() });
});

app.post('/api/v1/traces', (req, res) => {
  try {
    const count = processOTelData(req.body);
    res.json({ success: true, received: count });
  } catch (err) {
    console.error('Error processing OTel data:', err);
    res.status(500).json({ error: 'Failed to process trace data' });
  }
});

app.post('/api/traces/batch', (req, res) => {
  try {
    const { spans } = req.body;
    if (!Array.isArray(spans)) {
      return res.status(400).json({ error: 'spans must be an array' });
    }
    const count = processSimpleSpans(spans);
    res.json({ success: true, received: count });
  } catch (err) {
    console.error('Error processing batch spans:', err);
    res.status(500).json({ error: 'Failed to process spans' });
  }
});

app.get('/api/traces/:traceId', (req, res) => {
  try {
    const trace = getTraceById(req.params.traceId);
    if (!trace) {
      return res.status(404).json({ error: 'Trace not found' });
    }
    res.json(trace);
  } catch (err) {
    console.error('Error getting trace:', err);
    res.status(500).json({ error: 'Failed to get trace' });
  }
});

app.get('/api/traces', (req, res) => {
  try {
    const httpStatusCodesRaw = req.query.httpStatusCodes;
    let httpStatusCodes: number[] | undefined;
    if (typeof httpStatusCodesRaw === 'string') {
      httpStatusCodes = httpStatusCodesRaw.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
    } else if (Array.isArray(httpStatusCodesRaw)) {
      httpStatusCodes = (httpStatusCodesRaw as string[]).map(s => parseInt(s, 10)).filter(n => !isNaN(n));
    }

    const params: TraceQueryParams = {
      traceId: req.query.traceId as string,
      serviceName: req.query.serviceName as string,
      operation: req.query.operation as string,
      statusCode: req.query.statusCode ? parseInt(req.query.statusCode as string, 10) : undefined,
      httpStatusCodes,
      startTime: req.query.startTime ? parseInt(req.query.startTime as string, 10) : undefined,
      endTime: req.query.endTime ? parseInt(req.query.endTime as string, 10) : undefined,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : undefined,
      offset: req.query.offset ? parseInt(req.query.offset as string, 10) : undefined,
      hasError: req.query.hasError ? req.query.hasError === 'true' : undefined,
      minDuration: req.query.minDuration ? parseInt(req.query.minDuration as string, 10) : undefined,
      maxDuration: req.query.maxDuration ? parseInt(req.query.maxDuration as string, 10) : undefined,
    };
    const result = queryTraces(params);
    res.json(result);
  } catch (err) {
    console.error('Error querying traces:', err);
    res.status(500).json({ error: 'Failed to query traces' });
  }
});

app.get('/api/topology', (req, res) => {
  try {
    const startTime = req.query.startTime ? parseInt(req.query.startTime as string, 10) : undefined;
    const endTime = req.query.endTime ? parseInt(req.query.endTime as string, 10) : undefined;
    const topology = getTopologyData(startTime, endTime);
    res.json(topology);
  } catch (err) {
    console.error('Error getting topology:', err);
    res.status(500).json({ error: 'Failed to get topology' });
  }
});

app.get('/api/latency-trend', (req, res) => {
  try {
    const serviceName = req.query.serviceName as string | undefined;
    const operation = req.query.operation as string | undefined;
    const startTime = req.query.startTime ? parseInt(req.query.startTime as string, 10) : undefined;
    const endTime = req.query.endTime ? parseInt(req.query.endTime as string, 10) : undefined;
    const interval = req.query.interval ? parseInt(req.query.interval as string, 10) : 300;
    const trend = getLatencyTrend(serviceName, operation, startTime, endTime, interval);
    res.json(trend);
  } catch (err) {
    console.error('Error getting latency trend:', err);
    res.status(500).json({ error: 'Failed to get latency trend' });
  }
});

app.get('/api/services', (req, res) => {
  try {
    const services = getServices();
    res.json(services);
  } catch (err) {
    console.error('Error getting services:', err);
    res.status(500).json({ error: 'Failed to get services' });
  }
});

app.get('/api/operations', (req, res) => {
  try {
    const serviceName = req.query.serviceName as string | undefined;
    const operations = getOperations(serviceName);
    res.json(operations);
  } catch (err) {
    console.error('Error getting operations:', err);
    res.status(500).json({ error: 'Failed to get operations' });
  }
});

app.get('/api/http-status-codes', (req, res) => {
  try {
    const codes = getHttpStatusCodes();
    res.json(codes);
  } catch (err) {
    console.error('Error getting http status codes:', err);
    res.status(500).json({ error: 'Failed to get status codes' });
  }
});

app.get('/api/alert-rules', (req, res) => {
  try {
    const rules = getAlertRules();
    res.json(rules);
  } catch (err) {
    console.error('Error getting alert rules:', err);
    res.status(500).json({ error: 'Failed to get alert rules' });
  }
});

app.post('/api/alert-rules', (req, res) => {
  try {
    const rule = createAlertRule(req.body);
    res.status(201).json(rule);
  } catch (err) {
    console.error('Error creating alert rule:', err);
    res.status(500).json({ error: 'Failed to create alert rule' });
  }
});

app.put('/api/alert-rules/:id', (req, res) => {
  try {
    const rule = updateAlertRule(req.params.id, req.body);
    if (!rule) {
      return res.status(404).json({ error: 'Alert rule not found' });
    }
    res.json(rule);
  } catch (err) {
    console.error('Error updating alert rule:', err);
    res.status(500).json({ error: 'Failed to update alert rule' });
  }
});

app.delete('/api/alert-rules/:id', (req, res) => {
  try {
    const success = deleteAlertRule(req.params.id);
    if (!success) {
      return res.status(404).json({ error: 'Alert rule not found' });
    }
    res.json({ success: true });
  } catch (err) {
    console.error('Error deleting alert rule:', err);
    res.status(500).json({ error: 'Failed to delete alert rule' });
  }
});

app.get('/api/alert-events', (req, res) => {
  try {
    const status = req.query.status as string | undefined;
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : undefined;
    const events = getAlertEvents(status, limit);
    res.json(events);
  } catch (err) {
    console.error('Error getting alert events:', err);
    res.status(500).json({ error: 'Failed to get alert events' });
  }
});

app.post('/api/admin/cleanup', (req, res) => {
  try {
    const days = req.body.days || RETENTION_DAYS;
    const deleted = cleanupOldData(days);
    res.json({ success: true, deletedCount: deleted, retentionDays: days });
  } catch (err) {
    console.error('Error cleaning up old data:', err);
    res.status(500).json({ error: 'Failed to clean up old data' });
  }
});

function generateSampleData() {
  const services = ['api-gateway', 'user-service', 'order-service', 'payment-service', 'inventory-service', 'notification-service'];
  const operations = ['GET /api/users', 'POST /api/orders', 'GET /api/orders/:id', 'POST /api/payments', 'GET /api/inventory', 'POST /api/notifications'];
  const httpStatusPool = [200, 200, 200, 200, 200, 200, 201, 204, 301, 400, 401, 403, 404, 500, 502, 503];
  const now = Math.floor(Date.now() / 1000);
  const spans: any[] = [];

  for (let i = 0; i < 60; i++) {
    const traceId = `trace-${Date.now()}-${i}`.padEnd(32, '0').substring(0, 32);
    const traceStart = now - Math.floor(Math.random() * 3600 * 24);

    const rootHttpStatus = httpStatusPool[Math.floor(Math.random() * httpStatusPool.length)];
    const isSlow = Math.random() < 0.2;
    const hasError = rootHttpStatus >= 400;
    const rootDuration = isSlow
      ? 0.6 + Math.random() * 2.5
      : 0.05 + Math.random() * 0.4;

    const rootSpan = {
      traceId,
      spanId: `span-${i}-root`.padEnd(16, '0').substring(0, 16),
      parentSpanId: undefined,
      name: operations[i % operations.length],
      serviceName: services[i % services.length],
      kind: 'server',
      startTime: traceStart,
      duration: rootDuration,
      httpStatusCode: rootHttpStatus,
      statusCode: rootHttpStatus >= 400 ? 2 : 0,
      statusMessage: rootHttpStatus >= 400 ? `HTTP ${rootHttpStatus}` : undefined,
      attributes: {
        'http.method': operations[i % operations.length].split(' ')[0],
        'http.url': operations[i % operations.length].split(' ')[1],
        'http.status_code': rootHttpStatus,
      },
    };
    spans.push(rootSpan);

    let parentSpanId = rootSpan.spanId;
    let currentTime = traceStart + 0.02;

    for (let j = 1; j < 2 + Math.floor(Math.random() * 3); j++) {
      const childHttpStatus = httpStatusPool[Math.floor(Math.random() * httpStatusPool.length)];
      const childSlow = Math.random() < 0.15;
      const childDuration = childSlow
        ? 0.55 + Math.random() * 2
        : 0.03 + Math.random() * 0.3;
      const childHasError = childHttpStatus >= 400;

      const childSpan = {
        traceId,
        spanId: `span-${i}-${j}`.padEnd(16, '0').substring(0, 16),
        parentSpanId,
        name: operations[(i + j) % operations.length],
        serviceName: services[(i + j) % services.length],
        kind: j % 2 === 0 ? 'client' : 'server',
        startTime: currentTime,
        duration: childDuration,
        httpStatusCode: childHttpStatus,
        statusCode: childHasError ? 2 : 0,
        statusMessage: childHasError ? `HTTP ${childHttpStatus}` : undefined,
        attributes: {
          'http.method': operations[(i + j) % operations.length].split(' ')[0],
          'http.url': operations[(i + j) % operations.length].split(' ')[1],
          'db.system': j % 2 === 0 ? 'mysql' : undefined,
          'http.status_code': childHttpStatus,
        },
        events: childHttpStatus === 500 ? [
          {
            name: 'exception',
            timestamp: currentTime + childDuration * 0.5,
            attributes: {
              'exception.type': j % 2 === 0 ? 'DatabaseError' : 'UpstreamServiceError',
              'exception.message': childHttpStatus === 500 ? 'Internal Server Error' : 'Service Unavailable',
            },
          },
        ] : undefined,
      };
      spans.push(childSpan);
      parentSpanId = childSpan.spanId;
      currentTime += childDuration + 0.01;
    }

    rootSpan.duration = currentTime - traceStart + 0.03;
  }

  processSimpleSpans(spans);
  console.log(`[SampleData] Generated ${spans.length} sample spans with varied HTTP statuses and latencies`);
}

initDatabase();
startAlertEngine();

generateSampleData();

cron.schedule('0 2 * * *', () => {
  console.log('[Cleanup] Running daily data cleanup...');
  const deleted = cleanupOldData(RETENTION_DAYS);
  console.log(`[Cleanup] Deleted ${deleted} old spans`);
});

app.listen(PORT, () => {
  console.log(`Trace visualization backend running on port ${PORT}`);
  console.log(`OpenTelemetry endpoint: POST http://localhost:${PORT}/api/v1/traces`);
  console.log(`Data retention: ${RETENTION_DAYS} days`);
});
