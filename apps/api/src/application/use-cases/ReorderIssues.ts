import type { Clock } from '../../domain/shared/Clock.js';
import { GameId, IssueId, ParticipantId } from '../../domain/game/ids.js';
import type { EventPublisher } from '../ports/EventPublisher.js';
import type { GameRepository } from '../ports/GameRepository.js';
import { loadGame } from './loadGame.js';
import { retryOnConflict } from './retryOnConflict.js';

export interface ReorderIssuesCommand {
  readonly gameId: string;
  readonly participantId: string;
  readonly issueIds: ReadonlyArray<string>;
}

export class ReorderIssues {
  constructor(
    private readonly games: GameRepository,
    private readonly events: EventPublisher,
    private readonly clock: Clock,
  ) {}

  execute(command: ReorderIssuesCommand): Promise<void> {
    return retryOnConflict(() => this.attempt(command));
  }

  private async attempt(command: ReorderIssuesCommand): Promise<void> {
    const game = await loadGame(this.games, GameId.of(command.gameId));

    game.reorderIssues(
      command.issueIds.map((id) => IssueId.of(id)),
      ParticipantId.of(command.participantId),
      this.clock.now(),
    );

    await this.games.save(game);
    await this.events.publishAll(game.pullDomainEvents());
  }
}
