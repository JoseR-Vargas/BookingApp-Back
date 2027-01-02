import { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { BRANDING_READER } from '../../application/ports/branding.reader';
import { BRANDING_WRITER } from '../../application/ports/branding.writer';
import * as request from 'supertest';
import { DEFAULT_COLORS } from '../../domain/branding';
import { Country } from '../../../shared/domain/country';
import { DomainErrorFilter } from '../../../shared/infrastructure/http/domain-error.filter';
import { InMemoryBrandingRepository } from '../persistence/in-memory/in-memory-branding.repository';
import {
  BRANDING_CONTROLLERS,
  bodyOf,
  inMemoryBrandingProviders,
} from './branding-http.testing';
import {
  adminAuthTestProviders,
  adminSessionCookie,
} from '../../../auth/admin-session.testing';

const LOGO_ERROR = 'El logo debe ser PNG, JPG o WebP de hasta 200 KB.';
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const image = (header: number[], size = 64): Buffer => {
  const bytes = Buffer.alloc(size);
  Buffer.from(header).copy(bytes);
  return bytes;
};

const dataUrl = (mime: string, bytes: Buffer) =>
  `data:${mime};base64,${bytes.toString('base64')}`;

const COLORS = {
  accent: '#3366ff',
  background: '#ffffff',
  text: '#1a1a1a',
  button: null,
};

/**
 * End-to-end over HTTP with every port bound to the in-memory adapter: guard,
 * routing, status codes. That the whole suite passes without a database or a
 * change to the use cases or the domain IS the database-swap proof.
 */
describe('Branding HTTP contract (swap proof: in-memory adapter bound)', () => {
  const auth: { Cookie?: string } = {};
  let app: INestApplication;
  let model: InMemoryBrandingRepository;
  let country: Country;

  const server = () => request(app.getHttpServer() as Server);

  beforeEach(async () => {
    model = new InMemoryBrandingRepository();
    country = 'UY';
    const moduleRef = await Test.createTestingModule({
      controllers: BRANDING_CONTROLLERS,
      providers: [
        ...adminAuthTestProviders(),
        ...inMemoryBrandingProviders(model, () => country),
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new DomainErrorFilter());
    app.setGlobalPrefix('api');
    await app.init();
    auth.Cookie = await adminSessionCookie(app);
  });

  afterEach(async () => {
    await app.close();
  });

  describe('public', () => {
    it('GET /api/branding answers the defaults without a session', async () => {
      const res = await server().get('/api/branding').expect(200);
      expect(res.body).toEqual({
        businessName: null,
        colors: DEFAULT_COLORS,
        logoUrl: null,
        homeTexts: {},
        heroImage: null,
        country: 'UY',
        currency: 'UYU',
      });
    });

    it('GET /api/branding answers the currency of the country of the business (spec 60)', async () => {
      country = 'AR';
      const res = await server().get('/api/branding').expect(200);
      expect(res.body).toMatchObject({ country: 'AR', currency: 'ARS' });
    });

    it('GET /api/branding/logo answers 404 without a logo', async () => {
      await server().get('/api/branding/logo').expect(404);
    });

    it('GET /api/branding/logo serves the bytes with their type and a public cache', async () => {
      const bytes = image(PNG, 128);
      const put = await server()
        .put('/api/admin/branding/logo')
        .set(auth)
        .send({ dataUrl: dataUrl('image/png', bytes) })
        .expect(200);

      const res = await server()
        .get(bodyOf(put).logoUrl!)
        .buffer(true)
        .parse((response, done) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(res.headers['content-type']).toBe('image/png');
      expect(res.headers['cache-control']).toMatch(/^public\b/);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(Buffer.compare(res.body as Buffer, bytes)).toBe(0);

      const branding = await server().get('/api/branding').expect(200);
      expect(bodyOf(branding).logoUrl).toBe(bodyOf(put).logoUrl);
    });
  });

  describe('home texts (SPEC 53)', () => {
    const put = (body: object) =>
      server().put('/api/admin/branding/home-texts').set(auth).send(body);

    it('saves what the admin wrote and publishes it, without the empty texts', async () => {
      const saved = await put({
        heroSubtitle: ' Canchas de pádel por hora ',
        heroTitle: '  ',
        unknown: 'x',
      }).expect(200);
      const homeTexts = { heroSubtitle: 'Canchas de pádel por hora' };
      expect(bodyOf(saved).homeTexts).toEqual(homeTexts);

      const read = await server().get('/api/branding').expect(200);
      expect(bodyOf(read).homeTexts).toEqual(homeTexts);
    });

    it('saves and publishes every text, cards included', async () => {
      const homeTexts = {
        heroEyebrow: 'Etiqueta',
        heroTitle: 'Título',
        heroSubtitle: 'Bajada',
        reserveButton: 'Reservar',
        servicesTitle: 'Servicios',
        servicesSubtitle: 'Lo que hacemos',
        servicesButton: 'Ver todo',
        footerTagline: 'Lema',
        cards: [
          { title: 'Uno', text: 'Primera' },
          { title: 'Dos', text: 'Segunda' },
          { title: 'Tres', text: 'Tercera' },
        ],
      };
      const saved = await put(homeTexts).expect(200);
      expect(bodyOf(saved).homeTexts).toEqual(homeTexts);
      const read = await server().get('/api/branding').expect(200);
      expect(bodyOf(read).homeTexts).toEqual(homeTexts);
    });

    it('replaces the whole object: a missing text goes back to the default', async () => {
      await put({ heroTitle: 'Uno', footerTagline: 'Dos' }).expect(200);
      const res = await put({ footerTagline: 'Dos' }).expect(200);
      expect(bodyOf(res).homeTexts).toEqual({ footerTagline: 'Dos' });
    });

    it('answers 400 naming the text that is too long, and saves nothing', async () => {
      const res = await put({ heroTitle: 'a'.repeat(61) }).expect(400);
      expect(bodyOf(res).message).toBe(
        '"Título" puede tener hasta 60 caracteres.',
      );
      expect(model.docs).toHaveLength(0);
    });

    it.each([
      [{ heroTitle: 5 }],
      [{ cards: 'x' }],
      [{ cards: [null] }],
      [{ cards: [{}, {}, {}, {}] }],
      [[]],
    ])('answers 400 to a wrong shape: %j', async (body) => {
      const res = await put(body).expect(400);
      expect(bodyOf(res).message).toBe(
        'Los textos de la portada no son válidos.',
      );
      expect(model.docs).toHaveLength(0);
    });
  });

  describe('hero photo (SPEC 61)', () => {
    const PATH = '/api/admin/branding/hero-image';
    const SETTINGS = { focus: { x: 20, y: 80 }, intensity: 'medium' };
    const photo = (bytes = image(PNG)) => ({
      dataUrl: dataUrl('image/png', bytes),
      ...SETTINGS,
    });
    const put = (body: object) => server().put(PATH).set(auth).send(body);

    it('saves the photo, publishes it and serves its bytes without a session', async () => {
      const bytes = image(PNG, 128);
      const saved = await put(photo(bytes)).expect(200);
      const hero = bodyOf(saved).heroImage!;
      expect(hero).toEqual({
        url: expect.stringMatching(
          /^\/api\/branding\/hero-image\?v=\d+$/,
        ) as string,
        ...SETTINGS,
      });
      const read = await server().get('/api/branding').expect(200);
      expect(bodyOf(read).heroImage).toEqual(hero);

      const file = await server().get(hero.url).buffer(true).expect(200);
      expect(file.headers['content-type']).toBe('image/png');
      expect(file.headers['cache-control']).toMatch(/^public\b/);
      expect(file.headers['x-content-type-options']).toBe('nosniff');
      expect(Buffer.compare(file.body as Buffer, bytes)).toBe(0);
    });

    it('changes the settings alone and keeps the URL', async () => {
      const first = bodyOf(await put(photo()).expect(200)).heroImage!;
      const settings = { focus: { x: 0, y: 0 }, intensity: 'strong' };
      const res = await put(settings).expect(200);
      expect(bodyOf(res).heroImage).toEqual({ url: first.url, ...settings });
    });

    it('answers 400 to the settings of a missing photo', async () => {
      const res = await put(SETTINGS).expect(400);
      expect(bodyOf(res).message).toBe('Primero carga una foto de fondo.');
      expect(model.docs).toHaveLength(0);
    });

    it.each([
      [
        'a fake type',
        { ...SETTINGS, dataUrl: dataUrl('image/jpeg', image(PNG)) },
      ],
      [
        'an SVG',
        {
          ...SETTINGS,
          dataUrl: dataUrl('image/svg+xml', Buffer.from('<svg/>')),
        },
      ],
      ['a null file', { ...SETTINGS, dataUrl: null }],
      ['a text', { ...SETTINGS, dataUrl: 'hola' }],
    ])('answers 400 to %s and keeps the saved photo', async (_case, body) => {
      const before = bodyOf(await put(photo()).expect(200)).heroImage;
      const res = await put(body).expect(400);
      expect(bodyOf(res).message).toBe(
        'La foto de fondo debe ser PNG, JPG o WebP de hasta 200 KB.',
      );
      const read = await server().get('/api/branding').expect(200);
      expect(bodyOf(read).heroImage).toEqual(before);
    });

    it.each([
      [{ ...photo(), intensity: 'full' }],
      [{ ...photo(), focus: { x: 101, y: 0 } }],
      [{ dataUrl: photo().dataUrl }],
      [[]],
    ])('answers 400 to wrong settings (case %#)', async (body) => {
      const res = await put(body).expect(400);
      expect(bodyOf(res).message).toBe(
        'El ajuste de la foto de fondo no es válido.',
      );
      expect(model.docs).toHaveLength(0);
    });

    it('DELETE removes it, and the file answers 404', async () => {
      await server().get('/api/branding/hero-image').expect(404);
      await put(photo()).expect(200);
      const res = await server().delete(PATH).set(auth).expect(200);
      expect(bodyOf(res).heroImage).toBeNull();
      await server().get('/api/branding/hero-image').expect(404);
    });

    it.each(['staff', 'viewer'] as const)(
      'answers 403 to the role %s',
      async (role) => {
        const Cookie = await adminSessionCookie(app, undefined, { role });
        await server().put(PATH).set({ Cookie }).send(photo()).expect(403);
        await server().delete(PATH).set({ Cookie }).expect(403);
        expect(model.docs).toHaveLength(0);
      },
    );
  });

  describe('admin', () => {
    const routes: ['put' | 'delete', string][] = [
      ['put', '/api/admin/branding'],
      ['put', '/api/admin/branding/logo'],
      ['put', '/api/admin/branding/home-texts'],
      ['delete', '/api/admin/branding/logo'],
      ['put', '/api/admin/branding/hero-image'],
      ['delete', '/api/admin/branding/hero-image'],
    ];

    it.each(routes)(
      '%s %s answers 401 without a session',
      async (method, path) => {
        await server()[method](path).expect(401);
        expect(model.docs).toHaveLength(0);
      },
    );

    it.each(routes)(
      '%s %s answers 401 to a Bearer token',
      async (method, path) => {
        await server()
          [method](path)
          .set('Authorization', 'Bearer nope')
          .send({ businessName: 'x', colors: COLORS })
          .expect(401);
        expect(model.docs).toHaveLength(0);
      },
    );

    it('PUT /api/admin/branding saves with and without button', async () => {
      const res = await server()
        .put('/api/admin/branding')
        .set(auth)
        .send({ businessName: '  Barbería Don Pepe ', colors: COLORS })
        .expect(200);
      expect(res.body).toEqual({
        businessName: 'Barbería Don Pepe',
        colors: COLORS,
        logoUrl: null,
        homeTexts: {},
        heroImage: null,
      });

      const withSecondary = await server()
        .put('/api/admin/branding')
        .set(auth)
        .send({
          businessName: 'Barbería Don Pepe',
          colors: { ...COLORS, accent: '#3366FF', button: '#0044CC' },
        })
        .expect(200);
      expect(bodyOf(withSecondary).colors).toEqual({
        ...COLORS,
        button: '#0044cc',
      });

      const read = await server().get('/api/branding').expect(200);
      expect(read.body).toEqual({
        ...bodyOf(withSecondary),
        country: 'UY',
        currency: 'UYU',
      });
    });

    it('a blank business name is saved as null', async () => {
      const res = await server()
        .put('/api/admin/branding')
        .set(auth)
        .send({ businessName: '   ', colors: COLORS })
        .expect(200);
      expect(bodyOf(res).businessName).toBeNull();
      expect(model.docs[0].businessName).toBeNull();
    });

    const invalid: [string, unknown, string][] = [
      [
        'missing accent',
        { colors: { background: '#ffffff', text: '#1a1a1a' } },
        'El color "Acento" es obligatorio.',
      ],
      [
        'missing background',
        { colors: { accent: '#3366ff', text: '#1a1a1a' } },
        'El color "Fondo" es obligatorio.',
      ],
      [
        'missing text',
        { colors: { accent: '#3366ff', background: '#ffffff' } },
        'El color "Texto" es obligatorio.',
      ],
      [
        'malformed color',
        { colors: { ...COLORS, accent: '#36f' } },
        'El color "Acento" debe tener el formato #rrggbb.',
      ],
      [
        'low text contrast',
        { colors: { ...COLORS, text: '#777777', background: '#888888' } },
        'El texto no contrasta lo suficiente con el fondo (mínimo 4.5:1).',
      ],
      [
        'low accent contrast',
        { colors: { ...COLORS, accent: '#eeeeee' } },
        'El acento no contrasta lo suficiente con el fondo (mínimo 3:1).',
      ],
      [
        'low button contrast',
        { colors: { ...COLORS, button: '#eeeeee' } },
        'El color de los botones no contrasta lo suficiente con el fondo (mínimo 2:1).',
      ],
      [
        'a 61-character name',
        { businessName: 'a'.repeat(61), colors: COLORS },
        'El nombre del negocio puede tener hasta 60 caracteres.',
      ],
    ];

    it.each(invalid)(
      'PUT /api/admin/branding rejects %s with 400 and stores nothing',
      async (_case, body, message) => {
        const res = await server()
          .put('/api/admin/branding')
          .set(auth)
          .send(body as object)
          .expect(400);
        expect(bodyOf(res).message).toBe(message);
        expect(model.docs).toHaveLength(0);
      },
    );

    // The 200 KB / 201 KB boundary needs the 1mb body limit of main.ts and is
    // covered in main.spec.ts.
    it('PUT /api/admin/branding/logo rejects SVG and a fake PNG with 400', async () => {
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
      for (const url of [
        dataUrl('image/svg+xml', svg),
        dataUrl('image/png', Buffer.from('not really a png')),
        dataUrl('image/jpeg', image(PNG)),
      ]) {
        const res = await server()
          .put('/api/admin/branding/logo')
          .set(auth)
          .send({ dataUrl: url })
          .expect(400);
        expect(bodyOf(res).message).toBe(LOGO_ERROR);
      }
      expect(model.docs).toHaveLength(0);
    });

    it('PUT then DELETE /api/admin/branding/logo', async () => {
      await server()
        .put('/api/admin/branding')
        .set(auth)
        .send({ businessName: 'Don Pepe', colors: COLORS })
        .expect(200);
      const put = await server()
        .put('/api/admin/branding/logo')
        .set(auth)
        .send({ dataUrl: dataUrl('image/png', image(PNG)) })
        .expect(200);
      expect(put.body).toMatchObject({
        businessName: 'Don Pepe',
        colors: COLORS,
      });
      expect(bodyOf(put).logoUrl).toMatch(/^\/api\/branding\/logo\?v=\d+$/);

      const del = await server()
        .delete('/api/admin/branding/logo')
        .set(auth)
        .expect(200);
      expect(del.body).toEqual({
        businessName: 'Don Pepe',
        colors: COLORS,
        logoUrl: null,
        homeTexts: {},
        heroImage: null,
      });
      await server().get('/api/branding/logo').expect(404);
    });
  });
});

/** An infrastructure failure (the database is down) is not a business failure. */
describe('Branding HTTP: infrastructure failures', () => {
  const auth: { Cookie?: string } = {};
  const down = () => {
    throw new Error('connection refused');
  };
  const brokenRepository = {
    find: down,
    saveBranding: down,
    saveLogo: down,
    deleteLogo: down,
  };
  let app: INestApplication;

  const server = () => request(app.getHttpServer() as Server);

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: BRANDING_CONTROLLERS,
      providers: [
        ...adminAuthTestProviders(),
        ...inMemoryBrandingProviders(new InMemoryBrandingRepository()),
        { provide: BRANDING_READER, useValue: brokenRepository },
        { provide: BRANDING_WRITER, useValue: brokenRepository },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useLogger(false);
    app.useGlobalFilters(new DomainErrorFilter());
    app.setGlobalPrefix('api');
    await app.init();
    auth.Cookie = await adminSessionCookie(app);
  });

  afterEach(async () => {
    await app.close();
  });

  const internalError = { statusCode: 500, message: 'Internal server error' };

  it('GET /api/branding answers 500 when the repository throws, never 400', async () => {
    const res = await server().get('/api/branding').expect(500);
    expect(res.body).toEqual(internalError);
  });

  it('GET /api/branding/logo answers 500, not 404, when the repository throws', async () => {
    const res = await server().get('/api/branding/logo').expect(500);
    expect(res.body).toEqual(internalError);
  });

  it.each([
    ['/api/admin/branding', { businessName: 'x', colors: COLORS }],
    ['/api/admin/branding/logo', { dataUrl: dataUrl('image/png', image(PNG)) }],
  ])('PUT %s answers 500 when the repository throws', async (path, body) => {
    const res = await server().put(path).set(auth).send(body).expect(500);
    expect(res.body).toEqual(internalError);
  });

  it('DELETE /api/admin/branding/logo answers 500 when the repository throws', async () => {
    const res = await server()
      .delete('/api/admin/branding/logo')
      .set(auth)
      .expect(500);
    expect(res.body).toEqual(internalError);
  });

  it('an invalid body is still a business failure (400) even when the repository is down', async () => {
    const res = await server()
      .put('/api/admin/branding')
      .set(auth)
      .send({ colors: {} })
      .expect(400);
    expect(bodyOf(res).message).toBe('El color "Acento" es obligatorio.');
  });
});
