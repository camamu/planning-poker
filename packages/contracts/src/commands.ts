import { z } from 'zod';
import {
  MAX_CARD_LENGTH,
  MAX_CARDS_PER_DECK,
  MAX_COUNTDOWN_SECONDS,
  MAX_DECK_NAME_LENGTH,
  MAX_EMOJI_LENGTH,
  MAX_GAME_NAME_LENGTH,
  MAX_ID_LENGTH,
  MAX_ISSUE_DESCRIPTION_LENGTH,
  MAX_ISSUE_TITLE_LENGTH,
  MAX_NAMED_REVEALERS,
  MAX_PLAYER_NAME_LENGTH,
  MAX_REORDERED_ISSUES,
  MAX_SLUG_LENGTH,
  MAX_TEAM_NAME_LENGTH,
  MAX_TIMER_SECONDS,
  MAX_URL_LENGTH,
} from './limits.js';
import type { HatIdView } from './views.js';

/** Todo identificador que llega por el borde: acotado, porque acaba en consultas y en logs. */
const idSchema = z.string().trim().min(1).max(MAX_ID_LENGTH);

const whoCanRevealSchema = z.enum(['FACILITATOR_ONLY', 'ANYONE', 'NAMED_LIST', 'DEALER']);
const participantRoleSchema = z.enum(['VOTER', 'SPECTATOR']);

/**
 * Compartido entre `createGameCommandSchema` y `updateGameSettingsCommandSchema`. Los defaults
 * reproducen los de la pantalla "Ajustes finos" del handoff (docs/06-handoff-diseno.md §9):
 * auto-revelar, cambiar el voto, fiesta y emojis lanzados empiezan activados; cuenta atrás no
 * (emojis activados por defecto desde ADR 0018).
 */
export const gameSettingsSchema = z.object({
  autoReveal: z.boolean(),
  whoCanReveal: whoCanRevealSchema,
  namedRevealers: z.array(idSchema).max(MAX_NAMED_REVEALERS).optional(),
  allowVoteChange: z.boolean().default(true),
  celebrate: z.boolean().default(true),
  throwEmojis: z.boolean().default(true),
  snow: z.boolean().default(true),
  countdownSeconds: z.number().int().positive().max(MAX_COUNTDOWN_SECONDS).nullable().default(null),
  revealOnTimeout: z.boolean().default(false),
});
export type GameSettingsCommandInput = z.infer<typeof gameSettingsSchema>;

/** REST — `POST /api/games` */
export const createGameCommandSchema = z.object({
  name: z.string().trim().min(1).max(MAX_GAME_NAME_LENGTH),
  deckId: idSchema,
  facilitatorName: z.string().trim().min(1).max(MAX_PLAYER_NAME_LENGTH),
  settings: gameSettingsSchema,
  /** Equipo del que sale la baraja. Sin token, igual que listar barajas — ver ADR 0006. */
  teamSlug: z.string().trim().min(1).max(MAX_SLUG_LENGTH).optional(),
});
export type CreateGameCommandInput = z.infer<typeof createGameCommandSchema>;

/** REST — `POST /api/teams` */
export const createTeamCommandSchema = z.object({
  name: z.string().trim().min(1).max(MAX_TEAM_NAME_LENGTH),
});
export type CreateTeamCommandInput = z.infer<typeof createTeamCommandSchema>;

/** REST — `POST /api/teams/:slug/decks` y `PATCH /api/teams/:slug/decks/:deckId` */
export const saveCustomDeckCommandSchema = z.object({
  name: z.string().trim().min(1).max(MAX_DECK_NAME_LENGTH),
  cards: z.array(z.string().trim().min(1).max(MAX_CARD_LENGTH)).min(1).max(MAX_CARDS_PER_DECK),
});
export type SaveCustomDeckCommandInput = z.infer<typeof saveCustomDeckCommandSchema>;

export const TEAM_GAMES_DEFAULT_LIMIT = 20;
export const TEAM_GAMES_MAX_LIMIT = 100;

/**
 * REST — `GET /api/teams/:slug/games`. Paginación por fecha y no por desplazamiento (ADR 0024):
 * `before` es el `createdAt` de la última partida de la página anterior. El token `k` lo lee la
 * ruta aparte, como en el resto de rutas del equipo.
 */
export const teamGamesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(TEAM_GAMES_MAX_LIMIT).default(TEAM_GAMES_DEFAULT_LIMIT),
  before: z.iso.datetime().optional(),
});
export type TeamGamesQueryInput = z.infer<typeof teamGamesQuerySchema>;

/** REST — `PATCH /api/games/:id/settings` */
export const updateGameSettingsCommandSchema = z.object({
  participantId: idSchema,
  settings: gameSettingsSchema,
});
export type UpdateGameSettingsCommandInput = z.infer<typeof updateGameSettingsCommandSchema>;

/** REST — `PATCH /api/games/:id/deck` */
export const changeGameDeckCommandSchema = z.object({
  participantId: idSchema,
  deckId: idSchema,
});
export type ChangeGameDeckCommandInput = z.infer<typeof changeGameDeckCommandSchema>;

/** Orden de presentación del selector de sombreros en el front. */
export const HAT_IDS = [
  'cowboy',
  'wizard',
  'propeller',
  'crown',
  'top-hat',
  'party',
  'pirate',
  'viking',
  'chef',
  'santa',
  'beanie',
  'reindeer',
  'elf',
] as const satisfies ReadonlyArray<HatIdView>;

/** Gorros de temporada (ADR 0031): el selector solo los ofrece en invierno. */
export const WINTER_HAT_IDS = [
  'santa',
  'beanie',
  'reindeer',
  'elf',
] as const satisfies ReadonlyArray<HatIdView>;

/**
 * REST — `PATCH /api/games/:id/participants/:participantId/hat`. `participantId` del cuerpo es
 * quien lo pide; solo vale si coincide con el de la URL (`Game.changeParticipantHat`).
 */
export const changeParticipantHatCommandSchema = z.object({
  participantId: idSchema,
  hat: z.enum(HAT_IDS).nullable(),
});
export type ChangeParticipantHatCommandInput = z.infer<typeof changeParticipantHatCommandSchema>;

/** REST — `POST /api/games/:id/participants` */
export const joinGameCommandSchema = z.object({
  displayName: z.string().trim().min(1).max(MAX_PLAYER_NAME_LENGTH),
  role: participantRoleSchema,
});
export type JoinGameCommandInput = z.infer<typeof joinGameCommandSchema>;

/**
 * REST — `DELETE /api/games/:id/participants/:participantId`. `participantId` del cuerpo es quien
 * lo pide: el propio participante (salir) o el facilitador (quitar).
 */
export const removeParticipantCommandSchema = z.object({
  participantId: idSchema,
});
export type RemoveParticipantCommandInput = z.infer<typeof removeParticipantCommandSchema>;

/**
 * REST — `POST /api/games/:id/facilitator`. `participantId` es quien cede el rol (solo vale si es
 * el facilitador actual) y `toParticipantId` quien lo recibe.
 */
export const transferFacilitatorCommandSchema = z.object({
  participantId: idSchema,
  toParticipantId: idSchema,
});
export type TransferFacilitatorCommandInput = z.infer<typeof transferFacilitatorCommandSchema>;

/**
 * REST — `POST /api/games/:id/facilitator/claim`. `participantId` es quien toma el relevo; solo
 * prospera si el facilitador actual no está conectado (`Game.claimFacilitator`).
 */
export const claimFacilitatorCommandSchema = z.object({
  participantId: idSchema,
});
export type ClaimFacilitatorCommandInput = z.infer<typeof claimFacilitatorCommandSchema>;

/** `externalUrl` solo admite http(s): se pinta como enlace y no debe poder ser `javascript:`. */
const externalUrlSchema = z
  .string()
  .trim()
  .max(MAX_URL_LENGTH)
  .pipe(z.url({ protocol: /^https?$/ }));

/** REST — `POST /api/games/:id/issues` */
export const addIssueCommandSchema = z.object({
  title: z.string().trim().min(1).max(MAX_ISSUE_TITLE_LENGTH),
  description: z.string().trim().max(MAX_ISSUE_DESCRIPTION_LENGTH).optional(),
  externalUrl: externalUrlSchema.optional(),
});
export type AddIssueCommandInput = z.infer<typeof addIssueCommandSchema>;

/**
 * Tope de tareas por importación (ADR 0023): `PostgresGameRepository.save()` reescribe todas las
 * issues de la partida, y una importación enorme alargaría cada guardado posterior.
 */
export const MAX_IMPORTED_ISSUES = 200;

/** REST — `POST /api/games/:id/issues/batch`. Todas o ninguna: un título vacío rechaza el lote entero. */
export const importIssuesCommandSchema = z.object({
  issues: z.array(addIssueCommandSchema).min(1).max(MAX_IMPORTED_ISSUES),
});
export type ImportIssuesCommandInput = z.infer<typeof importIssuesCommandSchema>;

/**
 * REST — `PATCH /api/games/:id/issues/:issueId`. `description` y `externalUrl` ausentes dejan lo
 * que había (ADR 0019).
 */
export const editIssueCommandSchema = z.object({
  participantId: idSchema,
  title: z.string().trim().min(1).max(MAX_ISSUE_TITLE_LENGTH),
  description: z.string().trim().max(MAX_ISSUE_DESCRIPTION_LENGTH).optional(),
  externalUrl: externalUrlSchema.optional(),
});
export type EditIssueCommandInput = z.infer<typeof editIssueCommandSchema>;

/** REST — `DELETE /api/games/:id/issues/:issueId` */
export const removeIssueCommandSchema = z.object({
  participantId: idSchema,
});
export type RemoveIssueCommandInput = z.infer<typeof removeIssueCommandSchema>;

/** REST — `PUT /api/games/:id/issues/order`. Tiene que ser una permutación de TODAS las tareas. */
export const reorderIssuesCommandSchema = z.object({
  participantId: idSchema,
  issueIds: z.array(idSchema).max(MAX_REORDERED_ISSUES),
});
export type ReorderIssuesCommandInput = z.infer<typeof reorderIssuesCommandSchema>;

/** WS cliente→servidor — `join` (entra en la room de la partida y pide `state_sync`) */
export const wsJoinCommandSchema = z.object({
  gameId: idSchema,
  participantId: idSchema,
});
export type WsJoinCommandInput = z.infer<typeof wsJoinCommandSchema>;

/** WS cliente→servidor — `vote` */
export const wsVoteCommandSchema = z.object({
  gameId: idSchema,
  participantId: idSchema,
  card: z.string().trim().min(1).max(MAX_CARD_LENGTH),
});
export type WsVoteCommandInput = z.infer<typeof wsVoteCommandSchema>;

/** WS cliente→servidor — `start_round` */
export const wsStartRoundCommandSchema = z.object({
  gameId: idSchema,
  participantId: idSchema,
  issueId: idSchema,
});
export type WsStartRoundCommandInput = z.infer<typeof wsStartRoundCommandSchema>;

/** WS cliente→servidor — `start_quick_round` (vota ya, sin crear tarea: ver Game.startQuickRound) */
export const wsStartQuickRoundCommandSchema = z.object({
  gameId: idSchema,
  participantId: idSchema,
});
export type WsStartQuickRoundCommandInput = z.infer<typeof wsStartQuickRoundCommandSchema>;

/** WS cliente→servidor — `reveal` y `timeout_reveal` (mismo payload, ver Game.revealOnTimeout) */
export const wsRevealCommandSchema = z.object({
  gameId: idSchema,
  participantId: idSchema,
});
export type WsRevealCommandInput = z.infer<typeof wsRevealCommandSchema>;

/** WS cliente→servidor — `set_estimate` (invariante 10: cierra la issue con la carta acordada) */
export const wsSetEstimateCommandSchema = z.object({
  gameId: idSchema,
  participantId: idSchema,
  card: z.string().trim().min(1).max(MAX_CARD_LENGTH),
  /** Ausente = la ronda actual de la mesa; presente = una tarea revelada en diferido (ADR 0027). */
  issueId: idSchema.optional(),
});
export type WsSetEstimateCommandInput = z.infer<typeof wsSetEstimateCommandSchema>;

/** Tope de tareas por petición en diferido: `save()` reescribe todas las rondas de la partida. */
const MAX_ASYNC_ISSUES_PER_COMMAND = 200;

/** WS cliente→servidor — `open_async_rounds` (abre varias tareas pendientes para votar en diferido) */
export const wsOpenAsyncRoundsCommandSchema = z.object({
  gameId: idSchema,
  participantId: idSchema,
  issueIds: z.array(idSchema).min(1).max(MAX_ASYNC_ISSUES_PER_COMMAND),
});
export type WsOpenAsyncRoundsCommandInput = z.infer<typeof wsOpenAsyncRoundsCommandSchema>;

/** WS cliente→servidor — `async_vote` */
export const wsAsyncVoteCommandSchema = z.object({
  gameId: idSchema,
  participantId: idSchema,
  issueId: idSchema,
  card: z.string().trim().min(1).max(MAX_CARD_LENGTH),
});
export type WsAsyncVoteCommandInput = z.infer<typeof wsAsyncVoteCommandSchema>;

/** WS cliente→servidor — `reveal_async`. `issueIds` ausente = todas las rondas con votos. */
export const wsRevealAsyncCommandSchema = z.object({
  gameId: idSchema,
  participantId: idSchema,
  issueIds: z.array(idSchema).min(1).max(MAX_ASYNC_ISSUES_PER_COMMAND).optional(),
});
export type WsRevealAsyncCommandInput = z.infer<typeof wsRevealAsyncCommandSchema>;

/**
 * WS cliente→servidor — `emoji_thrown`. No pasa por ningún caso de uso (docs/adr/
 * 0005-extension-de-alcance-bloque-6.md): la gateway solo comprueba `settings.throwEmojis` y
 * reenvía. `toParticipantId: null` = modo "Reaccionar" (el emoji sale sobre el propio asiento).
 */
export const wsEmojiThrownCommandSchema = z.object({
  gameId: idSchema,
  participantId: idSchema,
  toParticipantId: idSchema.nullable(),
  emoji: z.string().trim().min(1).max(MAX_EMOJI_LENGTH),
});
export type WsEmojiThrownCommandInput = z.infer<typeof wsEmojiThrownCommandSchema>;

/** WS cliente→servidor — `discussion_timer_control` (F8, temporizador de discusión efímero) */
const discussionTimerActionSchema = z.enum(['start', 'pause', 'resume', 'reset', 'addSeconds']);
export const wsDiscussionTimerControlCommandSchema = z.object({
  gameId: idSchema,
  participantId: idSchema,
  roundId: idSchema,
  action: discussionTimerActionSchema,
  seconds: z.number().int().positive().max(MAX_TIMER_SECONDS).optional(),
});
export type WsDiscussionTimerControlCommandInput = z.infer<
  typeof wsDiscussionTimerControlCommandSchema
>;

/** REST — `POST /api/admin/session` */
export const adminLoginCommandSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});
export type AdminLoginCommandInput = z.infer<typeof adminLoginCommandSchema>;

/** REST — `PATCH /api/admin/teams/:teamId` */
export const renameTeamCommandSchema = z.object({
  name: z.string().trim().min(1).max(MAX_TEAM_NAME_LENGTH),
});
export type RenameTeamCommandInput = z.infer<typeof renameTeamCommandSchema>;
