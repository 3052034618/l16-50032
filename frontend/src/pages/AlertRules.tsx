import { useState, useEffect } from 'react';
import {
  Card,
  Table,
  Button,
  Tag,
  Switch,
  Modal,
  Form,
  Input,
  Select,
  InputNumber,
  Space,
  Tabs,
  List,
  Badge,
  message,
  Popconfirm,
} from 'antd';
import {
  PlusOutlined,
  DeleteOutlined,
  EditOutlined,
  BellOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
} from '@ant-design/icons';
import {
  getAlertRules,
  createAlertRule,
  updateAlertRule,
  deleteAlertRule,
  getAlertEvents,
  getServices,
} from '../api';
import type { AlertRule, AlertEvent } from '../types';
import dayjs from 'dayjs';

const { Option } = Select;

function AlertRules() {
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingRule, setEditingRule] = useState<AlertRule | null>(null);
  const [form] = Form.useForm();
  const [services, setServices] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState('rules');
  const [formAlertType, setFormAlertType] = useState<string>('error_rate');
  const [formNotifType, setFormNotifType] = useState<string>('console');

  useEffect(() => {
    fetchRules();
    fetchServices();
  }, []);

  useEffect(() => {
    if (activeTab === 'events') {
      fetchEvents();
    }
  }, [activeTab]);

  const fetchRules = async () => {
    setLoading(true);
    try {
      const data = await getAlertRules();
      setRules(data);
    } catch (e) {
      message.error('获取告警规则失败');
    } finally {
      setLoading(false);
    }
  };

  const fetchServices = async () => {
    try {
      const data = await getServices();
      setServices(data);
    } catch (e) {}
  };

  const fetchEvents = async () => {
    setEventsLoading(true);
    try {
      const data = await getAlertEvents(undefined, 50);
      setEvents(data);
    } catch (e) {
      message.error('获取告警事件失败');
    } finally {
      setEventsLoading(false);
    }
  };

  const handleAdd = () => {
    setEditingRule(null);
    form.resetFields();
    form.setFieldsValue({
      type: 'error_rate',
      threshold: 5,
      duration: 300,
      enabled: true,
      notificationType: 'console',
      notificationTarget: 'console',
    });
    setFormAlertType('error_rate');
    setFormNotifType('console');
    setModalVisible(true);
  };

  const handleEdit = (rule: AlertRule) => {
    setEditingRule(rule);
    form.setFieldsValue({
      name: rule.name,
      type: rule.type,
      serviceName: rule.serviceName,
      operation: rule.operation,
      threshold: rule.threshold,
      duration: rule.duration,
      enabled: rule.enabled,
      notificationType: rule.notificationType,
      notificationTarget: rule.notificationTarget,
    });
    setFormAlertType(rule.type);
    setFormNotifType(rule.notificationType);
    setModalVisible(true);
  };

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      if (editingRule) {
        await updateAlertRule(editingRule.id, values);
        message.success('更新成功');
      } else {
        await createAlertRule(values);
        message.success('创建成功');
      }
      setModalVisible(false);
      fetchRules();
    } catch (e: any) {
      if (e.errorFields) return;
      message.error('保存失败');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteAlertRule(id);
      message.success('删除成功');
      fetchRules();
    } catch (e) {
      message.error('删除失败');
    }
  };

  const handleToggle = async (rule: AlertRule, enabled: boolean) => {
    try {
      await updateAlertRule(rule.id, { enabled });
      fetchRules();
    } catch (e) {
      message.error('操作失败');
    }
  };

  const ruleColumns = [
    {
      title: '规则名称',
      dataIndex: 'name',
      key: 'name',
      width: 180,
    },
    {
      title: '类型',
      dataIndex: 'type',
      key: 'type',
      width: 100,
      render: (type: string) => (
        <Tag color={type === 'error_rate' ? 'red' : 'orange'}>
          {type === 'error_rate' ? '异常率' : '延迟'}
        </Tag>
      ),
    },
    {
      title: '服务',
      dataIndex: 'serviceName',
      key: 'serviceName',
      width: 150,
      render: (s?: string) => s || '全部',
    },
    {
      title: '接口',
      dataIndex: 'operation',
      key: 'operation',
      width: 200,
      render: (o?: string) => o || '全部',
    },
    {
      title: '阈值',
      dataIndex: 'threshold',
      key: 'threshold',
      width: 120,
      render: (val: number, record: AlertRule) => (
        <span>
          {val}
          {record.type === 'error_rate' ? '%' : 'ms'}
        </span>
      ),
    },
    {
      title: '持续时间',
      dataIndex: 'duration',
      key: 'duration',
      width: 100,
      render: (val: number) => `${val}秒`,
    },
    {
      title: '通知方式',
      dataIndex: 'notificationType',
      key: 'notificationType',
      width: 100,
      render: (t: string) => {
        const map: Record<string, string> = {
          email: '邮件',
          webhook: 'Webhook',
          console: '控制台',
        };
        return map[t] || t;
      },
    },
    {
      title: '状态',
      dataIndex: 'enabled',
      key: 'enabled',
      width: 80,
      render: (enabled: boolean, record: AlertRule) => (
        <Switch
          checked={enabled}
          onChange={(val) => handleToggle(record, val)}
          size="small"
        />
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 120,
      render: (_: any, record: AlertRule) => (
        <Space size="small">
          <Button
            type="text"
            size="small"
            icon={<EditOutlined />}
            onClick={() => handleEdit(record)}
          >
            编辑
          </Button>
          <Popconfirm
            title="确定删除此规则？"
            onConfirm={() => handleDelete(record.id)}
            okText="确定"
            cancelText="取消"
          >
            <Button
              type="text"
              size="small"
              danger
              icon={<DeleteOutlined />}
            >
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const renderEvents = () => (
    <List
      loading={eventsLoading}
      dataSource={events}
      renderItem={(event) => (
        <List.Item
          style={{
            padding: 12,
            background: event.status === 'firing' ? '#fff1f0' : '#f6ffed',
            borderRadius: 4,
            marginBottom: 8,
          }}
        >
          <List.Item.Meta
            avatar={
              event.status === 'firing' ? (
                <Badge status="error" />
              ) : (
                <Badge status="success" />
              )
            }
            title={
              <Space>
                <span style={{ fontWeight: 'bold' }}>{event.ruleName}</span>
                <Tag color={event.type === 'error_rate' ? 'red' : 'orange'}>
                  {event.type === 'error_rate' ? '异常率' : '延迟'}
                </Tag>
                {event.serviceName && <Tag>{event.serviceName}</Tag>}
              </Space>
            }
            description={
              <div>
                <div>
                  阈值: {event.threshold}{event.type === 'error_rate' ? '%' : 'ms'} |
                  当前值: <strong style={{ color: event.status === 'firing' ? '#ff4d4f' : '#52c41a' }}>
                    {event.actualValue.toFixed(2)}{event.type === 'error_rate' ? '%' : 'ms'}
                  </strong>
                </div>
                <div style={{ color: '#999', fontSize: 12, marginTop: 4 }}>
                  开始: {dayjs(event.startTime).format('YYYY-MM-DD HH:mm:ss')}
                  {event.endTime && ` | 结束: ${dayjs(event.endTime).format('YYYY-MM-DD HH:mm:ss')}`}
                </div>
              </div>
            }
          />
          {event.status === 'firing' ? (
            <BellOutlined style={{ color: '#ff4d4f', fontSize: 20 }} />
          ) : (
            <CheckCircleOutlined style={{ color: '#52c41a', fontSize: 20 }} />
          )}
        </List.Item>
      )}
    />
  );

  return (
    <div>
      <Card
        tabList={[
          { key: 'rules', tab: '告警规则' },
          { key: 'events', tab: '告警事件' },
        ]}
        activeTabKey={activeTab}
        onTabChange={setActiveTab}
        extra={
          activeTab === 'rules' && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={handleAdd}
            >
              新建规则
            </Button>
          )
        }
      >
        {activeTab === 'rules' ? (
          <Table
            rowKey="id"
            columns={ruleColumns}
            dataSource={rules}
            loading={loading}
            pagination={{ pageSize: 10 }}
          />
        ) : (
          renderEvents()
        )}
      </Card>

      <Modal
        title={editingRule ? '编辑告警规则' : '新建告警规则'}
        open={modalVisible}
        onOk={handleSubmit}
        onCancel={() => setModalVisible(false)}
        width={600}
        destroyOnClose
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="name"
            label="规则名称"
            rules={[{ required: true, message: '请输入规则名称' }]}
          >
            <Input placeholder="例如：用户服务异常率告警" />
          </Form.Item>

          <Form.Item
            name="type"
            label="告警类型"
            rules={[{ required: true, message: '请选择告警类型' }]}
          >
            <Select onChange={(v) => setFormAlertType(v)}>
              <Option value="error_rate">异常率告警</Option>
              <Option value="latency">延迟告警</Option>
            </Select>
          </Form.Item>

          <Form.Item name="serviceName" label="服务名称（留空表示全部）">
            <Select allowClear showSearch>
              {services.map(s => (
                <Option key={s} value={s}>{s}</Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item name="operation" label="接口路径（留空表示全部）">
            <Input placeholder="例如：GET /api/users" />
          </Form.Item>

          <Space style={{ width: '100%' }}>
            <Form.Item
              name="threshold"
              label={`阈值${formAlertType === 'latency' ? '（毫秒ms）' : '（%）'}`}
              rules={[{ required: true, message: '请输入阈值' }]}
              style={{ flex: 1 }}
            >
              <InputNumber
                style={{ width: '100%' }}
                min={0}
                step={formAlertType === 'latency' ? 10 : 0.1}
                placeholder={formAlertType === 'latency' ? '例如：500（表示500毫秒）' : '例如：5（表示5%）'}
              />
            </Form.Item>
            <Form.Item
              name="duration"
              label="持续时间（秒）"
              rules={[{ required: true, message: '请输入持续时间' }]}
              style={{ flex: 1 }}
            >
              <InputNumber
                style={{ width: '100%' }}
                min={10}
                step={10}
                placeholder="例如：300（持续5分钟）"
              />
            </Form.Item>
          </Space>

          <Form.Item
            name="notificationType"
            label="通知方式"
            rules={[{ required: true, message: '请选择通知方式' }]}
          >
            <Select onChange={(v) => setFormNotifType(v)}>
              <Option value="console">控制台</Option>
              <Option value="email">邮件</Option>
              <Option value="webhook">Webhook</Option>
            </Select>
          </Form.Item>

          <Form.Item
            name="notificationTarget"
            label={
              formNotifType === 'email' ? '通知目标（收件人邮箱）' :
              formNotifType === 'webhook' ? '通知目标（Webhook URL）' :
              '通知目标'
            }
            rules={[{ required: true, message: '请输入通知目标' }]}
          >
            <Input
              placeholder={
                formNotifType === 'email' ? '多个邮箱用逗号分隔，例如：a@example.com,b@example.com' :
                formNotifType === 'webhook' ? '例如：https://example.com/webhook/alert' :
                'console'
              }
            />
          </Form.Item>

          <Form.Item name="enabled" label="启用" valuePropName="checked">
            <Switch />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}

export default AlertRules;
