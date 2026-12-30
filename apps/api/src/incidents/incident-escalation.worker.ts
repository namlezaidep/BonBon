import {Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {randomUUID} from 'node:crypto';
import {AuditService} from '../audit/audit.module';
import {bookingTime, lockBookingVehicle} from '../bookings/booking-clock';
import {PrismaService} from '../database/prisma.module';
import {NotificationService} from '../notifications/notification.service';
import {IncidentAccess} from './incident-access';
import {needsEscalation, vietnamDate} from './incident-state';

@Injectable()
export class IncidentEscalationWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger(IncidentEscalationWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    private readonly db: PrismaService, private readonly config: ConfigService, private readonly access: IncidentAccess,
    private readonly notifications: NotificationService, private readonly audit: AuditService,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.runSweep().catch(() => this.log.error('Incident sweep failed')), 30_000);
    this.timer.unref();
  }
  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  async runSweep(ackMinutes = this.config.get<number>('INCIDENT_CRITICAL_ACK_MINUTES')) {
    if (this.running) return {escalated: 0, expired: 0};
    this.running = true;
    try {
      return {escalated: ackMinutes === undefined ? 0 : await this.escalate(ackMinutes), expired: await this.expirePolicies()};
    } finally {
      this.running = false;
    }
  }

  private async escalate(ackMinutes: number) {
    const waiting = await this.db.vehicleIncident.findMany({
      where: {status: 'REPORTED', severity: 'CRITICAL', escalatedAt: null, createdAt: {lte: new Date(Date.now() - ackMinutes * 60_000)}},
      orderBy: {createdAt: 'asc'}, take: 50, select: {id: true, vehicleId: true},
    });
    let count = 0;
    for (const {id, vehicleId} of waiting) {
      count += await this.db.$transaction(async (tx) => {
        await lockBookingVehicle(tx, vehicleId);
        await tx.$queryRaw`SELECT id FROM vehicle_incident WHERE id=${id}::uuid FOR UPDATE`;
        const incident = await tx.vehicleIncident.findUniqueOrThrow({where: {id}});
        const {now} = await bookingTime(tx);
        if (!needsEscalation(incident, ackMinutes, now)) return 0;
        await tx.vehicleIncident.update({where: {id}, data: {escalatedAt: now, version: {increment: 1}}});
        await this.access.record(tx, {
          incidentId: id, action: 'ESCALATED', role: 'SYSTEM', correlationId: randomUUID(), reason: 'Chưa được tiếp nhận trong thời gian cấu hình',
          detail: {ackMinutes},
        });
        await this.notifications.notifyGroup(tx, await this.access.staffAccounts(tx, ['STAFF', 'ADMIN']), {
          eventType: 'INCIDENT_ESCALATED', resourceType: 'vehicle_incident', resourceId: id,
          subject: `[Ưu tiên cao] Sự cố ${incident.incidentCode} chưa được tiếp nhận`, body: 'Sự cố CRITICAL đã quá thời gian tiếp nhận được cấu hình.',
        });
        return 1;
      });
    }
    return count;
  }

  private async expirePolicies() {
    const today = new Date(vietnamDate(new Date()));
    const due = await this.db.vehicleInsurancePolicy.findMany({
      where: {status: 'VERIFIED', expirationDate: {lt: today}}, take: 50, select: {id: true, version: true},
    });
    let count = 0;
    for (const {id, version} of due) {
      count += await this.db.$transaction(async (tx) => {
        const changed = await tx.vehicleInsurancePolicy.updateMany({
          where: {id, version, status: 'VERIFIED'}, data: {status: 'EXPIRED', version: {increment: 1}},
        });
        if (changed.count) await this.audit.record(tx, {
          correlationId: randomUUID(), resourceType: 'vehicle_insurance_policy', resourceId: id, action: 'INSURANCE_POLICY_EXPIRED',
        });
        return changed.count;
      });
    }
    return count;
  }
}
