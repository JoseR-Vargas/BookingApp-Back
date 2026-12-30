import { Controller, Get, Header, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseInput } from '../../../shared/infrastructure/http/parse-input';
import { respond } from '../../../shared/infrastructure/http/respond';
import {
  GetManifestUseCase,
  WebManifest,
} from '../../application/use-cases/get-manifest.use-case';
import { APP_KINDS } from '../../domain/app-kind';

/** `?app=client` is the app of the clients, `?app=panel` (or nothing) the app of the panel (spec 50). */
const manifestQuerySchema = z.object({
  app: z.enum(APP_KINDS).default('panel'),
});

/**
 * The manifest that makes an app of a business installable (specs 37 and 50). Public: a phone asks for it
 * without a session. The business is the one named by `?tenant=`; a business that does not exist or does not
 * answer gets the 404 of the rest of what is public, before this runs. An unknown `?app=` gets a 400.
 */
@Controller('manifest')
export class ManifestController {
  constructor(private readonly getManifest: GetManifestUseCase) {}

  @Get()
  @Header('Content-Type', 'application/manifest+json; charset=utf-8')
  // The name and the logo can change: a short cache keeps a phone from asking at every opening.
  @Header('Cache-Control', 'public, max-age=300')
  async manifest(@Query() raw: unknown): Promise<WebManifest> {
    const { app } = parseInput(manifestQuerySchema, raw);
    return respond(await this.getManifest.execute(app));
  }
}
