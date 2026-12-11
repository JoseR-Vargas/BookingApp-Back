import { Controller, Get, Header } from '@nestjs/common';
import { respond } from '../../../shared/infrastructure/http/respond';
import {
  GetManifestUseCase,
  WebManifest,
} from '../../application/use-cases/get-manifest.use-case';

/**
 * The manifest that makes the panel of a business installable (spec 37). Public: a phone asks for it
 * without a session. The business is the one named by `?tenant=`; a business that does not exist or does not
 * answer gets the 404 of the rest of what is public, before this runs.
 */
@Controller('manifest')
export class ManifestController {
  constructor(private readonly getManifest: GetManifestUseCase) {}

  @Get()
  @Header('Content-Type', 'application/manifest+json; charset=utf-8')
  // The name and the logo can change: a short cache keeps a phone from asking at every opening.
  @Header('Cache-Control', 'public, max-age=300')
  async manifest(): Promise<WebManifest> {
    return respond(await this.getManifest.execute());
  }
}
