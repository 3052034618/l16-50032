import { useState, useEffect, useMemo } from 'react';
import { Card, DatePicker, Space, Select, Statistic, Row, Col, Tag } from 'antd';
import ReactECharts from 'echarts-for-react';
import { getTopology, getServices } from '../api';
import type { TopologyData, ServiceNode, ServiceEdge } from '../types';
import dayjs from 'dayjs';

const { RangePicker } = DatePicker;

function Topology() {
  const [topology, setTopology] = useState<TopologyData>({ nodes: [], edges: [] });
  const [loading, setLoading] = useState(false);
  const [timeRange, setTimeRange] = useState<any>([
    dayjs().subtract(1, 'hour'),
    dayjs(),
  ]);
  const [selectedService, setSelectedService] = useState<string>();
  const [services, setServices] = useState<string[]>([]);

  useEffect(() => {
    fetchServices();
  }, []);

  useEffect(() => {
    fetchTopology();
  }, [timeRange]);

  const fetchServices = async () => {
    try {
      const data = await getServices();
      setServices(data);
    } catch (e) {
      console.error('Failed to fetch services:', e);
    }
  };

  const fetchTopology = async () => {
    setLoading(true);
    try {
      const startTime = timeRange?.[0]?.unix();
      const endTime = timeRange?.[1]?.unix();
      const data = await getTopology(startTime, endTime);
      setTopology(data);
    } catch (e) {
      console.error('Failed to fetch topology:', e);
    } finally {
      setLoading(false);
    }
  };

  const chartOption = useMemo(() => {
    const { nodes, edges } = topology;
    if (nodes.length === 0) return {};

    const maxCallCount = Math.max(...nodes.map(n => n.callCount), 1);
    const maxEdgeCount = Math.max(...edges.map(e => e.callCount), 1);

    const chartNodes = nodes.map(node => {
      const size = Math.max(30, Math.min(80, 30 + (node.callCount / maxCallCount) * 50));
      const errorRate = node.callCount > 0 ? (node.errorCount / node.callCount) * 100 : 0;
      const isHighlighted = !selectedService || selectedService === node.name;

      return {
        name: node.name,
        value: node.callCount,
        symbolSize: size,
        itemStyle: {
          color: errorRate > 5 ? '#ff4d4f' : errorRate > 1 ? '#faad14' : '#52c41a',
          opacity: isHighlighted ? 1 : 0.3,
        },
        label: {
          show: true,
          formatter: node.name,
          fontSize: 11,
        },
        callCount: node.callCount,
        errorCount: node.errorCount,
        avgLatency: node.avgLatency,
        p99Latency: node.p99Latency,
        errorRate,
      };
    });

    const chartEdges = edges.map(edge => {
      const width = Math.max(1, Math.min(8, 1 + (edge.callCount / maxEdgeCount) * 7));
      const isHighlighted = !selectedService ||
        selectedService === edge.from ||
        selectedService === edge.to;

      return {
        source: edge.from,
        target: edge.to,
        value: edge.callCount,
        lineStyle: {
          width,
          color: edge.errorCount > 0 ? '#ff4d4f' : '#1890ff',
          opacity: isHighlighted ? 0.6 : 0.1,
          curveness: 0.2,
        },
        label: {
          show: width >= 3,
          formatter: `${edge.callCount}`,
          fontSize: 10,
        },
        callCount: edge.callCount,
        errorCount: edge.errorCount,
        avgLatency: edge.avgLatency,
      };
    });

    return {
      tooltip: {
        trigger: 'item',
        formatter: (params: any) => {
          if (params.dataType === 'node') {
            const d = params.data;
            return `
              <div style="font-weight: bold; margin-bottom: 4px;">${d.name}</div>
              <div>调用次数: ${d.callCount}</div>
              <div>错误次数: ${d.errorCount}</div>
              <div>错误率: ${d.errorRate.toFixed(2)}%</div>
              <div>平均延迟: ${d.avgLatency.toFixed(2)}ms</div>
              <div>P99延迟: ${d.p99Latency.toFixed(2)}ms</div>
            `;
          } else if (params.dataType === 'edge') {
            const d = params.data;
            return `
              <div style="font-weight: bold; margin-bottom: 4px;">
                ${d.source} → ${d.target}
              </div>
              <div>调用次数: ${d.callCount}</div>
              <div>错误次数: ${d.errorCount}</div>
              <div>平均延迟: ${d.avgLatency.toFixed(2)}ms</div>
            `;
          }
          return '';
        },
      },
      series: [
        {
          type: 'graph',
          layout: 'force',
          animation: true,
          label: { show: true, position: 'right' },
          draggable: true,
          data: chartNodes,
          links: chartEdges,
          roam: true,
          force: {
            repulsion: 500,
            edgeLength: 150,
            gravity: 0.1,
          },
          emphasis: {
            focus: 'adjacency',
            lineStyle: {
              width: 4,
            },
          },
        },
      ],
    };
  }, [topology, selectedService]);

  const stats = useMemo(() => {
    const { nodes, edges } = topology;
    const totalCalls = nodes.reduce((sum, n) => sum + n.callCount, 0);
    const totalErrors = nodes.reduce((sum, n) => sum + n.errorCount, 0);
    const errorRate = totalCalls > 0 ? ((totalErrors / totalCalls) * 100).toFixed(2) : '0';
    const avgLatency = nodes.length > 0
      ? (nodes.reduce((sum, n) => sum + n.avgLatency, 0) / nodes.length).toFixed(2)
      : '0';

    return { totalCalls, totalErrors, errorRate, avgLatency, serviceCount: nodes.length };
  }, [topology]);

  return (
    <div>
      <Card style={{ marginBottom: 16 }}>
        <Space wrap size="large">
          <div>
            <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>时间范围</div>
            <RangePicker
              showTime
              value={timeRange}
              onChange={setTimeRange}
              style={{ width: 360 }}
            />
          </div>
          <div>
            <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>聚焦服务</div>
            <Select
              placeholder="全部服务"
              value={selectedService}
              onChange={setSelectedService}
              allowClear
              style={{ width: 200 }}
              showSearch
            >
              {services.map(s => (
                <Select.Option key={s} value={s}>{s}</Select.Option>
              ))}
            </Select>
          </div>
        </Space>
      </Card>

      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col span={6}>
          <Card size="small">
            <Statistic title="服务数量" value={stats.serviceCount} />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small">
            <Statistic title="总调用次数" value={stats.totalCalls} />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small">
            <Statistic
              title="错误率"
              value={stats.errorRate}
              suffix="%"
              valueStyle={{ color: parseFloat(stats.errorRate) > 5 ? '#cf1322' : '#3f8600' }}
            />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small">
            <Statistic
              title="平均延迟"
              value={stats.avgLatency}
              suffix="ms"
            />
          </Card>
        </Col>
      </Row>

      <Card
        title="服务依赖拓扑"
        loading={loading}
        extra={
          <Space>
            <Tag color="green">正常</Tag>
            <Tag color="orange">警告</Tag>
            <Tag color="red">异常</Tag>
            <span style={{ fontSize: 12, color: '#999' }}>
              节点大小 = 流量 | 边粗细 = 调用频率
            </span>
          </Space>
        }
      >
        <div className="topology-container">
          {topology.nodes.length > 0 ? (
            <ReactECharts
              option={chartOption}
              style={{ height: 600, width: '100%' }}
              opts={{ renderer: 'canvas' }}
            />
          ) : (
            <div style={{ textAlign: 'center', padding: 100, color: '#999' }}>
              暂无数据
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}

export default Topology;
