import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { DomainErrorFilter } from './shared/infrastructure/http/domain-error.filter';
import { remoteDatabaseWarning } from './shared/infrastructure/database-target';
import { allowedOrigins } from './shared/infrastructure/allowed-origins';

export async function createApp(): Promise<NestExpressApplication> {
  // rawBody: the WhatsApp webhook signature is computed over the raw bytes.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
  });
  configureApp(app);
  return app;
}

/** HTTP setup shared by the server and its tests: security headers, body parsing, prefix, CORS, domain errors. */
export function configureApp(app: NestExpressApplication): void {
  // Behind a proxy (Vercel) the application sees HTTP: without this, `request.secure` is false
  // (the session cookie would travel without `Secure`) and `request.ip` is the proxy's address
  // (the limits per IP would count every visitor as one).
  app.set('trust proxy', 1);

  // Security headers (spec 48): helmet's defaults, which also drop `x-powered-by`. The resource
  // policy is `cross-origin` because the front, on another origin, shows images served here.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

  // A 200 KB logo is ~270 KB in base64, above the 100kb default. Nest passes
  // the app's `rawBody` option to this parser, so the webhook keeps req.rawBody.
  app.useBodyParser('json', { limit: '1mb' });

  // Business-rule errors (src/shared) leave the app as the matching HTTP error.
  app.useGlobalFilters(new DomainErrorFilter());

  // Configurar prefijo global /api para todas las rutas excepto la raíz
  app.setGlobalPrefix('api', {
    exclude: ['/', '/health'],
  });

  // Configuración CORS más permisiva para producción
  const corsOptions = {
    // In production only the origins of the environment (the front of the project and its custom
    // domains); in development any origin, so the local front can talk to it.
    origin:
      process.env.NODE_ENV === 'production'
        ? allowedOrigins(process.env)
        : true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Accept',
      'X-Admin-Username',
      'X-Tenant',
      // The owner panel of the system (spec 25): it sends the platform key.
      'X-Platform-Key',
    ],
    exposedHeaders: ['Content-Type', 'Authorization'],
    preflightContinue: false,
    optionsSuccessStatus: 204,
  };

  app.enableCors(corsOptions);
}

async function bootstrap() {
  // A machine with the `.env` of production would run destructive actions on the real data.
  const warning = remoteDatabaseWarning(
    process.env.MONGO_URI,
    process.env.NODE_ENV,
  );
  if (warning) console.warn(`\n${warning}\n`);
  const app = await createApp();
  const port = process.env.PORT || 3000;
  await app.listen(port, '0.0.0.0');
}

if (require.main === module) {
  bootstrap().catch((error) => {
    console.error('Error fatal al iniciar la aplicación:', error);
    process.exit(1);
  });
}
