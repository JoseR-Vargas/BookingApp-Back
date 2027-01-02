// The API of the owner of the system (spec 25) over the in-memory adapters:
// the routes, the shape of the answers and the key that opens them.
import { Controller, Get, UseGuards } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AdminAuthGuard } from '../../../auth/admin-auth.guard';
import { configureApp } from '../../../main';
import { PlatformBusinessReader } from '../../application/platform-business-reader';
import { PLATFORM_CREDENTIALS } from '../../application/ports/platform-credentials.port';
import { AddBusinessUseCase } from '../../application/use-cases/add-business.use-case';
import { ResendBusinessInvitationUseCase } from '../../application/use-cases/resend-business-invitation.use-case';
import { DomainError } from '../../../shared/domain/domain-error';
import { AllowResumeUseCase } from '../../application/use-cases/allow-resume.use-case';
import { ChangeCountryUseCase } from '../../application/use-cases/change-country.use-case';
import { ChangePlanUseCase } from '../../application/use-cases/change-plan.use-case';
import { DeleteBusinessUseCase } from '../../application/use-cases/delete-business.use-case';
import { ExtendTrialUseCase } from '../../application/use-cases/extend-trial.use-case';
import { GetBusinessDetailUseCase } from '../../application/use-cases/get-business-detail.use-case';
import { GetPlatformMetricsUseCase } from '../../application/use-cases/get-platform-metrics.use-case';
import { ListBusinessesUseCase } from '../../application/use-cases/list-businesses.use-case';
import { ReactivateBusinessUseCase } from '../../application/use-cases/reactivate-business.use-case';
import { SuspendBusinessUseCase } from '../../application/use-cases/suspend-business.use-case';
import { EnvPlatformCredentials } from '../credentials/env-platform-credentials';
import { PlatformAccessGuard } from './platform-access.guard';
import { OWNER_SESSION_VERIFIER } from '../../application/ports/owner-session-verifier.port';
import { PlatformMetricsController } from './platform-metrics.controller';
import { PlatformTenantActionsController } from './platform-tenant-actions.controller';
import { PlatformTenantsController } from './platform-tenants.controller';
import {
  IN_TWO_DAYS,
  aSubscription,
  aTenant,
  buildPlatform,
} from '../../platform.testing';

/** A route of a business, to check that the platform key does not open it. */
@Controller('admin/probe')
@UseGuards(AdminAuthGuard)
class AdminProbeController {
  @Get()
  probe(): { ok: boolean } {
    return { ok: true };
  }
}

describe('the platform API (spec 25)', () => {
  let app: NestExpressApplication;
  let fakes: ReturnType<typeof buildPlatform>;

  let savedPlatformKey: string | undefined;

  beforeAll(() => {
    savedPlatformKey = process.env.PLATFORM_API_KEY;
    process.env.PLATFORM_API_KEY = 'platform-key-of-the-owner';
  });

  afterAll(() => {
    if (savedPlatformKey === undefined) delete process.env.PLATFORM_API_KEY;
    else process.env.PLATFORM_API_KEY = savedPlatformKey;
  });

  beforeEach(async () => {
    fakes = buildPlatform();
    const reader = new PlatformBusinessReader(
      fakes.tenants,
      fakes.subscriptions,
      fakes.usage,
      fakes.clock,
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [
        PlatformTenantsController,
        PlatformTenantActionsController,
        PlatformMetricsController,
        AdminProbeController,
      ],
      providers: [
        { provide: PLATFORM_CREDENTIALS, useClass: EnvPlatformCredentials },
        PlatformAccessGuard,
        {
          provide: OWNER_SESSION_VERIFIER,
          useValue: {
            isOwnerSession: (token: string | undefined) =>
              Promise.resolve(token === 'owner-token'),
          },
        },
        { provide: PlatformBusinessReader, useValue: reader },
        {
          provide: ListBusinessesUseCase,
          useValue: new ListBusinessesUseCase(reader),
        },
        {
          provide: GetBusinessDetailUseCase,
          useValue: new GetBusinessDetailUseCase(
            reader,
            fakes.usage,
            fakes.clock,
            fakes.invitations,
          ),
        },
        {
          provide: AddBusinessUseCase,
          useValue: new AddBusinessUseCase(
            fakes.invitations,
            reader,
            fakes.audit,
          ),
        },
        {
          provide: ResendBusinessInvitationUseCase,
          useValue: new ResendBusinessInvitationUseCase(
            reader,
            fakes.invitations,
            fakes.audit,
          ),
        },
        {
          provide: GetPlatformMetricsUseCase,
          useValue: new GetPlatformMetricsUseCase(
            reader,
            fakes.usage,
            fakes.metricsCache,
            fakes.clock,
          ),
        },
        {
          provide: ChangeCountryUseCase,
          useValue: new ChangeCountryUseCase(
            reader,
            fakes.bookingCounter,
            fakes.lifecycle,
            fakes.tenantCache,
            fakes.audit,
          ),
        },
        {
          provide: SuspendBusinessUseCase,
          useValue: new SuspendBusinessUseCase(
            reader,
            fakes.lifecycle,
            fakes.tenantCache,
            fakes.audit,
          ),
        },
        {
          provide: ReactivateBusinessUseCase,
          useValue: new ReactivateBusinessUseCase(
            reader,
            fakes.lifecycle,
            fakes.admin,
            fakes.tenantCache,
            fakes.audit,
            fakes.clock,
          ),
        },
        {
          provide: ExtendTrialUseCase,
          useValue: new ExtendTrialUseCase(
            reader,
            fakes.lifecycle,
            fakes.admin,
            fakes.tenantCache,
            fakes.audit,
            fakes.clock,
          ),
        },
        {
          provide: ChangePlanUseCase,
          useValue: new ChangePlanUseCase(
            reader,
            fakes.admin,
            fakes.audit,
            fakes.clock,
          ),
        },
        {
          provide: AllowResumeUseCase,
          useValue: new AllowResumeUseCase(reader, fakes.admin, fakes.audit),
        },
        {
          provide: DeleteBusinessUseCase,
          useValue: new DeleteBusinessUseCase(
            reader,
            fakes.eraser,
            fakes.tenantCache,
            fakes.audit,
          ),
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterEach(() => app.close());

  const http = () => request(app.getHttpServer() as never);
  const asOwner = (req: request.Test) =>
    req.set('x-platform-key', 'platform-key-of-the-owner');

  describe('the key', () => {
    it('opens the routes of the owner with the platform key', async () => {
      const res = await asOwner(http().get('/api/platform/tenants'));

      expect(res.status).toBe(200);
    });

    it('rejects a request without a key with 401', async () => {
      const res = await http().get('/api/platform/tenants');

      expect(res.status).toBe(401);
      expect((res.body as { message: string }).message).toBe(
        'Clave de plataforma inválida o ausente.',
      );
    });

    it('does not open the platform routes with a Bearer token', async () => {
      const res = await http()
        .get('/api/platform/tenants')
        .set('Authorization', 'Bearer admin-key-of-a-business');

      expect(res.status).toBe(401);
    });

    it('opens the routes with the session cookie of the owner account (spec 27)', async () => {
      const res = await http()
        .get('/api/platform/tenants')
        .set('Cookie', 'owner_session=owner-token');

      expect(res.status).toBe(200);
    });

    it('does not open them with a dead owner session, or with the cookie of a business', async () => {
      const dead = await http()
        .get('/api/platform/tenants')
        .set('Cookie', 'owner_session=other-token');
      const business = await http()
        .get('/api/platform/tenants')
        .set('Cookie', 'admin_session=owner-token');

      expect(dead.status).toBe(401);
      expect(business.status).toBe(401);
    });

    it('does not open the routes of a business with the platform key', async () => {
      const res = await http()
        .get('/api/admin/probe')
        .set('x-platform-key', 'platform-key-of-the-owner');

      expect(res.status).toBe(401);
    });

    it('does not open the routes of a business with the platform key as a Bearer token', async () => {
      const res = await http()
        .get('/api/admin/probe')
        .set('Authorization', 'Bearer platform-key-of-the-owner');

      expect(res.status).toBe(401);
    });
  });

  describe('GET /api/platform/tenants', () => {
    it('answers the signals of every business', async () => {
      fakes.tenants.rows = [
        aTenant({ id: 'id-sur', slug: 'sur', name: 'Barbería Sur' }),
        aTenant({
          id: 'id-norte',
          slug: 'norte',
          name: 'Norte',
          trialEndsAt: IN_TWO_DAYS,
        }),
      ];
      fakes.subscriptions.rows = [
        { tenantId: 'id-sur', subscription: aSubscription('pro') },
      ];
      fakes.usage.bookings.set('id-sur', 12);
      fakes.usage.lastUse.set('id-sur', new Date('2026-11-25T09:00:00.000Z'));

      const res = await asOwner(http().get('/api/platform/tenants'));

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        businesses: [
          {
            id: 'id-sur',
            slug: 'sur',
            name: 'Barbería Sur',
            country: 'UY',
            status: 'active',
            plan: { id: 'pro', name: 'Pro' },
            subscriptionStatus: 'active',
            trial: null,
            bookingsThisMonth: 12,
            storage: { usedBytes: 1024, quotaBytes: 52428800 },
            lastUseAt: '2026-11-25T09:00:00.000Z',
          },
          {
            id: 'id-norte',
            slug: 'norte',
            name: 'Norte',
            country: 'UY',
            status: 'active',
            plan: null,
            subscriptionStatus: null,
            trial: { endsAt: '2026-11-28T10:00:00.000Z', daysLeft: 2 },
            bookingsThisMonth: 0,
            storage: { usedBytes: 1024, quotaBytes: 52428800 },
            lastUseAt: null,
          },
        ],
      });
    });

    it('never answers the data of a client', async () => {
      fakes.tenants.rows = [aTenant()];

      const res = await asOwner(http().get('/api/platform/tenants'));

      expect(JSON.stringify(res.body)).not.toContain('client');
      expect(JSON.stringify(res.body)).not.toContain('phone');
      expect(JSON.stringify(res.body)).not.toContain('email');
    });
  });

  describe('GET /api/platform/tenants/:id', () => {
    it('answers the business with its breakdown', async () => {
      fakes.tenants.rows = [aTenant()];
      fakes.usage.breakdowns.set('id-sur', {
        professionals: [{ id: 'alex', bookings: 3 }],
        services: [{ id: 'corte', bookings: 3 }],
        locations: [{ id: 'principal', bookings: 3 }],
      });
      fakes.usage.catalog.set('id-sur', {
        professionals: 2,
        services: 4,
        locations: 1,
      });

      const res = await asOwner(http().get('/api/platform/tenants/id-sur'));

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        business: { id: 'id-sur', slug: 'sur' },
        breakdown: {
          professionals: [{ id: 'alex', bookings: 3 }],
          services: [{ id: 'corte', bookings: 3 }],
          locations: [{ id: 'principal', bookings: 3 }],
          catalog: { professionals: 2, services: 4, locations: 1 },
        },
        // A business the owner did not create has nothing pending (spec 51).
        invitation: { pending: false, expiresAt: null },
      });
    });

    it('answers the pending invitation of a business the owner created (spec 51)', async () => {
      fakes.tenants.rows = [aTenant()];
      fakes.invitations.statuses.set('id-sur', {
        pending: true,
        expiresAt: new Date('2026-12-03T10:00:00.000Z'),
      });

      const res = await asOwner(http().get('/api/platform/tenants/id-sur'));

      expect(res.status).toBe(200);
      expect((res.body as { invitation: unknown }).invitation).toEqual({
        pending: true,
        expiresAt: '2026-12-03T10:00:00.000Z',
      });
    });

    it('answers 404 for a business that does not exist', async () => {
      const res = await asOwner(http().get('/api/platform/tenants/nadie'));

      expect(res.status).toBe(404);
      expect((res.body as { message: string }).message).toBe(
        'Negocio no encontrado.',
      );
    });
  });

  describe('POST /api/platform/tenants (spec 51)', () => {
    const body = {
      businessName: 'Nuevo',
      adminName: 'Ana',
      email: 'ana@empresa.com',
      slug: 'nuevo',
      country: 'AR',
    };

    it('answers 401 without the session of the owner nor the platform key, and creates nothing', async () => {
      const res = await http().post('/api/platform/tenants').send(body);

      expect(res.status).toBe(401);
      expect((res.body as { message: string }).message).toBe(
        'Clave de plataforma inválida o ausente.',
      );
      expect(fakes.invitations.invited).toEqual([]);
    });

    it('answers 201 with the business, its invitation and whether the mail left, with the session of the owner', async () => {
      const res = await http()
        .post('/api/platform/tenants')
        .set('Cookie', 'owner_session=owner-token')
        .send({ ...body, password: 'a-long-password', planId: 'negocio' });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        business: {
          id: 'id-nuevo',
          slug: 'nuevo',
          name: 'Nuevo',
          country: 'AR',
          status: 'active',
          plan: null,
          subscriptionStatus: null,
          trial: { endsAt: '2026-12-17T10:00:00.000Z', daysLeft: 21 },
          bookingsThisMonth: 0,
          storage: { usedBytes: 1024, quotaBytes: 52428800 },
          lastUseAt: null,
        },
        invitation: { pending: true, expiresAt: '2026-12-03T10:00:00.000Z' },
        invitationSent: true,
      });
      // The password and the plan of the public signup are dropped.
      expect(fakes.invitations.invited).toEqual([body]);
    });

    it('opens with the platform key too, and says when the mail did not leave', async () => {
      fakes.invitations.sent = false;

      const res = await asOwner(http().post('/api/platform/tenants')).send(
        body,
      );

      expect(res.status).toBe(201);
      expect((res.body as { invitationSent: boolean }).invitationSent).toBe(
        false,
      );
    });

    it('answers the error of the invitation with its status and message', async () => {
      fakes.invitations.failWith = new DomainError(
        'conflict',
        'Ese correo ya usó la prueba gratis. Entra a tu negocio o elige un plan.',
      );

      const res = await asOwner(http().post('/api/platform/tenants')).send(
        body,
      );

      expect(res.status).toBe(409);
      expect((res.body as { message: string }).message).toBe(
        'Ese correo ya usó la prueba gratis. Entra a tu negocio o elige un plan.',
      );
    });

    it('answers 400 for a field that is not a text, like the public signup', async () => {
      const res = await asOwner(http().post('/api/platform/tenants')).send({
        ...body,
        email: { $ne: 'x' },
      });

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        statusCode: 400,
        message: 'Datos inválidos.',
        fields: ['email'],
      });
      expect(fakes.invitations.invited).toEqual([]);
    });
  });

  describe('PATCH /api/platform/tenants/:id/country (spec 60)', () => {
    const patch = () => http().patch('/api/platform/tenants/id-sur/country');

    it('answers the business with its new country', async () => {
      fakes.tenants.rows = [aTenant()];
      const res = await asOwner(patch()).send({ country: 'AR' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        business: { id: 'id-sur', country: 'AR' },
      });
    });

    it('answers 409 when it has bookings and 400 for an unknown country or no body', async () => {
      fakes.tenants.rows = [aTenant()];
      fakes.bookingCounter.counts.set('id-sur', 1);
      expect((await asOwner(patch()).send({ country: 'AR' })).status).toBe(409);
      expect((await asOwner(patch()).send({ country: 'BR' })).status).toBe(400);
      expect((await asOwner(patch())).status).toBe(400);
      expect(fakes.tenants.rows[0].country).toBe('UY');
    });

    it('answers 401 without the owner, even with the session of an admin', async () => {
      fakes.tenants.rows = [aTenant()];
      const res = await patch()
        .set('Cookie', 'admin_session=any')
        .send({ country: 'AR' });
      expect(res.status).toBe(401);
      expect(fakes.tenants.rows[0].country).toBe('UY');
    });
  });

  describe('POST /api/platform/tenants/:id/invitation (spec 51)', () => {
    it('answers 401 without the session of the owner nor the platform key', async () => {
      fakes.tenants.rows = [aTenant()];

      const res = await http().post('/api/platform/tenants/id-sur/invitation');

      expect(res.status).toBe(401);
      expect(fakes.invitations.resent).toEqual([]);
    });

    it('sends a new invitation and answers it', async () => {
      fakes.tenants.rows = [aTenant()];

      const res = await http()
        .post('/api/platform/tenants/id-sur/invitation')
        .set('Cookie', 'owner_session=owner-token');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        invitation: { pending: true, expiresAt: '2026-12-03T10:00:00.000Z' },
        invitationSent: true,
      });
      expect(fakes.invitations.resent).toEqual([
        { id: 'id-sur', slug: 'sur', name: 'Barbería Sur' },
      ]);
    });

    it('answers 404 for a business that does not exist', async () => {
      const res = await asOwner(
        http().post('/api/platform/tenants/nadie/invitation'),
      );

      expect(res.status).toBe(404);
      expect((res.body as { message: string }).message).toBe(
        'Negocio no encontrado.',
      );
    });
  });

  describe('GET /api/platform/metrics', () => {
    it('answers the metrics of the installation', async () => {
      fakes.tenants.rows = [
        aTenant({ id: 'id-sur' }),
        aTenant({ id: 'id-norte', slug: 'norte', trialEndsAt: IN_TWO_DAYS }),
      ];
      fakes.subscriptions.rows = [
        { tenantId: 'id-sur', subscription: aSubscription('pro') },
      ];
      fakes.usage.bookings.set('id-sur', 4);

      const res = await asOwner(http().get('/api/platform/metrics'));

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        businesses: { total: 2, active: 2, inTrial: 1, suspended: 0 },
        bookings: { today: 4, thisMonth: 4 },
        estimatedRevenueByPlan: [{ planId: 'pro', subscriptions: 1 }],
        generatedAt: '2026-11-26T10:00:00.000Z',
        expiresAt: '2026-11-26T10:01:00.000Z',
      });
    });
  });

  describe('the actions of the owner', () => {
    beforeEach(() => {
      fakes.tenants.rows = [
        aTenant({ id: 'id-sur', trialEndsAt: IN_TWO_DAYS }),
        aTenant({ id: 'id-norte', slug: 'norte' }),
      ];
    });

    it('suspends a business', async () => {
      const res = await asOwner(
        http().post('/api/platform/tenants/id-sur/suspend'),
      );

      expect(res.status).toBe(200);
      expect(
        (res.body as { business: { status: string } }).business.status,
      ).toBe('suspended');
    });

    it('refuses to suspend the only business that answers', async () => {
      fakes.tenants.rows = [aTenant({ id: 'id-sur' })];

      const res = await asOwner(
        http().post('/api/platform/tenants/id-sur/suspend'),
      );

      expect(res.status).toBe(409);
      expect((res.body as { message: string }).message).toBe(
        'No se puede suspender el único negocio activo del sistema.',
      );
    });

    it('reactivates a business', async () => {
      fakes.tenants.rows[0].status = 'suspended';

      const res = await asOwner(
        http().post('/api/platform/tenants/id-sur/reactivate'),
      );

      expect(res.status).toBe(200);
      expect(
        (res.body as { business: { status: string } }).business.status,
      ).toBe('active');
    });

    it('deletes a business when the slug is confirmed', async () => {
      fakes.tenants.rows = [
        aTenant({ id: 'id-sur', slug: 'sur' }),
        aTenant({ id: 'id-norte', slug: 'norte' }),
      ];

      const res = await asOwner(
        http()
          .delete('/api/platform/tenants/id-norte')
          .send({ confirm: 'norte' }),
      );

      expect(res.status).toBe(200);
      expect((res.body as { deleted: { slug: string } }).deleted.slug).toBe(
        'norte',
      );
      expect(fakes.eraser.calls).toEqual([{ tenantId: 'id-norte' }]);
    });

    it('refuses a deletion without the confirmation of the slug', async () => {
      fakes.tenants.rows = [
        aTenant({ id: 'id-sur', slug: 'sur' }),
        aTenant({ id: 'id-norte', slug: 'norte' }),
      ];

      const res = await asOwner(
        http()
          .delete('/api/platform/tenants/id-norte')
          .send({ confirm: 'sur' }),
      );

      expect(res.status).toBe(400);
      expect((res.body as { message: string }).message).toContain(
        'Confirmá la eliminación',
      );
      expect(fakes.eraser.calls).toEqual([]);
    });

    it('refuses to delete the business that answers when the request names none', async () => {
      fakes.tenants.rows = [
        aTenant({ id: 'id-main', slug: 'principal', isDefault: true }),
        aTenant({ id: 'id-norte', slug: 'norte' }),
      ];

      const res = await asOwner(
        http()
          .delete('/api/platform/tenants/id-main')
          .send({ confirm: 'principal' }),
      );

      expect(res.status).toBe(409);
      expect((res.body as { message: string }).message).toBe(
        'No se puede eliminar el negocio principal del sistema.',
      );
    });

    it('extends the trial of a business', async () => {
      const res = await asOwner(
        http().post('/api/platform/tenants/id-sur/trial').send({ days: 7 }),
      );

      expect(res.status).toBe(200);
      expect(
        (res.body as { business: { trial: { endsAt: string } } }).business.trial
          .endsAt,
      ).toBe('2026-12-05T10:00:00.000Z');
    });

    it('refuses days that are not a whole number of days in range', async () => {
      const res = await asOwner(
        http().post('/api/platform/tenants/id-sur/trial').send({ days: 0 }),
      );

      expect(res.status).toBe(400);
      expect((res.body as { message: string }).message).toBe(
        'Los días de la prueba deben ser un número entero entre 1 y 365.',
      );
    });

    describe('allowing another resume (spec 36)', () => {
      it('gives one more resume to the subscription of a business and leaves a trace', async () => {
        fakes.subscriptions.rows = [
          {
            tenantId: 'id-sur',
            subscription: aSubscription('pro', { resumesLeft: 0 }),
          },
        ];
        const res = await asOwner(
          http().post('/api/platform/tenants/id-sur/resume'),
        );
        expect(res.status).toBe(200);
        expect(fakes.subscriptions.rows[0].subscription.resumesLeft).toBe(1);
        expect(fakes.audit.entries[0]).toMatchObject({
          businessId: 'id-sur',
          action: 'allow-resume',
        });
      });

      it('adds to what was left, never replaces it', async () => {
        fakes.subscriptions.rows = [
          {
            tenantId: 'id-sur',
            subscription: aSubscription('pro', { resumesLeft: 1 }),
          },
        ];
        await asOwner(http().post('/api/platform/tenants/id-sur/resume'));
        expect(fakes.subscriptions.rows[0].subscription.resumesLeft).toBe(2);
      });

      it('answers 409 for a business with no subscription, and 404 for one that does not exist', async () => {
        fakes.subscriptions.rows = [];
        expect(
          (await asOwner(http().post('/api/platform/tenants/id-sur/resume')))
            .status,
        ).toBe(409);
        expect(
          (await asOwner(http().post('/api/platform/tenants/nope/resume')))
            .status,
        ).toBe(404);
      });

      it('is closed to whoever is not the owner of the system', async () => {
        const res = await http().post('/api/platform/tenants/id-sur/resume');
        expect([401, 403]).toContain(res.status);
      });
    });

    it('changes the plan of a business by hand', async () => {
      fakes.subscriptions.rows = [
        { tenantId: 'id-sur', subscription: aSubscription('gratis') },
      ];

      const res = await asOwner(
        http()
          .post('/api/platform/tenants/id-sur/plan')
          .send({ planId: 'pro' }),
      );

      expect(res.status).toBe(200);
      expect(
        (res.body as { business: { plan: { id: string } } }).business.plan.id,
      ).toBe('pro');
      expect(fakes.audit.entries[0]).toMatchObject({
        businessId: 'id-sur',
        action: 'change-plan',
        from: 'gratis',
        to: 'pro',
      });
    });

    it('refuses a plan that does not exist', async () => {
      const res = await asOwner(
        http()
          .post('/api/platform/tenants/id-sur/plan')
          .send({ planId: 'platino' }),
      );

      expect(res.status).toBe(400);
      expect((res.body as { message: string }).message).toBe(
        'El plan elegido no existe.',
      );
    });
  });
});
