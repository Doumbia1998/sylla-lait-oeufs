import { Body, Controller, Header, HttpCode, Inject, Injectable, Logger, Post, ServiceUnavailableException, StreamableFile, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ConnecteGuard } from '../auth/auth';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';
import { Config } from '../config';

export const voixSchema = z.object({
  /** Une phrase ou deux : l'écran découpe les longues réponses. */
  texte: z.string().trim().min(1).max(600),
  voix: z.enum(['homme1', 'homme2', 'femme1', 'femme2']),
});

/** Demande au service vocal (apps/voix) de lire un texte. L'écran utilise la voix du téléphone s'il ne répond pas. */
@Injectable()
export class VoixService {
  private readonly log = new Logger('Voix');

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  async lire(demande: z.infer<typeof voixSchema>): Promise<Buffer> {
    if (!this.config.VOIX_URL) throw new ServiceUnavailableException('Service vocal non installé');
    try {
      const r = await fetch(`${this.config.VOIX_URL}/voix`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(demande),
        signal: AbortSignal.timeout(30_000),
      });
      if (!r.ok) throw new Error(`réponse ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      this.log.warn(`Service vocal indisponible : ${e instanceof Error ? e.message : e}`);
      throw new ServiceUnavailableException('Voix indisponible');
    }
  }
}

@Controller('assistant/voix')
@UseGuards(ConnecteGuard)
export class VoixController {
  constructor(@Inject(VoixService) private readonly service: VoixService) {}

  @Post()
  @HttpCode(200)
  @Header('cache-control', 'no-store')
  async lire(@Body(new ZodPipe(voixSchema)) body: z.infer<typeof voixSchema>) {
    return new StreamableFile(await this.service.lire(body), { type: 'audio/mpeg' });
  }
}
