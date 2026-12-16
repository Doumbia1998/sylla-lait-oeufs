import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  Inject,
  Injectable,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { Config } from '../config';
import { CONFIG } from '../commun/tokens';
import { ZodPipe } from '../commun/zod.pipe';

const connexionSchema = z.object({ motDePasse: z.string().min(1) });

function egal(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  @Post('connexion')
  async connexion(@Body(new ZodPipe(connexionSchema)) body: z.infer<typeof connexionSchema>) {
    if (!egal(body.motDePasse, this.config.ADMIN_PASSWORD)) {
      throw new UnauthorizedException('Mot de passe incorrect');
    }
    const jeton = await this.jwt.signAsync({ role: 'admin' }, { expiresIn: '12h' });
    return { jeton };
  }
}

/** Protège les routes de l'espace gestion. */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(JwtService) private readonly jwt: JwtService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>();
    const [type, jeton] = (req.headers.authorization ?? '').split(' ');
    if (type !== 'Bearer' || !jeton) throw new UnauthorizedException('Connexion requise');
    try {
      const p = await this.jwt.verifyAsync<{ role?: string }>(jeton);
      if (p.role !== 'admin') throw new Error();
      return true;
    } catch {
      throw new UnauthorizedException('Session expirée, reconnectez-vous');
    }
  }
}
