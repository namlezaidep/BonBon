import {Module} from '@nestjs/common';
import {AuditModule} from '../audit/audit.module';
import {RolesModule} from '../roles/roles.module';
import {NotificationService} from './notification.service';

@Module({
  imports: [AuditModule, RolesModule],
  providers: [NotificationService],
  exports: [NotificationService],
})
export class NotificationsModule {}
