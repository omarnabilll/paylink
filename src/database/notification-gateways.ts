import { Injectable } from '@nestjs/common';
import { PushGatewayPort, SmsGatewayPort } from '../notifications/notification.types';

@Injectable()
export class HttpSmsGateway implements SmsGatewayPort {
  async send(phoneNumber: string, message: string, idempotencyKey: string): Promise<void> {
    const endpoint = process.env.SMS_GATEWAY_URL;
    const token = process.env.SMS_GATEWAY_TOKEN;
    if (!endpoint || !token) throw new Error('SMS gateway is not configured');
    const response = await fetch(endpoint, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': idempotencyKey }, body: JSON.stringify({ to: phoneNumber, message }), signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`SMS gateway returned HTTP ${response.status}`);
  }
}

@Injectable()
export class HttpPushGateway implements PushGatewayPort {
  async send(pushToken: string, message: string, idempotencyKey: string): Promise<void> {
    const endpoint = process.env.PUSH_GATEWAY_URL;
    const token = process.env.PUSH_GATEWAY_TOKEN;
    if (!endpoint || !token) throw new Error('Push gateway is not configured');
    const response = await fetch(endpoint, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': idempotencyKey }, body: JSON.stringify({ token: pushToken, message }), signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Push gateway returned HTTP ${response.status}`);
  }
}
