import { copyFileSync, existsSync } from 'node:fs';
import {
  NIVELES_SCRATCH,
  type AccionNiveles,
  type Ack,
  type AlumnoConectado,
  type EnvioNiveles,
  type FilaNiveles,
  type OpcionesNiveles,
  type ProgresoNivel,
  type RolSocket,
  type VistaNiveles,
} from '@aula/shared';
import { db, guardarEstado, leerEstado } from '../db';
import { borrarProyecto, guardarProyecto, nombreNuevo, rutaProyecto, urlProyecto } from './scratch';
import type { ContextoActividad, InstanciaActividad, ModuloActividad } from './tipos';

interface Fila {
  alumno_id: number;
  nivel: number;
  intento: number;
  hechos: string;
  desafio: number;
  completo: number;
  archivo: string | null;
  visto: number;
}

interface Mostrando {
  alumnoId: number;
  nivel: number;
  /** Copia del momento: si el alumno sigue guardando, la pantalla no se recarga. */
  archivo: string;
}

interface NivelesGuardados {
  tope: number;
  explicando: number | null;
  mostrando: Mostrando | null;
}

const esNivel = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= NIVELES_SCRATCH.length;

const stmtFila = db.prepare<[number, number], Fila>('SELECT * FROM scratch_niveles WHERE alumno_id = ? AND nivel = ?');
const stmtFilas = db.prepare<[number], Fila>('SELECT * FROM scratch_niveles WHERE alumno_id = ? ORDER BY visto DESC, nivel DESC');

function progreso(f: Fila): ProgresoNivel {
  const pasos = NIVELES_SCRATCH[f.nivel - 1]!.pasos.length;
  const letras = f.hechos.padEnd(pasos, '0');
  return { hechos: Array.from({ length: pasos }, (_, i) => letras[i] === '1'), completo: f.completo === 1, desafio: f.desafio === 1 };
}

const claveTope = (comisionId: number) => `niveles-tope:${comisionId}`;

/** Hasta qué nivel se había abierto la última vez. */
export function topeDe(comisionId: number): number {
  const t = leerEstado<number>(claveTope(comisionId));
  return esNivel(t) ? t : 1;
}

/**
 * El proyecto llega por HTTP, como las entregas del taller, y reemplaza el anterior de ese nivel. No depende de
 * que la actividad siga: lo último que hizo cada uno suele llegar justo cuando el profe la termina.
 */
export function guardarNivel(alumnoId: number, nivel: number, intento: number, datos: Buffer): Ack {
  const fila = stmtFila.get(alumnoId, nivel);
  if (!fila || fila.intento !== intento) return { ok: false, error: 'El profe reinició este nivel.' };
  const archivo = guardarProyecto('n', datos);
  try {
    db.prepare('UPDATE scratch_niveles SET archivo = ? WHERE alumno_id = ? AND nivel = ?').run(archivo, alumnoId, nivel);
  } catch (err) {
    borrarProyecto(archivo);
    throw err;
  }
  borrarProyecto(fila.archivo);
  return { ok: true };
}

class NivelesScratch implements InstanciaActividad<'niveles'> {
  readonly tipo = 'niveles';
  /** Última vez que cada uno avanzó, entró o se conectó. */
  private readonly avanzo = new Map<number, number>();
  private explicando: number | null = null;
  private mostrando: Mostrando | null = null;

  constructor(
    private readonly ctx: ContextoActividad,
    private tope: number,
  ) {
    guardarEstado(claveTope(ctx.comisionId), tope);
    for (const a of ctx.conectados()) this.avanzo.set(a.id, Date.now());
  }

  guardar(): NivelesGuardados {
    return { tope: this.tope, explicando: this.explicando, mostrando: this.mostrando };
  }

  static restaurar(ctx: ContextoActividad, datos: unknown): NivelesScratch | null {
    const g = datos as NivelesGuardados;
    if (!esNivel(g?.tope)) return null;
    const n = new NivelesScratch(ctx, g.tope);
    n.explicando = esNivel(g.explicando) ? g.explicando : null;
    n.mostrando = g.mostrando && existsSync(rutaProyecto(g.mostrando.archivo)) ? g.mostrando : null;
    return n;
  }

  private dejarDeMostrar(): void {
    borrarProyecto(this.mostrando?.archivo);
    this.mostrando = null;
  }

  /** El nivel en el que está: el último que abrió. La primera vez, el 1. */
  private filaActual(alumnoId: number): Fila {
    return stmtFilas.get(alumnoId) ?? this.entrar(alumnoId, 1);
  }

  private entrar(alumnoId: number, nivel: number): Fila {
    const ahora = Date.now();
    db.prepare(
      `INSERT INTO scratch_niveles (alumno_id, nivel, intento, visto) VALUES (?, ?, ?, ?)
       ON CONFLICT (alumno_id, nivel) DO UPDATE SET visto = excluded.visto`,
    ).run(alumnoId, nivel, ahora, ahora);
    this.avanzo.set(alumnoId, ahora);
    return stmtFila.get(alumnoId, nivel)!;
  }

  private esDeAca(alumnoId: number): boolean {
    return db.prepare<[number], { comision_id: number }>('SELECT comision_id FROM alumnos WHERE id = ?').get(alumnoId)?.comision_id === this.ctx.comisionId;
  }

  accionProfe(accion: AccionNiveles): Ack {
    switch (accion?.tipo) {
      case 'tope':
        if (!esNivel(accion.nivel)) return { ok: false, error: 'Ese nivel no existe.' };
        this.tope = accion.nivel;
        guardarEstado(claveTope(this.ctx.comisionId), this.tope);
        break;
      case 'explicar':
        if (accion.nivel !== null && !esNivel(accion.nivel)) return { ok: false, error: 'Ese nivel no existe.' };
        this.explicando = accion.nivel;
        this.dejarDeMostrar();
        break;
      case 'mostrar': {
        if (accion.alumnoId === null) {
          this.dejarDeMostrar();
          break;
        }
        const id = Number(accion.alumnoId);
        const fila = this.esDeAca(id) ? this.filaActual(id) : null;
        if (!fila?.archivo || !existsSync(rutaProyecto(fila.archivo))) return { ok: false, error: 'Todavía no guardó nada en este nivel.' };
        const archivo = nombreNuevo('m');
        copyFileSync(rutaProyecto(fila.archivo), rutaProyecto(archivo));
        this.dejarDeMostrar();
        this.mostrando = { alumnoId: id, nivel: fila.nivel, archivo };
        this.explicando = null;
        break;
      }
      case 'aprobar': {
        const id = Number(accion.alumnoId);
        if (!this.esDeAca(id)) return { ok: false, error: 'Ese alumno no es de esta comisión.' };
        const f = this.filaActual(id);
        db.prepare('UPDATE scratch_niveles SET hechos = ?, completo = 1 WHERE alumno_id = ? AND nivel = ?').run(
          '1'.repeat(NIVELES_SCRATCH[f.nivel - 1]!.pasos.length),
          id,
          f.nivel,
        );
        this.avanzo.set(id, Date.now());
        break;
      }
      case 'reiniciar': {
        const id = Number(accion.alumnoId);
        if (!this.esDeAca(id)) return { ok: false, error: 'Ese alumno no es de esta comisión.' };
        const f = this.filaActual(id);
        db.prepare("UPDATE scratch_niveles SET intento = ?, hechos = '', desafio = 0, completo = 0, archivo = NULL WHERE alumno_id = ? AND nivel = ?").run(
          Math.max(Date.now(), f.intento + 1),
          id,
          f.nivel,
        );
        borrarProyecto(f.archivo);
        this.avanzo.set(id, Date.now());
        break;
      }
      default:
        return { ok: false, error: 'Acción desconocida.' };
    }
    this.ctx.avisar(true);
    return { ok: true };
  }

  enviarAlumno(alumnoId: number, envio: EnvioNiveles): Ack {
    if (!esNivel(envio?.nivel)) return { ok: false, error: 'Ese nivel no existe.' };
    const nivel = envio.nivel;
    const fila = stmtFila.get(alumnoId, nivel);

    if (envio.tipo === 'entrar') {
      // A un nivel que ya empezó puede volver siempre, aunque el profe haya bajado el tope.
      if (!fila) {
        if (nivel > this.tope) return { ok: false, error: 'El profe todavía no abrió ese nivel.' };
        if (nivel > 1 && stmtFila.get(alumnoId, nivel - 1)?.completo !== 1) return { ok: false, error: 'Primero terminá el nivel anterior.' };
      }
      this.entrar(alumnoId, nivel);
      this.ctx.avisar(true);
      return { ok: true };
    }

    if (envio.tipo !== 'avance' || !Array.isArray(envio.hechos)) return { ok: false, error: 'Datos inválidos.' };
    if (!fila || fila.intento !== envio.intento) return { ok: true };
    const antes = progreso(fila);
    // Lo hecho queda hecho: si después borra un bloque, el paso no se destilda.
    const hechos = antes.hechos.map((h, i) => h || envio.hechos[i] === true);
    const completo = antes.completo || hechos.every(Boolean);
    const desafio = antes.desafio || (completo && envio.desafio === true);
    if (desafio === antes.desafio && hechos.every((h, i) => h === antes.hechos[i])) return { ok: true };
    db.prepare('UPDATE scratch_niveles SET hechos = ?, completo = ?, desafio = ? WHERE alumno_id = ? AND nivel = ?').run(
      hechos.map(Number).join(''),
      Number(completo),
      Number(desafio),
      alumnoId,
      nivel,
    );
    this.avanzo.set(alumnoId, Date.now());
    this.ctx.avisar(true);
    return { ok: true };
  }

  /** Alguien guardó: el profe ya lo puede mostrar o descargar. */
  alGuardar(): void {
    this.ctx.avisar();
  }

  archivoDe(alumnoId: number): { ruta: string; nombre: string } | null {
    const a = db.prepare<[number], { nombre: string }>('SELECT nombre FROM alumnos WHERE id = ?').get(alumnoId);
    const f = this.esDeAca(alumnoId) ? stmtFilas.get(alumnoId) : undefined;
    if (!a || !f?.archivo || !existsSync(rutaProyecto(f.archivo))) return null;
    return { ruta: rutaProyecto(f.archivo), nombre: `${a.nombre} - Nivel ${f.nivel}.sb3` };
  }

  alConectar(a: AlumnoConectado): void {
    this.avanzo.set(a.id, Date.now());
    this.ctx.avisar();
  }

  alDesconectar(): void {
    this.ctx.avisar();
  }

  terminada(): boolean {
    return false;
  }

  destruir(): void {
    this.dejarDeMostrar();
  }

  private niveles(filas: Fila[]): (ProgresoNivel | null)[] {
    const porNivel = new Map(filas.map((f) => [f.nivel, f]));
    return NIVELES_SCRATCH.map((_, i) => {
      const f = porNivel.get(i + 1);
      return f ? progreso(f) : null;
    });
  }

  private filas(): FilaNiveles[] {
    const alumnos = db
      .prepare<[number], { id: number; nombre: string; avatar: string }>('SELECT id, nombre, avatar FROM alumnos WHERE comision_id = ? ORDER BY nombre COLLATE NOCASE')
      .all(this.ctx.comisionId);
    const porAlumno = new Map<number, Fila[]>();
    for (const f of db
      .prepare<[number], Fila>('SELECT n.* FROM scratch_niveles n JOIN alumnos a ON a.id = n.alumno_id WHERE a.comision_id = ? ORDER BY n.visto DESC, n.nivel DESC')
      .all(this.ctx.comisionId)) {
      porAlumno.set(f.alumno_id, [...(porAlumno.get(f.alumno_id) ?? []), f]);
    }
    return alumnos.map((a) => {
      const filas = porAlumno.get(a.id) ?? [];
      const conectado = this.ctx.estaConectado(a.id);
      const desde = this.avanzo.get(a.id);
      return {
        alumnoId: a.id,
        nombre: a.nombre,
        avatar: a.avatar,
        conectado,
        actual: filas[0]?.nivel ?? 1,
        niveles: this.niveles(filas),
        quietoMs: conectado && desde !== undefined && filas[0]?.completo !== 1 ? Date.now() - desde : null,
        tieneProyecto: Boolean(filas[0]?.archivo),
      };
    });
  }

  vista(rol: RolSocket, alumnoId?: number): VistaNiveles {
    const m = this.mostrando;
    const autor = m ? db.prepare<[number], { nombre: string; avatar: string }>('SELECT nombre, avatar FROM alumnos WHERE id = ?').get(m.alumnoId) : undefined;
    const vista: VistaNiveles = {
      tope: this.tope,
      explicando: this.explicando,
      mostrando: m && autor ? { alumnoId: m.alumnoId, nombre: autor.nombre, avatar: autor.avatar, nivel: m.nivel, url: urlProyecto(m.archivo) } : null,
      alumnos: rol === 'alumno' ? [] : this.filas(),
    };
    if (rol === 'alumno' && alumnoId !== undefined) {
      const actual = this.filaActual(alumnoId);
      vista.yo = {
        actual: actual.nivel,
        niveles: this.niveles(stmtFilas.all(alumnoId)),
        intento: actual.intento,
        url: actual.archivo && existsSync(rutaProyecto(actual.archivo)) ? urlProyecto(actual.archivo) : null,
      };
    }
    return vista;
  }
}

export type { NivelesScratch };

export const niveles: ModuloActividad<'niveles'> = {
  crear: (ctx, o: OpcionesNiveles) => (esNivel(o?.tope) ? new NivelesScratch(ctx, o.tope) : { error: 'Elegí hasta qué nivel se puede llegar.' }),
  restaurar: (ctx, datos) => NivelesScratch.restaurar(ctx, datos),
};
