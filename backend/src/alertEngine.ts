import { getAlertRules, createAlertEvent, getAlertEvents, updateAlertEventStatus, getLatencyTrend, getTopologyData } from './database';
import { AlertRule, AlertEvent } from './types';
import nodemailer from 'nodemailer';

const CHECK_INTERVAL = 60000;
const activeAlerts = new Map<string, AlertEvent>();

let mailTransporter: nodemailer.Transporter | null = null;

function getMailTransporter() {
  if (mailTransporter) return mailTransporter;
  const host = process.env.SMTP_HOST;
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM || user;

  if (!host || !user || !pass) {
    return null;
  }
  try {
    mailTransporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });
    console.log(`[Mailer] SMTP transporter configured: ${host}:${port}`);
    return mailTransporter;
  } catch (e) {
    console.error('[Mailer] Failed to configure SMTP:', e);
    return null;
  }
}

async function sendEmail(to: string, subject: string, body: string) {
  const transporter = getMailTransporter();
  if (!transporter) {
    console.log(`[Mailer][Skip] SMTP not configured. Would send to ${to}: ${subject}`);
    return false;
  }
  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  try {
    await transporter.sendMail({
      from,
      to,
      subject,
      html: body,
    });
    console.log(`[Mailer] Email sent to ${to}: ${subject}`);
    return true;
  } catch (e) {
    console.error(`[Mailer] Failed to send email to ${to}:`, e);
    return false;
  }
}

function sendNotification(rule: AlertRule, value: number, isFiring: boolean) {
  const statusText = isFiring ? '告警触发' : '告警恢复';
  const unit = rule.type === 'error_rate' ? '%' : 'ms';
  const message = `[${statusText}] ${rule.name} - ${rule.type} ${isFiring ? '超出阈值' : '已恢复'}: 当前 ${value.toFixed(2)}${unit}, 阈值 ${rule.threshold}${unit}`;

  console.log(`[${new Date().toISOString()}] ${message}`);

  const scope = [rule.serviceName, rule.operation].filter(Boolean).join(' / ');
  const emailBody = `
    <div style="font-family: Arial, sans-serif; max-width: 600px;">
      <h2 style="color: ${isFiring ? '#ff4d4f' : '#52c41a'};">
        ${isFiring ? '🚨 告警触发' : '✅ 告警恢复'}
      </h2>
      <table style="width: 100%; border-collapse: collapse;">
        <tr><td style="padding: 8px; border-bottom: 1px solid #eee; color: #666; width: 120px;">规则名称</td><td style="padding: 8px; border-bottom: 1px solid #eee;">${rule.name}</td></tr>
        <tr><td style="padding: 8px; border-bottom: 1px solid #eee; color: #666;">告警类型</td><td style="padding: 8px; border-bottom: 1px solid #eee;">${rule.type === 'error_rate' ? '异常率告警' : '延迟告警'}</td></tr>
        ${scope ? `<tr><td style="padding: 8px; border-bottom: 1px solid #eee; color: #666;">作用范围</td><td style="padding: 8px; border-bottom: 1px solid #eee;">${scope}</td></tr>` : ''}
        <tr><td style="padding: 8px; border-bottom: 1px solid #eee; color: #666;">阈值</td><td style="padding: 8px; border-bottom: 1px solid #eee;">${rule.threshold}${unit}</td></tr>
        <tr><td style="padding: 8px; border-bottom: 1px solid #eee; color: #666;">当前值</td><td style="padding: 8px; border-bottom: 1px solid #eee; font-weight: bold; color: ${isFiring ? '#ff4d4f' : '#52c41a'};">${value.toFixed(2)}${unit}</td></tr>
        <tr><td style="padding: 8px; border-bottom: 1px solid #eee; color: #666;">触发时间</td><td style="padding: 8px; border-bottom: 1px solid #eee;">${new Date().toLocaleString('zh-CN')}</td></tr>
      </table>
      <p style="color: #999; font-size: 12px; margin-top: 20px;">此邮件由微服务链路追踪平台自动发送，请勿直接回复。</p>
    </div>
  `;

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
          unit,
          timestamp: Date.now(),
        }),
      }).catch(() => {});
    } catch (e) {}
  } else if (rule.notificationType === 'email' && rule.notificationTarget) {
    sendEmail(
      rule.notificationTarget,
      `[${isFiring ? '告警' : '恢复'}] ${rule.name}`,
      emailBody
    );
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
  console.log('[AlertEngine] Alert engine started (checking every 60s)');
}
