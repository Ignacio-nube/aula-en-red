/** Un color por jugador, el mismo en la barra de arriba del alumno y en la pantalla grande. */
export const COLOR_JUGADOR = ['bg-pd-celeste-oscuro', 'bg-amber-500', 'bg-emerald-500', 'bg-fuchsia-500'] as const;

export const colorJugador = (i: number) => COLOR_JUGADOR[i % COLOR_JUGADOR.length];

/** La medalla de cada puesto al final (con 2 jugadores, solo la copa). */
export function medalla(puesto: number | null, jugadores: number): string {
  if (puesto === 1) return '🏆';
  if (jugadores > 2 && puesto === 2) return '🥈';
  if (jugadores > 2 && puesto === 3) return '🥉';
  return '';
}
