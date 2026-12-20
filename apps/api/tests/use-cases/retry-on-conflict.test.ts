import { describe, expect, it } from 'vitest';
import { ConcurrentGameUpdateError } from '../../src/application/ports/GameRepository.js';
import { retryOnConflict } from '../../src/application/use-cases/retryOnConflict.js';
import { GameNotFoundError } from '../../src/application/use-cases/GameNotFoundError.js';
import { GameId } from '../../src/domain/game/ids.js';

const GAME_ID = GameId.of('game-1');

/** Falla con `failure` las primeras `failures` veces y después devuelve en qué intento acertó. */
function failingTimes(
  failures: number,
  failure: () => Error,
): { readonly attempt: () => Promise<number>; readonly calls: () => number } {
  let calls = 0;
  return {
    attempt: () => {
      calls++;
      return calls <= failures ? Promise.reject(failure()) : Promise.resolve(calls);
    },
    calls: () => calls,
  };
}

describe('retryOnConflict', () => {
  it('repite la acción desde el principio si otro guardado de la partida se le adelantó', async () => {
    const { attempt } = failingTimes(2, () => new ConcurrentGameUpdateError(GAME_ID));

    await expect(retryOnConflict(attempt)).resolves.toBe(3);
  });

  it('no repite la acción si el fallo no es un conflicto entre guardados', async () => {
    const { attempt, calls } = failingTimes(1, () => new GameNotFoundError(GAME_ID));

    await expect(retryOnConflict(attempt)).rejects.toThrow(GameNotFoundError);
    expect(calls()).toBe(1);
  });

  it('deja pasar el conflicto si sigue habiéndolo tras diez intentos', async () => {
    const { attempt, calls } = failingTimes(Infinity, () => new ConcurrentGameUpdateError(GAME_ID));

    await expect(retryOnConflict(attempt)).rejects.toThrow(ConcurrentGameUpdateError);
    expect(calls()).toBe(10);
  });
});
