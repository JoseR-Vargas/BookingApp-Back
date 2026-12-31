// The list and the detail of the businesses of the installation (spec 25).
// The owner of the system sees the signals of every business: never the data
// of a client.

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { respond } from '../../../shared/infrastructure/http/respond';
import { AddBusinessUseCase } from '../../application/use-cases/add-business.use-case';
import { GetBusinessDetailUseCase } from '../../application/use-cases/get-business-detail.use-case';
import { ListBusinessesUseCase } from '../../application/use-cases/list-businesses.use-case';
import { PlatformAccessGuard } from './platform-access.guard';
import { parseNewBusinessInput } from './new-business.input';
import {
  PlatformBusinessJson,
  PlatformInvitationJson,
  toBusinessJson,
  toDetailJson,
  toInvitationJson,
} from './platform.presenter';

@Controller('platform/tenants')
@UseGuards(PlatformAccessGuard)
export class PlatformTenantsController {
  constructor(
    private readonly list: ListBusinessesUseCase,
    private readonly detail: GetBusinessDetailUseCase,
    private readonly add: AddBusinessUseCase,
  ) {}

  /** Every business of the installation, with its signals. */
  @Get()
  async listBusinesses(): Promise<{ businesses: PlatformBusinessJson[] }> {
    const businesses = respond(await this.list.execute());
    return { businesses: businesses.map(toBusinessJson) };
  }

  /**
   * Adds a business (spec 51): the fields of the public signup without password nor plan. Its admin
   * is invited by email; a mail that does not leave undoes nothing (`invitationSent: false`).
   */
  @Post()
  @HttpCode(201)
  async addBusiness(@Body() body: unknown): Promise<{
    business: PlatformBusinessJson;
    invitation: PlatformInvitationJson;
    invitationSent: boolean;
  }> {
    const added = respond(await this.add.execute(parseNewBusinessInput(body)));
    return {
      business: toBusinessJson(added.business),
      invitation: toInvitationJson(added.invitation),
      invitationSent: added.invitationSent,
    };
  }

  /** One business, with the breakdown of its bookings and the invitation of its admin. */
  @Get(':id')
  async business(
    @Param('id') id: string,
  ): Promise<ReturnType<typeof toDetailJson>> {
    return toDetailJson(respond(await this.detail.execute(id)));
  }
}
