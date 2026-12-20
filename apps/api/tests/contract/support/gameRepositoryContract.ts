import { describe, expect, it } from 'vitest';
import type { EventPublisher } from '../../../src/application/ports/EventPublisher.js';
import { ConcurrentGameUpdateError } from '../../../src/application/ports/GameRepository.js';
import type { GameRepository } from '../../../src/application/ports/GameRepository.js';
import { CastVote } from '../../../src/application/use-cases/CastVote.js';
import { TimeoutReveal } from '../../../src/application/use-cases/TimeoutReveal.js';
import { CardValue } from '../../../src/domain/deck/CardValue.js';
import { Deck } from '../../../src/domain/deck/Deck.js';
import { DisplayName } from '../../../src/domain/game/DisplayName.js';
import { Game, NoOpenRoundError } from '../../../src/domain/game/Game.js';
import type { GameEvent } from '../../../src/domain/game/events/GameEvent.js';
import { GameName } from '../../../src/domain/game/GameName.js';
import { GameSettings } from '../../../src/domain/game/GameSettings.js';
import { Hat } from '../../../src/domain/game/Hat.js';
import { GameId, IssueId, ParticipantId, RoundId } from '../../../src/domain/game/ids.js';
import { Issue } from '../../../src/domain/game/Issue.js';
import { Participant } from '../../../src/domain/game/Participant.js';
import { Round } from '../../../src/domain/game/Round.js';

const NOW = new Date('2026-08-07T10:00:00Z');

function newGame(
  id: string,
  deck: Deck = Deck.fibonacci(),
  settings: GameSettings = GameSettings.of({ autoReveal: false, whoCanReveal: 'FACILITATOR_ONLY' }),
): { game: Game; facilitatorId: ParticipantId } {
  const facilitatorId = ParticipantId.of(`${id}-facilitator`);
  const game = Game.create(
    {
      id: GameId.of(id),
      name: GameName.of('Sprint 42'),
      deck,
      settings,
      facilitatorId,
      facilitatorName: DisplayName.of('Ada'),
    },
    NOW,
  );
  return { game, facilitatorId };
}

/** Una partida con varios votantes y una ronda abierta, ya guardada, para hacerles votar a la vez. */
async function seedVotingGame(
  repository: GameRepository,
  id: string,
  settings?: GameSettings,
): Promise<{ facilitatorId: ParticipantId; voterIds: ParticipantId[] }> {
  const { game, facilitatorId } = newGame(id, Deck.fibonacci(), settings);
  const voterIds = ['Bea', 'Carla', 'Dani', 'Eva', 'Fran'].map((name) =>
    ParticipantId.of(`${id}-${name}`),
  );
  for (const voterId of voterIds) {
    game.addParticipant(voterId, DisplayName.of(voterId.value), 'VOTER', NOW);
  }
  game.addIssue(IssueId.of(`${id}-issue`), 'Implementar login', NOW);
  game.startVotingRound(RoundId.of(`${id}-round`), IssueId.of(`${id}-issue`), NOW);
  await repository.save(game);
  return { facilitatorId, voterIds };
}

function recordingPublisher(): { events: EventPublisher; published: GameEvent[] } {
  const published: GameEvent[] = [];
  return {
    published,
    events: {
      publishAll: (events) => {
        published.push(...events);
        return Promise.resolve();
      },
    },
  };
}

function announcedVoters(published: ReadonlyArray<GameEvent>): string[] {
  return published.flatMap((event) =>
    event.type === 'VoteCast' ? [event.participantId.value] : [],
  );
}

/**
 * Suite compartida: se ejecuta contra InMemoryGameRepository y PostgresGameRepository con la
 * misma factoría de partidas, para que ambos adaptadores respeten el mismo contrato de
 * GameRepository. `makeRepository` crea un repositorio nuevo (y, para Postgres, con las tablas
 * ya vacías) en cada test.
 */
export function defineGameRepositoryContractTests(
  makeRepository: () => GameRepository | Promise<GameRepository>,
): void {
  describe('GameRepository', () => {
    it('devuelve undefined si la partida no existe', async () => {
      const repository = await makeRepository();
      await expect(repository.findById(GameId.of('inexistente'))).resolves.toBeUndefined();
    });

    it('guarda y recupera una partida con su facilitador', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-1');

      await repository.save(game);
      const reloaded = await repository.findById(GameId.of('game-1'));

      expect(reloaded?.currentName().value).toBe('Sprint 42');
      expect(reloaded?.allParticipants()).toHaveLength(1);
      expect(reloaded?.allParticipants()[0]?.id.equals(facilitatorId)).toBe(true);
      expect(reloaded?.canReveal(facilitatorId)).toBe(true);
    });

    it('save() sustituye la versión anterior de la misma partida', async () => {
      const repository = await makeRepository();
      const { game } = newGame('game-2');
      await repository.save(game);

      game.addIssue(IssueId.of('issue-1'), 'Implementar login', NOW);
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-2'));
      expect(reloaded?.findIssue(IssueId.of('issue-1'))).toBeDefined();
    });

    it('conserva los issues y su orden tras recargar', async () => {
      const repository = await makeRepository();
      const { game } = newGame('game-3');
      game.addIssue(IssueId.of('issue-1'), 'Primero', NOW);
      game.addIssue(IssueId.of('issue-2'), 'Segundo', NOW);
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-3'));
      expect(reloaded?.allIssues().map((issue) => issue.title)).toEqual(['Primero', 'Segundo']);
    });

    it('conserva la descripción y el enlace de las tareas importadas, y que otras no los tienen, tras recargar', async () => {
      const repository = await makeRepository();
      const { game } = newGame('game-import');
      game.importIssues(
        [
          {
            id: IssueId.of('issue-1'),
            title: 'ABC-123',
            description: 'Con OAuth',
            externalUrl: 'https://jira.test/browse/ABC-123',
          },
          { id: IssueId.of('issue-2'), title: 'Sin extras' },
        ],
        NOW,
      );
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-import'));
      const withLink = reloaded?.findIssue(IssueId.of('issue-1'));
      expect(withLink?.description).toBe('Con OAuth');
      expect(withLink?.externalUrl).toBe('https://jira.test/browse/ABC-123');
      const plain = reloaded?.findIssue(IssueId.of('issue-2'));
      expect(plain?.description).toBeUndefined();
      expect(plain?.externalUrl).toBeUndefined();
    });

    it('conserva el orden y el título de las tareas tras reordenarlas, editarlas y borrar una', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-issues-edit');
      game.addIssue(IssueId.of('issue-1'), 'Primero', NOW);
      game.addIssue(IssueId.of('issue-2'), 'Segundo', NOW);
      game.addIssue(IssueId.of('issue-3'), 'Tercero', NOW);
      game.addIssue(IssueId.of('issue-4'), 'Cuarto', NOW);
      await repository.save(game);

      const loaded = await repository.findById(GameId.of('game-issues-edit'));
      if (!loaded) throw new Error('la partida guardada no se ha podido recargar');
      loaded.reorderIssues(
        ['issue-3', 'issue-1', 'issue-4', 'issue-2'].map((id) => IssueId.of(id)),
        facilitatorId,
        NOW,
      );
      loaded.editIssue(
        IssueId.of('issue-1'),
        { title: 'Primero, corregido', description: 'Detalle', externalUrl: 'https://t/1' },
        facilitatorId,
        NOW,
      );
      loaded.removeIssue(IssueId.of('issue-4'), facilitatorId, NOW);
      await repository.save(loaded);

      const reloaded = await repository.findById(GameId.of('game-issues-edit'));
      expect(reloaded?.allIssues().map((issue) => issue.id.value)).toEqual([
        'issue-3',
        'issue-1',
        'issue-2',
      ]);
      const edited = reloaded?.findIssue(IssueId.of('issue-1'));
      expect(edited?.title).toBe('Primero, corregido');
      expect(edited?.description).toBe('Detalle');
      expect(edited?.externalUrl).toBe('https://t/1');
    });

    it('conserva los votos de una ronda abierta sin revelar, sin exponerlos como revelados', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-4');
      game.addIssue(IssueId.of('issue-1'), 'Implementar login', NOW);
      game.startVotingRound(RoundId.of('round-1'), IssueId.of('issue-1'), NOW);
      game.castVote(facilitatorId, CardValue.of('5'), NOW);
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-4'));
      const round = reloaded?.currentRound();

      expect(round?.isOpen()).toBe(true);
      expect(round?.hasVoted(facilitatorId)).toBe(true);
      expect(() => round?.revealedVotes()).toThrow();
    });

    it('conserva el resultado de una ronda revelada tras recargar', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-5');
      const voterId = ParticipantId.of('game-5-voter');
      game.addParticipant(voterId, DisplayName.of('Bea'), 'VOTER', NOW);
      game.addIssue(IssueId.of('issue-1'), 'Implementar login', NOW);
      game.startVotingRound(RoundId.of('round-1'), IssueId.of('issue-1'), NOW);
      game.castVote(facilitatorId, CardValue.of('5'), NOW);
      game.castVote(voterId, CardValue.of('5'), NOW);
      game.reveal(facilitatorId, NOW);
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-5'));
      const round = reloaded?.currentRound();

      expect(round?.isRevealed()).toBe(true);
      expect(round?.currentRevealedAt()).toEqual(NOW);
      expect(round?.revealedResult().isUnanimous).toBe(true);
      expect(round?.revealedResult().average).toBe(5);
    });

    it('conserva la estimación final de una issue cerrada tras recargar', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-6');
      game.addIssue(IssueId.of('issue-1'), 'Implementar login', NOW);
      game.startVotingRound(RoundId.of('round-1'), IssueId.of('issue-1'), NOW);
      game.castVote(facilitatorId, CardValue.of('8'), NOW);
      game.reveal(facilitatorId, NOW);
      game.setFinalEstimate(CardValue.of('8'), facilitatorId, NOW);
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-6'));
      const issue = reloaded?.findIssue(IssueId.of('issue-1'));

      expect(issue?.currentStatus()).toBe('ESTIMATED');
      expect(issue?.currentFinalEstimate()?.raw).toBe('8');
      expect(reloaded?.currentRound()?.currentStatus()).toBe('CLOSED');
    });

    it('conserva una baraja de tallas (sin cartas numéricas) tras recargar', async () => {
      const repository = await makeRepository();
      const { game } = newGame('game-7', Deck.tshirt());
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-7'));
      expect(reloaded?.currentDeck().contains(CardValue.of('M'))).toBe(true);
      expect(reloaded?.currentDeck().contains(CardValue.of('5'))).toBe(false);
    });

    it('save() persiste la baraja nueva tras cambiarla en una partida ya guardada', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-deck-change');
      await repository.save(game);

      game.changeDeck(Deck.tshirt(), facilitatorId, NOW);
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-deck-change'));
      expect(reloaded?.currentDeck().contains(CardValue.of('M'))).toBe(true);
      expect(reloaded?.currentDeck().contains(CardValue.of('5'))).toBe(false);
    });

    it('conserva whoCanReveal y namedRevealers tras recargar', async () => {
      const repository = await makeRepository();
      const namedRevealer = ParticipantId.of('game-8-named');
      const game = Game.create(
        {
          id: GameId.of('game-8'),
          name: GameName.of('Sprint 42'),
          deck: Deck.fibonacci(),
          settings: GameSettings.of({
            autoReveal: true,
            whoCanReveal: 'NAMED_LIST',
            namedRevealers: [namedRevealer],
          }),
          facilitatorId: ParticipantId.of('game-8-facilitator'),
          facilitatorName: DisplayName.of('Ada'),
        },
        NOW,
      );
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-8'));
      expect(reloaded?.currentSettings().autoReveal).toBe(true);
      expect(reloaded?.currentSettings().whoCanReveal).toBe('NAMED_LIST');
      expect(
        reloaded?.currentSettings().namedRevealers.some((id) => id.equals(namedRevealer)),
      ).toBe(true);
    });

    it('conserva los ajustes del bloque 6 (allowVoteChange, celebrate, throwEmojis, countdownSeconds, revealOnTimeout) tras recargar', async () => {
      const repository = await makeRepository();
      const game = Game.create(
        {
          id: GameId.of('game-9'),
          name: GameName.of('Sprint 42'),
          deck: Deck.fibonacci(),
          settings: GameSettings.of({
            autoReveal: false,
            whoCanReveal: 'DEALER',
            allowVoteChange: false,
            celebrate: false,
            throwEmojis: true,
            countdownSeconds: 90,
            revealOnTimeout: true,
          }),
          facilitatorId: ParticipantId.of('game-9-facilitator'),
          facilitatorName: DisplayName.of('Ada'),
        },
        NOW,
      );
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-9'));
      const settings = reloaded?.currentSettings();
      expect(settings?.whoCanReveal).toBe('DEALER');
      expect(settings?.allowVoteChange).toBe(false);
      expect(settings?.celebrate).toBe(false);
      expect(settings?.throwEmojis).toBe(true);
      expect(settings?.countdownSeconds).toBe(90);
      expect(settings?.revealOnTimeout).toBe(true);
    });

    it('conserva el ajuste «Nevada» (snow) tras recargar', async () => {
      const repository = await makeRepository();
      const game = Game.create(
        {
          id: GameId.of('game-snow'),
          name: GameName.of('Sprint 42'),
          deck: Deck.fibonacci(),
          settings: GameSettings.of({ autoReveal: false, whoCanReveal: 'ANYONE', snow: false }),
          facilitatorId: ParticipantId.of('game-snow-facilitator'),
          facilitatorName: DisplayName.of('Ada'),
        },
        NOW,
      );
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-snow'));
      expect(reloaded?.currentSettings().snow).toBe(false);
    });

    it('conserva el orden de entrada de los participantes tras recargar (base de Game.currentDealer())', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-10');
      const secondVoterId = ParticipantId.of('game-10-second-voter');
      const thirdVoterId = ParticipantId.of('game-10-third-voter');
      game.addParticipant(secondVoterId, DisplayName.of('Bea'), 'VOTER', NOW);
      game.addParticipant(thirdVoterId, DisplayName.of('Cleo'), 'VOTER', NOW);
      game.addIssue(IssueId.of('issue-1'), 'Implementar login', NOW);
      game.startVotingRound(RoundId.of('round-1'), IssueId.of('issue-1'), NOW);
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-10'));
      expect(reloaded?.currentDealer()?.equals(facilitatorId)).toBe(true);
    });

    it('conserva que un participante salió y sus votos de rondas reveladas tras recargar', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-12');
      const anaId = ParticipantId.of('game-12-ana');
      game.addParticipant(anaId, DisplayName.of('Ana'), 'VOTER', NOW);
      game.addIssue(IssueId.of('issue-1'), 'Implementar login', NOW);
      game.startVotingRound(RoundId.of('round-1'), IssueId.of('issue-1'), NOW);
      game.castVote(anaId, CardValue.of('5'), NOW);
      game.reveal(facilitatorId, NOW);
      game.removeParticipant(anaId, anaId, NOW);
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-12'));
      expect(reloaded?.hasParticipantLeft(anaId)).toBe(true);
      expect(reloaded?.hasParticipantLeft(facilitatorId)).toBe(false);
      expect(reloaded?.currentRound()?.hasVoted(anaId)).toBe(true);
    });

    it('conserva quién es el facilitador tras cederlo y recargar', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-facilitator');
      const guestId = ParticipantId.of('game-facilitator-guest');
      game.addParticipant(guestId, DisplayName.of('Grace'), 'VOTER', NOW);
      await repository.save(game);

      game.transferFacilitator(guestId, facilitatorId, NOW);
      await repository.save(game);
      const reloaded = await repository.findById(GameId.of('game-facilitator'));

      const facilitators = reloaded
        ?.allParticipants()
        .filter((participant) => participant.isFacilitator)
        .map((participant) => participant.id.value);
      expect(facilitators).toEqual([guestId.value]);
      expect(reloaded?.canReveal(guestId)).toBe(true);
      expect(reloaded?.canReveal(facilitatorId)).toBe(false);
    });

    it('conserva el sombrero de cada participante tras recargar', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-13');
      const anaId = ParticipantId.of('game-13-ana');
      game.addParticipant(anaId, DisplayName.of('Ana'), 'VOTER', NOW);
      game.changeParticipantHat(facilitatorId, Hat.of('wizard'), facilitatorId, NOW);
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-13'));
      const hats = reloaded?.allParticipants().map((participant) => participant.currentHat()?.id);
      expect(hats).toEqual(['wizard', undefined]);
    });

    it('conserva la fecha límite de la cuenta atrás de una ronda abierta tras recargar', async () => {
      const repository = await makeRepository();
      const game = Game.create(
        {
          id: GameId.of('game-11'),
          name: GameName.of('Sprint 42'),
          deck: Deck.fibonacci(),
          settings: GameSettings.of({
            autoReveal: false,
            whoCanReveal: 'FACILITATOR_ONLY',
            countdownSeconds: 45,
          }),
          facilitatorId: ParticipantId.of('game-11-facilitator'),
          facilitatorName: DisplayName.of('Ada'),
        },
        NOW,
      );
      game.addIssue(IssueId.of('issue-1'), 'Implementar login', NOW);
      game.startVotingRound(RoundId.of('round-1'), IssueId.of('issue-1'), NOW);
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-11'));
      expect(reloaded?.currentRound()?.currentTimerDeadline()).toEqual(
        new Date(NOW.getTime() + 45_000),
      );
    });
    it('conserva cuándo se abrió cada ronda y cuándo se estimó cada tarea tras recargar', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-times');
      const openedAt = new Date('2026-08-07T10:01:00Z');
      const estimatedAt = new Date('2026-08-07T10:04:30Z');
      game.addIssue(IssueId.of('issue-1'), 'Implementar login', NOW);
      game.startVotingRound(RoundId.of('round-1'), IssueId.of('issue-1'), openedAt);
      game.castVote(facilitatorId, CardValue.of('8'), openedAt);
      game.reveal(facilitatorId, openedAt);
      game.setFinalEstimate(CardValue.of('8'), facilitatorId, estimatedAt);
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-times'));

      expect(reloaded?.currentRound()?.currentOpenedAt()).toEqual(openedAt);
      expect(reloaded?.findIssue(IssueId.of('issue-1'))?.currentEstimatedAt()).toEqual(estimatedAt);
    });

    it('recarga con tiempo desconocido las rondas y tareas guardadas sin él', async () => {
      const repository = await makeRepository();
      const facilitatorId = ParticipantId.of('game-old-facilitator');
      const issueId = IssueId.of('issue-1');
      await repository.save(
        Game.reconstitute({
          id: GameId.of('game-old'),
          name: GameName.of('Sprint 1'),
          deck: Deck.fibonacci(),
          settings: GameSettings.of({ autoReveal: false, whoCanReveal: 'FACILITATOR_ONLY' }),
          participants: [Participant.join(facilitatorId, DisplayName.of('Ada'), 'VOTER', true, 0)],
          issues: [
            Issue.reconstitute(
              issueId,
              'Antigua',
              undefined,
              undefined,
              'ESTIMATED',
              CardValue.of('5'),
              null,
            ),
          ],
          rounds: [
            Round.reconstitute(
              RoundId.of('round-1'),
              issueId,
              1,
              'CLOSED',
              [],
              NOW,
              null,
              null,
              'LIVE',
            ),
          ],
        }),
      );

      const reloaded = await repository.findById(GameId.of('game-old'));

      expect(reloaded?.currentRound()?.currentOpenedAt()).toBeNull();
      expect(reloaded?.findIssue(issueId)?.currentEstimatedAt()).toBeNull();
    });

    it('conserva el modo de cada ronda y los votos de las rondas en diferido tras recargar', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-async');
      game.addIssue(IssueId.of('issue-1'), 'En la mesa', NOW);
      game.addIssue(IssueId.of('issue-2'), 'En diferido', NOW);
      game.startVotingRound(RoundId.of('round-live'), IssueId.of('issue-1'), NOW);
      game.openAsyncRounds(
        [{ roundId: RoundId.of('round-async'), issueId: IssueId.of('issue-2') }],
        facilitatorId,
        NOW,
      );
      game.castAsyncVote(facilitatorId, IssueId.of('issue-2'), CardValue.of('8'), NOW);
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-async'));

      const [asyncRound] = reloaded?.roundsOf(IssueId.of('issue-2')) ?? [];
      expect(asyncRound?.mode).toBe('ASYNC');
      expect(asyncRound?.isOpen()).toBe(true);
      expect(asyncRound?.hasSameVote(facilitatorId, CardValue.of('8'))).toBe(true);
      expect(reloaded?.currentRound()?.mode).toBe('LIVE');
      expect(reloaded?.activeAsyncRounds().map((round) => round.id.value)).toEqual(['round-async']);
    });

    it('conserva el orden de las rondas en vivo y en diferido intercaladas', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-order');
      game.addIssue(IssueId.of('issue-1'), 'Primera', NOW);
      game.addIssue(IssueId.of('issue-2'), 'Segunda', NOW);
      game.startVotingRound(RoundId.of('round-live'), IssueId.of('issue-1'), NOW);
      game.openAsyncRounds(
        [{ roundId: RoundId.of('round-async'), issueId: IssueId.of('issue-2') }],
        facilitatorId,
        NOW,
      );
      await repository.save(game);

      const reloaded = await repository.findById(GameId.of('game-order'));

      expect(reloaded?.allRounds().map((round) => round.id.value)).toEqual([
        'round-live',
        'round-async',
      ]);
      expect(reloaded?.currentRound()?.id.value).toBe('round-live');
    });

    it('al llevar a la mesa una tarea en diferido y guardar, la ronda asíncrona deja de existir', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-absorbed');
      game.addIssue(IssueId.of('issue-1'), 'Login', NOW);
      game.openAsyncRounds(
        [{ roundId: RoundId.of('round-async'), issueId: IssueId.of('issue-1') }],
        facilitatorId,
        NOW,
      );
      game.castAsyncVote(facilitatorId, IssueId.of('issue-1'), CardValue.of('5'), NOW);
      await repository.save(game);

      const stored = await repository.findById(GameId.of('game-absorbed'));
      stored?.startVotingRound(RoundId.of('round-live'), IssueId.of('issue-1'), NOW);
      if (stored) await repository.save(stored);
      const reloaded = await repository.findById(GameId.of('game-absorbed'));

      expect(reloaded?.allRounds().map((round) => round.id.value)).toEqual(['round-live']);
      expect(reloaded?.currentRound()?.hasSameVote(facilitatorId, CardValue.of('5'))).toBe(true);
    });

    it('un guardado sobre una carga anterior a otro guardado no borra lo que ese otro guardó', async () => {
      const repository = await makeRepository();
      const { facilitatorId, voterIds } = await seedVotingGame(repository, 'game-stale');
      const [bobId] = voterIds;
      const forAda = await repository.findById(GameId.of('game-stale'));
      const forBob = await repository.findById(GameId.of('game-stale'));
      if (!forAda || !forBob || !bobId) throw new Error('falta la partida sembrada');

      forAda.castVote(facilitatorId, CardValue.of('3'), NOW);
      forBob.castVote(bobId, CardValue.of('5'), NOW);
      await repository.save(forAda);
      const staleSave = await repository.save(forBob).then(
        () => 'guardado',
        (error: unknown) => error,
      );

      const voters = (await repository.findById(GameId.of('game-stale')))
        ?.currentRound()
        ?.allVotesRaw()
        .map((vote) => vote.participantId.value);
      expect(voters).toContain(facilitatorId.value);
      // En memoria las dos cargas son la misma instancia y llegan los dos votos; en Postgres la
      // segunda carga ya no es la vigente y su guardado se rechaza en vez de pisar el primero.
      expect(
        staleSave === 'guardado'
          ? voters?.includes(bobId.value)
          : staleSave instanceof ConcurrentGameUpdateError,
      ).toBe(true);
    });

    it('guarda todos los votos que llegan a la vez y anuncia exactamente esos', async () => {
      const repository = await makeRepository();
      const { voterIds } = await seedVotingGame(repository, 'game-burst');
      const { events, published } = recordingPublisher();
      const castVote = new CastVote(repository, events, { now: () => NOW });

      await Promise.all(
        voterIds.map((voterId) =>
          castVote.execute({ gameId: 'game-burst', participantId: voterId.value, card: '5' }),
        ),
      );

      const round = (await repository.findById(GameId.of('game-burst')))?.currentRound();
      const stored = round?.allVotesRaw().map((vote) => vote.participantId.value);
      expect(stored?.toSorted()).toEqual(voterIds.map((id) => id.value).toSorted());
      expect(announcedVoters(published).toSorted()).toEqual(stored?.toSorted());
    });

    it('un voto que se cruza con el revelado por tiempo o sale en el resultado o se rechaza, pero nunca se anuncia sin salir', async () => {
      const repository = await makeRepository();
      const { facilitatorId, voterIds } = await seedVotingGame(
        repository,
        'game-deadline',
        GameSettings.of({
          autoReveal: false,
          whoCanReveal: 'FACILITATOR_ONLY',
          countdownSeconds: 30,
          revealOnTimeout: true,
        }),
      );
      const { events, published } = recordingPublisher();
      const afterDeadline = { now: () => new Date(NOW.getTime() + 60_000) };
      const castVote = new CastVote(repository, events, afterDeadline);
      const timeoutReveal = new TimeoutReveal(repository, events, afterDeadline);
      const vote = (voterId: ParticipantId): Promise<void> =>
        castVote.execute({ gameId: 'game-deadline', participantId: voterId.value, card: '8' });
      // Cada cliente conectado pide el revelado por su cuenta al llegar a cero.
      const timeout = (): Promise<void> =>
        timeoutReveal.execute({ gameId: 'game-deadline', participantId: facilitatorId.value });

      const outcomes = await Promise.allSettled([
        ...voterIds.slice(0, 3).map(vote),
        timeout(),
        timeout(),
        ...voterIds.slice(3).map(vote),
      ]);

      const round = (await repository.findById(GameId.of('game-deadline')))?.currentRound();
      const revealed = round?.revealedVotes().map((entry) => entry.participantId.value);
      expect(announcedVoters(published).toSorted()).toEqual(revealed?.toSorted());
      expect(published.filter((event) => event.type === 'RoundRevealed')).toHaveLength(1);
      // Lo único que puede fallar es un voto que llegó con la ronda ya revelada.
      const unexpected = outcomes.filter(
        (outcome) => outcome.status === 'rejected' && !(outcome.reason instanceof NoOpenRoundError),
      );
      expect(unexpected).toEqual([]);
    });

    it('listSummaries() cuenta participantes, issues e issues estimadas de cada partida', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-summary');
      game.addIssue(IssueId.of('summary-issue-1'), 'Implementar login', NOW);
      game.addIssue(IssueId.of('summary-issue-2'), 'Implementar logout', NOW);
      game.startVotingRound(RoundId.of('summary-round-1'), IssueId.of('summary-issue-1'), NOW);
      game.castVote(facilitatorId, CardValue.of('8'), NOW);
      game.reveal(facilitatorId, NOW);
      game.setFinalEstimate(CardValue.of('8'), facilitatorId, NOW);
      await repository.save(game);

      const [summary] = await repository.listSummaries();

      expect(summary).toMatchObject({
        id: 'game-summary',
        name: 'Sprint 42',
        teamId: null,
        participantCount: 1,
        issueCount: 2,
        estimatedIssueCount: 1,
      });
      expect(summary?.createdAt).toBeInstanceOf(Date);
    });

    it('listSummaries() no cuenta como participantes a quienes ya han salido de la partida', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-left');
      const leaverId = ParticipantId.of('game-left-leaver');
      game.addParticipant(leaverId, DisplayName.of('Bea'), 'VOTER', NOW);
      game.removeParticipant(leaverId, leaverId, NOW);
      await repository.save(game);

      const [summary] = await repository.listSummaries();

      expect(summary?.participantCount).toBe(1);
      expect(
        game.allParticipants().some((participant) => participant.id.equals(facilitatorId)),
      ).toBe(true);
    });

    it('listSummaries() devuelve las partidas más recientes primero', async () => {
      const repository = await makeRepository();
      await repository.save(newGame('game-older').game);
      await repository.save(newGame('game-newer').game);

      const summaries = await repository.listSummaries();

      expect(summaries.map((summary) => summary.id)).toEqual(['game-newer', 'game-older']);
    });

    it('delete() borra la partida junto con sus participantes, issues y rondas', async () => {
      const repository = await makeRepository();
      const { game, facilitatorId } = newGame('game-deleted');
      game.addIssue(IssueId.of('deleted-issue-1'), 'Implementar login', NOW);
      game.startVotingRound(RoundId.of('deleted-round-1'), IssueId.of('deleted-issue-1'), NOW);
      game.castVote(facilitatorId, CardValue.of('5'), NOW);
      await repository.save(game);
      await repository.save(newGame('game-kept').game);

      await repository.delete(GameId.of('game-deleted'));

      await expect(repository.findById(GameId.of('game-deleted'))).resolves.toBeUndefined();
      expect((await repository.listSummaries()).map((summary) => summary.id)).toEqual([
        'game-kept',
      ]);
    });
  });
}
