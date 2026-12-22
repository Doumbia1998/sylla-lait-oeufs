import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';
import { VoixService, voixSchema } from '../src/assistant/voix';
import { Config } from '../src/config';

let serveur: Server | undefined;
afterEach(() => serveur?.close());

async function serviceAvec(statut: number, corps: string) {
  const recus: unknown[] = [];
  serveur = createServer(async (req, res) => {
    let t = '';
    for await (const c of req) t += c;
    recus.push(JSON.parse(t));
    res.writeHead(statut).end(corps);
  });
  await new Promise<void>((r) => serveur!.listen(0, '127.0.0.1', r));
  const VOIX_URL = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`;
  return { service: new VoixService({ VOIX_URL } as Config), recus };
}

describe('voix de l’assistant', () => {
  it('transmet le texte et la voix choisie, et renvoie le son', async () => {
    const { service, recus } = await serviceAvec(200, 'son');
    expect((await service.lire({ texte: 'Bonjour', voix: 'homme1' })).toString()).toBe('son');
    expect(recus).toEqual([{ texte: 'Bonjour', voix: 'homme1' }]);
  });

  it('répond « indisponible » si le service vocal est en panne ou absent', async () => {
    const { service } = await serviceAvec(500, '{}');
    await expect(service.lire({ texte: 'Bonjour', voix: 'femme1' })).rejects.toThrow(ServiceUnavailableException);
    await expect(new VoixService({} as Config).lire({ texte: 'Bonjour', voix: 'femme1' })).rejects.toThrow(ServiceUnavailableException);
  });

  it('refuse une voix inconnue ou un texte trop long', () => {
    expect(voixSchema.safeParse({ texte: 'Bonjour', voix: 'robot' }).success).toBe(false);
    expect(voixSchema.safeParse({ texte: 'a'.repeat(601), voix: 'homme1' }).success).toBe(false);
  });
});
