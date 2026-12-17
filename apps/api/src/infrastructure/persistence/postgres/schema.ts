import type { ColumnType, Generated } from 'kysely';

export interface GameTable {
  id: string;
  name: string;
  /** Array de `CardValue.raw` en orden de presentación, serializado a JSON al escribir. */
  deck: ColumnType<ReadonlyArray<string>, string, string>;
  auto_reveal: boolean;
  who_can_reveal: string;
  /** Array de `ParticipantId.value`, serializado a JSON al escribir. */
  named_revealers: ColumnType<ReadonlyArray<string>, string, string>;
  allow_vote_change: boolean;
  celebrate: boolean;
  throw_emojis: boolean;
  /** Ajuste «Nevada» (ADR 0031). */
  snow: boolean;
  /** F5 — segundos de cuenta atrás por ronda, o `null` si está desactivada. */
  countdown_seconds: number | null;
  reveal_on_timeout: boolean;
  /** Equipo del que salió la baraja, o `null` si la partida se creó fuera de un equipo. */
  team_id: string | null;
  created_at: Generated<Date>;
  /** Sube en cada guardado; `save()` solo escribe si sigue siendo la que leyó (ADR 0035). */
  version: Generated<number>;
}

export interface ParticipantTable {
  id: string;
  game_id: string;
  display_name: string;
  role: string;
  is_facilitator: boolean;
  /** Orden de entrada a la partida; base de `Game.currentDealer()`. Mismo patrón que issues/rounds. */
  position: number;
  /** Baja lógica: ver docs/adr/0015-presencia-y-salida-de-participantes.md. */
  left: ColumnType<boolean, boolean | undefined, boolean>;
  /** `HatId` del dominio, o `null` sin sombrero. */
  hat: ColumnType<string | null, string | null | undefined, string | null>;
}

export interface IssueTable {
  id: string;
  game_id: string;
  position: number;
  title: string;
  description: string | null;
  external_url: string | null;
  status: string;
  final_estimate_raw: string | null;
  /** Cuándo se aceptó la estimación; `null` si no se ha estimado o es anterior a la migración 0008. */
  estimated_at: Date | null;
}

export interface RoundTable {
  id: string;
  game_id: string;
  issue_id: string;
  position: number;
  round_number: number;
  status: string;
  revealed_at: Date | null;
  /** F5 — fecha límite de la cuenta atrás con la que se abrió la ronda, o `null`. */
  timer_deadline: Date | null;
  /** Cuándo se abrió la ronda; `null` en las anteriores a la migración 0008. */
  opened_at: Date | null;
  /** `RoundMode` del dominio. Las rondas anteriores a la migración 0009 son todas `LIVE`. */
  mode: ColumnType<string, string | undefined, string>;
}

export interface VoteTable {
  round_id: string;
  participant_id: string;
  card_raw: string;
}

export interface TeamTable {
  id: string;
  slug: string;
  name: string;
  token_hash: string;
  created_at: Generated<Date>;
}

export interface TeamWebhookTable {
  id: string;
  team_id: string;
  url: string;
  /** `WebhookEvent`s del dominio, en el orden elegido. */
  events: ColumnType<ReadonlyArray<string>, string, string>;
  secret: string;
  created_at: Generated<Date>;
}

export interface DeckTable {
  id: string;
  /** `null` = baraja de sistema. */
  team_id: string | null;
  name: string;
  /** Array de `CardValue.raw` en orden de presentación, serializado a JSON al escribir. */
  cards: ColumnType<ReadonlyArray<string>, string, string>;
  created_at: Generated<Date>;
}

export interface Database {
  games: GameTable;
  participants: ParticipantTable;
  issues: IssueTable;
  rounds: RoundTable;
  votes: VoteTable;
  teams: TeamTable;
  team_webhooks: TeamWebhookTable;
  decks: DeckTable;
}
