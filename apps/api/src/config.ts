import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().default(3001),
  /** Mot de passe de l'espace gestion. */
  ADMIN_PASSWORD: z.string().min(8, 'ADMIN_PASSWORD doit faire au moins 8 caractères'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET doit faire au moins 32 caractères'),
  /** Fuseau horaire de l'entreprise (Bamako = UTC). */
  TZ_ENTREPRISE: z.string().default('Africa/Bamako'),
});

export type Config = z.infer<typeof schema>;

export function lireConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = schema.safeParse(env);
  if (!r.success) {
    const msg = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configuration invalide :\n${msg}`);
  }
  return r.data;
}
