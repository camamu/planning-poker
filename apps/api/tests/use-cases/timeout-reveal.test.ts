import { describe, expect, it } from 'vitest';
import type { GameRepository, GameSummary } from '../../src/application/ports/GameRepository.js';
import { TimeoutReveal } from '../../src/application/use-cases/TimeoutReveal.js';
import { GameNotFoundError } from '../../src/application/use-cases/GameNotFoundError.js';
import type { Game } from '../../src/domain/game/Game.js';
import { GameId } from '../../src/domain/game/ids.js';
import { NOW } from './support/context.js';
import { FixedClock } from './support/FixedClock.js';
import { seedGameWithOpenRound } from './support/gameFixtures.js';

class SaveCountingRepository implements GameRepository {
  saves = 0;

  constructor(private readonly inner: GameRepository) {}

  findById(id: GameId): Promise<Game | undefined> {
    return this.inner.findById(id);
  }

  save(game: Game): Promise<void> {
    this.saves++;
    return this.inner.save(game);
  }

  listSummaries(): Promise<ReadonlyArray<GameSummary>> {
    return this.inner.listSummaries();
  }

  delete(id: GameId): Promise<void> {
    return this.inner.delete(id);
  }
}

describe('TimeoutReveal', () => {
  it('revela la ronda una vez cumplida la fecha límite, sin comprobar quién puede revelar', async () => {
    const seeded = await seedGameWithOpenRound({
      countdownSeconds: 45,
      whoCanReveal: 'FACILITATOR_ONLY',
    });

    const useCase = new TimeoutReveal(
      seeded.context.games,
      seeded.context.events,
      new FixedClock(new Date(NOW.getTime() + 45_000)),
    );
    await useCase.execute({ gameId: seeded.gameId, participantId: seeded.facilitatorId });

    const stored = await seeded.context.games.findById(GameId.of(seeded.gameId));
    expect(stored?.currentRound()?.isRevealed()).toBe(true);
  });

  it('no revela si todavía no se ha cumplido la fecha límite', async () => {
    const seeded = await seedGameWithOpenRound({ countdownSeconds: 45 });

    const useCase = new TimeoutReveal(
      seeded.context.games,
      seeded.context.events,
      new FixedClock(new Date(NOW.getTime() + 10_000)),
    );
    await useCase.execute({ gameId: seeded.gameId, participantId: seeded.facilitatorId });

    const stored = await seeded.context.games.findById(GameId.of(seeded.gameId));
    expect(stored?.currentRound()?.isRevealed()).toBe(false);
  });

  it('no guarda la partida si no hay nada que revelar, para no chocar con los demás clientes que lo piden a la vez', async () => {
    const seeded = await seedGameWithOpenRound({ countdownSeconds: 45 });
    const afterDeadline = new FixedClock(new Date(NOW.getTime() + 45_000));
    const games = new SaveCountingRepository(seeded.context.games);
    const useCase = new TimeoutReveal(games, seeded.context.events, afterDeadline);
    const command = { gameId: seeded.gameId, participantId: seeded.facilitatorId };

    await useCase.execute(command);
    await useCase.execute(command);

    expect(games.saves).toBe(1);
  });

  it('lanza GameNotFoundError si la partida no existe', async () => {
    const seeded = await seedGameWithOpenRound({ countdownSeconds: 45 });
    const useCase = new TimeoutReveal(
      seeded.context.games,
      seeded.context.events,
      seeded.context.clock,
    );

    await expect(
      useCase.execute({ gameId: 'inexistente', participantId: seeded.facilitatorId }),
    ).rejects.toThrow(GameNotFoundError);
  });
});
