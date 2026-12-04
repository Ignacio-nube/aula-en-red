import {
  esRespuestaCorrecta,
  ganadorReto,
  JUEGOS_RETO,
  LETRAS_POR_PALABRA,
  mezclar,
  NIVELES_SCRATCH,
  PPM_MAXIMO,
  PREGUNTAS_RETO,
  problemasPregunta,
  textoFacil,
  TIEMPOS_RETO,
  type AccionRetos,
  type Ack,
  type AlumnoConectado,
  type DueloReto,
  type EnvioRetos,
  type FaseReto,
  type JuegoReto,
  type MotivoReto,
  type PersonaReto,
  type PreguntaQuiz,
  type Quiz,
  type RespuestaJuego,
  type RolSocket,
  type TarjetaReto,
  type VistaRetos,
} from '@aula/shared';
import { db } from '../db';
import { listarTextos } from '../db/tipeo';
import type { ContextoActividad, InstanciaActividad, ModuloActividad } from './tipos';

const ahora = () => performance.now();
const LETRAS_POR_MS = (PPM_MAXIMO * LETRAS_POR_PALABRA) / 60_000;
/** Los textos de la carrera son para un rato: para un reto alcanza con esto. */
const LETRAS_RETO = 160;

interface Jugador extends PersonaReto {
  /** Letras, pasos o respuestas correctas. */
  puntos: number;
  errores: number;
  aciertos: boolean[];
  pasos: boolean[];
  tiempoMs: number | null;
  listo: boolean;
  /** Volvió a la sala: ya no mira el resultado. */
  salio: boolean;
  seFue: NodeJS.Timeout | null;
}

interface Reto {
  id: number;
  juego: JuegoReto;
  fase: FaseReto;
  jugadores: [Jugador, Jugador];
  texto: string;
  preguntas: PreguntaQuiz[];
  nivel: number;
  /** performance.now() en que arrancó el juego y en que termina la fase. */
  inicio: number;
  finFase: number;
  timer: NodeJS.Timeout | null;
  resultado: { ganador: 0 | 1 | null; motivo: MotivoReto; culpable: number | null; cuando: number } | null;
}

interface Invitacion {
  de: PersonaReto;
  a: PersonaReto;
  juego: JuegoReto;
  vence: number;
  timer: NodeJS.Timeout;
}

/** Preguntas de quizzes que esta comisión ya jugó: nadie ve por adelantado uno que falta tomar. */
function preguntasJugadas(comisionId: number): PreguntaQuiz[] {
  const unicas = new Map<string, PreguntaQuiz>();
  const filas = db
    .prepare<[number], { quiz_json: string; ultima_cerrada: number }>(
      'SELECT quiz_json, ultima_cerrada FROM sesiones WHERE comision_id = ? AND ultima_cerrada >= 0 ORDER BY id DESC LIMIT 30',
    )
    .all(comisionId);
  for (const f of filas) {
    try {
      for (const p of (JSON.parse(f.quiz_json) as Quiz).preguntas.slice(0, f.ultima_cerrada + 1)) {
        if (p.tipo !== 'tipeo' && problemasPregunta(p).length === 0) unicas.set(p.texto.trim().toLowerCase(), p);
      }
    } catch (err) {
      console.error('No se pudo leer un quiz jugado:', err);
    }
  }
  return [...unicas.values()];
}

function alAzar<T>(lista: readonly T[], cantidad: number): T[] {
  const r = [...lista];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j]!, r[i]!];
  }
  return r.slice(0, cantidad);
}

function textoDeReto(): string {
  const texto = textoFacil(alAzar(listarTextos(), 1)[0]?.texto ?? 'el que practica un poco todos los dias escribe cada vez mas rapido');
  if (texto.length <= LETRAS_RETO) return texto.trim();
  return texto.slice(0, texto.lastIndexOf(' ', LETRAS_RETO)).trim();
}

/** El nivel más alto que los dos ya completaron (o el primero). */
function nivelDeReto(a: number, b: number): number {
  const fila = db
    .prepare<[number, number], { nivel: number | null }>(
      `SELECT MAX(x.nivel) AS nivel FROM scratch_niveles x JOIN scratch_niveles y ON y.nivel = x.nivel
       WHERE x.alumno_id = ? AND y.alumno_id = ? AND x.completo = 1 AND y.completo = 1`,
    )
    .get(a, b);
  return Math.min(fila?.nivel ?? 1, NIVELES_SCRATCH.length);
}

class Retos implements InstanciaActividad<'retos'> {
  readonly tipo = 'retos';
  private siguienteId = 1;
  private jugados = 0;
  private readonly retos = new Map<number, Reto>();
  /** Por quien la recibe. */
  private readonly invitaciones = new Map<number, Invitacion>();
  /** "de-a" → hasta cuándo no puede insistir. */
  private readonly rechazos = new Map<string, number>();
  private readonly preguntas: PreguntaQuiz[];

  constructor(private readonly ctx: ContextoActividad) {
    this.preguntas = preguntasJugadas(ctx.comisionId);
  }

  /** Si se reinicia el servidor vuelven prendidos, sin los que se estaban jugando. */
  guardar(): Record<string, never> {
    return {};
  }

  private get hayQuiz(): boolean {
    return this.preguntas.length >= PREGUNTAS_RETO.minimo;
  }

  private retoDe(alumnoId: number): Reto | undefined {
    return [...this.retos.values()].find((r) => r.jugadores.some((j) => j.alumnoId === alumnoId && !j.salio));
  }

  private enviada(alumnoId: number): Invitacion | undefined {
    return [...this.invitaciones.values()].find((i) => i.de.alumnoId === alumnoId);
  }

  /** No está jugando ni esperando una respuesta. Mirando un resultado sí se lo puede retar. */
  private libre(alumnoId: number): boolean {
    const r = this.retoDe(alumnoId);
    return (!r || r.fase === 'fin') && !this.invitaciones.has(alumnoId) && !this.enviada(alumnoId);
  }

  private sacarInvitacion(i: Invitacion): void {
    clearTimeout(i.timer);
    if (this.invitaciones.get(i.a.alumnoId) === i) this.invitaciones.delete(i.a.alumnoId);
  }

  // --- invitar ---------------------------------------------------------------------------

  private retar(yo: AlumnoConectado, rivalId: number, juego: JuegoReto): Ack {
    if (!JUEGOS_RETO.includes(juego)) return { ok: false, error: 'Ese juego no existe.' };
    if (rivalId === yo.id) return { ok: false, error: 'Elegí a otra persona.' };
    const rival = this.ctx.conectados().find((a) => a.id === rivalId);
    if (!rival) return { ok: false, error: 'Esa persona ya no está conectada.' };
    if (juego === 'quiz' && !this.hayQuiz) return { ok: false, error: 'Todavía no jugaron ningún quiz en clase.' };

    // Se retaron a la vez: no hace falta que nadie acepte.
    const cruzada = this.invitaciones.get(yo.id);
    if (cruzada?.de.alumnoId === rivalId) {
      this.sacarInvitacion(cruzada);
      this.empezar(cruzada.de, cruzada.a, cruzada.juego);
      return { ok: true };
    }
    if (!this.libre(yo.id)) return { ok: false, error: 'Primero terminá el reto que tenés.' };
    if (!this.libre(rivalId)) return { ok: false, error: `${rival.nombre} está en otro reto. Probá en un rato.` };
    if ((this.rechazos.get(`${yo.id}-${rivalId}`) ?? 0) > ahora()) return { ok: false, error: `${rival.nombre} no puede ahora. Retá a otra persona.` };

    const persona = (a: AlumnoConectado): PersonaReto => ({ alumnoId: a.id, nombre: a.nombre, avatar: a.avatar });
    const i: Invitacion = {
      de: persona(yo),
      a: persona(rival),
      juego,
      vence: ahora() + TIEMPOS_RETO.invitacionMs,
      timer: setTimeout(() => {
        this.sacarInvitacion(i);
        this.ctx.avisar(true);
      }, TIEMPOS_RETO.invitacionMs),
    };
    this.invitaciones.set(rivalId, i);
    return { ok: true };
  }

  private contestar(alumnoId: number, acepta: boolean): Ack {
    const i = this.invitaciones.get(alumnoId);
    if (!i) return { ok: false, error: 'Ese reto ya venció.' };
    this.sacarInvitacion(i);
    if (!acepta) {
      this.rechazos.set(`${i.de.alumnoId}-${i.a.alumnoId}`, ahora() + TIEMPOS_RETO.insistirMs);
      return { ok: true };
    }
    if (!this.ctx.estaConectado(i.de.alumnoId)) return { ok: false, error: `${i.de.nombre} se desconectó.` };
    this.empezar(i.de, i.a, i.juego);
    return { ok: true };
  }

  // --- jugar -----------------------------------------------------------------------------

  private empezar(a: PersonaReto, b: PersonaReto, juego: JuegoReto): void {
    for (const p of [a, b]) this.dejarResultado(p.alumnoId);
    const nivel = juego === 'scratch' ? nivelDeReto(a.alumnoId, b.alumnoId) : 1;
    const jugador = (p: PersonaReto): Jugador => ({
      ...p,
      puntos: 0,
      errores: 0,
      aciertos: [],
      pasos: NIVELES_SCRATCH[nivel - 1]!.pasos.map(() => false),
      tiempoMs: null,
      listo: juego !== 'scratch',
      salio: false,
      seFue: null,
    });
    const r: Reto = {
      id: this.siguienteId++,
      juego,
      fase: 'preparar',
      jugadores: [jugador(a), jugador(b)],
      texto: juego === 'tipeo' ? textoDeReto() : '',
      preguntas: juego === 'quiz' ? alAzar(this.preguntas, PREGUNTAS_RETO.cantidad) : [],
      nivel,
      inicio: 0,
      finFase: 0,
      timer: null,
      resultado: null,
    };
    this.retos.set(r.id, r);
    if (juego === 'scratch') this.fase(r, 'preparar', TIEMPOS_RETO.prepararMs, () => this.contar(r));
    else this.contar(r);
  }

  private fase(r: Reto, fase: FaseReto, ms: number, despues: () => void): void {
    if (r.timer) clearTimeout(r.timer);
    r.fase = fase;
    r.finFase = ahora() + ms;
    r.timer = setTimeout(despues, ms);
    this.ctx.avisar(true);
  }

  private contar(r: Reto): void {
    this.fase(r, 'cuenta', TIEMPOS_RETO.cuentaMs, () => {
      r.inicio = ahora();
      this.fase(r, 'juego', TIEMPOS_RETO.duracionMs[r.juego], () => this.terminar(r, 'tiempo'));
    });
  }

  /** `culpable`: el que abandonó o se desconectó (gana el otro). */
  private terminar(r: Reto, motivo: MotivoReto, culpable: number | null = null): void {
    if (r.fase === 'fin') return;
    for (const j of r.jugadores) {
      if (j.seFue) clearTimeout(j.seFue);
      j.seFue = null;
    }
    const [a, b] = r.jugadores;
    const ganador = motivo === 'cortado' ? null : culpable !== null ? (a.alumnoId === culpable ? 1 : 0) : ganadorReto(a, b);
    r.resultado = { ganador, motivo, culpable, cuando: ahora() };
    if (motivo !== 'cortado') this.jugados++;
    // Pasado un rato, sale de la pantalla grande.
    this.fase(r, 'fin', TIEMPOS_RETO.resultadoMs, () => {
      r.timer = null;
      this.limpiar(r);
      this.ctx.avisar(true);
    });
  }

  /** Se olvida del reto cuando nadie lo está mirando. */
  private limpiar(r: Reto): void {
    if (r.fase === 'fin' && !r.timer && r.jugadores.every((j) => j.salio || !this.ctx.estaConectado(j.alumnoId))) this.retos.delete(r.id);
  }

  private dejarResultado(alumnoId: number): void {
    const r = this.retoDe(alumnoId);
    const j = r?.jugadores.find((x) => x.alumnoId === alumnoId);
    if (!r || !j || r.fase !== 'fin') return;
    j.salio = true;
    this.limpiar(r);
  }

  private avance(r: Reto, j: Jugador): number {
    if (r.juego === 'tipeo') return j.puntos / r.texto.length;
    if (r.juego === 'quiz') return j.aciertos.length / r.preguntas.length;
    return j.puntos / j.pasos.length;
  }

  private llego(r: Reto, j: Jugador): void {
    j.tiempoMs = ahora() - r.inicio;
    // En el quiz se espera al otro: puede tener más respuestas correctas aunque tarde más.
    if (r.juego !== 'quiz' || r.jugadores.every((x) => x.tiempoMs !== null)) this.terminar(r, 'jugado');
  }

  private jugar(alumnoId: number, e: Extract<EnvioRetos, { retoId: number }>): Ack {
    const r = this.retos.get(Number(e.retoId));
    const j = r?.jugadores.find((x) => x.alumnoId === alumnoId);
    if (!r || !j) return { ok: false, error: 'Ese reto ya terminó.' };

    if (e.tipo === 'salir') {
      if (r.fase !== 'fin') this.terminar(r, 'abandono', alumnoId);
      j.salio = true;
      this.limpiar(r);
      return { ok: true };
    }
    if (e.tipo === 'listo') {
      j.listo = true;
      if (r.fase === 'preparar' && r.jugadores.every((x) => x.listo)) this.contar(r);
      return { ok: true };
    }
    if (r.fase !== 'juego') return { ok: false, error: r.fase === 'fin' ? 'El reto ya terminó.' : 'Todavía no arrancó.' };
    if (j.tiempoMs !== null) return { ok: true };

    switch (e.tipo) {
      case 'tipeo': {
        const posicion = Math.floor(Number(e.posicion));
        const errores = Math.floor(Number(e.errores));
        if (r.juego !== 'tipeo' || !Number.isFinite(posicion) || !Number.isFinite(errores)) return { ok: false, error: 'Datos inválidos.' };
        // Igual que en la carrera: nunca para atrás ni más rápido de lo que alguien puede tipear.
        const maximo = Math.ceil((ahora() - r.inicio) * LETRAS_POR_MS) + 3;
        j.puntos = Math.max(j.puntos, Math.min(posicion, r.texto.length, maximo));
        j.errores = Math.max(j.errores, Math.min(errores, 100_000));
        if (j.puntos >= r.texto.length) this.llego(r, j);
        return { ok: true };
      }
      case 'respuesta': {
        if (r.juego !== 'quiz') return { ok: false, error: 'Datos inválidos.' };
        const p = r.preguntas[j.aciertos.length];
        // Un doble toque no responde la que sigue.
        if (!p || e.indice !== j.aciertos.length) return { ok: true };
        const x: RespuestaJuego = e.respuesta;
        if (!(Number.isInteger(x) || (Array.isArray(x) && x.length <= 10 && x.every((n) => Number.isInteger(n))))) return { ok: false, error: 'Respuesta inválida.' };
        const bien = esRespuestaCorrecta(p, x);
        j.aciertos.push(bien);
        if (bien) j.puntos++;
        if (j.aciertos.length === r.preguntas.length) this.llego(r, j);
        return { ok: true };
      }
      case 'pasos': {
        if (r.juego !== 'scratch' || !Array.isArray(e.hechos)) return { ok: false, error: 'Datos inválidos.' };
        j.pasos = j.pasos.map((h, i) => h || e.hechos[i] === true);
        j.puntos = j.pasos.filter(Boolean).length;
        if (j.puntos === j.pasos.length) this.llego(r, j);
        return { ok: true };
      }
      default:
        return { ok: false, error: 'Datos inválidos.' };
    }
  }

  // --- actividad -------------------------------------------------------------------------

  accionProfe(accion: AccionRetos): Ack {
    const r = accion?.tipo === 'cortar' ? this.retos.get(Number(accion.retoId)) : undefined;
    if (!r || r.fase === 'fin') return { ok: false, error: 'Ese reto ya terminó.' };
    this.terminar(r, 'cortado');
    return { ok: true };
  }

  enviarAlumno(alumnoId: number, envio: EnvioRetos): Ack {
    const r = this.recibir(alumnoId, envio);
    // Lo de tipear llega varias veces por segundo: se junta. El resto se avisa enseguida.
    this.ctx.avisar(envio?.tipo !== 'tipeo');
    return r;
  }

  private recibir(alumnoId: number, envio: EnvioRetos): Ack {
    switch (envio?.tipo) {
      case 'retar': {
        const yo = this.ctx.conectados().find((a) => a.id === alumnoId);
        return yo ? this.retar(yo, Number(envio.alumnoId), envio.juego) : { ok: false, error: 'Se cortó la conexión. Probá de nuevo.' };
      }
      case 'cancelar': {
        const i = this.enviada(alumnoId);
        if (i) this.sacarInvitacion(i);
        return { ok: true };
      }
      case 'contestar':
        return this.contestar(alumnoId, envio.acepta === true);
      case 'listo':
      case 'tipeo':
      case 'respuesta':
      case 'pasos':
      case 'salir':
        return this.jugar(alumnoId, envio);
      default:
        return { ok: false, error: 'Datos inválidos.' };
    }
  }

  alConectar(a: AlumnoConectado): void {
    const j = this.retoDe(a.id)?.jugadores.find((x) => x.alumnoId === a.id);
    if (j?.seFue) {
      clearTimeout(j.seFue);
      j.seFue = null;
    }
    this.ctx.avisar(true);
  }

  alDesconectar(alumnoId: number): void {
    for (const i of [this.invitaciones.get(alumnoId), this.enviada(alumnoId)]) if (i) this.sacarInvitacion(i);
    const r = this.retoDe(alumnoId);
    const j = r?.jugadores.find((x) => x.alumnoId === alumnoId);
    if (r && j && r.fase === 'fin') this.limpiar(r);
    else if (r && j && !j.seFue) j.seFue = setTimeout(() => this.terminar(r, 'desconexion', alumnoId), TIEMPOS_RETO.volverMs);
    this.ctx.avisar(true);
  }

  /** Cualquier otra cosa que empiece el profe los reemplaza sin preguntar. */
  terminada(): boolean {
    return true;
  }

  destruir(): void {
    for (const i of this.invitaciones.values()) clearTimeout(i.timer);
    for (const r of this.retos.values()) {
      if (r.timer) clearTimeout(r.timer);
      for (const j of r.jugadores) if (j.seFue) clearTimeout(j.seFue);
    }
    this.invitaciones.clear();
    this.retos.clear();
  }

  // --- vistas ----------------------------------------------------------------------------

  private tarjetas(): TarjetaReto[] {
    return [...this.retos.values()]
      .filter((r) => r.fase !== 'fin' || (r.timer !== null && r.resultado?.motivo !== 'cortado'))
      .map((r) => ({
        id: r.id,
        juego: r.juego,
        fase: r.fase,
        jugadores: r.jugadores.map((j, i) => ({
          alumnoId: j.alumnoId,
          nombre: j.nombre,
          avatar: j.avatar,
          avance: this.avance(r, j),
          gano: r.resultado?.ganador === i,
        })),
        empate: r.fase === 'fin' && r.resultado?.ganador === null,
      }));
  }

  private duelo(r: Reto, alumnoId: number): DueloReto {
    const i = r.jugadores[0].alumnoId === alumnoId ? 0 : 1;
    const yo = r.jugadores[i];
    const rival = r.jugadores[1 - i]!;
    const t = ahora();
    const d: DueloReto = {
      id: r.id,
      juego: r.juego,
      fase: r.fase,
      restanteMs: Math.max(0, Math.round(r.finFase - t)),
      transcurridoMs: r.fase === 'juego' ? Math.round(t - r.inicio) : 0,
      avance: this.avance(r, yo),
      termine: yo.tiempoMs !== null,
      rival: { alumnoId: rival.alumnoId, nombre: rival.nombre, avatar: rival.avatar, avance: this.avance(r, rival), conectado: this.ctx.estaConectado(rival.alumnoId) },
    };
    if (r.juego === 'tipeo' && (r.fase === 'juego' || r.fase === 'fin')) d.tipeo = { texto: r.texto, posicion: yo.puntos, errores: yo.errores };
    if (r.juego === 'scratch') d.scratch = { nivel: r.nivel, hechos: yo.pasos };
    if (r.juego === 'quiz') {
      const p = r.fase === 'juego' ? r.preguntas[yo.aciertos.length] : undefined;
      d.quiz = {
        indice: yo.aciertos.length,
        total: r.preguntas.length,
        aciertos: yo.aciertos,
        pregunta: p
          ? {
              id: p.id,
              tipo: p.tipo,
              texto: p.texto,
              imagen: p.imagen,
              multiplicador: 1,
              // Sin cuál es la correcta. Los pasos para ordenar van mezclados, igual para los dos.
              opciones: (p.tipo === 'ordenar' ? mezclar(p.opciones, r.id * 7919 + p.id) : p.opciones).map((o) => ({ id: o.id, texto: o.texto })),
            }
          : null,
      };
    }
    if (r.resultado) {
      const { ganador, motivo, culpable } = r.resultado;
      d.resultado = { salida: ganador === null ? 'empate' : ganador === i ? 'gano' : 'perdio', motivo, fuiYo: culpable === alumnoId, mios: yo.puntos, suyos: rival.puntos };
    }
    return d;
  }

  vista(rol: RolSocket, alumnoId?: number): VistaRetos {
    const vista: VistaRetos = { retos: rol === 'alumno' ? [] : this.tarjetas(), jugados: this.jugados };
    if (rol !== 'alumno' || alumnoId === undefined) return vista;
    const t = ahora();
    const recibida = this.invitaciones.get(alumnoId);
    const enviada = this.enviada(alumnoId);
    const r = this.retoDe(alumnoId);
    vista.yo = {
      companeros: this.ctx
        .conectados()
        .filter((a) => a.id !== alumnoId)
        .map((a) => ({ alumnoId: a.id, nombre: a.nombre, avatar: a.avatar, libre: this.libre(a.id) })),
      hayQuiz: this.hayQuiz,
      invitacion: recibida ? { de: recibida.de, juego: recibida.juego, restanteMs: Math.max(0, Math.round(recibida.vence - t)) } : null,
      esperando: enviada ? { a: enviada.a, juego: enviada.juego, restanteMs: Math.max(0, Math.round(enviada.vence - t)) } : null,
      duelo: r ? this.duelo(r, alumnoId) : null,
    };
    return vista;
  }
}

export const retos: ModuloActividad<'retos'> = {
  crear: (ctx) => new Retos(ctx),
  restaurar: (ctx) => new Retos(ctx),
};
