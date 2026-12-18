import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PaymentRecord } from '../payments/payments.service';
import * as notificationTypes from './notification.types';
import {
  NOTIFICATION_LOG_REPOSITORY,
  NOTIFICATION_RECIPIENTS,
  PUSH_GATEWAY,
  SMS_GATEWAY,
} from './notification.tokens';

@Injectable()
export class NotificationsService
  implements notificationTypes.PaymentOutcomeNotificationPort
{
  private static readonly MAX_RETRIES = 3;
  private static readonly CLAIM_LEASE_MILLISECONDS = 30_000;
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(NOTIFICATION_LOG_REPOSITORY)
    private readonly logs: notificationTypes.NotificationLogRepositoryPort,
    @Inject(NOTIFICATION_RECIPIENTS)
    private readonly recipients: notificationTypes.NotificationRecipientPort,
    @Inject(SMS_GATEWAY)
    private readonly smsGateway: notificationTypes.SmsGatewayPort,
    @Inject(PUSH_GATEWAY)
    private readonly pushGateway: notificationTypes.PushGatewayPort,
  ) {}

  sendReceipt(payment: PaymentRecord): Promise<void> {
    return this.enqueueOutcome(payment, 'PAYMENT_COMPLETED');
  }

  sendRefundAlert(payment: PaymentRecord): Promise<void> {
    return this.enqueueOutcome(payment, 'PAYMENT_FAILED');
  }

  /** Called by the scheduler/worker; each log is claimed atomically to avoid duplicate sends. */
  async retryPending(limit = 100): Promise<number> {
    const now = new Date();
    const pending = await this.logs.claimDue(
      now,
      limit,
      NotificationsService.CLAIM_LEASE_MILLISECONDS,
    );
    for (const log of pending) await this.deliverClaimed(log);
    return pending.length;
  }

  private async enqueueOutcome(
    payment: PaymentRecord,
    eventType: notificationTypes.NotificationEventType,
  ): Promise<void> {
    const recipient = await this.recipients.findRecipient(payment.customerId);
    if (!recipient) {
      this.logger.warn(
        `No notification recipient for payment ${payment.transactionId}`,
      );
      return;
    }

    const content = this.renderMessage(payment, eventType);
    const channels: Array<{
      channel: notificationTypes.NotificationChannel;
      address?: string;
    }> = [
      { channel: 'SMS', address: recipient.phoneNumber },
      { channel: 'PUSH', address: recipient.pushToken },
    ];

    for (const { channel, address } of channels) {
      if (!address) {
        this.logger.warn(
          `${channel} recipient is missing for payment ${payment.transactionId}`,
        );
        continue;
      }
      const log = await this.logs.createPending(
        {
          idempotencyKey: `${eventType}:${payment.transactionId}:${channel}`,
          transactionId: payment.transactionId,
          customerId: payment.customerId,
          eventType,
          channel,
          recipient: address,
          content,
        },
        new Date(),
      );
      const claimed = await this.logs.claimById(
        log.notificationId,
        new Date(),
        NotificationsService.CLAIM_LEASE_MILLISECONDS,
      );
      if (claimed) await this.deliverClaimed(claimed);
    }
  }

  private async deliverClaimed(
    log: notificationTypes.NotificationLog,
  ): Promise<void> {
    try {
      if (log.channel === 'SMS') {
        await this.smsGateway.send(
          log.recipient,
          log.content,
          log.idempotencyKey,
        );
      } else {
        await this.pushGateway.send(
          log.recipient,
          log.content,
          log.idempotencyKey,
        );
      }
      await this.logs.markSent(log.notificationId, new Date());
    } catch (error) {
      const failedAt = new Date();
      const retryAt = new Date(
        failedAt.getTime() + this.retryDelayMilliseconds(log.retryCount),
      );
      const status = await this.logs.markFailed({
        notificationId: log.notificationId,
        failedAt,
        retryAt,
        maxRetries: NotificationsService.MAX_RETRIES,
        error:
          error instanceof Error
            ? error.message
            : 'Unknown notification provider error',
      });
      if (status === 'UNDELIVERED') {
        this.logger.warn(
          `Notification ${log.notificationId} marked undelivered`,
        );
      }
    }
  }

  private retryDelayMilliseconds(retryCount: number): number {
    // Exponential backoff: 1, 2, then 4 minutes between retries.
    return 60_000 * 2 ** retryCount;
  }

  private renderMessage(
    payment: PaymentRecord,
    eventType: notificationTypes.NotificationEventType,
  ): string {
    const status = eventType === 'PAYMENT_COMPLETED' ? 'Completed' : 'Failed';
    const failureReason = payment.reason ? ` Reason: ${payment.reason}.` : '';
    return `PayLink payment ${status}. Reference: ${payment.externalReference}. Amount: ${payment.totalAmount} EGP.${failureReason}`;
  }
}
