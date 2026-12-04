// Retos de a dos: un alumno reta a otro a una carrera de tipeo, un quiz corto o un nivel de Scratch.
// El profe los prende y los apaga. No tocan los resultados, las marcas ni el avance en los niveles.
import type { PreguntaEnJuego } from './juego';
import type { RespuestaJuego } from './quiz';

export type JuegoReto = 'tipeo' | 'quiz' | 'scratch';
export const JUEGOS_RETO: readonly JuegoReto[] = ['tipeo', 'quiz', 'scratch'];
export const NOMBRE_RETO: Record<JuegoReto, string> = { tipeo: 'Carrera de tipeo', quiz: 'Quiz', scratch: 'Nivel de Scratch' };

export const TIEMPOS_RETO = {
  /** Cuánto espera una invitación. */
  invitacionMs: 30_000,
  /** Después de un "Ahora no", cuánto hay que esperar para volver a retar a esa persona. */
  insistirMs: 60_000,
  cuentaMs: 3_000,
  /** Cuánto se espera a que las dos compus abran el editor de Scratch. */
  prepararMs: 60_000,
  /** Cuánto tiene para volver el que se desconectó. */
  volverMs: 20_000,
  /** Cuánto queda el resultado en la pantalla grande. */
  resultadoMs: 15_000,
  duracionMs: { tipeo: 120_000, quiz: 120_000, scratch: 300_000 } satisfies Record<JuegoReto, number>,
} as const;

export const PREGUNTAS_RETO = { cantidad: 5, minimo: 3 } as const;

/** Cómo terminó cada uno, para decidir quién ganó. */
export interface MarcaReto {
  /** Respuestas correctas (quiz), letras (tipeo) o pasos (Scratch). */
  puntos: number;
  /** Cuánto tardó en terminar, o null si no llegó. */
  tiempoMs: number | null;
}

/** 0 o 1: quién ganó. null: empate. Más puntos; si empatan, el que terminó antes. */
export function ganadorReto(a: MarcaReto, b: MarcaReto): 0 | 1 | null {
  if (a.puntos !== b.puntos) return a.puntos > b.puntos ? 0 : 1;
  const ta = a.tiempoMs ?? Infinity;
  const tb = b.tiempoMs ?? Infinity;
  return ta === tb ? null : ta < tb ? 0 : 1;
}

export interface PersonaReto {
  alumnoId: number;
  nombre: string;
  avatar: string;
}

export type FaseReto = 'preparar' | 'cuenta' | 'juego' | 'fin';
/** Por qué terminó. */
export type MotivoReto = 'jugado' | 'tiempo' | 'abandono' | 'desconexion' | 'cortado';

export type AccionRetos = { tipo: 'cortar'; retoId: number };

export type EnvioRetos =
  | { tipo: 'retar'; alumnoId: number; juego: JuegoReto }
  /** Se arrepintió antes de que le contesten. */
  | { tipo: 'cancelar' }
  | { tipo: 'contestar'; acepta: boolean }
  /** Scratch: ya se abrió el editor. */
  | { tipo: 'listo'; retoId: number }
  | { tipo: 'tipeo'; retoId: number; posicion: number; errores: number }
  | { tipo: 'respuesta'; retoId: number; indice: number; respuesta: RespuestaJuego }
  | { tipo: 'pasos'; retoId: number; hechos: boolean[] }
  /** Durante el juego, abandona. Con el resultado a la vista, vuelve a la sala. */
  | { tipo: 'salir'; retoId: number };

export interface TarjetaReto {
  id: number;
  juego: JuegoReto;
  fase: FaseReto;
  /** `avance` va de 0 a 1. */
  jugadores: (PersonaReto & { avance: number; gano: boolean })[];
  empate: boolean;
}

export interface DueloReto {
  id: number;
  juego: JuegoReto;
  fase: FaseReto;
  /** Cuenta: hasta que arranca. Juego: hasta el tiempo máximo. */
  restanteMs: number;
  transcurridoMs: number;
  /** De 0 a 1. */
  avance: number;
  /** Ya terminó y espera al otro. */
  termine: boolean;
  rival: PersonaReto & { avance: number; conectado: boolean };
  tipeo?: { texto: string; posicion: number; errores: number };
  quiz?: { indice: number; total: number; pregunta: PreguntaEnJuego | null; /** Cómo le fue en las que ya respondió. */ aciertos: boolean[] };
  scratch?: { nivel: number; hechos: boolean[] };
  resultado?: { salida: 'gano' | 'perdio' | 'empate'; motivo: MotivoReto; /** Quién abandonó o se desconectó fue este alumno. */ fuiYo: boolean; mios: number; suyos: number };
}

export interface VistaRetos {
  /** Profe y pantalla: los que se están jugando y los recién terminados. Alumno: vacío. */
  retos: TarjetaReto[];
  jugados: number;
  yo?: {
    /** Compañeros conectados. `libre`: se lo puede retar ahora. */
    companeros: (PersonaReto & { libre: boolean })[];
    /** Hay preguntas de quizzes que la comisión ya jugó. */
    hayQuiz: boolean;
    invitacion: { de: PersonaReto; juego: JuegoReto; restanteMs: number } | null;
    esperando: { a: PersonaReto; juego: JuegoReto; restanteMs: number } | null;
    duelo: DueloReto | null;
  };
}
