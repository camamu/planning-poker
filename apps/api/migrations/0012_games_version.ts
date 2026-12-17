import type { Kysely } from 'kysely';

/**
 * Concurrencia optimista al guardar una partida (docs/adr/0035-concurrencia-optimista-al-guardar.md):
 * cada guardado sube la versión y solo se aplica si sigue siendo la que se cargó. Las partidas que
 * ya existen empiezan en 0.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('games')
    .addColumn('version', 'integer', (column) => column.notNull().defaultTo(0))
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('games').dropColumn('version').execute();
}
