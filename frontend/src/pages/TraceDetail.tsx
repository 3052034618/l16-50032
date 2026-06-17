import { useState, useEffect, useMemo } from 'react';
import { Card, Button, Tag, Space, Descriptions, List, Badge, Collapse, Typography, Empty } from 'antd';
import { ArrowLeftOutlined, CopyOutlined, ExclamationCircleOutlined } from '@ant-design/icons';
import { useParams, useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { getTrace } from '../api';
import type { Trace, Span } from '../types';

const { Text } = Typography;

function TraceDetail() {
  const { traceId } = useParams<{ traceId: string }>();
  const navigate = useNavigate();
  const [trace, setTrace] = useState<Trace | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedSpan, setSelectedSpan] = useState<Span | null>(null);

  useEffect(() => {
    if (traceId) {
      fetchTrace(traceId);
    }
  }, [traceId]);

  const fetchTrace = async (id: string) => {
    setLoading(true);
    try {
      const data = await getTrace(id);
      setTrace(data);
      if (data.spans.length > 0) {
        setSelectedSpan(data.spans.find(s => !s.parentSpanId) || data.spans[0]);
      }
    } catch (e) {
      console.error('Failed to fetch trace:', e);
    } finally {
      setLoading(false);
    }
  };

  const spanTree = useMemo(() => {
    if (!trace) return [];
    const spanMap = new Map<string, Span & { children: Span[] }>();
    const roots: (Span & { children: Span[] })[] = [];

    for (const span of trace.spans) {
      spanMap.set(span.spanId, { ...span, children: [] });
    }

    for (const span of trace.spans) {
      const node = spanMap.get(span.spanId)!;
      if (span.parentSpanId && spanMap.has(span.parentSpanId)) {
        spanMap.get(span.parentSpanId)!.children.push(node);
      } else {
        roots.push(node);
      }
    }

    const sortTree = (nodes: any[]) => {
      nodes.sort((a, b) => a.startTime - b.startTime);
      for (const node of nodes) {
        if (node.children) sortTree(node.children);
      }
    };
    sortTree(roots);

    return roots;
  }, [trace]);

  const ganttData = useMemo(() => {
    if (!trace || trace.spans.length === 0) return { rows: [], minTime: 0, maxTime: 0 };

    const minTime = trace.startTime;
    const maxTime = trace.endTime;

    const rows: { span: Span; depth: number }[] = [];
    const flatten = (nodes: any[], depth: number) => {
      for (const node of nodes) {
        rows.push({ span: node, depth });
        if (node.children && node.children.length > 0) {
          flatten(node.children, depth + 1);
        }
      }
    };
    flatten(spanTree, 0);

    return { rows, minTime, maxTime };
  }, [trace, spanTree]);

  const formatDuration = (ms: number) => {
    if (ms < 1) return `${(ms * 1000).toFixed(0)}μs`;
    if (ms < 1000) return `${ms.toFixed(2)}ms`;
    return `${(ms / 1000).toFixed(2)}s`;
  };

  const getStatusCodeColor = (code: number) => {
    if (code >= 500) return 'red';
    if (code >= 400) return 'orange';
    if (code >= 300) return 'blue';
    return 'green';
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
  };

  const renderGanttChart = () => {
    const { rows, minTime, maxTime } = ganttData;
    const totalDuration = maxTime - minTime;

    if (rows.length === 0) return <Empty description="暂无数据" />;

    const timeMarkers = [];
    const markerCount = 6;
    for (let i = 0; i <= markerCount; i++) {
      const time = minTime + (totalDuration * i) / markerCount;
      timeMarkers.push(formatDuration(time - minTime));
    }

    return (
      <div className="trace-gantt-container">
        <div style={{ marginBottom: 12, fontWeight: 'bold' }}>调用链甘特图</div>
        <div style={{ display: 'flex', fontSize: 11, color: '#999', borderBottom: '1px solid #e8e8e8', paddingBottom: 4 }}>
          <div style={{ width: 200, flexShrink: 0, paddingLeft: 12 }}>服务 / 接口</div>
          <div style={{ flex: 1, display: 'flex' }}>
            {timeMarkers.map((t, i) => (
              <div key={i} style={{ flex: 1 }}>{t}</div>
            ))}
          </div>
        </div>

        {rows.map(({ span, depth }, idx) => {
          const leftPercent = ((span.startTime - minTime) / totalDuration) * 100;
          const widthPercent = (span.duration / totalDuration) * 100;
          const isError = span.statusCode === 2;
          const isSelected = selectedSpan?.spanId === span.spanId;

          return (
            <div
              key={span.spanId}
              className="gantt-row"
              style={{
                paddingLeft: depth * 20,
                background: isSelected ? '#e6f7ff' : undefined,
              }}
              onClick={() => setSelectedSpan(span)}
            >
              <div
                style={{
                  width: 200 - depth * 20,
                  flexShrink: 0,
                  padding: '0 8px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  fontSize: 12,
                }}
                title={`${span.serviceName} - ${span.name}`}
              >
                <Text type="secondary" style={{ fontSize: 11 }}>{span.serviceName}</Text>
                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{span.name}</div>
              </div>
              <div style={{ flex: 1, position: 'relative', height: 40 }}>
                <div
                  className={`gantt-bar ${isError ? 'error' : 'success'}`}
                  style={{
                    left: `${leftPercent}%`,
                    width: `${Math.max(widthPercent, 0.5)}%`,
                    boxShadow: isSelected ? '0 0 0 2px #1890ff' : undefined,
                  }}
                  title={`${span.name} - ${formatDuration(span.duration)}`}
                >
                  {widthPercent > 5 && formatDuration(span.duration)}
                </div>
                {isError && (
                  <ExclamationCircleOutlined
                    style={{
                      position: 'absolute',
                      left: `calc(${leftPercent}% - 2px)`,
                      top: 10,
                      color: '#ff4d4f',
                      fontSize: 14,
                    }}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const renderSpanTree = () => {
    const renderTreeNode = (node: any, depth: number) => {
      const isError = node.statusCode === 2;
      const isSelected = selectedSpan?.spanId === node.spanId;

      return (
        <div key={node.spanId}>
          <div
            className={`span-tree-item ${isSelected ? 'selected' : ''} ${isError ? 'error' : ''}`}
            style={{ paddingLeft: 12 + depth * 24 }}
            onClick={() => setSelectedSpan(node)}
          >
            <Space size={8}>
              {isError ? (
                <Badge status="error" />
              ) : (
                <Badge status="success" />
              )}
              <span style={{ fontSize: 12, color: '#666' }}>{node.serviceName}</span>
              <span>{node.name}</span>
              {node.httpStatusCode !== undefined && (
                <Tag color={getStatusCodeColor(node.httpStatusCode)} style={{ margin: 0 }}>
                  {node.httpStatusCode}
                </Tag>
              )}
              <Tag color={node.duration > 1000 ? 'red' : node.duration > 500 ? 'orange' : 'green'} style={{ marginLeft: 'auto' }}>
                {formatDuration(node.duration)}
              </Tag>
            </Space>
          </div>
          {node.children && node.children.length > 0 && (
            <div>{node.children.map((child: any) => renderTreeNode(child, depth + 1))}</div>
          )}
        </div>
      );
    };

    return (
      <Card size="small" title="调用关系树" style={{ height: '100%' }}>
        <div style={{ maxHeight: 500, overflow: 'auto' }}>
          {spanTree.map(node => renderTreeNode(node, 0))}
        </div>
      </Card>
    );
  };

  const renderSpanDetails = () => {
    if (!selectedSpan) return null;
    const isError = selectedSpan.statusCode === 2;

    return (
      <div className="span-details-panel">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <h3 style={{ margin: 0 }}>
            {isError && <ExclamationCircleOutlined style={{ color: '#ff4d4f', marginRight: 8 }} />}
            Span 详情
          </h3>
          <Space>
            <Tag color={isError ? 'red' : 'green'}>
              {isError ? '异常' : '正常'}
            </Tag>
            {selectedSpan.httpStatusCode !== undefined && (
              <Tag color={getStatusCodeColor(selectedSpan.httpStatusCode)}>
                HTTP {selectedSpan.httpStatusCode}
              </Tag>
            )}
            <Tag color="blue">{selectedSpan.kind}</Tag>
          </Space>
        </div>

        {isError && selectedSpan.statusMessage && (
          <Card
            type="inner"
            title="错误信息"
            style={{ marginBottom: 16, borderColor: '#ffa39e', background: '#fff1f0' }}
          >
            <Text type="danger" strong>{selectedSpan.statusMessage}</Text>
            {selectedSpan.events?.filter(e => e.name === 'exception').map((event, idx) => (
              <div key={idx} style={{ marginTop: 8, fontSize: 12, color: '#666' }}>
                {event.attributes?.['exception.type'] && (
                  <div><strong>类型:</strong> {event.attributes['exception.type']}</div>
                )}
                {event.attributes?.['exception.message'] && (
                  <div><strong>消息:</strong> {event.attributes['exception.message']}</div>
                )}
              </div>
            ))}
          </Card>
        )}

        <Descriptions column={2} bordered size="small">
          <Descriptions.Item label="Span ID">
            <Space>
              <span style={{ fontFamily: 'monospace' }}>{selectedSpan.spanId}</span>
              <Button
                type="text"
                size="small"
                icon={<CopyOutlined />}
                onClick={() => copyToClipboard(selectedSpan.spanId)}
              />
            </Space>
          </Descriptions.Item>
          <Descriptions.Item label="Trace ID">
            <Space>
              <span style={{ fontFamily: 'monospace' }}>{selectedSpan.traceId}</span>
              <Button
                type="text"
                size="small"
                icon={<CopyOutlined />}
                onClick={() => copyToClipboard(selectedSpan.traceId)}
              />
            </Space>
          </Descriptions.Item>
          <Descriptions.Item label="服务">{selectedSpan.serviceName}</Descriptions.Item>
          <Descriptions.Item label="操作">{selectedSpan.name}</Descriptions.Item>
          {selectedSpan.httpStatusCode !== undefined && (
            <Descriptions.Item label="HTTP 状态码">
              <Tag color={getStatusCodeColor(selectedSpan.httpStatusCode)}>
                {selectedSpan.httpStatusCode}
              </Tag>
            </Descriptions.Item>
          )}
          <Descriptions.Item label="开始时间">
            {dayjs.unix(selectedSpan.startTime).format('YYYY-MM-DD HH:mm:ss.SSS')}
          </Descriptions.Item>
          <Descriptions.Item label="耗时">{formatDuration(selectedSpan.duration)}</Descriptions.Item>
          {selectedSpan.parentSpanId && (
            <Descriptions.Item label="父Span ID" span={2}>
              <span style={{ fontFamily: 'monospace' }}>{selectedSpan.parentSpanId}</span>
            </Descriptions.Item>
          )}
        </Descriptions>

        {selectedSpan.attributes && Object.keys(selectedSpan.attributes).length > 0 && (
          <Collapse style={{ marginTop: 16 }} size="small">
            <Collapse.Panel header={`属性 (${Object.keys(selectedSpan.attributes).length})`} key="attrs">
              <List
                size="small"
                dataSource={Object.entries(selectedSpan.attributes)}
                renderItem={([key, value]) => (
                  <List.Item>
                    <span style={{ color: '#666', width: 200, flexShrink: 0 }}>{key}</span>
                    <span style={{ fontFamily: 'monospace' }}>{String(value)}</span>
                  </List.Item>
                )}
              />
            </Collapse.Panel>
          </Collapse>
        )}

        {selectedSpan.events && selectedSpan.events.length > 0 && (
          <Collapse style={{ marginTop: 16 }} size="small">
            <Collapse.Panel header={`事件 (${selectedSpan.events.length})`} key="events">
              {selectedSpan.events.map((event, idx) => (
                <div key={idx} style={{ marginBottom: 12, paddingBottom: 12, borderBottom: '1px solid #f0f0f0' }}>
                  <div style={{ fontWeight: 'bold' }}>{event.name}</div>
                  <div style={{ fontSize: 11, color: '#999', marginBottom: 4 }}>
                    {dayjs.unix(event.timestamp).format('HH:mm:ss.SSS')}
                  </div>
                  {event.attributes && (
                    <List size="small" dataSource={Object.entries(event.attributes)} renderItem={([k, v]) => (
                      <List.Item>
                        <span style={{ color: '#666', width: 150, flexShrink: 0 }}>{k}</span>
                        <span style={{ fontFamily: 'monospace' }}>{String(v)}</span>
                      </List.Item>
                    )} />
                  )}
                </div>
              ))}
            </Collapse.Panel>
          </Collapse>
        )}
      </div>
    );
  };

  if (loading) return <div>加载中...</div>;
  if (!trace) return <Empty description="Trace not found" />;

  return (
    <div>
      <Card style={{ marginBottom: 16 }}>
        <Space style={{ marginBottom: 16 }}>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/traces')}>
            返回列表
          </Button>
          <Tag color="blue">Trace ID: {trace.traceId}</Tag>
          {trace.hasError ? (
            <Tag color="red">有异常</Tag>
          ) : (
            <Tag color="green">正常</Tag>
          )}
        </Space>

        <Descriptions column={6} size="small">
          <Descriptions.Item label="总耗时">{formatDuration(trace.duration)}</Descriptions.Item>
          <Descriptions.Item label="服务数">{trace.serviceCount}</Descriptions.Item>
          <Descriptions.Item label="Span数">{trace.spanCount}</Descriptions.Item>
          <Descriptions.Item label="入口服务">{trace.rootService || '-'}</Descriptions.Item>
          <Descriptions.Item label="入口接口">{trace.rootOperation || '-'}</Descriptions.Item>
          <Descriptions.Item label="开始时间">
            {dayjs.unix(trace.startTime).format('YYYY-MM-DD HH:mm:ss')}
          </Descriptions.Item>
        </Descriptions>
      </Card>

      {renderGanttChart()}

      <div style={{ display: 'flex', gap: 16 }}>
        <div style={{ flex: 1 }}>
          {renderSpanTree()}
        </div>
        <div style={{ flex: 2 }}>
          {renderSpanDetails()}
        </div>
      </div>
    </div>
  );
}

export default TraceDetail;
