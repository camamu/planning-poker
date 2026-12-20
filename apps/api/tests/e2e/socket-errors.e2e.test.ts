import type { ServerEvent } from '@pp/contracts';
import { io as connectClient } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import type { Game } from '../../src/domain/game/Game.js';
import type { GameId } from '../../src/domain/game/ids.js';
import { SYSTEM_DECK_IDS } from '../../src/domain/deck/SavedDeck.js';
import { InMemoryGameRepository } from '../../src/infrastructure/persistence/in-memory/InMemoryGameRepository.js';
import { createGameOverHttp } from './support/httpClient.js';
import { once } from './support/socketEvents.js';
import { startTestServer } from './support/testServer.js';
import type { TestServer } from './support/testServer.js';

type EventOf<Type extends ServerEvent['type']> = Extract<ServerEvent, { type: Type }>;

/** Lee con normalidad hasta que el test lo «desenchufa», como una base de datos que se cae. */
class UnpluggableGameRepository extends InMemoryGameRepository {
  unplugged = false;

  override findById(id: GameId): Promise<Game | undefined> {
    return this.unplugged
      ? Promise.reject(new Error('La base de datos no responde.'))
      : super.findById(id);
  }
}

const sockets: Socket[] = [];

function connect(baseUrl: string): Socket {
  const socket = connectClient(baseUrl, { transports: ['websocket'] });
  sockets.push(socket);
  return socket;
}

describe('fallos inesperados en los comandos del socket', () => {
  let server: TestServer | undefined;

  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.disconnect();
    await server?.close();
  });

  it('se registran y se contestan con un error genérico, y el servidor sigue atendiendo', async () => {
    const games = new UnpluggableGameRepository();
    const logged: unknown[] = [];
    server = await startTestServer({ games, onSocketError: (error) => logged.push(error) });
    const created = await createGameOverHttp(server.baseUrl, {
      name: 'Sprint 42',
      deckId: SYSTEM_DECK_IDS.fibonacci.value,
      facilitatorName: 'Ada',
      settings: { autoReveal: false, whoCanReveal: 'ANYONE' },
    });
    const join = { gameId: created.gameId, participantId: created.facilitatorId };

    games.unplugged = true;
    const failing = connect(server.baseUrl);
    const rejected = once<{ type: 'error'; message: string }>(failing, 'error');
    failing.emit('join', join);

    expect((await rejected).message).toBe('No se pudo completar la acción. Inténtalo de nuevo.');
    expect(logged).toEqual([new Error('La base de datos no responde.')]);

    games.unplugged = false;
    const recovered = connect(server.baseUrl);
    const synced = once<EventOf<'state_sync'>>(recovered, 'state_sync');
    recovered.emit('join', join);
    expect((await synced).state.id).toBe(created.gameId);
  });
});
