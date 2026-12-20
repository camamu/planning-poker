import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { Server as SocketIoServer } from 'socket.io';
import { AddIssue } from '../../../src/application/use-cases/AddIssue.js';
import type { WebhookSender } from '../../../src/application/ports/WebhookSender.js';
import { AddWebhook } from '../../../src/application/use-cases/AddWebhook.js';
import { AuthenticateTeam } from '../../../src/application/use-cases/AuthenticateTeam.js';
import { CastAsyncVote } from '../../../src/application/use-cases/CastAsyncVote.js';
import { CastVote } from '../../../src/application/use-cases/CastVote.js';
import { ChangeGameDeck } from '../../../src/application/use-cases/ChangeGameDeck.js';
import { ChangeParticipantHat } from '../../../src/application/use-cases/ChangeParticipantHat.js';
import { ClaimFacilitator } from '../../../src/application/use-cases/ClaimFacilitator.js';
import { CreateGame } from '../../../src/application/use-cases/CreateGame.js';
import { CreateTeam } from '../../../src/application/use-cases/CreateTeam.js';
import { DeleteCustomDeck } from '../../../src/application/use-cases/DeleteCustomDeck.js';
import { DeleteDeckAsAdmin } from '../../../src/application/use-cases/DeleteDeckAsAdmin.js';
import { DeleteGame } from '../../../src/application/use-cases/DeleteGame.js';
import { DeleteTeam } from '../../../src/application/use-cases/DeleteTeam.js';
import { EditIssue } from '../../../src/application/use-cases/EditIssue.js';
import { GetGameState } from '../../../src/application/use-cases/GetGameState.js';
import { GetGameSummary } from '../../../src/application/use-cases/GetGameSummary.js';
import { DispatchWebhooks } from '../../../src/application/use-cases/DispatchWebhooks.js';
import { ImportIssues } from '../../../src/application/use-cases/ImportIssues.js';
import { JoinGame } from '../../../src/application/use-cases/JoinGame.js';
import { ListDecks } from '../../../src/application/use-cases/ListDecks.js';
import { ListDecksForAdmin } from '../../../src/application/use-cases/ListDecksForAdmin.js';
import { ListGamesForAdmin } from '../../../src/application/use-cases/ListGamesForAdmin.js';
import { ListTeamGames } from '../../../src/application/use-cases/ListTeamGames.js';
import { ListTeamsForAdmin } from '../../../src/application/use-cases/ListTeamsForAdmin.js';
import { LogInAdmin } from '../../../src/application/use-cases/LogInAdmin.js';
import { RegenerateTeamToken } from '../../../src/application/use-cases/RegenerateTeamToken.js';
import { RenameTeam } from '../../../src/application/use-cases/RenameTeam.js';
import { ListGameDecks } from '../../../src/application/use-cases/ListGameDecks.js';
import { ReconcileAutoReveal } from '../../../src/application/use-cases/ReconcileAutoReveal.js';
import { RemoveIssue } from '../../../src/application/use-cases/RemoveIssue.js';
import { RemoveParticipant } from '../../../src/application/use-cases/RemoveParticipant.js';
import { ReorderIssues } from '../../../src/application/use-cases/ReorderIssues.js';
import { TransferFacilitator } from '../../../src/application/use-cases/TransferFacilitator.js';
import { ListWebhooks } from '../../../src/application/use-cases/ListWebhooks.js';
import { OpenAsyncRounds } from '../../../src/application/use-cases/OpenAsyncRounds.js';
import { RemoveWebhook } from '../../../src/application/use-cases/RemoveWebhook.js';
import { RevealAsyncRounds } from '../../../src/application/use-cases/RevealAsyncRounds.js';
import { RevealRound } from '../../../src/application/use-cases/RevealRound.js';
import { SaveCustomDeck } from '../../../src/application/use-cases/SaveCustomDeck.js';
import { SendSessionSummary } from '../../../src/application/use-cases/SendSessionSummary.js';
import { StartQuickRound } from '../../../src/application/use-cases/StartQuickRound.js';
import { StartVotingRound } from '../../../src/application/use-cases/StartVotingRound.js';
import { SetFinalEstimate } from '../../../src/application/use-cases/SetFinalEstimate.js';
import { TestWebhook } from '../../../src/application/use-cases/TestWebhook.js';
import { TimeoutReveal } from '../../../src/application/use-cases/TimeoutReveal.js';
import { UpdateCustomDeck } from '../../../src/application/use-cases/UpdateCustomDeck.js';
import { UpdateGameSettings } from '../../../src/application/use-cases/UpdateGameSettings.js';
import { LoginThrottle } from '../../../src/infrastructure/http/LoginThrottle.js';
import { registerHttpRateLimit } from '../../../src/infrastructure/http/rateLimit.js';
import { registerApiSecurityHeaders } from '../../../src/infrastructure/http/securityHeaders.js';
import { registerAdminRoutes } from '../../../src/infrastructure/http/routes/admin.js';
import { registerGameRoutes } from '../../../src/infrastructure/http/routes/games.js';
import { registerTeamRoutes } from '../../../src/infrastructure/http/routes/teams.js';
import { UuidGenerator } from '../../../src/infrastructure/ids/UuidGenerator.js';
import { InMemoryDeckRepository } from '../../../src/infrastructure/persistence/in-memory/InMemoryDeckRepository.js';
import { InMemoryGameHistoryReader } from '../../../src/infrastructure/persistence/in-memory/InMemoryGameHistoryReader.js';
import { InMemoryGameRepository } from '../../../src/infrastructure/persistence/in-memory/InMemoryGameRepository.js';
import { InMemoryTeamRepository } from '../../../src/infrastructure/persistence/in-memory/InMemoryTeamRepository.js';
import { DiscussionTimerTracker } from '../../../src/infrastructure/realtime/DiscussionTimerTracker.js';
import { GameVersionTracker } from '../../../src/infrastructure/realtime/GameVersionTracker.js';
import { PresenceTracker } from '../../../src/infrastructure/realtime/PresenceTracker.js';
import { createPresenceListener } from '../../../src/infrastructure/realtime/presenceListener.js';
import {
  registerSocketGateway,
  SOCKET_MAX_PAYLOAD_BYTES,
} from '../../../src/infrastructure/realtime/SocketIoGateway.js';
import { SocketRateLimits } from '../../../src/infrastructure/realtime/SocketRateLimits.js';
import { CompositeEventPublisher } from '../../../src/infrastructure/events/CompositeEventPublisher.js';
import { SocketIoBroadcaster } from '../../../src/infrastructure/realtime/SocketIoBroadcaster.js';
import { WsEventPublisher } from '../../../src/infrastructure/realtime/WsEventPublisher.js';
import { fastifyTrustProxy } from '../../../src/infrastructure/security/clientIp.js';
import {
  DEFAULT_RATE_LIMIT_POLICY,
  type RateLimitPolicy,
} from '../../../src/infrastructure/security/rateLimitPolicy.js';
import { RandomSecretGenerator } from '../../../src/infrastructure/security/RandomSecretGenerator.js';
import { HmacAdminSessions } from '../../../src/infrastructure/security/HmacAdminSessions.js';
import { HmacTokenHasher } from '../../../src/infrastructure/security/HmacTokenHasher.js';
import { ScryptAdminCredentials } from '../../../src/infrastructure/security/ScryptAdminCredentials.js';
import { HttpWebhookSender } from '../../../src/infrastructure/webhooks/HttpWebhookSender.js';
import { SystemClock } from '../../../src/infrastructure/time/SystemClock.js';

/** Credenciales del panel en el servidor de test; el hash se pasa a `startTestServer`. */
export const TEST_ADMIN = { username: 'admin', password: 'contraseña-de-test' } as const;

export interface TestServerOptions {
  /** Resultado de `hashAdminPassword(TEST_ADMIN.password)`, calculado una vez por suite. */
  readonly adminPasswordHash?: string;
  /** Margen de gracia de presencia; corto en los tests para no esperar 30 s reales. */
  readonly presenceGraceMs?: number;
  /** Quién entrega los webhooks; por defecto el real, con su protección SSRF activa. */
  readonly webhookSender?: WebhookSender;
  /** Los límites de uso; por defecto los reales, para que los e2e ejerciten lo que corre en producción. */
  readonly rateLimitPolicy?: RateLimitPolicy;
  /** Proxies de confianza (`TRUST_PROXY_HOPS`). */
  readonly trustedProxyHops?: number;
  /** Para provocar fallos de persistencia; por defecto, uno en memoria nuevo. */
  readonly games?: InMemoryGameRepository;
  /** Recibe los fallos inesperados de los comandos del socket; por defecto, se ignoran. */
  readonly onSocketError?: (error: unknown) => void;
}

/** Origen del front en los cuerpos de los webhooks de los tests. */
export const TEST_WEB_BASE_URL = 'https://pp.test';

export interface TestServer {
  readonly app: FastifyInstance;
  readonly baseUrl: string;
  close(): Promise<void>;
}

/**
 * Cablea el mismo stack que `main.ts` (Fastify + Socket.IO + casos de uso), pero con
 * `InMemoryGameRepository`: este test ejercita HTTP+WS de punta a punta, no la persistencia
 * (eso ya lo cubre `tests/contract` contra Postgres real).
 */
export async function startTestServer(options: TestServerOptions = {}): Promise<TestServer> {
  const trustedProxyHops = options.trustedProxyHops ?? 0;
  const rateLimitPolicy = options.rateLimitPolicy ?? DEFAULT_RATE_LIMIT_POLICY;
  const app = Fastify({ logger: false, trustProxy: fastifyTrustProxy(trustedProxyHops) });

  const games = options.games ?? new InMemoryGameRepository();
  const teams = new InMemoryTeamRepository();
  const decks = new InMemoryDeckRepository();
  const clock = new SystemClock();
  const ids = new UuidGenerator();
  const tokenHasher = new HmacTokenHasher('test-session-secret');
  const versions = new GameVersionTracker();
  const discussionTimer = new DiscussionTimerTracker();
  const presence = new PresenceTracker(clock, {
    graceMs: options.presenceGraceMs ?? 50,
    warmupMs: 0,
  });

  registerHttpRateLimit(app, rateLimitPolicy.http, clock);
  registerApiSecurityHeaders(app, { hsts: false });

  const io = new SocketIoServer(app.server, { maxHttpBufferSize: SOCKET_MAX_PAYLOAD_BYTES });
  const broadcaster = new SocketIoBroadcaster(io);
  const webhookSender = options.webhookSender ?? new HttpWebhookSender();
  const events = new CompositeEventPublisher(
    new WsEventPublisher(games, broadcaster, versions),
    [new DispatchWebhooks(games, teams, webhookSender, broadcaster, ids, TEST_WEB_BASE_URL)],
    () => undefined,
  );

  const reconcileAutoReveal = new ReconcileAutoReveal(games, events, clock, presence);
  presence.onChange(createPresenceListener(io, reconcileAutoReveal, () => undefined));

  const createGame = new CreateGame(games, decks, teams, events, clock, ids);
  const joinGame = new JoinGame(games, events, clock, ids);
  const addIssue = new AddIssue(games, events, clock, ids);
  const importIssues = new ImportIssues(games, events, clock, ids);
  const editIssue = new EditIssue(games, events, clock);
  const removeIssue = new RemoveIssue(games, events, clock);
  const reorderIssues = new ReorderIssues(games, events, clock);
  const startVotingRound = new StartVotingRound(games, events, clock, ids, presence);
  const startQuickRound = new StartQuickRound(games, events, clock, ids);
  const castVote = new CastVote(games, events, clock, presence);
  const removeParticipant = new RemoveParticipant(games, events, clock, presence);
  const transferFacilitator = new TransferFacilitator(games, events, clock);
  const claimFacilitator = new ClaimFacilitator(games, events, clock, presence);
  const revealRound = new RevealRound(games, events, clock);
  const timeoutReveal = new TimeoutReveal(games, events, clock);
  const setFinalEstimate = new SetFinalEstimate(games, events, clock);
  const openAsyncRounds = new OpenAsyncRounds(games, events, clock, ids);
  const castAsyncVote = new CastAsyncVote(games, events, clock);
  const revealAsyncRounds = new RevealAsyncRounds(games, events, clock);
  const updateGameSettings = new UpdateGameSettings(games, events, clock);
  const changeGameDeck = new ChangeGameDeck(games, decks, events, clock);
  const changeParticipantHat = new ChangeParticipantHat(games, events, clock);
  const listGameDecks = new ListGameDecks(games, decks);
  const getGameState = new GetGameState(games, presence);
  const getGameSummary = new GetGameSummary(games, teams);
  const sendSessionSummary = new SendSessionSummary(
    games,
    teams,
    webhookSender,
    clock,
    ids,
    TEST_WEB_BASE_URL,
  );

  const createTeam = new CreateTeam(teams, tokenHasher, ids);
  const authenticateTeam = new AuthenticateTeam(teams, tokenHasher);
  const listDecks = new ListDecks(decks, teams);
  const listTeamGames = new ListTeamGames(teams, tokenHasher, new InMemoryGameHistoryReader(games));
  const saveCustomDeck = new SaveCustomDeck(decks, teams, tokenHasher, ids);
  const updateCustomDeck = new UpdateCustomDeck(decks, teams, tokenHasher);
  const deleteCustomDeck = new DeleteCustomDeck(decks, teams, tokenHasher);
  const listWebhooks = new ListWebhooks(teams, tokenHasher);
  const addWebhook = new AddWebhook(teams, tokenHasher, ids, new RandomSecretGenerator());
  const removeWebhook = new RemoveWebhook(teams, tokenHasher);
  const testWebhook = new TestWebhook(teams, tokenHasher, webhookSender, clock, ids);

  registerGameRoutes(app, {
    createGame,
    joinGame,
    removeParticipant,
    transferFacilitator,
    claimFacilitator,
    addIssue,
    importIssues,
    editIssue,
    removeIssue,
    reorderIssues,
    getGameState,
    getGameSummary,
    sendSessionSummary,
    updateGameSettings,
    changeGameDeck,
    changeParticipantHat,
    listGameDecks,
    versions,
  });
  registerTeamRoutes(app, {
    createTeam,
    authenticateTeam,
    listDecks,
    listTeamGames,
    saveCustomDeck,
    updateCustomDeck,
    deleteCustomDeck,
    listWebhooks,
    addWebhook,
    removeWebhook,
    testWebhook,
  });
  if (options.adminPasswordHash !== undefined) {
    const adminSessions = new HmacAdminSessions('test-session-secret', 60 * 60 * 1000);
    await registerAdminRoutes(app, {
      logInAdmin: new LogInAdmin(
        new ScryptAdminCredentials(TEST_ADMIN.username, options.adminPasswordHash),
        adminSessions,
        clock,
      ),
      sessions: adminSessions,
      throttle: new LoginThrottle(5, 15 * 60 * 1000),
      clock,
      listGamesForAdmin: new ListGamesForAdmin(games, teams),
      deleteGame: new DeleteGame(games, broadcaster),
      listTeamsForAdmin: new ListTeamsForAdmin(teams, decks, games),
      renameTeam: new RenameTeam(teams),
      regenerateTeamToken: new RegenerateTeamToken(teams, tokenHasher, ids),
      deleteTeam: new DeleteTeam(teams, decks),
      listDecksForAdmin: new ListDecksForAdmin(decks, teams),
      deleteDeckAsAdmin: new DeleteDeckAsAdmin(decks),
    });
  }
  registerSocketGateway(io, {
    getGameState,
    castVote,
    startVotingRound,
    startQuickRound,
    revealRound,
    timeoutReveal,
    setFinalEstimate,
    openAsyncRounds,
    castAsyncVote,
    revealAsyncRounds,
    versions,
    games,
    discussionTimer,
    presence,
    clock,
    rateLimits: new SocketRateLimits(rateLimitPolicy.socket),
    trustedProxyHops,
    onError: (error) => options.onSocketError?.(error),
  });

  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('No se pudo determinar el puerto del servidor de test.');
  }

  return {
    app,
    baseUrl: `http://127.0.0.1:${address.port.toString()}`,
    close: async () => {
      await io.close();
      await app.close();
    },
  };
}
