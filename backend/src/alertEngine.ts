import { getAlertRules, createAlertEvent, getAlertEvents, updateAlertEventStatus, getLatencyTrend, getTopologyData } from './database';
import { AlertRule, AlertEvent } from './types';

const CHECK_INTERVAL = 60000;
const activeAlerts = new Map<string, AlertEvent>();

function sendNotification(rule: AlertRule, value: number, isFiring: boolean) {
  const message = isFiring
    ? `[ALERT] ${rule.name} - ${rule.type} threshold exceeded: ${value.toFixed(2)} > ${rule.threshold}`
    : `[RESOLVED] ${rule.name} - ${rule.type} back to normal: ${value.toFixed(2)} <= ${rule.threshold}`;

  console.log(`[${new Date().toISOString()}] ${message}`);

  if (rule.notificationType === 'webhook' && rule.notificationTarget) {
    try {
      fetch(rule.notificationTarget, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ruleName: rule.name,
          type: rule.type,
          status: isFiring ? 'firing' : 'resolved',
          threshold: rule.threshold,
          actualValue: value,
          serviceName: rule.serviceName,
          operation: rule.operation,
          timestamp: Date.now(),
        }),
      }).catch(() => {});
    } catch (e) {}
  }
}

function calculateErrorRate(serviceName?: string, operation?: string): number {
  const topology = getTopologyData(Date.now() / 1000 - 300, Date.now() / 1000);
  let totalCalls = 0;
  let totalErrors = 0;

  for (const node of topology.nodes) {
    if (serviceName && node.name !== serviceName) continue;
    totalCalls += node.callCount;
    totalErrors += node.errorCount;
  }

  if (totalCalls === 0) return 0;
  return (totalErrors / totalCalls) * 100;
}

function calculateP99Latency(serviceName?: string, operation?: string): number {
  const now = Math.floor(Date.now() / 1000);
  const trend = getLatencyTrend(serviceName, operation, now - 300, now, 300);
  if (trend.length === 0) return 0;
  return trend[trend.length - 1].p99;
}

export function checkAlerts() {
  const rules = getAlertRules().filter(r => r.enabled);

  for (const rule of rules) {
    let currentValue = 0;

    if (rule.type === 'error_rate') {
      currentValue = calculateErrorRate(rule.serviceName, rule.operation);
    } else if (rule.type === 'latency') {
      currentValue = calculateP99Latency(rule.serviceName, rule.operation);
    }

    const alertKey = rule.id;
    const existingAlert = activeAlerts.get(alertKey);

    if (currentValue > rule.threshold) {
      if (!existingAlert) {
        const newAlert: Omit<AlertEvent, 'id'> = {
          ruleId: rule.id,
          ruleName: rule.name,
          type: rule.type,
          serviceName: rule.serviceName,
          operation: rule.operation,
          threshold: rule.threshold,
          actualValue: currentValue,
          startTime: Date.now(),
          status: 'firing',
        };
        const created = createAlertEvent(newAlert);
        activeAlerts.set(alertKey, created);
        sendNotification(rule, currentValue, true);
      } else if (existingAlert.status === 'resolved') {
        const updated: Omit<AlertEvent, 'id'> = {
          ruleId: rule.id,
          ruleName: rule.name,
          type: rule.type,
          serviceName: rule.serviceName,
          operation: rule.operation,
          threshold: rule.threshold,
          actualValue: currentValue,
          startTime: Date.now(),
          status: 'firing',
        };
        const created = createAlertEvent(updated);
        activeAlerts.set(alertKey, created);
        sendNotification(rule, currentValue, true);
      }
    } else {
      if (existingAlert && existingAlert.status === 'firing') {
        updateAlertEventStatus(existingAlert.id, 'resolved', Date.now());
        activeAlerts.set(alertKey, { ...existingAlert, status: 'resolved', endTime: Date.now() });
        sendNotification(rule, currentValue, false);
      }
    }
  }
}

export function startAlertEngine() {
  setInterval(checkAlerts, CHECK_INTERVAL);
  console.log('[AlertEngine] Alert engine started');
}
