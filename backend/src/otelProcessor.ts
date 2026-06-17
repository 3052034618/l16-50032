import { Span } from './types';
import { insertSpans } from './database';

interface OTelResource {
  attributes?: Array<{ key: string; value: { stringValue?: string; intValue?: string; boolValue?: boolean } }>;
}

interface OTelSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind?: number;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  status?: { code: number; message?: string };
  attributes?: Array<{ key: string; value: { stringValue?: string; intValue?: string; boolValue?: boolean; doubleValue?: number } }>;
  events?: Array<{ name: string; timeUnixNano: string; attributes?: any[] }>;
  links?: Array<{ traceId: string; spanId: string; attributes?: any[] }>;
}

interface OTelScopeSpans {
  scope?: { name: string };
  spans?: OTelSpan[];
}

interface OTelResourceSpans {
  resource?: OTelResource;
  scopeSpans?: OTelScopeSpans[];
}

interface OTelRequest {
  resourceSpans?: OTelResourceSpans[];
}

const SPAN_KINDS = ['unspecified', 'internal', 'server', 'client', 'producer', 'consumer'];

function getServiceName(resource?: OTelResource): string {
  if (!resource?.attributes) return 'unknown';
  const attr = resource.attributes.find(a => a.key === 'service.name');
  return attr?.value?.stringValue || 'unknown';
}

function convertAttributes(attrs?: any[]): Record<string, any> {
  if (!attrs) return {};
  const result: Record<string, any> = {};
  for (const attr of attrs) {
    const val = attr.value;
    if (val.stringValue !== undefined) result[attr.key] = val.stringValue;
    else if (val.intValue !== undefined) result[attr.key] = parseInt(val.intValue, 10);
    else if (val.boolValue !== undefined) result[attr.key] = val.boolValue;
    else if (val.doubleValue !== undefined) result[attr.key] = val.doubleValue;
  }
  return result;
}

function nanoToSeconds(nano: string): number {
  return parseInt(nano, 10) / 1e9;
}

export function processOTelData(data: OTelRequest): number {
  const spans: Span[] = [];
  const now = Date.now();

  if (!data.resourceSpans) return 0;

  for (const resourceSpans of data.resourceSpans) {
    const serviceName = getServiceName(resourceSpans.resource);
    const resourceAttrs = convertAttributes(resourceSpans.resource?.attributes);

    if (!resourceSpans.scopeSpans) continue;

    for (const scopeSpans of resourceSpans.scopeSpans) {
      if (!scopeSpans.spans) continue;

      for (const otelSpan of scopeSpans.spans) {
        const startTime = nanoToSeconds(otelSpan.startTimeUnixNano);
        const endTime = nanoToSeconds(otelSpan.endTimeUnixNano);
        const duration = endTime - startTime;

        const spanAttrs = convertAttributes(otelSpan.attributes);
        const httpMethod = spanAttrs['http.method'] || spanAttrs['http.request.method'];
        const httpUrl = spanAttrs['http.url'] || spanAttrs['url.full'];
        const httpRoute = spanAttrs['http.route'];
        const statusCode = spanAttrs['http.status_code'] || 0;

        let displayName = otelSpan.name;
        if (httpMethod && httpRoute) {
          displayName = `${httpMethod} ${httpRoute}`;
        } else if (httpMethod && httpUrl) {
          displayName = `${httpMethod} ${httpUrl}`;
        }

        const httpStatus = statusCode && typeof statusCode === 'number' ? statusCode : undefined;
        const span: Span = {
          traceId: otelSpan.traceId,
          spanId: otelSpan.spanId,
          parentSpanId: otelSpan.parentSpanId,
          name: displayName,
          serviceName,
          kind: SPAN_KINDS[otelSpan.kind || 0] || 'internal',
          startTime,
          duration,
          statusCode: otelSpan.status?.code === 2 ? 2 : (httpStatus && httpStatus >= 400 ? 2 : 0),
          httpStatusCode: httpStatus,
          statusMessage: otelSpan.status?.message || (httpStatus && httpStatus >= 400 ? `HTTP ${httpStatus}` : undefined),
          attributes: { ...resourceAttrs, ...spanAttrs },
          events: otelSpan.events?.map(e => ({
            name: e.name,
            timestamp: nanoToSeconds(e.timeUnixNano),
            attributes: convertAttributes(e.attributes),
          })),
          links: otelSpan.links?.map(l => ({
            traceId: l.traceId,
            spanId: l.spanId,
            attributes: convertAttributes(l.attributes),
          })),
          createdAt: now,
        };

        spans.push(span);
      }
    }
  }

  if (spans.length > 0) {
    insertSpans(spans);
  }

  return spans.length;
}

export function processSimpleSpans(spans: Span[]): number {
  if (spans.length === 0) return 0;
  const now = Date.now();
  const processed = spans.map(s => {
    const httpStatus = s.httpStatusCode ?? (s.attributes ? s.attributes['http.status_code'] ?? s.attributes['http.response.status_code'] : undefined);
    return {
      ...s,
      httpStatusCode: typeof httpStatus === 'number' ? httpStatus : undefined,
      createdAt: s.createdAt || now,
      attributes: s.attributes || {},
    };
  });
  insertSpans(processed);
  return processed.length;
}
