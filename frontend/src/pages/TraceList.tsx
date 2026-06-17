import { useState, useEffect } from 'react';
import { Card, Table, Tag, Button, Input, Select, DatePicker, Space, Pagination, Badge, Tooltip, Checkbox } from 'antd';
import { SearchOutlined, ReloadOutlined, EyeOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { listTraces, getServices, getOperations, getHttpStatusCodes } from '../api';
import type { Trace } from '../types';

const { RangePicker } = DatePicker;

const getStatusCodeColor = (code: number) => {
  if (code >= 500) return 'red';
  if (code >= 400) return 'orange';
  if (code >= 300) return 'blue';
  return 'green';
};

function TraceList() {
  const navigate = useNavigate();
  const [traces, setTraces] = useState<Trace[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [services, setServices] = useState<string[]>([]);
  const [operations, setOperations] = useState<string[]>([]);
  const [httpStatusCodes, setHttpStatusCodes] = useState<number[]>([]);

  const [traceId, setTraceId] = useState('');
  const [serviceName, setServiceName] = useState<string>();
  const [operation, setOperation] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>();
  const [selectedStatusCodes, setSelectedStatusCodes] = useState<number[]>([]);
  const [timeRange, setTimeRange] = useState<any>();

  useEffect(() => {
    fetchServices();
    fetchStatusCodes();
  }, []);

  useEffect(() => {
    if (serviceName) {
      fetchOperations(serviceName);
    } else {
      setOperations([]);
    }
  }, [serviceName]);

  useEffect(() => {
    fetchTraces();
  }, [page, pageSize]);

  const fetchServices = async () => {
    try {
      const data = await getServices();
      setServices(data);
    } catch (e) {
      console.error('Failed to fetch services:', e);
    }
  };

  const fetchStatusCodes = async () => {
    try {
      const data = await getHttpStatusCodes();
      setHttpStatusCodes(data);
    } catch (e) {
      console.error('Failed to fetch http status codes:', e);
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

  const fetchTraces = async () => {
    setLoading(true);
    try {
      const params: any = {
        limit: pageSize,
        offset: (page - 1) * pageSize,
      };
      if (traceId) params.traceId = traceId;
      if (serviceName) params.serviceName = serviceName;
      if (operation) params.operation = operation;
      if (statusFilter === 'error') params.hasError = true;
      if (statusFilter === 'success') params.hasError = false;
      if (selectedStatusCodes && selectedStatusCodes.length > 0) {
        params.httpStatusCodes = selectedStatusCodes;
      }
      if (timeRange && timeRange.length === 2) {
        params.startTime = timeRange[0].unix();
        params.endTime = timeRange[1].unix();
      }
      const data = await listTraces(params);
      setTraces(data.traces);
      setTotal(data.total);
    } catch (e) {
      console.error('Failed to fetch traces:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = () => {
    setPage(1);
    fetchTraces();
  };

  const handleReset = () => {
    setTraceId('');
    setServiceName(undefined);
    setOperation('');
    setStatusFilter(undefined);
    setSelectedStatusCodes([]);
    setTimeRange(undefined);
    setPage(1);
    setTimeout(fetchTraces, 0);
  };

  const formatDuration = (ms: number) => {
    if (ms < 1) return `${(ms * 1000).toFixed(0)}μs`;
    if (ms < 1000) return `${ms.toFixed(2)}ms`;
    return `${(ms / 1000).toFixed(2)}s`;
  };

  const columns = [
    {
      title: 'Trace ID',
      dataIndex: 'traceId',
      key: 'traceId',
      width: 200,
      render: (id: string) => (
        <Tooltip title={id}>
          <span style={{ fontFamily: 'monospace', fontSize: 12 }}>
            {id.substring(0, 16)}...
          </span>
        </Tooltip>
      ),
    },
    {
      title: '入口服务',
      dataIndex: 'rootService',
      key: 'rootService',
      width: 150,
      render: (svc?: string) => svc || '-',
    },
    {
      title: '入口接口',
      dataIndex: 'rootOperation',
      key: 'rootOperation',
      ellipsis: true,
    },
    {
      title: '状态',
      key: 'status',
      width: 140,
      render: (_: any, record: Trace) => {
        const rootSpan = record.spans.find(s => !s.parentSpanId) || record.spans[0];
        const statusCode = rootSpan?.httpStatusCode;
        return (
          <Space size={8}>
            {record.hasError ? (
              <Badge status="error" text="异常" />
            ) : (
              <Badge status="success" text="正常" />
            )}
            {statusCode !== undefined && (
              <Tag color={getStatusCodeColor(statusCode)} style={{ margin: 0 }}>
                {statusCode}
              </Tag>
            )}
          </Space>
        );
      },
    },
    {
      title: '服务数',
      dataIndex: 'serviceCount',
      key: 'serviceCount',
      width: 80,
    },
    {
      title: 'Span数',
      dataIndex: 'spanCount',
      key: 'spanCount',
      width: 80,
    },
    {
      title: '耗时',
      dataIndex: 'duration',
      key: 'duration',
      width: 100,
      render: (duration: number) => (
        <Tag color={duration > 1000 ? 'red' : duration > 500 ? 'orange' : 'green'}>
          {formatDuration(duration)}
        </Tag>
      ),
      sorter: (a: Trace, b: Trace) => a.duration - b.duration,
    },
    {
      title: '开始时间',
      dataIndex: 'startTime',
      key: 'startTime',
      width: 180,
      render: (time: number) => dayjs.unix(time).format('YYYY-MM-DD HH:mm:ss'),
    },
    {
      title: '操作',
      key: 'action',
      width: 80,
      render: (_: any, record: Trace) => (
        <Button
          type="link"
          icon={<EyeOutlined />}
          onClick={() => navigate(`/trace/${record.traceId}`)}
        >
          详情
        </Button>
      ),
    },
  ];

  return (
    <div>
      <Card style={{ marginBottom: 16 }}>
        <Space wrap size="large">
          <div>
            <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Trace ID</div>
            <Input
              placeholder="输入Trace ID"
              value={traceId}
              onChange={(e) => setTraceId(e.target.value)}
              style={{ width: 200 }}
              onPressEnter={handleSearch}
            />
          </div>
          <div>
            <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>服务</div>
            <Select
              placeholder="选择服务"
              value={serviceName}
              onChange={setServiceName}
              allowClear
              style={{ width: 180 }}
              showSearch
              filterOption
            >
              {services.map((s) => (
                <Select.Option key={s} value={s}>
                  {s}
                </Select.Option>
              ))}
            </Select>
          </div>
          <div>
            <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>接口</div>
            <Input
              placeholder="接口路径"
              value={operation}
              onChange={(e) => setOperation(e.target.value)}
              style={{ width: 180 }}
            />
          </div>
          <div>
            <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>正常/异常</div>
            <Select
              placeholder="全部"
              value={statusFilter}
              onChange={setStatusFilter}
              allowClear
              style={{ width: 120 }}
            >
              <Select.Option value="success">正常</Select.Option>
              <Select.Option value="error">异常</Select.Option>
            </Select>
          </div>
          <div>
            <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>HTTP 状态码</div>
            <Select
              mode="multiple"
              placeholder="选择状态码"
              value={selectedStatusCodes}
              onChange={setSelectedStatusCodes}
              allowClear
              style={{ minWidth: 260, maxWidth: 420 }}
              maxTagCount="responsive"
              options={httpStatusCodes
                .sort((a, b) => a - b)
                .map(code => ({
                  label: (
                    <Space size={6}>
                      <Tag color={getStatusCodeColor(code)} style={{ margin: 0 }}>{code}</Tag>
                      <span style={{ fontSize: 12, color: '#999' }}>
                        {code >= 500 ? '服务端错误' : code >= 400 ? '客户端错误' : code >= 300 ? '重定向' : '成功'}
                      </span>
                    </Space>
                  ),
                  value: code,
                }))}
            />
          </div>
          <div>
            <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>时间范围</div>
            <RangePicker
              showTime
              value={timeRange}
              onChange={setTimeRange}
              style={{ width: 360 }}
            />
          </div>
          <div style={{ alignSelf: 'flex-end' }}>
            <Space>
              <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>
                查询
              </Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>
                重置
              </Button>
            </Space>
          </div>
        </Space>
      </Card>

      <Card>
        <Table
          rowKey="traceId"
          columns={columns}
          dataSource={traces}
          loading={loading}
          pagination={false}
          scroll={{ x: 1200 }}
        />
        <div style={{ marginTop: 16, textAlign: 'right' }}>
          <Pagination
            current={page}
            pageSize={pageSize}
            total={total}
            onChange={(p, ps) => {
              setPage(p);
              setPageSize(ps);
            }}
            showSizeChanger
            showTotal={(t) => `共 ${t} 条`}
          />
        </div>
      </Card>
    </div>
  );
}

export default TraceList;
