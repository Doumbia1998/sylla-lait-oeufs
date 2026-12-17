import { BadRequestException, PipeTransform } from '@nestjs/common';
import { ZodType } from 'zod';

/** Valide le corps d'une requête avec un schéma zod. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const r = this.schema.safeParse(value);
    if (!r.success) {
      throw new BadRequestException({
        message: `Données invalides : ${r.error.issues[0]?.message ?? 'vérifiez le formulaire'}`,
        erreurs: r.error.issues.map((i) => ({ champ: i.path.join('.'), message: i.message })),
      });
    }
    return r.data;
  }
}
