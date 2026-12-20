import { ConcurrentGameUpdateError } from '../ports/GameRepository.js';

/**
 * Con N personas guardando a la vez, en cada vuelta gana al menos una, así que N intentos bastan.
 * 10 cubre una mesa entera votando en el mismo instante; pasado eso, el error llega al cliente.
 */
const MAX_ATTEMPTS = 10;

/**
 * Repite `attempt` desde el principio, recargando la partida, si `save()` descubre que otro guardado
 * se le adelantó (ADR 0035). `attempt` tiene que ser el caso de uso entero, de la carga a la
 * publicación: así un intento perdido no ha publicado nada y el siguiente decide sobre el estado
 * nuevo (un voto que llega tras el revelado falla como tal en vez de reabrir la ronda).
 */
export async function retryOnConflict<T>(attempt: () => Promise<T>): Promise<T> {
  for (let attempts = 1; ; attempts++) {
    try {
      return await attempt();
    } catch (error) {
      if (!(error instanceof ConcurrentGameUpdateError) || attempts >= MAX_ATTEMPTS) throw error;
    }
  }
}
