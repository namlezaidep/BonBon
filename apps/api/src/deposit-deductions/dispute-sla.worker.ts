import {Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {AuditService} from '../audit/audit.module';
import {bookingTime} from '../bookings/booking-clock';
import {PrismaService} from '../database/prisma.module';
import {NotificationService} from '../notifications/notification.service';
import {canAutoFinalizeNoDispute, evaluateDisputeEscalation} from './deduction-dispute-state';

@Injectable()
export class DisputeSlaWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger(DisputeSlaWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    private readonly db: PrismaService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      void this.runSweep().catch(() => this.log.error('Dispute SLA sweep failed'));
    }, 30_000);
    this.timer.unref();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  async runSweep() {
    if (this.running) return {escalated: 0, overdue: 0, finalized: 0};
    this.running = true;
    let escalated = 0;
    let overdue = 0;
    let finalized = 0;
    try {
      const correlationId = randomUUID();

      // 1. Escalate overdue disputes (continuous 24/7 SLA: 48h -> +24h -> +24h -> SERIOUSLY_OVERDUE)
      const activeDisputes = await this.db.customerDispute.findMany({
        where: {status: {in: ['OPEN', 'UNDER_REVIEW', 'WAITING_FOR_EVIDENCE', 'ESCALATED']}},
        orderBy: {currentSlaDueAt: 'asc'},
        take: 50,
      });

      for (const seed of activeDisputes) {
        const result = await this.db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM customer_dispute WHERE id=${seed.id}::uuid FOR UPDATE`;
          const dispute = await tx.customerDispute.findUniqueOrThrow({where: {id: seed.id}});
          const {now} = await bookingTime(tx);
          const decision = evaluateDisputeEscalation({
            status: dispute.status,
            escalationLevel: dispute.escalationLevel,
            currentSlaDueAt: dispute.currentSlaDueAt,
            now,
          });
          if (decision.action === 'NONE') return 'NONE';

          if (decision.action === 'ESCALATE') {
            await tx.disputeEscalation.updateMany({
              where: {disputeId: dispute.id, level: dispute.escalationLevel, outcome: 'ACTIVE'},
              data: {outcome: 'ESCALATED', completedAt: now},
            });
            await tx.disputeEscalation.create({
              data: {
                id: randomUUID(),
                disputeId: dispute.id,
                level: decision.nextLevel,
                roleTier: decision.roleTier,
                slaHours: decision.slaHours,
                startedAt: now,
                dueAt: decision.dueAt,
                outcome: 'ACTIVE',
                reason: `SLA cấp ${dispute.escalationLevel} quá hạn — tự động chuyển cấp ${decision.nextLevel}`,
              },
            });
            await tx.customerDispute.update({
              where: {id: dispute.id},
              data: {
                status: 'ESCALATED',
                escalationLevel: decision.nextLevel,
                currentSlaDueAt: decision.dueAt,
              },
            });
            await tx.disputeEvent.create({
              data: {
                id: randomUUID(),
                disputeId: dispute.id,
                action: 'AUTO_ESCALATED_L' + decision.nextLevel,
                fromStatus: dispute.status,
                toStatus: 'ESCALATED',
                reason: `Chuyển cấp xử lý ${decision.roleTier}`,
                correlationId,
              },
            });
            await this.notifications.notifyUser(tx, {
              accountId: dispute.customerId,
              eventType: 'DISPUTE_ESCALATED',
              resourceType: 'customer_dispute',
              resourceId: dispute.id,
              subject: `Khiếu nại ${dispute.disputeCode} đã được chuyển cấp`,
              body: `Khiếu nại của bạn đã được chuyển lên cấp ${decision.nextLevel} (${decision.roleTier}). Tiền cọc đang tranh chấp vẫn được giữ an toàn.`,
            });
            await this.audit.record(tx, {
              correlationId,
              resourceType: 'customer_dispute',
              resourceId: dispute.id,
              action: 'DISPUTE_ESCALATED',
              detail: {level: decision.nextLevel, roleTier: decision.roleTier, dueAt: decision.dueAt},
            });
            return 'ESCALATED';
          }

          await tx.disputeEscalation.updateMany({
            where: {disputeId: dispute.id, level: 3, outcome: 'ACTIVE'},
            data: {outcome: 'OVERDUE', completedAt: now},
          });
          await tx.customerDispute.update({
            where: {id: dispute.id},
            data: {status: 'SERIOUSLY_OVERDUE'},
          });
          await tx.disputeEvent.create({
            data: {
              id: randomUUID(),
              disputeId: dispute.id,
              action: 'SERIOUSLY_OVERDUE',
              fromStatus: dispute.status,
              toStatus: 'SERIOUSLY_OVERDUE',
              reason: 'Quá hạn SLA cấp cao nhất (EXECUTIVE). KHÔNG tự động hoàn tiền.',
              correlationId,
            },
          });
          await this.audit.record(tx, {
            correlationId,
            resourceType: 'customer_dispute',
            resourceId: dispute.id,
            action: 'DISPUTE_SERIOUSLY_OVERDUE',
            detail: {escalationLevel: dispute.escalationLevel},
          });
          return 'OVERDUE';
        });
        if (result === 'ESCALATED') escalated++;
        if (result === 'OVERDUE') overdue++;
      }

      // 2. Finalize deductions after 24h ONLY when confirmed delivery evidence exists (B1.39-B1.40)
      const candidates = await this.db.depositDeduction.findMany({
        where: {
          status: {in: ['APPROVED', 'PARTIALLY_APPROVED']},
          notifiedAt: {not: null},
          notificationDeliveryId: {not: null},
          disputeDeadlineAt: {not: null},
        },
        take: 50,
      });

      for (const seed of candidates) {
        const done = await this.db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM deposit_deduction WHERE id=${seed.id}::uuid FOR UPDATE`;
          const ded = await tx.depositDeduction.findUniqueOrThrow({where: {id: seed.id}});
          const {now} = await bookingTime(tx);
          if (
            !canAutoFinalizeNoDispute({
              status: ded.status,
              notifiedAt: ded.notifiedAt,
              notificationDeliveryId: ded.notificationDeliveryId,
              disputeDeadlineAt: ded.disputeDeadlineAt,
              now,
            })
          ) {
            return false;
          }
          await tx.depositDeduction.update({
            where: {id: ded.id},
            data: {
              status: 'FINALIZED',
              finalizedAt: now,
              finalizedReason: 'DEADLINE_EXPIRED_NO_DISPUTE',
            },
          });
          await this.audit.record(tx, {
            correlationId,
            resourceType: 'deposit_deduction',
            resourceId: ded.id,
            action: 'DEDUCTION_FINALIZED_NO_DISPUTE',
            detail: {
              deductionCode: ded.deductionCode,
              notifiedAt: ded.notifiedAt,
              notificationDeliveryId: ded.notificationDeliveryId,
              disputeDeadlineAt: ded.disputeDeadlineAt,
            },
          });
          return true;
        });
        if (done) finalized++;
      }

      return {escalated, overdue, finalized};
    } finally {
      this.running = false;
    }
  }
}
