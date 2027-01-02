// ===== MÓDULO DE NEGOCIOS (TENANCY) =====
// The business a request belongs to: its rules, its repository and the scope
// the adapters read. The module is imported by the application module; the
// middleware is registered in `configureApp` (main.ts).

import {
  Injectable,
  MiddlewareConsumer,
  Module,
  NestModule,
  OnModuleInit,
  RequestMethod,
} from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  TENANT_CONTEXT,
  TENANT_SCOPE,
} from '../shared/application/tenant-context.port';
import { AsyncLocalStorageTenantContext } from '../shared/infrastructure/tenancy/async-local-storage-tenant-context';
import { CLOCK } from '../shared/application/clock.port';
import { SystemClock } from '../shared/infrastructure/system.clock';
import {
  TENANT_READER,
  TENANT_WRITER,
} from './application/ports/tenant.repository';
import { TENANT_DIRECTORY } from './application/ports/tenant-directory.port';
import {
  TENANT_REMINDERS_READER,
  TENANT_REMINDERS_WRITER,
} from './application/ports/tenant-reminders.port';
import { TENANT_BOOKING_COUNTER } from './application/ports/tenant-booking-counter.port';
import { TENANT_ERASER } from './application/ports/tenant-eraser.port';
import { TENANT_STORAGE_METER } from './application/ports/tenant-storage-meter.port';
import { TENANT_LIFECYCLE_WRITER } from './application/ports/tenant-lifecycle.port';
import { TENANT_EMAIL_VERIFIER } from './application/ports/tenant-email-verifier.port';
import { TENANT_CACHE_INVALIDATOR } from './application/ports/tenant-cache.port';
import { TENANT_STORAGE_STORE } from './application/ports/tenant-storage-store.port';
import { GetStorageStatusUseCase } from './application/use-cases/get-storage-status.use-case';
import { STORAGE_GATE } from '../shared/application/storage-gate.port';
import { TenancyStorageGate } from './infrastructure/tenancy-storage-gate';
import { MongoTenantStorageMeter } from './infrastructure/persistence/mongo/mongo-tenant-storage-meter';
import { GetCountryUseCase } from './application/use-cases/get-country.use-case';
import { GetEmailStatusUseCase } from './application/use-cases/get-email-status.use-case';
import { GetTrialStatusUseCase } from './application/use-cases/get-trial-status.use-case';
import { TenantService } from './application/tenant.service';
import { DefaultTenantScope } from './infrastructure/default-tenant.scope';
import { TenantMiddleware } from './infrastructure/http/tenant.middleware';
import { TenantMigration } from './infrastructure/migration/tenant-migration';
import {
  TenantRecord,
  TenantSchema,
} from './infrastructure/persistence/mongo/tenant.entity';
import { MongoTenantBookingCounter } from './infrastructure/persistence/mongo/mongo-tenant-booking-counter';
import { MongoTenantEraser } from './infrastructure/persistence/mongo/mongo-tenant-eraser';
import { MongoTenantRepository } from './infrastructure/persistence/mongo/mongo-tenant.repository';
import { MongoTenantDirectory } from './infrastructure/persistence/mongo/mongo-tenant-directory';
import { MongoTenantReminders } from './infrastructure/persistence/mongo/mongo-tenant-reminders';
import { MongoTenantLifecycle } from './infrastructure/persistence/mongo/mongo-tenant-lifecycle';

/**
 * The businesses come first: the migration creates the default one and stamps
 * the documents that existed before it. It runs in the tenancy module, which
 * Nest initializes before the modules that seed (spec 18).
 */
@Injectable()
class TenantBootstrap implements OnModuleInit {
  constructor(private readonly migration: TenantMigration) {}

  async onModuleInit(): Promise<void> {
    await this.migration.run();
  }
}

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: TenantRecord.name, schema: TenantSchema },
    ]),
  ],
  providers: [
    { provide: TENANT_READER, useClass: MongoTenantRepository },
    { provide: TENANT_WRITER, useClass: MongoTenantRepository },
    // The reminders of the business (spec 24) and the list of the businesses
    // the scheduler of the reminders walks.
    { provide: TENANT_REMINDERS_READER, useExisting: MongoTenantReminders },
    { provide: TENANT_REMINDERS_WRITER, useExisting: MongoTenantReminders },
    { provide: TENANT_DIRECTORY, useClass: MongoTenantDirectory },
    MongoTenantReminders,
    MongoTenantDirectory,
    { provide: TENANT_ERASER, useClass: MongoTenantEraser },
    { provide: TENANT_STORAGE_STORE, useClass: MongoTenantRepository },
    { provide: TENANT_STORAGE_METER, useClass: MongoTenantStorageMeter },
    { provide: STORAGE_GATE, useClass: TenancyStorageGate },
    { provide: TENANT_BOOKING_COUNTER, useClass: MongoTenantBookingCounter },
    // The manual changes of the owner of the system (spec 25).
    MongoTenantLifecycle,
    { provide: TENANT_LIFECYCLE_WRITER, useExisting: MongoTenantLifecycle },
    { provide: TENANT_CACHE_INVALIDATOR, useExisting: TenantService },
    { provide: TENANT_EMAIL_VERIFIER, useExisting: MongoTenantLifecycle },
    { provide: TENANT_SCOPE, useClass: AsyncLocalStorageTenantContext },
    { provide: TENANT_CONTEXT, useExisting: TENANT_SCOPE },
    { provide: CLOCK, useClass: SystemClock },
    TenantService,
    GetTrialStatusUseCase,
    GetEmailStatusUseCase,
    GetCountryUseCase,
    GetStorageStatusUseCase,
    TenantMiddleware,
    DefaultTenantScope,
    TenantMigration,
    TenantBootstrap,
  ],
  exports: [
    TENANT_READER,
    TENANT_WRITER,
    TENANT_DIRECTORY,
    TENANT_REMINDERS_READER,
    TENANT_REMINDERS_WRITER,
    TENANT_SCOPE,
    TENANT_CONTEXT,
    TENANT_ERASER,
    TENANT_LIFECYCLE_WRITER,
    TENANT_BOOKING_COUNTER,
    TENANT_CACHE_INVALIDATOR,
    TENANT_EMAIL_VERIFIER,
    TenantService,
    GetTrialStatusUseCase,
    GetEmailStatusUseCase,
    GetCountryUseCase,
    GetStorageStatusUseCase,
    STORAGE_GATE,
    TenantMiddleware,
    DefaultTenantScope,
    TenantMigration,
  ],
})
export class TenancyModule implements NestModule {
  /**
   * Every request belongs to a business (spec 18): the header names it and the
   * rest of the request runs inside its scope. Two routes are exempt: `POST
   * /api/signup` (spec 21: it creates the business and opens the scope itself)
   * and `POST /api/webhooks/payments` (spec 23: the event names the business).
   *
   * The panel of the owner of the system is exempt too (spec 25): it reads
   * across businesses, it has no business of its own and it must answer even
   * when the default business is suspended.
   */
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(TenantMiddleware)
      // The exclusions are compared with the URL of the request, so every path
      // carries the global prefix (`/api`); the second form covers an
      // application without it.
      //
      // The signup creates its business: it has none until then (spec 21).
      .exclude(
        { path: 'api/signup', method: RequestMethod.POST },
        { path: 'signup', method: RequestMethod.POST },
        // The gateway's webhook has no business header: the event names it (spec 23).
        { path: 'api/webhooks/payments', method: RequestMethod.POST },
        { path: 'webhooks/payments', method: RequestMethod.POST },
        // The panel of the owner of the system (spec 25).
        { path: 'api/platform/(.*)', method: RequestMethod.ALL },
        { path: 'api/platform', method: RequestMethod.ALL },
        { path: 'platform/(.*)', method: RequestMethod.ALL },
        { path: 'platform', method: RequestMethod.ALL },
        // The link of the email of confirmation opens before any business is in force (spec 34).
        { path: 'api/signup/verify', method: RequestMethod.GET },
        { path: 'signup/verify', method: RequestMethod.GET },
        // The countries the signup form offers (spec 60).
        { path: 'api/signup/countries', method: RequestMethod.GET },
        { path: 'signup/countries', method: RequestMethod.GET },
        // The daily check of the subscriptions, called by the scheduled job (spec 31).
        { path: 'api/billing/reconcile', method: RequestMethod.GET },
        { path: 'billing/reconcile', method: RequestMethod.GET },
        // The round of the reminders, called by the scheduled workflow (spec 46).
        { path: 'api/reminders/run', method: RequestMethod.GET },
        { path: 'reminders/run', method: RequestMethod.GET },
        // The plans and their prices, for the public site of the product (spec 29).
        { path: 'api/plans', method: RequestMethod.GET },
        { path: 'plans', method: RequestMethod.GET },
        // The sitemap of the product: it walks every business itself, each in its scope (spec 45).
        { path: 'api/seo/sitemap.xml', method: RequestMethod.GET },
        { path: 'seo/sitemap.xml', method: RequestMethod.GET },
        // The account of the owner of the system (spec 27).
        { path: 'api/owner/(.*)', method: RequestMethod.ALL },
        { path: 'api/owner', method: RequestMethod.ALL },
        { path: 'owner/(.*)', method: RequestMethod.ALL },
        { path: 'owner', method: RequestMethod.ALL },
      )
      .forRoutes('*');
  }
}
