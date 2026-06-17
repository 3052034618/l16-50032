import { useState, useEffect } from 'react';
import { Card, DatePicker, Space, Select, Row, Col, Statistic } from 'antd';
import ReactECharts from 'echarts-for-react';
import { getLatencyTrend, getServices, getOperations } from '../api';
import type { LatencyPoint } from '../types';
import dayjs from 'dayjs';

const { RangePicker } = DatePicker;

function LatencyTrend() {
  const [data, setData] = useState<LatencyPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [timeRange, setTimeRange] = useState<any>([
    dayjs().subtract(6, 'hour'),
    dayjs(),
  ]);
  const [serviceName, setServiceName] = useState<string>();
  const [operation, setOperation] = useState<string>();
  const [services, setServices] = useState<string[]>([]);
  const [operations, setOperations] = useState<string[]>([]);
  const [interval, setInterval] = useState(300);

  useEffect(() => {
    fetchServices();
  }, []);

  useEffect(() => {
    if (serviceName) {
      fetchOperations(serviceName);
    } else {
      setOperations([]);
    }
  }, [serviceName]);

  useEffect(() => {
    fetchLatencyTrend();
  }, [timeRange, serviceName, operation, interval]);

  const fetchServices = async () => {
    try {
      const data = await getServices();
      setServices(data);
    } catch (e) {
      console.error('Failed to fetch services:', e);
    }
  };

  const fetchOperations = async (svc: string) => {
    try {
      const data = await getOperations(svc);
      setOperations(data);
    } catch (e) {
      console.error('Failed to fetch operations:', e);
    }
  };

  const fetchLatencyTrend = async () => {
    setLoading(true);
    try {
      const startTime = timeRange?.[0]?.unix();
      const endTime = timeRange?.[1]?.unix();
      const data = await getLatencyTrend(serviceName, operation, startTime, endTime, interval);
      setData(data);
    } catch (e) {
      console.error('Failed to fetch latency trend:', e);
    } finally {
      setLoading(false);
    }
  };

  const chartOption = {
    tooltip: {
      trigger: 'axis',
      formatter: (params: any) => {
        if (!params || params.length === 0) return '';
        const time = dayjs.unix(params[0].axisValue).format('YYYY-MM-DD HH:mm:ss');
        let html = `<div style="font-weight: bold; margin-bottom: 4px;">${time}</div>`;
        for (const p of params) {
          html += `<div style="color: ${p.color};">${p.marker} ${p.seriesName}: ${p.value.toFixed(2)}ms</div>`;
        }
        const countIdx = params.findIndex((p: any) => p.seriesName === '调用量');
        if (countIdx >= 0) {
          html += `<div>${params[countIdx].marker} 调用量: ${params[countIdx].value}</div>`;
        }
        return html;
      },
    },
    legend: {
      data: ['P50', 'P95', 'P99', '调用量'],
    },
    grid: {
      left: '3%',
      right: '4%',
      bottom: '3%',
      containLabel: true,
    },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: data.map(d => dayjs.unix(d.timestamp).format('HH:mm:ss')),
    },
    yAxis: [
      {
        type: 'value',
        name: '延迟 (ms)',
        position: 'left',
      },
      {
        type: 'value',
        name: '调用量',
        position: 'right',
      },
    ],
    series: [
      {
        name: 'P50',
        type: 'line',
        smooth: true,
        data: data.map(d => d.p50),
        itemStyle: { color: '#52c41a' },
        areaStyle: { opacity: 0.1 },
      },
      {
        name: 'P95',
        type: 'line',
        smooth: true,
        data: data.map(d => d.p95),
        itemStyle: { color: '#faad14' },
        areaStyle: { opacity: 0.1 },
      },
      {
        name: 'P99',
        type: 'line',
        smooth: true,
        data: data.map(d => d.p99),
        itemStyle: { color: '#ff4d4f' },
        areaStyle: { opacity: 0.1 },
      },
      {
        name: '调用量',
        type: 'bar',
        yAxisIndex: 1,
        data: data.map(d => d.count),
        itemStyle: { color: '#1890ff', opacity: 0.3 },
        barWidth: 6,
      },
    ],
  };

  const stats = (() => {
    if (data.length === 0) return { avgP99: 0, maxP99: 0, avgCount: 0, totalCount: 0 };
    const p99s = data.map(d => d.p99);
    const counts = data.map(d => d.count);
    return {
      avgP99: p99s.reduce((a, b) => a + b, 0) / p99s.length,
      maxP99: Math.max(...p99s),
      avgCount: Math.round(counts.reduce((a, b) => a + b, 0) / counts.length),
      totalCount: counts.reduce((a, b) => a + b, 0),
    };
  })();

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
            <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>服务</div>
            <Select
              placeholder="全部服务"
              value={serviceName}
              onChange={setServiceName}
              allowClear
              style={{ width: 180 }}
              showSearch
            >
              {services.map(s => (
                <Select.Option key={s} value={s}>{s}</Select.Option>
              ))}
            </Select>
          </div>
          <div>
            <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>接口</div>
            <Select
              placeholder="全部接口"
              value={operation}
              onChange={setOperation}
              allowClear
              style={{ width: 250 }}
              showSearch
              filterOption
            >
              {operations.map(o => (
                <Select.Option key={o} value={o}>{o}</Select.Option>
              ))}
            </Select>
          </div>
          <div>
            <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>时间粒度</div>
            <Select
              value={interval}
              onChange={setInterval}
              style={{ width: 120 }}
            >
              <Select.Option value={60}>1分钟</Select.Option>
              <Select.Option value={300}>5分钟</Select.Option>
              <Select.Option value={900}>15分钟</Select.Option>
              <Select.Option value={3600}>1小时</Select.Option>
            </Select>
          </div>
        </Space>
      </Card>

      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col span={6}>
          <Card size="small">
            <Statistic
              title="平均P99延迟"
              value={stats.avgP99.toFixed(2)}
              suffix="ms"
              valueStyle={{ color: '#ff4d4f' }}
            />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small">
            <Statistic
              title="最大P99延迟"
              value={stats.maxP99.toFixed(2)}
              suffix="ms"
              valueStyle={{ color: '#ff4d4f' }}
            />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small">
            <Statistic title="平均调用量" value={stats.avgCount} suffix="/周期" />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small">
            <Statistic title="总调用量" value={stats.totalCount} />
          </Card>
        </Col>
      </Row>

      <Card title="延迟趋势图" loading={loading}>
        <ReactECharts
          option={chartOption}
          style={{ height: 400, width: '100%' }}
          notMerge
        />
      </Card>
    </div>
  );
}

export default LatencyTrend;
