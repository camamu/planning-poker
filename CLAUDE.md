# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Planning Poker — an internal, no-account estimation tool for a team (live voting, custom decks, spectators, discussion timer). TypeScript/Node monorepo, hexagonal architecture, dockerized.

The numbered docs in `docs/` are the source of truth and are not summarized here — read them, don't rely on this file for their content:
`00` entorno · `01` especificación funcional · `02` decisiones técnicas y plan por bloques · `03` CI/CD · `04` brief de diseño (material para Claude Design, not for Claude Code) · `05` estructura y fronteras de `apps/web` · `06-despliegue` producción en Render + Cloudflare Workers + Supabase · `06-handoff-diseno` el handoff Nocturne del bloque 6 · `07` plan v2, bloques 11 a 21 · `08` webhooks salientes (guía para quien configura el receptor, no para Claude Code).

**Before starting a new block of the plan:** read `docs/02-decisiones-y-plan.md` §5 and whichever doc(s) that block references. Blocks 11+ live in `docs/07-plan-v2.md`: read the block's section there and its draft ADR (0019–0029), and update that ADR in the same PR if the implementation deviates.

The project is built in ordered blocks (see `docs/02-decisiones-y-plan.md` §5). As of now **blocks 1 through 7** are done: monorepo/tooling/architectural barrier/Docker from block 1, the `Game` aggregate with the 10 business invariants under test from block 2 (`docs/adr/0001-modelo-de-dominio-de-estimacion.md`), the use cases (`CreateGame`, `JoinGame`, `AddIssue`, `StartVotingRound`, `CastVote`, `RevealRound`) backed by `InMemoryGameRepository` from block 3 (`docs/adr/0002-casos-de-uso-y-repositorio-in-memory.md`), Postgres persistence via Kysely from block 4, the Fastify + Socket.IO transport from block 5, the full `@pp/web` frontend from block 6 — built from the Nocturne design handoff and deliberately extended beyond the plan's original block 6/7/8 split (dealer rotation, discussion timer, emoji throw, live settings) per `docs/adr/0005-extension-de-alcance-bloque-6.md` — and `Team` + persisted `Deck`/`SavedDeck` (system and custom), a real deck selector on game creation, and a functional custom-deck editor at `/t/:slug?k=token` from block 7 (`docs/adr/0006-equipos-y-barajas.md`), the CI/CD workflows and automatic versioning from block 9 (`docs/adr/0007-produccion-ci-cd.md`), and the managed deployment — Render + Cloudflare Workers + Supabase — from block 10 (`docs/adr/0008-despliegue-gestionado.md`, revised by `docs/adr/0011-cloudflare-workers-en-vez-de-pages.md`). No blocks left in the plan's table.

## Commands

```bash
pnpm install               # install deps (pnpm via Homebrew; corepack is not bundled in this Node build)
pnpm verify                 # lint + typecheck + arch + test — run this before considering any change done
pnpm lint                   # eslint . (flat config, typescript-eslint strictTypeChecked)
pnpm typecheck               # pnpm -r typecheck (each workspace runs tsc --noEmit)
pnpm arch                    # dependency-cruiser barrier over apps/api/src and apps/web/src
pnpm test                    # pnpm -r test (vitest run per workspace)
pnpm --filter @pp/api test:unit      # vitest run tests/domain tests/use-cases tests/infrastructure (no DB, no HTTP)
pnpm --filter @pp/api test:contract  # vitest run tests/contract (same suite against in-memory + Postgres repos, once they exist)
pnpm --filter @pp/api test:e2e       # vitest run tests/e2e
pnpm --filter @pp/api exec vitest run tests/domain/some.test.ts   # single test file
pnpm --filter @pp/api exec vitest run -t "nombre del test"        # single test by name
pnpm dev                    # docker compose up (api + db)
docker compose up -d --build && docker compose logs -f api
```

`pnpm verify` is exactly what CI will run — if a check isn't in that command, it isn't gating anything.

## Architecture

Hexagonal / ports-and-adapters, enforced mechanically, not by convention. `apps/api/src/`:

- `domain/` — the aggregate `Game` and its invariants. Zero framework imports, zero `Date.now()`/filesystem/network. Time comes in only via a `Clock` port.
- `application/` — thin use cases (load aggregate → invoke domain method → persist → publish events) plus `ports/` (driving + driven interfaces). A use case with an `if` deciding business rules is a bug — that logic belongs in the aggregate.
- `infrastructure/` — everything concrete: HTTP (Fastify), realtime (Socket.IO), persistence (Postgres/Kysely + an in-memory implementation for tests), config/env.
- `main.ts` — the only composition root. It's the only file allowed to wire concrete infrastructure implementations together (enforced by dependency-cruiser's `solo-main-cablea` rule).

**`.dependency-cruiser.cjs` is the architectural barrier**, run via `pnpm arch`. Rules: `domain/` cannot import from `application/`/`infrastructure/`/external libs; `application/` cannot import from `infrastructure/`; only `main.ts` may import concrete `Repository`/`Broadcaster` implementations from `infrastructure/persistence` or `infrastructure/realtime`; no circular deps. If you touch `domain/` and `pnpm arch` doesn't complain when it should, the config's `tsConfig.fileName` must stay an absolute path (`path.join(__dirname, 'apps/api/tsconfig.json')`) — a relative path there fails to resolve `tsconfig.base.json`'s `extends` when invoked from the repo root.

Domain aggregate shape (target, not yet built) is fully specified in `docs/01-especificacion.md` §3: `Game` owns `Participants`, `Issues`, `VotingRounds`; `CardValue`/`Deck`/`RoundResult` are the key value objects. The 10 numbered business invariants there (one vote per participant, no voting on revealed rounds, votes hidden until reveal, etc.) are the test list for the domain block — one test per invariant, named after the rule (`no permite votar a un espectador`), not the method.

### Monorepo layout

pnpm workspace, 3 packages: `@pp/api` (Fastify backend), `@pp/web` (React + Vite + Tailwind frontend, built in block 6), `@pp/contracts` (shared zod schemas/types between api and web — `events.ts`/`commands.ts`/`views.ts`).

`apps/web/src/` mirrors the backend's hexagonal split with different names: `design-system/` (pure, no business knowledge — the equivalent of `domain/`), `features/` (equivalent of `application/`), `shared/` (equivalent of `infrastructure/` — API client, socket, store). Rules and rationale in `apps/web/CLAUDE.md` and `docs/05-estructura-frontend.md`.

### Test layout (`apps/api/tests/`)

`domain/` and `use-cases/` — fast, no infra, run by `test:unit`. `contract/` — same repository test suite run against both the in-memory and the Postgres adapter. `e2e/` — real stack, two WebSocket clients. The mandatory e2e test once sockets exist: verify the raw WS payload never contains another participant's vote value before reveal (invariant 7 — the one whose failure is invisible in the UI). `InMemoryGameRepository` hands out the same `Game` instance on every `findById`, so lost updates between concurrent load → save cycles can only show up against Postgres (`tests/contract/`); the e2e server is in-memory too.

## Stack decisions (locked, see `docs/02-decisiones-y-plan.md` §1)

Fastify · Socket.IO · Postgres via `pg` + Kysely (query builder, not an ORM — mappers stay explicit) · Zod for edge validation in `packages/contracts` · Vitest · React + Vite + Tailwind + Zustand for the frontend · manual composition root in `main.ts` (no DI container) · no accounts, URL-based auth with a facilitator token.

## Environment / config

`apps/api/src/infrastructure/config/env.ts` validates `process.env` with zod at startup and throws loudly if anything is missing (`DATABASE_URL`, `PORT`, `NODE_ENV`, `CORS_ORIGIN`, `LOG_LEVEL`, `SESSION_SECRET`; `ADMIN_USERNAME` + `ADMIN_PASSWORD_HASH` are optional but must come together — without them `/admin` is disabled). Nothing else in the codebase should read `process.env` directly. `.env.example` documents all keys; real `.env` is gitignored.

The `pg.Pool` in `main.ts` has a `.on('error', ...)` handler — without it, an idle client error (e.g. the DB container going down) crashes the whole Node process instead of `/ready` degrading to 503. Don't remove it.

## Permanent rules (apply to every block, not just setup)

1. No framework/library imports in `domain/` — not zod, not Fastify, not the Postgres driver, not `Date.now()`.
2. No `any`, no `as` to silence the compiler. If the type doesn't fit, the model is wrong.
3. Use cases don't decide business rules — they load, invoke a domain method, persist, publish.
4. One test per invariant, named after the rule, not the method under test.
5. No comments explaining _what_ code does — only _why_, for non-obvious decisions.
6. Domain names stay in English in code; ubiquitous language (`revelar`/`reveal`, `facilitador`, `ronda`) is documented in `docs/adr`.
7. Every structural decision gets an ADR in `docs/adr/NNNN-titulo.md` (context, decision, consequences — half a page).
8. **Git-flow, two long-lived branches: `develop` and `main`.** Branch every plan block from `develop` updated, named `feat/NN-nombre-del-bloque`, PR against `develop`, CI green before merge. **Never push directly to `develop` or `main`**, and never branch from `main`. `main` only moves via merging `develop` into it to cut a release — that merge is a human decision, never Claude Code's. **Never merge any PR yourself** — leave it ready (or in draft while still working) and stop there. (`docs/03-ci-cd.md` §7 specifies the workflows and the branch protection; the six workflows live in `.github/workflows/`, but the Ruleset itself is still a pending manual step for a human.)
9. Conventional commits: `feat(scope): ...`. Valid scopes: `domain`, `app`, `infra`, `web`, `contracts`, `ci`, `docker`, `deps` (enforced by commitlint, see `commitlint.config.js`).

## Frontend

`apps/web/CLAUDE.md` holds that folder's own dependency rules and loads automatically when working on files inside it — don't duplicate its content here. The Nocturne design handoff (`docs/design/`, `docs/06-handoff-diseno.md`) landed in block 6: `design-system/` has the ported tokens and components, `features/` and `shared/` wire them to the real backend.

## Estado

Bloque actual del plan: 10 (despliegue gestionado) cerrado — `docs/adr/0008-despliegue-gestionado.md`. Bloque 6 ya había adelantado partes de los bloques 7 y 8 del handoff Nocturne (dealer, temporizador de discusión, emojis, espectadores — `docs/adr/0005-extension-de-alcance-bloque-6.md`), y el bloque 7 cerró el resto de equipos y barajas (`docs/adr/0006-equipos-y-barajas.md`), así que el 8 no necesitó una PR propia. El bloque 9 entregó los cinco workflows de CI/CD (`.github/workflows/`) que `docs/00-setup-entorno.md` situaba en el bloque 1 (`docs/adr/0007-produccion-ci-cd.md`). El bloque 10 cambia el destino del despliegue: de VPS + Dokploy a **Render (API) + Cloudflare Workers (front) + Supabase (BD)**, con `deploy.yml` reescrito en tres jobs (migraciones → API → front), `heartbeat.yml` nuevo y `docker-compose.prod.yml` borrado; el documento vigente es `docs/06-despliegue.md`. El front pasó de Cloudflare Pages a Cloudflare Workers con assets tras el primer despliegue real (`docs/adr/0011-cloudflare-workers-en-vez-de-pages.md`): el dashboard de Cloudflare, en cuentas nuevas, crea un Worker en vez de un proyecto Pages clásico. El Ruleset de GitHub, crear las cuentas de los tres servicios y cargar sus secretos son pasos manuales pendientes de un humano (ver el ADR). No queda ningún bloque más en la tabla de `docs/02-decisiones-y-plan.md` §5. Fuera de la tabla de bloques, la presencia en tiempo real y la salida/baja de participantes (auto-revelado solo con presentes, `docs/adr/0015-presencia-y-salida-de-participantes.md`) el cambio de baraja en sala (`docs/adr/0014-cambiar-baraja-en-sala.md`, abierto a cualquier participante por `docs/adr/0018-baraja-abierta-y-emojis-por-defecto.md`, que además activa los emojis por defecto) y los sombreros de avatar (`docs/adr/0017-sombreros-de-avatar.md`) se añadieron como extensiones. El bloque 11 del plan v2 (`docs/07-plan-v2.md`) añadió editar, borrar y reordenar tareas desde el panel de la cola (`docs/adr/0019-gestion-de-tareas.md`), el bloque 12 la comparación con la ronda anterior al volver a votar (`docs/adr/0020-comparar-rondas.md`), el bloque 13 el traspaso de facilitador: ceder el rol, tomar el relevo si no está conectado y salir cediéndolo (`docs/adr/0021-traspaso-de-facilitador.md`), el bloque 14 el despertar de la API desde el cliente: `GET /health` con reintentos al cargar, banner «Despertando el servidor…» y botones que necesitan la API deshabilitados hasta que responde, más un `warmup.yml` manual opcional (`docs/adr/0022-despertar-la-api.md`) y el bloque 15 la importación de tareas desde texto, CSV o enlaces (`parseIssueInput` en el cliente, `POST /api/games/:id/issues/batch`, un único evento `issues_imported`; `docs/adr/0023-importar-tareas.md`) y el bloque 16 los tiempos de ronda (`Round.openedAt`, `Issue.estimatedAt`, migración `0008`) y el histórico de partidas del equipo: puerto de consulta `GameHistoryReader`, `GET /api/teams/:slug/games` paginado por fecha, pestaña «Partidas» en la página del equipo y «Partidas recientes» en la portada desde `localStorage` (`docs/adr/0024-tiempos-e-historico.md`), y el bloque 17 el resumen de sesión: `toGameSummaryView` (solo agregados de rondas reveladas, sin votos individuales), `GET /api/games/:id/summary` abierto a quien tenga el enlace de la partida, y la página `/games/:gameId/summary` que se abre en otra pestaña desde la `TopBar`, el panel de resultados al terminar y el histórico del equipo (`docs/adr/0025-resumen-de-sesion.md`), y el bloque 18 la exportación del resumen en el cliente: `toCsv` (RFC 4180, BOM, `;` por defecto o `,`, celdas que parecen fórmulas desactivadas, compatible con `parseIssueInput`) y `toMarkdown`, con los botones «Descargar CSV» y «Copiar Markdown» en la página de resumen (`docs/adr/0026-exportacion-en-cliente.md`), y el bloque 19 la votación asíncrona: `Round.mode` (`LIVE`/`ASYNC`, migración `0009`), varias rondas en diferido abiertas a la vez que conviven con la mesa (`openAsyncRounds`, `castAsyncVote`, `revealAsyncRounds`, `setFinalEstimate` con `issueId`), `GameView.asyncRounds` sin cartas ajenas hasta el revelado (e2e de la invariante 7 con tres clientes) y, en el panel de tareas, abrir tareas en diferido, votar desde un modal, revelar en lote y aceptar la estimación (`docs/adr/0027-votacion-asincrona.md`), y el bloque 20 los webhooks salientes: `Team` con hasta 3 `Webhook` (URL https, eventos `issue.estimated`/`issues.imported`/`session.summary`, secreto generado por la api y mostrado una vez, migración `0010` con RLS), `DispatchWebhooks` enganchado por un `CompositeEventPublisher` en segundo plano, cuerpo versionado sin votos individuales (`toWebhookPayload`, esquemas en `contracts/webhooks.ts`), `HttpWebhookSender` con firma HMAC, reintentos 1/5/25 s y protección SSRF en la conexión, `webhook_failed` a la sala, y en la web la pestaña «Webhooks» del equipo y «Enviar resumen»; la guía para el receptor es `docs/08-webhooks.md` (`docs/adr/0028-webhooks-salientes.md`). El bloque 21 añadió la página principal en `/` (opción A de tres maquetas: cabecera con la mesa real de la sala, «Volver a lo tuyo», cómo funciona, funcionalidades desde `features/landing/content.ts`, sin cuentas y versión en el pie; sin llamadas a la API ni aviso de servidor), movió el formulario a `/games/new` con redirección de los enlaces antiguos `/?team=…` y añadió los metadatos Open Graph y `noindex` (`docs/adr/0029-pagina-principal.md`); desde ahora cada bloque que entregue algo visible añade su línea en `content.ts`. El panel de gestión `/admin` (salas, equipos y barajas; una cuenta de administración por entorno con `ADMIN_USERNAME`/`ADMIN_PASSWORD_HASH`, opcional) está en `docs/adr/0030-panel-de-gestion.md`. La ambientación navideña, variante Nochebuena (del 1 de diciembre al 6 de enero según la fecha del navegador, `data-season="winter"` en `<html>`, `?temporada=invierno` para verla fuera de fechas): nieve que cuaja con `Snowfall` y muñeco de cada uno sin API, guirnalda que se enciende con los votos, baraja y logo de invierno, cuatro gorros de temporada y el ajuste de sala `snow` (migración `0011`) más el botón personal ❄️, y en la 1.11.0 la bola de nieve lanzable (❄️ por `emoji_thrown`, sin API), la nieve en la portada, el consenso nevado y el cascabel al revelar, está en `docs/adr/0031-ambientacion-navidena.md`. La sala en un móvil en vertical (por debajo de 640 px: tarea encima de la mesa, asientos en rejilla de cuatro columnas, mano fija abajo con «Revelar las cartas · N de M», emojis bajo la mesa; y por debajo de 768 px la cabecera con menú ☰), siguiendo `docs/06-handoff-diseno.md` §8, está en `docs/adr/0032-sala-en-movil-vertical.md`. El selector de emojis (datos de `emojibase-data` servidos por la propia web en `/emojibase/` con el plugin `pp-emojibase` de `vite.config.ts`, en español y con el aspecto de Nocturne) está en `docs/adr/0033-selector-de-emojis.md`. Los emojis de toda la web son los de Fluent Emoji plano (un SVG por emoji en `/emoji/<clave>.svg` con el plugin `pp-fluent-emoji` de `apps/web/build/emojiAssets.ts`, componentes `Emoji` y `EmojiText` de `design-system/`, y el selector limitado a los que Fluent dibuja): `docs/adr/0034-emojis-fluent.md`. Los votos que se marcaban como emitidos y luego no salían al revelar eran guardados concurrentes que se pisaban: `PostgresGameRepository.save()` comprueba `games.version` (migración `0012`) y lanza `ConcurrentGameUpdateError`, y los casos de uso que guardan la partida se repiten enteros con `retryOnConflict` (`docs/adr/0035-concurrencia-optimista-al-guardar.md`). Actualiza esta línea al cerrar cada bloque.

## Known local-environment gotchas

- Node here is 26.x (newer than the 22 LTS the docs assume) and doesn't bundle corepack — pnpm is installed via Homebrew, not `corepack enable`.
- TypeScript is pinned to `6.0.3` in root `devDependencies`, not the installed-but-newer `7.x`, because `typescript-eslint` doesn't yet support TS 7's peer range.
- `pnpm-workspace.yaml` has `allowBuilds: { esbuild: true }` — pnpm gates postinstall scripts by default; esbuild (a vitest/tsx transitive dep) needs it.
- Docker builds use `node:26-alpine` (matching the local Node) with `npm install -g pnpm` in the base stage, for the same corepack reason as above.
