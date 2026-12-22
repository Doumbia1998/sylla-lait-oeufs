import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().default(3001),
  /** Mot de passe de l'espace gestion. */
  ADMIN_PASSWORD: z.string().min(8, 'ADMIN_PASSWORD doit faire au moins 8 caractères'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET doit faire au moins 32 caractères'),
  /** Fuseau horaire de l'entreprise (Bamako = UTC). */
  TZ_ENTREPRISE: z.string().default('Africa/Bamako'),
  /** Clé Claude pour l'assistant. Sans clé, l'assistant donne des réponses intégrées. */
  ANTHROPIC_API_KEY: z.string().optional().transform((v) => v || undefined),
  ASSISTANT_MODELE: z.string().default('claude-opus-5-5'),
  /** Service vocal de l'assistant (apps/voix). Sans lui, l'écran utilise la voix du téléphone. */
  VOIX_URL: z.string().optional().transform((v) => v || undefined),
  /** Adresse du site, envoyée avec les notifications (exigé par Apple et Google). */
  SITE_URL: z.string().url().default('https://syllaferme.com'),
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
