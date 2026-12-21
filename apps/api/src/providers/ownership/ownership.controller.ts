import {Body, Controller, Get, Param, ParseUUIDPipe, Post, Req} from '@nestjs/common';
import {ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiResponse, ApiTags} from '@nestjs/swagger';
import {CurrentUser} from '../../auth/access.decorators';
import type {Actor, ActorRequest} from '../../auth/access.guard';
import {HttpErrorDto} from '../../auth/auth.dto';
import {OwnershipService, SubmitOwnershipEvidenceDto} from './ownership.service';

@ApiTags('ownership evidence foundation')
@ApiBearerAuth()
@ApiResponse({status: 401, type: HttpErrorDto})
@ApiResponse({status: 403, type: HttpErrorDto})
@Controller('providers')
export class OwnershipController {
  constructor(private readonly ownership: OwnershipService) {}

  @Post('ownership-evidence')
  @ApiCreatedResponse()
  @ApiResponse({status: 409, type: HttpErrorDto})
  submit(
    @CurrentUser() actor: Actor,
    @Body() body: SubmitOwnershipEvidenceDto,
    @Req() req: ActorRequest,
  ) {
    return this.ownership.submitEvidence(actor, body, req.correlationId);
  }

  @Get(':providerId/ownership-evidence')
  @ApiOkResponse()
  list(
    @CurrentUser() actor: Actor,
    @Param('providerId', ParseUUIDPipe) providerId: string,
  ) {
    return this.ownership.listByProvider(actor, providerId);
  }
}
