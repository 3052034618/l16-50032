import { useState, useEffect } from 'react';
import { Layout, Menu, Badge } from 'antd';
import {
  LineChartOutlined,
  ClusterOutlined,
  AlertOutlined,
  DashboardOutlined,
} from '@ant-design/icons';
import { Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import TraceList from './pages/TraceList';
import TraceDetail from './pages/TraceDetail';
import Topology from './pages/Topology';
import LatencyTrend from './pages/LatencyTrend';
import AlertRules from './pages/AlertRules';
import { getAlertEvents } from './api';

const { Header, Sider, Content } = Layout;

function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const [firingAlerts, setFiringAlerts] = useState(0);

  useEffect(() => {
    const fetchFiringAlerts = async () => {
      try {
        const events = await getAlertEvents('firing');
        setFiringAlerts(events.length);
      } catch (e) {}
    };
    fetchFiringAlerts();
    const interval = setInterval(fetchFiringAlerts, 30000);
    return () => clearInterval(interval);
  }, []);

  const menuItems = [
    {
      key: '/traces',
      icon: <DashboardOutlined />,
      label: '调用链查询',
    },
    {
      key: '/topology',
      icon: <ClusterOutlined />,
      label: '服务拓扑',
    },
    {
      key: '/latency',
      icon: <LineChartOutlined />,
      label: '延迟趋势',
    },
    {
      key: '/alerts',
      icon: (
        <Badge count={firingAlerts} size="small">
          <AlertOutlined />
        </Badge>
      ),
      label: '告警管理',
    },
  ];

  const getSelectedKey = () => {
    if (location.pathname.startsWith('/trace/')) return '/traces';
    if (location.pathname.startsWith('/traces')) return '/traces';
    return location.pathname;
  };

  return (
    <Layout className="app-layout">
      <Header className="app-header">
        <div className="app-logo">
          <ClusterOutlined style={{ fontSize: 24 }} />
          微服务链路追踪平台
        </div>
      </Header>
      <Layout>
        <Sider width={200} theme="light">
          <Menu
            mode="inline"
            selectedKeys={[getSelectedKey()]}
            items={menuItems}
            onClick={({ key }) => navigate(key)}
            style={{ height: '100%', borderRight: 0 }}
          />
        </Sider>
        <Content className="app-content">
          <Routes>
            <Route path="/" element={<TraceList />} />
            <Route path="/traces" element={<TraceList />} />
            <Route path="/trace/:traceId" element={<TraceDetail />} />
            <Route path="/topology" element={<Topology />} />
            <Route path="/latency" element={<LatencyTrend />} />
            <Route path="/alerts" element={<AlertRules />} />
          </Routes>
        </Content>
      </Layout>
    </Layout>
  );
}

export default App;
