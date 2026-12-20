import type { Game } from '../../domain/game/Game.js';
import type { GameId } from '../../domain/game/ids.js';

/**
 * Lectura plana para el panel de gestión: cargar cada agregado entero (participantes, issues,
 * rondas y votos) solo para contar filas no escala con el número de salas.
 */
export interface GameSummary {
  readonly id: string;
  readonly name: string;
  readonly teamId: string | null;
  readonly participantCount: number;
  readonly issueCount: number;
  readonly estimatedIssueCount: number;
  readonly createdAt: Date;
}

/**
 * `save()` la lanza cuando otro guardado de la misma partida se le adelantó desde que se cargó:
 * guardar de todos modos borraría lo que ese otro guardó, p. ej. el voto de otro participante que
 * ya se anunció a la sala (ADR 0035). Quien la recibe vuelve a cargar y repite (`retryOnConflict`).
 */
export class ConcurrentGameUpdateError extends Error {
  constructor(readonly gameId: GameId) {
    super(
      `La partida ${gameId.value} ha cambiado mientras se guardaba otra acción: inténtalo de nuevo.`,
    );
    this.name = 'ConcurrentGameUpdateError';
  }
}

export interface GameRepository {
  findById(id: GameId): Promise<Game | undefined>;
  /** Lanza `ConcurrentGameUpdateError` si la partida se guardó desde otra carga después de esta. */
  save(game: Game): Promise<void>;
  /** Más recientes primero. */
  listSummaries(): Promise<ReadonlyArray<GameSummary>>;
  delete(id: GameId): Promise<void>;
}
