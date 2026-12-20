import {
  RATE_LIMITED_CONNECTION_ERROR,
  wsAsyncVoteCommandSchema,
  wsDiscussionTimerControlCommandSchema,
  wsEmojiThrownCommandSchema,
  wsJoinCommandSchema,
  wsOpenAsyncRoundsCommandSchema,
  wsRevealAsyncCommandSchema,
  wsRevealCommandSchema,
  wsSetEstimateCommandSchema,
  wsStartQuickRoundCommandSchema,
  wsStartRoundCommandSchema,
  wsVoteCommandSchema,
} from '@pp/contracts';
import type { Server, Socket } from 'socket.io';
import { ZodError } from 'zod';
import type { CastAsyncVote } from '../../application/use-cases/CastAsyncVote.js';
import type { CastVote } from '../../application/use-cases/CastVote.js';
import type { GetGameState } from '../../application/use-cases/GetGameState.js';
import { ParticipantHasLeftError } from '../../application/use-cases/ParticipantHasLeftError.js';
import { GameNotFoundError } from '../../application/use-cases/GameNotFoundError.js';
import type { OpenAsyncRounds } from '../../application/use-cases/OpenAsyncRounds.js';
import type { RevealAsyncRounds } from '../../application/use-cases/RevealAsyncRounds.js';
import type { RevealRound } from '../../application/use-cases/RevealRound.js';
import type { StartQuickRound } from '../../application/use-cases/StartQuickRound.js';
import type { StartVotingRound } from '../../application/use-cases/StartVotingRound.js';
import type { SetFinalEstimate } from '../../application/use-cases/SetFinalEstimate.js';
import type { TimeoutReveal } from '../../application/use-cases/TimeoutReveal.js';
import { ConcurrentGameUpdateError } from '../../application/ports/GameRepository.js';
import type { GameRepository } from '../../application/ports/GameRepository.js';
import { DomainError } from '../../domain/shared/DomainError.js';
import type { Clock } from '../../domain/shared/Clock.js';
import { GameId, ParticipantId } from '../../domain/game/ids.js';
import { resolveClientIp } from '../security/clientIp.js';
import { RATE_LIMIT_MESSAGE, RateLimitedError } from '../security/RateLimiter.js';
import type { DiscussionTimerTracker } from './DiscussionTimerTracker.js';
import { gameRoom } from './gameRoom.js';
import type { GameVersionTracker } from './GameVersionTracker.js';
import type { PresenceTracker } from './PresenceTracker.js';
import type { SocketRateLimits } from './SocketRateLimits.js';

/** Ningún evento del cliente se acerca a esto; es la cota contra paquetes de megabytes (ADR 0036). */
export const SOCKET_MAX_PAYLOAD_BYTES = 32 * 1024;

export interface SocketGatewayDependencies {
  readonly getGameState: GetGameState;
  readonly castVote: CastVote;
  readonly startVotingRound: StartVotingRound;
  readonly startQuickRound: StartQuickRound;
  readonly revealRound: RevealRound;
  readonly timeoutReveal: TimeoutReveal;
  readonly setFinalEstimate: SetFinalEstimate;
  readonly openAsyncRounds: OpenAsyncRounds;
  readonly castAsyncVote: CastAsyncVote;
  readonly revealAsyncRounds: RevealAsyncRounds;
  readonly versions: GameVersionTracker;
  /** Solo lectura, para comprobar `settings.throwEmojis` antes de reenviar un emoji. */
  readonly games: GameRepository;
  readonly discussionTimer: DiscussionTimerTracker;
  readonly presence: PresenceTracker;
  readonly clock: Clock;
  readonly rateLimits: SocketRateLimits;
  /** `TRUST_PROXY_HOPS`: los mismos saltos de proxy de confianza que usa Fastify para `request.ip`. */
  readonly trustedProxyHops: number;
  /** Fallos que no son reglas de negocio ni payloads inválidos (p. ej. la BD caída): bugs que registrar. */
  readonly onError: (error: unknown) => void;
}

const UNEXPECTED_ERROR_MESSAGE = 'No se pudo completar la acción. Inténtalo de nuevo.';

/**
 * `join` no pasa por `WsEventPublisher`: es una respuesta directa a quien pregunta, no un hecho
 * de negocio que haya que repartir a toda la room. `vote`/`start_round`/`reveal`/`timeout_reveal`
 * sí — invocan el mismo caso de uso que usaría REST, y es `WsEventPublisher` quien reparte lo que
 * resulte. `emoji_thrown` y `discussion_timer_control` tampoco pasan por ningún caso de uso: no
 * son un hecho de negocio del agregado `Game` (docs/adr/0005-extension-de-alcance-bloque-6.md) —
 * la gateway los reenvía directamente, igual que hace `join` con `state_sync`.
 */
export function registerSocketGateway(io: Server, deps: SocketGatewayDependencies): void {
  registerRateLimiting(io, deps);

  io.on('connection', (socket) => {
    socket.on('disconnect', () => {
      deps.presence.disconnect(socket.id);
    });

    socket.on('join', (payload: unknown) => {
      void handle(socket, deps.onError, async () => {
        const command = wsJoinCommandSchema.parse(payload);
        const gameId = GameId.of(command.gameId);
        const participantId = ParticipantId.of(command.participantId);
        const existing = await deps.games.findById(gameId);
        if (existing?.hasParticipantLeft(participantId)) {
          socket.emit('left_game', { type: 'left_game' });
          return;
        }

        await socket.join(gameRoom(gameId));
        // Antes de leer el estado, para que el propio `state_sync` ya lo marque como conectado.
        deps.presence.connect(socket.id, command.gameId, command.participantId);
        const state = await deps.getGameState.execute({
          gameId: command.gameId,
          viewerId: command.participantId,
        });
        socket.emit('state_sync', {
          type: 'state_sync',
          version: deps.versions.current(gameId),
          state,
        });

        const roundId = state.currentRound?.id;
        const timer = roundId ? deps.discussionTimer.current(roundId, deps.clock.now()) : null;
        if (roundId && timer) {
          socket.emit('discussion_timer_sync', {
            type: 'discussion_timer_sync',
            roundId,
            running: timer.running,
            remainingMs: timer.remainingMs,
          });
        }
      });
    });

    socket.on('vote', (payload: unknown) => {
      void handle(socket, deps.onError, async () => {
        const command = wsVoteCommandSchema.parse(payload);
        limitVotes(deps, command.gameId, command.participantId);
        await deps.castVote.execute(command);
      });
    });

    socket.on('start_round', (payload: unknown) => {
      void handle(socket, deps.onError, async () => {
        await deps.startVotingRound.execute(wsStartRoundCommandSchema.parse(payload));
      });
    });

    socket.on('start_quick_round', (payload: unknown) => {
      void handle(socket, deps.onError, async () => {
        const command = wsStartQuickRoundCommandSchema.parse(payload);
        await deps.startQuickRound.execute({ gameId: command.gameId });
      });
    });

    socket.on('reveal', (payload: unknown) => {
      void handle(socket, deps.onError, async () => {
        await deps.revealRound.execute(wsRevealCommandSchema.parse(payload));
      });
    });

    socket.on('timeout_reveal', (payload: unknown) => {
      void handle(socket, deps.onError, async () => {
        await deps.timeoutReveal.execute(wsRevealCommandSchema.parse(payload));
      });
    });

    socket.on('set_estimate', (payload: unknown) => {
      void handle(socket, deps.onError, async () => {
        await deps.setFinalEstimate.execute(wsSetEstimateCommandSchema.parse(payload));
      });
    });

    socket.on('open_async_rounds', (payload: unknown) => {
      void handle(socket, deps.onError, async () => {
        await deps.openAsyncRounds.execute(wsOpenAsyncRoundsCommandSchema.parse(payload));
      });
    });

    socket.on('async_vote', (payload: unknown) => {
      void handle(socket, deps.onError, async () => {
        const command = wsAsyncVoteCommandSchema.parse(payload);
        limitVotes(deps, command.gameId, command.participantId);
        await deps.castAsyncVote.execute(command);
      });
    });

    socket.on('reveal_async', (payload: unknown) => {
      void handle(socket, deps.onError, async () => {
        await deps.revealAsyncRounds.execute(wsRevealAsyncCommandSchema.parse(payload));
      });
    });

    socket.on('emoji_thrown', (payload: unknown) => {
      void handle(socket, deps.onError, async () => {
        const command = wsEmojiThrownCommandSchema.parse(payload);
        const gameId = GameId.of(command.gameId);
        const game = await deps.games.findById(gameId);
        if (!game?.currentSettings().throwEmojis) return;

        io.to(gameRoom(gameId)).emit('emoji_thrown', {
          type: 'emoji_thrown',
          fromParticipantId: command.participantId,
          toParticipantId: command.toParticipantId,
          emoji: command.emoji,
        });
      });
    });

    socket.on('discussion_timer_control', (payload: unknown) => {
      void handle(socket, deps.onError, () => {
        const command = wsDiscussionTimerControlCommandSchema.parse(payload);
        const gameId = GameId.of(command.gameId);
        const snapshot = deps.discussionTimer.apply(
          command.roundId,
          command.action,
          command.seconds,
          deps.clock.now(),
        );

        io.to(gameRoom(gameId)).emit('discussion_timer_sync', {
          type: 'discussion_timer_sync',
          roundId: command.roundId,
          running: snapshot.running,
          remainingMs: snapshot.remainingMs,
        });
      });
    });
  });
}

/**
 * Conexiones por IP (rechazadas con `connect_error`) y eventos por socket (el paquete se descarta y
 * el socket recibe un `error` con el mensaje, que el front ya enseña). Va como middleware para no
 * tocar cada manejador; el tope de votos por participante necesita el payload ya validado y está en
 * los manejadores de `vote` y `async_vote` (ADR 0036).
 */
function registerRateLimiting(io: Server, deps: SocketGatewayDependencies): void {
  io.use((socket, next) => {
    const forwardedFor = socket.handshake.headers['x-forwarded-for'];
    const ip = resolveClientIp({
      remoteAddress: socket.handshake.address,
      forwardedFor: Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor,
      trustedHops: deps.trustedProxyHops,
    });
    const verdict = deps.rateLimits.allowConnection(ip, deps.clock.now().getTime());
    next(verdict.allowed ? undefined : new Error(RATE_LIMITED_CONNECTION_ERROR));
  });

  io.on('connection', (socket) => {
    socket.use(([event], next) => {
      const verdict = deps.rateLimits.allowEvent(socket.id, event, deps.clock.now().getTime());
      if (verdict.allowed) {
        next();
        return;
      }
      // Sin llamar a `next(error)`: Socket.IO lo trataría como un error del servidor y, sin
      // listener de `error` en el socket, lo volcaría a la consola en cada exceso.
      socket.emit('error', { type: 'error', message: RATE_LIMIT_MESSAGE });
    });
  });
}

function limitVotes(deps: SocketGatewayDependencies, gameId: string, participantId: string): void {
  const verdict = deps.rateLimits.allowVote(gameId, participantId, deps.clock.now().getTime());
  if (!verdict.allowed) throw new RateLimitedError();
}

/**
 * Nunca rechaza: los manejadores la llaman con `void`, y una promesa rechazada que nadie espera es un
 * `unhandledRejection`, que en Node tumba el proceso entero y desconecta a todas las salas.
 */
async function handle(
  socket: Socket,
  onError: (error: unknown) => void,
  action: () => Promise<void> | void,
): Promise<void> {
  try {
    await action();
  } catch (error) {
    if (error instanceof ParticipantHasLeftError) {
      socket.emit('left_game', { type: 'left_game' });
      return;
    }
    const message = toErrorMessage(error);
    if (message === null) onError(error);
    socket.emit('error', { type: 'error', message: message ?? UNEXPECTED_ERROR_MESSAGE });
  }
}

/** El mensaje para quien mandó el comando, o `null` si el fallo no es suyo sino un bug. */
function toErrorMessage(error: unknown): string | null {
  if (error instanceof ZodError) return 'Payload inválido.';
  if (error instanceof RateLimitedError) return error.message;
  if (error instanceof GameNotFoundError) return error.message;
  if (error instanceof ConcurrentGameUpdateError) return error.message;
  if (error instanceof DomainError) return error.message;
  return null;
}
