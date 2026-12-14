import {
  esRespuestaCorrecta,
  JUEGOS_RETO,
  LETRAS_POR_PALABRA,
  MAX_RIVALES,
  mezclar,
  NIVELES_SCRATCH,
  PPM_MAXIMO,
  PREGUNTAS_RETO,
  problemasPregunta,
  puestosReto,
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
  type RespuestaJuego,
  type RolSocket,
  type SalidaReto,
  type TarjetaReto,
  type VistaRetos,
} from '@aula/shared';
import { db, guardarEstado, leerEstado } from '../db';
import { leerQuiz } from '../db/quizzes';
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
  /** Abandonó o se desconectó: los demás siguen. */
  fuera: SalidaReto | null;
  /** Volvió a la sala: ya no mira este reto. */
  salio: boolean;
  seFue: NodeJS.Timeout | null;
}

interface Reto {
  id: number;
  juego: JuegoReto;
  fase: FaseReto;
  jugadores: Jugador[];
  texto: string;
  preguntas: PreguntaQuiz[];
  nivel: number;
  /** performance.now() en que arrancó el juego y en que termina la fase. */
  inicio: number;
  finFase: number;
  timer: NodeJS.Timeout | null;
  resultado: { puestos: (number | null)[]; motivo: MotivoReto } | null;
}

/** Un reto que todavía no arrancó: el que retó y lo que fue contestando cada invitado. */
interface Pedido {
  de: PersonaReto;
  invitados: (PersonaReto & { acepta: boolean | null })[];
  juego: JuegoReto;
  vence: number;
  timer: NodeJS.Timeout;
}

const claveQuizzes = (comisionId: number) => `retos-quizzes:${comisionId}`;

/** Los quizzes elegidos para esta comisión. La primera vez, los que ya jugó en clase. */
export function quizzesDeRetos(comisionId: number): number[] {
  const guardados = leerEstado<number[]>(claveQuizzes(comisionId));
  if (Array.isArray(guardados)) return guardados.filter((n) => Number.isInteger(n));
  return db
    .prepare<[number], { quiz_id: number }>(
      'SELECT DISTINCT quiz_id FROM sesiones WHERE comision_id = ? AND ultima_cerrada >= 0 AND quiz_id IS NOT NULL ORDER BY quiz_id',
    )
    .all(comisionId)
    .map((f) => f.quiz_id);
}

/** Las preguntas que sirven para un reto: sin las de tipeo ni las que tienen algo por completar, sin repetir. */
function preguntasDe(quizIds: number[]): PreguntaQuiz[] {
  const unicas = new Map<string, PreguntaQuiz>();
  for (const id of quizIds) {
    for (const p of leerQuiz(id)?.preguntas ?? []) {
      if (p.tipo !== 'tipeo' && problemasPregunta(p).length === 0) unicas.set(p.texto.trim().toLowerCase(), p);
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

/** El nivel más alto que todos ya completaron (o el primero). */
function nivelDeReto(ids: number[]): number {
  const fila = db
    .prepare<[string, number], { nivel: number | null }>(
      `SELECT MAX(nivel) AS nivel FROM (
         SELECT nivel FROM scratch_niveles WHERE completo = 1 AND alumno_id IN (SELECT value FROM json_each(?))
         GROUP BY nivel HAVING COUNT(DISTINCT alumno_id) = ?)`,
    )
    .get(JSON.stringify(ids), ids.length);
  return Math.min(fila?.nivel ?? 1, NIVELES_SCRATCH.length);
}

const persona = (a: PersonaReto): PersonaReto => ({ alumnoId: a.alumnoId, nombre: a.nombre, avatar: a.avatar });

class Retos implements InstanciaActividad<'retos'> {
  readonly tipo = 'retos';
  private siguienteId = 1;
  private jugados = 0;
  private readonly retos = new Map<number, Reto>();
  private readonly pedidos = new Set<Pedido>();
  /** "de-a" → hasta cuándo no puede insistir. */
  private readonly rechazos = new Map<string, number>();
  private quizIds: number[];
  private preguntas: PreguntaQuiz[];

  constructor(private readonly ctx: ContextoActividad) {
    this.quizIds = quizzesDeRetos(ctx.comisionId);
    this.preguntas = preguntasDe(this.quizIds);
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

  /** Lo retaron y todavía no contestó. */
  private invitacionDe(alumnoId: number): Pedido | undefined {
    return [...this.pedidos].find((p) => p.invitados.some((i) => i.alumnoId === alumnoId && i.acepta === null));
  }

  /** Retó, o aceptó y espera a que arranque. */
  private esperaDe(alumnoId: number): Pedido | undefined {
    return [...this.pedidos].find((p) => p.de.alumnoId === alumnoId || p.invitados.some((i) => i.alumnoId === alumnoId && i.acepta === true));
  }

  /** No está jugando ni metido en otro reto que todavía no arrancó. Mirando un resultado sí se lo puede retar. */
  private libre(alumnoId: number): boolean {
    const r = this.retoDe(alumnoId);
    return (!r || r.fase === 'fin') && !this.invitacionDe(alumnoId) && !this.esperaDe(alumnoId);
  }

  private sacarPedido(p: Pedido): void {
    clearTimeout(p.timer);
    this.pedidos.delete(p);
  }

  // --- invitar ---------------------------------------------------------------------------

  private retar(yo: AlumnoConectado, ids: number[], juego: JuegoReto): Ack {
    if (!JUEGOS_RETO.includes(juego)) return { ok: false, error: 'Ese juego no existe.' };
    if (ids.length === 0) return { ok: false, error: 'Elegí a quién retar.' };
    if (ids.length > MAX_RIVALES) return { ok: false, error: `Podés retar hasta ${MAX_RIVALES} a la vez.` };
    if (ids.includes(yo.id)) return { ok: false, error: 'Elegí a otra persona.' };
    if (juego === 'quiz' && !this.hayQuiz) return { ok: false, error: 'El profe todavía no eligió preguntas para el quiz.' };

    // Me había retado uno de los que reto: es como aceptar.
    const cruzada = this.invitacionDe(yo.id);
    if (cruzada && ids.includes(cruzada.de.alumnoId)) return this.contestar(yo.id, true);

    const conectados = this.ctx.conectados();
    const rivales = ids.map((id) => conectados.find((a) => a.id === id));
    if (rivales.some((r) => !r)) return { ok: false, error: ids.length === 1 ? 'Esa persona ya no está conectada.' : 'Alguno ya no está conectado.' };
    if (!this.libre(yo.id)) return { ok: false, error: 'Primero terminá el reto que tenés.' };
    for (const r of rivales as AlumnoConectado[]) {
      if (!this.libre(r.id)) return { ok: false, error: `${r.nombre} está en otro reto. Probá en un rato.` };
      if ((this.rechazos.get(`${yo.id}-${r.id}`) ?? 0) > ahora()) return { ok: false, error: `${r.nombre} no puede ahora. Retá a otra persona.` };
    }

    const p: Pedido = {
      de: { alumnoId: yo.id, nombre: yo.nombre, avatar: yo.avatar },
      invitados: (rivales as AlumnoConectado[]).map((a) => ({ alumnoId: a.id, nombre: a.nombre, avatar: a.avatar, acepta: null })),
      juego,
      vence: ahora() + TIEMPOS_RETO.invitacionMs,
      timer: setTimeout(() => {
        // Se juega con los que aceptaron.
        for (const i of p.invitados) if (i.acepta === null) i.acepta = false;
        this.revisar(p);
        this.ctx.avisar(true);
      }, TIEMPOS_RETO.invitacionMs),
    };
    this.pedidos.add(p);
    return { ok: true };
  }

  private contestar(alumnoId: number, acepta: boolean): Ack {
    const p = this.invitacionDe(alumnoId);
    const yo = p?.invitados.find((i) => i.alumnoId === alumnoId);
    if (!p || !yo) return { ok: false, error: 'Ese reto ya venció.' };
    if (acepta && !this.ctx.estaConectado(p.de.alumnoId)) return { ok: false, error: `${p.de.nombre} se desconectó.` };
    yo.acepta = acepta;
    if (!acepta) this.rechazos.set(`${p.de.alumnoId}-${alumnoId}`, ahora() + TIEMPOS_RETO.insistirMs);
    this.revisar(p);
    return { ok: true };
  }

  /** Cuando ya contestaron todos: arranca con los que aceptaron, o se cancela si nadie aceptó. */
  private revisar(p: Pedido, ya = false): void {
    if (!this.pedidos.has(p)) return;
    if (!ya && p.invitados.some((i) => i.acepta === null)) return;
    const van = p.invitados.filter((i) => i.acepta === true && this.ctx.estaConectado(i.alumnoId));
    this.sacarPedido(p);
    if (van.length > 0 && this.ctx.estaConectado(p.de.alumnoId)) this.empezar([p.de, ...van.map(persona)], p.juego);
  }

  /** El que retó lo cancela entero; uno que había aceptado, se baja. */
  private cancelar(alumnoId: number): void {
    const p = this.esperaDe(alumnoId);
    if (!p) return;
    if (p.de.alumnoId === alumnoId) {
      this.sacarPedido(p);
      return;
    }
    const yo = p.invitados.find((i) => i.alumnoId === alumnoId)!;
    yo.acepta = false;
    this.revisar(p);
  }

  // --- jugar -----------------------------------------------------------------------------

  private empezar(personas: PersonaReto[], juego: JuegoReto): void {
    for (const p of personas) this.dejarResultado(p.alumnoId);
    const nivel = juego === 'scratch' ? nivelDeReto(personas.map((p) => p.alumnoId)) : 1;
    const jugador = (p: PersonaReto): Jugador => ({
      ...persona(p),
      puntos: 0,
      errores: 0,
      aciertos: [],
      pasos: NIVELES_SCRATCH[nivel - 1]!.pasos.map(() => false),
      tiempoMs: null,
      listo: juego !== 'scratch',
      fuera: null,
      salio: false,
      seFue: null,
    });
    const r: Reto = {
      id: this.siguienteId++,
      juego,
      fase: 'preparar',
      jugadores: personas.map(jugador),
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

  private terminar(r: Reto, motivo: MotivoReto): void {
    if (r.fase === 'fin') return;
    for (const j of r.jugadores) {
      if (j.seFue) clearTimeout(j.seFue);
      j.seFue = null;
    }
    const puestos = motivo === 'cortado' ? r.jugadores.map(() => null) : puestosReto(r.jugadores.map((j) => ({ puntos: j.puntos, tiempoMs: j.tiempoMs, fuera: j.fuera !== null })));
    r.resultado = { puestos, motivo };
    if (motivo !== 'cortado') this.jugados++;
    // Pasado un rato, sale de la pantalla grande.
    this.fase(r, 'fin', TIEMPOS_RETO.resultadoMs, () => {
      r.timer = null;
      this.limpiar(r);
      this.ctx.avisar(true);
    });
  }

  /** Alguien abandonó o no volvió: si queda uno solo, gana; si no, los demás siguen. */
  private sacarJugador(r: Reto, j: Jugador, como: SalidaReto): void {
    if (r.fase === 'fin' || j.fuera) return;
    if (j.seFue) clearTimeout(j.seFue);
    j.seFue = null;
    j.fuera = como;
    const quedan = r.jugadores.filter((x) => !x.fuera);
    if (quedan.length <= 1) this.terminar(r, como);
    else if (r.fase === 'juego' && r.juego === 'quiz' && quedan.every((x) => x.tiempoMs !== null)) this.terminar(r, 'jugado');
    else if (r.fase === 'preparar' && quedan.every((x) => x.listo)) this.contar(r);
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
    // En el quiz se espera a todos: alguno puede tener más respuestas correctas aunque tarde más.
    if (r.juego !== 'quiz' || r.jugadores.every((x) => x.fuera || x.tiempoMs !== null)) this.terminar(r, 'jugado');
  }

  private jugar(alumnoId: number, e: Extract<EnvioRetos, { retoId: number }>): Ack {
    const r = this.retos.get(Number(e.retoId));
    const j = r?.jugadores.find((x) => x.alumnoId === alumnoId);
    if (!r || !j || j.salio) return { ok: false, error: 'Ese reto ya terminó.' };

    if (e.tipo === 'salir') {
      this.sacarJugador(r, j, 'abandono');
      j.salio = true;
      this.limpiar(r);
      return { ok: true };
    }
    if (j.fuera) return { ok: false, error: 'Ya no estás en este reto.' };
    if (e.tipo === 'listo') {
      j.listo = true;
      if (r.fase === 'preparar' && r.jugadores.every((x) => x.listo || x.fuera)) this.contar(r);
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
    if (accion?.tipo === 'quizzes') {
      if (!Array.isArray(accion.quizIds) || accion.quizIds.length > 500) return { ok: false, error: 'Datos inválidos.' };
      this.quizIds = [...new Set(accion.quizIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
      guardarEstado(claveQuizzes(this.ctx.comisionId), this.quizIds);
      this.preguntas = preguntasDe(this.quizIds);
      this.ctx.avisar(true);
      return { ok: true };
    }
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
        if (!yo) return { ok: false, error: 'Se cortó la conexión. Probá de nuevo.' };
        if (!Array.isArray(envio.alumnoIds)) return { ok: false, error: 'Datos inválidos.' };
        return this.retar(yo, [...new Set(envio.alumnoIds.slice(0, 50).map(Number))], envio.juego);
      }
      case 'empezar': {
        const p = [...this.pedidos].find((x) => x.de.alumnoId === alumnoId);
        if (!p) return { ok: false, error: 'Ese reto ya no está.' };
        if (!p.invitados.some((i) => i.acepta === true)) return { ok: false, error: 'Todavía no aceptó nadie.' };
        this.revisar(p, true);
        return { ok: true };
      }
      case 'cancelar':
        this.cancelar(alumnoId);
        return { ok: true };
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
    // Un reto que todavía no arrancó no lo espera.
    const invitado = this.invitacionDe(alumnoId);
    const yo = invitado?.invitados.find((i) => i.alumnoId === alumnoId);
    if (invitado && yo) {
      yo.acepta = false;
      this.revisar(invitado);
    }
    this.cancelar(alumnoId);
    const r = this.retoDe(alumnoId);
    const j = r?.jugadores.find((x) => x.alumnoId === alumnoId);
    if (r && j && r.fase === 'fin') this.limpiar(r);
    else if (r && j && !j.fuera && !j.seFue) j.seFue = setTimeout(() => this.sacarJugador(r, j, 'desconexion'), TIEMPOS_RETO.volverMs);
    this.ctx.avisar(true);
  }

  /** Cualquier otra cosa que empiece el profe los reemplaza sin preguntar. */
  terminada(): boolean {
    return true;
  }

  destruir(): void {
    for (const p of this.pedidos) clearTimeout(p.timer);
    for (const r of this.retos.values()) {
      if (r.timer) clearTimeout(r.timer);
      for (const j of r.jugadores) if (j.seFue) clearTimeout(j.seFue);
    }
    this.pedidos.clear();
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
          ...persona(j),
          avance: this.avance(r, j),
          puesto: r.resultado?.puestos[i] ?? null,
          fuera: j.fuera !== null,
        })),
      }));
  }

  private duelo(r: Reto, alumnoId: number): DueloReto {
    const i = r.jugadores.findIndex((j) => j.alumnoId === alumnoId);
    const yo = r.jugadores[i]!;
    const t = ahora();
    const d: DueloReto = {
      id: r.id,
      juego: r.juego,
      fase: r.fase,
      restanteMs: Math.max(0, Math.round(r.finFase - t)),
      transcurridoMs: r.fase === 'juego' ? Math.round(t - r.inicio) : 0,
      avance: this.avance(r, yo),
      termine: yo.tiempoMs !== null,
      orden: i,
      rivales: r.jugadores
        .filter((j) => j !== yo)
        .map((j) => ({ ...persona(j), avance: this.avance(r, j), conectado: this.ctx.estaConectado(j.alumnoId), fuera: j.fuera })),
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
              // Sin cuál es la correcta. Los pasos para ordenar van mezclados, igual para todos.
              opciones: (p.tipo === 'ordenar' ? mezclar(p.opciones, r.id * 7919 + p.id) : p.opciones).map((o) => ({ id: o.id, texto: o.texto })),
            }
          : null,
      };
    }
    if (r.resultado) {
      const { puestos, motivo } = r.resultado;
      d.resultado = {
        puesto: puestos[i] ?? null,
        motivo,
        fuera: yo.fuera,
        tabla: r.jugadores
          .map((j, k) => ({ ...persona(j), puesto: puestos[k] ?? null, puntos: j.puntos, fuera: j.fuera, yo: j === yo }))
          .sort((a, b) => (a.puesto ?? 0) - (b.puesto ?? 0)),
      };
    }
    return d;
  }

  vista(rol: RolSocket, alumnoId?: number): VistaRetos {
    const vista: VistaRetos = { retos: rol === 'alumno' ? [] : this.tarjetas(), jugados: this.jugados };
    if (rol === 'profe') vista.quizIds = this.quizIds;
    if (rol !== 'alumno' || alumnoId === undefined) return vista;
    const t = ahora();
    const recibida = this.invitacionDe(alumnoId);
    const espera = this.esperaDe(alumnoId);
    const r = this.retoDe(alumnoId);
    const restante = (p: Pedido) => Math.max(0, Math.round(p.vence - t));
    vista.yo = {
      companeros: this.ctx
        .conectados()
        .filter((a) => a.id !== alumnoId)
        .map((a) => ({ alumnoId: a.id, nombre: a.nombre, avatar: a.avatar, libre: this.libre(a.id) })),
      hayQuiz: this.hayQuiz,
      invitacion: recibida
        ? {
            de: recibida.de,
            otros: recibida.invitados.filter((x) => x.alumnoId !== alumnoId).map(persona),
            juego: recibida.juego,
            restanteMs: restante(recibida),
          }
        : null,
      esperando: espera
        ? {
            de: espera.de,
            organizo: espera.de.alumnoId === alumnoId,
            invitados: espera.invitados.map((x) => ({ ...persona(x), acepta: x.acepta })),
            juego: espera.juego,
            restanteMs: restante(espera),
          }
        : null,
      duelo: r ? this.duelo(r, alumnoId) : null,
    };
    return vista;
  }
}

export const retos: ModuloActividad<'retos'> = {
  crear: (ctx) => new Retos(ctx),
  restaurar: (ctx) => new Retos(ctx),
};
