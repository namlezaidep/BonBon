import {Module} from '@nestjs/common';
import {AuditModule} from '../audit/audit.module';
import {RolesModule} from '../roles/roles.module';
import {BranchService} from './business/branch.service';
import {
  BusinessController,
  InvitationsController,
  StaffBusinessVerificationController,
} from './business/business.controller';
import {BusinessService} from './business/business.service';
import {EmployeeService} from './business/employee.service';
import {HostController, StaffHostVerificationController} from './host/host.controller';
import {HostService} from './host/host.service';
import {OwnershipController} from './ownership/ownership.controller';
import {BranchTransferContractService, OwnershipService} from './ownership/ownership.service';
import {ProviderAccessService} from './provider-common';

@Module({
  imports: [AuditModule, RolesModule],
  controllers: [
    HostController,
    StaffHostVerificationController,
    BusinessController,
    InvitationsController,
    StaffBusinessVerificationController,
    OwnershipController,
  ],
  providers: [
    ProviderAccessService,
    HostService,
    BusinessService,
    BranchService,
    EmployeeService,
    OwnershipService,
    BranchTransferContractService,
  ],
  exports: [
    ProviderAccessService,
    OwnershipService,
    BranchTransferContractService,
  ],
})
export class ProvidersModule {}
