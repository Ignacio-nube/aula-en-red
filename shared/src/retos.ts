// Retos de 2 a 4: un alumno reta a hasta 3 compañeros a una carrera de tipeo, un quiz corto o un nivel de Scratch.
// El profe los prende y los apaga. No tocan los resultados, las marcas ni el avance en los niveles.
import type { PreguntaEnJuego } from './juego';
import type { RespuestaJuego } from './quiz';

export type JuegoReto = 'tipeo' | 'quiz' | 'scratch';
export const JUEGOS_RETO: readonly JuegoReto[] = ['tipeo', 'quiz', 'scratch'];
export const NOMBRE_RETO: Record<JuegoReto, string> = { tipeo: 'Carrera de tipeo', quiz: 'Quiz', scratch: 'Nivel de Scratch' };

/** A cuántos compañeros se puede retar a la vez (juegan hasta 4). */
export const MAX_RIVALES = 3;

export const TIEMPOS_RETO = {
  /** Cuánto espera una invitación. */
  invitacionMs: 30_000,
  /** Después de un "Ahora no", cuánto hay que esperar para volver a retar a esa persona. */
  insistirMs: 60_000,
  cuentaMs: 3_000,
  /** Cuánto se espera a que todas las compus abran el editor de Scratch. */
  prepararMs: 60_000,
  /** Cuánto tiene para volver el que se desconectó. */
  volverMs: 20_000,
  /** Cuánto queda el resultado en la pantalla grande. */
  resultadoMs: 15_000,
  duracionMs: { tipeo: 120_000, quiz: 120_000, scratch: 300_000 } satisfies Record<JuegoReto, number>,
} as const;

export const PREGUNTAS_RETO = { cantidad: 5, minimo: 3 } as const;

/** Cómo terminó cada uno, para ordenarlos. */
export interface MarcaReto {
  /** Respuestas correctas (quiz), letras (tipeo) o pasos (Scratch). */
  puntos: number;
  /** Cuánto tardó en terminar, o null si no llegó. */
  tiempoMs: number | null;
  /** Abandonó o se desconectó: queda detrás de los que siguieron. */
  fuera?: boolean;
}

/**
 * El puesto de cada uno (1 = ganó). Primero los que siguieron jugando; después, más puntos; si empatan, el que
 * terminó antes. Los que empatan en todo comparten puesto.
 */
export function puestosReto(marcas: readonly MarcaReto[]): number[] {
  const comparar = (a: MarcaReto, b: MarcaReto): number => {
    if (Boolean(a.fuera) !== Boolean(b.fuera)) return a.fuera ? 1 : -1;
    if (a.puntos !== b.puntos) return b.puntos - a.puntos;
    const ta = a.tiempoMs ?? Infinity;
    const tb = b.tiempoMs ?? Infinity;
    return ta === tb ? 0 : ta < tb ? -1 : 1;
  };
  return marcas.map((m) => 1 + marcas.filter((o) => comparar(o, m) < 0).length);
}

export interface PersonaReto {
  alumnoId: number;
  nombre: string;
  avatar: string;
}

export type FaseReto = 'preparar' | 'cuenta' | 'juego' | 'fin';
/** Por qué terminó: jugando, por tiempo, porque se fueron todos los demás, o lo cortó el profe. */
export type MotivoReto = 'jugado' | 'tiempo' | 'abandono' | 'desconexion' | 'cortado';
/** Por qué dejó de jugar alguien antes del final. */
export type SalidaReto = 'abandono' | 'desconexion';

export type AccionRetos =
  | { tipo: 'cortar'; retoId: number }
  /** De qué quizzes salen las preguntas. Se recuerda por comisión. */
  | { tipo: 'quizzes'; quizIds: number[] };

export type EnvioRetos =
  | { tipo: 'retar'; alumnoIds: number[]; juego: JuegoReto }
  /** El que retó: arranca con los que ya aceptaron, sin esperar al resto. */
  | { tipo: 'empezar' }
  /** El que retó lo cancela; uno que ya había aceptado, se baja. */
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
  /** `avance` va de 0 a 1. `puesto`: al final (null si se cortó). */
  jugadores: (PersonaReto & { avance: number; puesto: number | null; fuera: boolean })[];
}

/** Un invitado y lo que contestó (null: todavía no). */
export type InvitadoReto = PersonaReto & { acepta: boolean | null };

export interface RivalReto extends PersonaReto {
  avance: number;
  conectado: boolean;
  fuera: SalidaReto | null;
}

export interface FilaResultadoReto extends PersonaReto {
  puesto: number | null;
  puntos: number;
  fuera: SalidaReto | null;
  yo: boolean;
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
  /** Ya terminó y espera a los demás. */
  termine: boolean;
  /** Su lugar en la lista de jugadores: define su color, el mismo que en la pantalla grande. */
  orden: number;
  /** En el orden de la lista, sin él. */
  rivales: RivalReto[];
  tipeo?: { texto: string; posicion: number; errores: number };
  quiz?: { indice: number; total: number; pregunta: PreguntaEnJuego | null; /** Cómo le fue en las que ya respondió. */ aciertos: boolean[] };
  scratch?: { nivel: number; hechos: boolean[] };
  resultado?: {
    /** El de este alumno (null si se cortó). */
    puesto: number | null;
    motivo: MotivoReto;
    /** Este alumno abandonó o se desconectó. */
    fuera: SalidaReto | null;
    /** Todos, en orden de puesto. */
    tabla: FilaResultadoReto[];
  };
}

export interface VistaRetos {
  /** Profe y pantalla: los que se están jugando y los recién terminados. Alumno: vacío. */
  retos: TarjetaReto[];
  jugados: number;
  /** Profe: los quizzes elegidos para los retos. */
  quizIds?: number[];
  yo?: {
    /** Compañeros conectados. `libre`: se lo puede retar ahora. */
    companeros: (PersonaReto & { libre: boolean })[];
    /** Hay preguntas de los quizzes que eligió el profe. */
    hayQuiz: boolean;
    /** Lo retaron y todavía no contestó. `otros`: a quiénes más retaron junto con él. */
    invitacion: { de: PersonaReto; otros: PersonaReto[]; juego: JuegoReto; restanteMs: number } | null;
    /** Retó (o aceptó) y espera a que arranque. */
    esperando: { de: PersonaReto; organizo: boolean; invitados: InvitadoReto[]; juego: JuegoReto; restanteMs: number } | null;
    duelo: DueloReto | null;
  };
}
