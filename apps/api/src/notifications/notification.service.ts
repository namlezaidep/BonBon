import {ConflictException, ForbiddenException, Injectable, NotFoundException} from '@nestjs/common';
import type {Prisma} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {phoneCallGate} from '@bonbon/shared';
import type {Actor} from '../auth/access.guard';
import {AuditService} from '../audit/audit.module';
import {bookingTime} from '../bookings/booking-clock';
import {PrismaService} from '../database/prisma.module';
import {RolesService} from '../roles/roles.module';
import {nextEmailRetryPlan} from './notification-policy';

@Injectable()
export class NotificationService {
  constructor(
    private readonly db: PrismaService,
    private readonly roles: RolesService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Sends IN_APP and EMAIL independently (B1.54-B1.56).
   * Email failures NEVER block or roll back IN_APP delivery.
   */
  async notifyUser(
    tx: Prisma.TransactionClient,
    input: {
      accountId: string;
      eventType: string;
      resourceType: string;
      resourceId: string;
      subject: string;
      body: string;
      simulateEmailError?: string;
    },
  ) {
    const {now} = await bookingTime(tx);
    const inApp = await tx.notificationDelivery.create({
      data: {
        id: randomUUID(),
        accountId: input.accountId,
        channel: 'IN_APP',
        recipient: input.accountId,
        eventType: input.eventType,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        subject: input.subject,
        body: input.body,
        status: 'DELIVERED',
        attemptCount: 1,
        deliveredAt: now,
      },
    });

    const verifiedEmail = await tx.verifiedContact.findFirst({
      where: {accountId: input.accountId, kind: 'EMAIL', verifiedAt: {not: null}},
      orderBy: {verifiedAt: 'desc'},
    });

    let emailDelivery = null;
    if (verifiedEmail) {
      if (input.simulateEmailError) {
        const plan = nextEmailRetryPlan(1, now);
        emailDelivery = await tx.notificationDelivery.create({
          data: {
            id: randomUUID(),
            accountId: input.accountId,
            channel: 'EMAIL',
            recipient: verifiedEmail.normalized,
            eventType: input.eventType,
            resourceType: input.resourceType,
            resourceId: input.resourceId,
            subject: input.subject,
            body: input.body,
            status: plan.nextStatus,
            attemptCount: 1,
            nextRetryAt: plan.nextRetryAt,
            lastError: input.simulateEmailError,
            staffAlertedAt: plan.exhausted ? now : null,
          },
        });
      } else {
        emailDelivery = await tx.notificationDelivery.create({
          data: {
            id: randomUUID(),
            accountId: input.accountId,
            channel: 'EMAIL',
            recipient: verifiedEmail.normalized,
            eventType: input.eventType,
            resourceType: input.resourceType,
            resourceId: input.resourceId,
            subject: input.subject,
            body: input.body,
            status: 'DELIVERED',
            attemptCount: 1,
            deliveredAt: now,
          },
        });
      }
    }

    return {inApp, email: emailDelivery, deliveredProofId: inApp.id, deliveredAt: now};
  }

  /** Same IN_APP + EMAIL records as notifyUser, written in bulk for a responsible group. */
  async notifyGroup(
    tx: Prisma.TransactionClient,
    accountIds: readonly string[],
    input: {eventType: string; resourceType: string; resourceId: string; subject: string; body: string},
  ) {
    const ids = [...new Set(accountIds)];
    if (!ids.length) return 0;
    const {now} = await bookingTime(tx);
    const emails = await tx.verifiedContact.findMany({
      where: {accountId: {in: ids}, kind: 'EMAIL', verifiedAt: {not: null}},
      orderBy: {verifiedAt: 'desc'},
      distinct: ['accountId'],
      select: {accountId: true, normalized: true},
    });
    const sent = {...input, status: 'DELIVERED', attemptCount: 1, deliveredAt: now};
    await tx.notificationDelivery.createMany({data: [
      ...ids.map((accountId) => ({id: randomUUID(), accountId, channel: 'IN_APP', recipient: accountId, ...sent})),
      ...emails.map((row) => ({id: randomUUID(), accountId: row.accountId, channel: 'EMAIL', recipient: row.normalized, ...sent})),
    ]});
    return ids.length;
  }

  async recordEmailRetryFailure(notificationId: string, errorMessage: string) {
    return this.db.$transaction(async (tx) => {
      const {now} = await bookingTime(tx);
      const row = await tx.notificationDelivery.findUniqueOrThrow({where: {id: notificationId}});
      if (row.channel !== 'EMAIL' || row.status === 'DELIVERED' || row.status === 'FAILED') return row;
      const nextCount = row.attemptCount + 1;
      const plan = nextEmailRetryPlan(nextCount, now);
      return tx.notificationDelivery.update({
        where: {id: row.id},
        data: {
          attemptCount: nextCount,
          status: plan.nextStatus,
          nextRetryAt: plan.nextRetryAt,
          lastError: errorMessage,
          staffAlertedAt: plan.exhausted ? now : row.staffAlertedAt,
        },
      });
    });
  }

  async manualRetryEmail(
    actor: Actor,
    notificationId: string,
    reason: string,
    correlationId: string,
  ) {
    const roles = await this.roles.globalRoles(actor.accountId);
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (isIc || (!roles.includes('STAFF') && !roles.includes('ADMIN') && !roles.includes('FINANCE'))) {
      throw new ForbiddenException();
    }
    return this.db.$transaction(async (tx) => {
      const {now} = await bookingTime(tx);
      const existing = await tx.notificationDelivery.findUnique({where: {id: notificationId}});
      if (!existing || existing.channel !== 'EMAIL') throw new NotFoundException();
      // Only send to current verified email — never allow arbitrary address injection!
      const verifiedEmail = await tx.verifiedContact.findFirst({
        where: {accountId: existing.accountId, kind: 'EMAIL', verifiedAt: {not: null}},
        orderBy: {verifiedAt: 'desc'},
      });
      if (!verifiedEmail) throw new ConflictException();
      const updated = await tx.notificationDelivery.update({
        where: {id: existing.id},
        data: {
          recipient: verifiedEmail.normalized,
          status: 'DELIVERED',
          deliveredAt: now,
          nextRetryAt: null,
          manualRetryReason: reason.trim(),
          manualRetryBy: actor.accountId,
        },
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'notification_delivery',
        resourceId: existing.id,
        action: 'NOTIFICATION_EMAIL_MANUAL_RETRY',
        detail: {reason: reason.trim(), recipient: verifiedEmail.normalized},
      });
      return updated;
    });
  }

  async listPhoneAttempts(actor: Actor, accountId: string) {
    const roles = await this.roles.globalRoles(actor.accountId);
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (!isIc && !roles.includes('STAFF') && !roles.includes('ADMIN') && !roles.includes('FINANCE')) {
      throw new ForbiddenException();
    }
    const rows = await this.db.phoneContactAttempt.findMany({
      where: {accountId},
      orderBy: {attemptedAt: 'asc'},
    });
    const gate = phoneCallGate(
      rows.map((r) => ({at: r.attemptedAt.getTime(), actorId: r.actorId, outcome: r.outcome as 'REACHED' | 'NO_ANSWER' | 'FAILED'})),
      Date.now(),
    );
    return {
      gateStatus: gate,
      attempts: rows.map((r) => ({
        id: r.id,
        outcome: r.outcome,
        note: r.note,
        actorId: r.actorId,
        attemptedAt: r.attemptedAt,
        phoneMasked: r.phoneNumber.slice(0, 3) + '****' + r.phoneNumber.slice(-3),
      })),
    };
  }

  /**
   * Records a manual fallback phone call per B1.63-B1.65 (max 3 calls/24h, min 2h gap).
   */
  async recordPhoneAttempt(
    actor: Actor,
    input: {
      accountId: string;
      disputeId?: string;
      deductionId?: string;
      outcome: 'REACHED' | 'NO_ANSWER' | 'FAILED';
      note?: string;
    },
    correlationId: string,
  ) {
    const roles = await this.roles.globalRoles(actor.accountId);
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (isIc || (!roles.includes('STAFF') && !roles.includes('ADMIN'))) {
      throw new ForbiddenException();
    }
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM account WHERE id=${input.accountId}::uuid FOR UPDATE`;
      const verifiedPhone = await tx.verifiedContact.findFirst({
        where: {accountId: input.accountId, kind: 'PHONE', verifiedAt: {not: null}},
        orderBy: {verifiedAt: 'desc'},
      });
      if (!verifiedPhone) throw new ConflictException();
      const {now} = await bookingTime(tx);
      const history = await tx.phoneContactAttempt.findMany({
        where: {accountId: input.accountId},
        orderBy: {attemptedAt: 'asc'},
      });
      const gate = phoneCallGate(
        history.map((r) => ({
          at: r.attemptedAt.getTime(),
          actorId: r.actorId,
          outcome: r.outcome as 'REACHED' | 'NO_ANSWER' | 'FAILED',
        })),
        now.getTime(),
      );
      if (gate !== 'ALLOW') {
        throw new ConflictException();
      }
      const attempt = await tx.phoneContactAttempt.create({
        data: {
          id: randomUUID(),
          accountId: input.accountId,
          disputeId: input.disputeId ?? null,
          deductionId: input.deductionId ?? null,
          phoneNumber: verifiedPhone.normalized,
          actorId: actor.accountId,
          outcome: input.outcome,
          note: input.note?.trim() || null,
          attemptedAt: now,
        },
      });
      const nextGate = phoneCallGate(
        [
          ...history.map((r) => ({
            at: r.attemptedAt.getTime(),
            actorId: r.actorId,
            outcome: r.outcome as 'REACHED' | 'NO_ANSWER' | 'FAILED',
          })),
          {at: now.getTime(), actorId: actor.accountId, outcome: input.outcome},
        ],
        now.getTime(),
      );
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'phone_contact_attempt',
        resourceId: attempt.id,
        action: 'PHONE_FALLBACK_RECORDED',
        detail: {accountId: input.accountId, outcome: input.outcome, nextGateStatus: nextGate},
      });
      return {
        id: attempt.id,
        outcome: attempt.outcome,
        attemptedAt: attempt.attemptedAt,
        nextGateStatus: nextGate,
      };
    });
  }
}
