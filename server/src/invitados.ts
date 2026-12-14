// Cuentas de invitado (Invitado 1, Invitado 2…): entran sin contraseña y, cada día que alguien las usa,
// empiezan de cero. Así el Invitado 1 de hoy no ve lo que hizo el de la semana pasada.
import { avatarAlAzar } from '@aula/shared';
import { borrarProyecto } from './actividades/scratch';
import { db } from './db';
import { buscarAlumno, nombreRepetido } from './db/alumnos';
import { vaciarDrive } from './db/drive';
import { alCambiarAlumno } from './juego/control';
import { expulsarAlumno } from './realtime';

export const MAX_INVITADOS_POR_VEZ = 20;

/** La fecha de hoy en la hora de la compu del aula (AAAA-MM-DD). */
export function hoy(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Crea los que siguen: si ya hay hasta el Invitado 3, arranca en el 4. */
export function agregarInvitados(comisionId: number, cantidad: number): string[] {
  const nombres = db
    .prepare<[number], { nombre: string }>('SELECT nombre FROM alumnos WHERE comision_id = ? AND invitado = 1')
    .all(comisionId)
    .map((f) => Number(/^Invitado (\d+)$/.exec(f.nombre)?.[1] ?? 0));
  let n = Math.max(0, ...nombres);
  const creados: string[] = [];
  const insertar = db.prepare('INSERT INTO alumnos (comision_id, nombre, avatar, invitado) VALUES (?, ?, ?, 1)');
  db.transaction(() => {
    while (creados.length < cantidad) {
      const nombre = `Invitado ${++n}`;
      // Un alumno de verdad que justo se llama así: se saltea ese número.
      if (nombreRepetido(comisionId, nombre)) continue;
      insertar.run(comisionId, nombre, avatarAlAzar());
      creados.push(nombre);
    }
  })();
  return creados;
}

/**
 * Lo deja como nuevo: se borra y se vuelve a crear igual (nombre, emoji y comisión), así todo lo que cuelga de él
 * (Drive, niveles, entregas, marcas) se va con la fila. Devuelve el id nuevo.
 */
export function vaciarInvitado(id: number): number | null {
  const f = buscarAlumno(id);
  if (!f || f.invitado !== 1) return null;
  const archivos = db
    .prepare<[number, number], { archivo: string | null }>(
      'SELECT archivo FROM scratch_entregas WHERE alumno_id = ? UNION ALL SELECT archivo FROM scratch_niveles WHERE alumno_id = ?',
    )
    .all(id, id)
    .map((x) => x.archivo);
  let nuevo = 0;
  db.transaction(() => {
    db.prepare('DELETE FROM alumnos WHERE id = ?').run(id);
    const { lastInsertRowid } = db
      .prepare('INSERT INTO alumnos (comision_id, nombre, avatar, invitado) VALUES (?, ?, ?, 1)')
      .run(f.comision_id, f.nombre, f.avatar);
    nuevo = Number(lastInsertRowid);
  })();
  vaciarDrive(id);
  for (const a of archivos) borrarProyecto(a);
  alCambiarAlumno(id, null);
  expulsarAlumno(id);
  return nuevo;
}

/** Al entrar: si lo usaron otro día, empieza de cero. Devuelve el id con el que entra. */
export function entrarComoInvitado(id: number): number {
  const f = buscarAlumno(id)!;
  const actual = f.ultimo_ingreso !== null && f.ultimo_ingreso !== hoy() ? (vaciarInvitado(id) ?? id) : id;
  db.prepare('UPDATE alumnos SET ultimo_ingreso = ? WHERE id = ?').run(hoy(), actual);
  return actual;
}
