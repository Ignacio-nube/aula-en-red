// Cuentas de invitado: entran sin contraseña, no se pueden usar en dos compus a la vez y empiezan de cero otro día.
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import Database from 'better-sqlite3';
import type { AlumnoPublico, SesionAlumno } from '@aula/shared';
import { hasta, Servidor } from './ayuda';

let s: Servidor;
let comision: Awaited<ReturnType<Servidor['comision']>>;

const lista = () => s.api<AlumnoPublico[]>(`/comisiones/${comision.id}/alumnos`);
const invitado = async (n: number) => (await lista()).find((a) => a.nombre === `Invitado ${n}`)!;
const entrar = (alumnoId: number) => s.pedir('/alumno/invitado', { cuerpo: { alumnoId }, token: null });
async function sesion(alumnoId: number): Promise<SesionAlumno> {
  const r = await entrar(alumnoId);
  assert.equal(r.status, 200, await r.clone().text());
  return (await r.json()) as SesionAlumno;
}
const drive = (token: string) => s.api<{ items: { nombre: string }[] }>('/drive', undefined, { token });

/** Como si el último ingreso hubiera sido otro día. */
function ayer(alumnoId: number): void {
  const db = new Database(path.join(s.datos, 'app.db'));
  try {
    db.prepare("UPDATE alumnos SET ultimo_ingreso = '2000-01-01' WHERE id = ?").run(alumnoId);
  } finally {
    db.close();
  }
}

before(async () => {
  s = await Servidor.nuevo();
  comision = await s.comision('Jueves', ['Zoe']);
});
after(() => s.parar());

describe('invitados', { concurrency: false }, () => {
  it('el profe los agrega con el número que sigue, y van al final de la lista', async () => {
    const r = await s.api<{ agregados: string[] }>(`/comisiones/${comision.id}/invitados`, { cantidad: 2 });
    assert.deepEqual(r.agregados, ['Invitado 1', 'Invitado 2']);
    const r2 = await s.api<{ agregados: string[] }>(`/comisiones/${comision.id}/invitados`, { cantidad: 9 });
    assert.equal(r2.agregados.at(-1), 'Invitado 11');
    const nombres = (await lista()).map((a) => a.nombre);
    assert.equal(nombres[0], 'Zoe');
    assert.deepEqual(nombres.slice(1, 4), ['Invitado 1', 'Invitado 2', 'Invitado 3'], 'el 10 no va antes que el 2');
    assert.ok((await lista()).filter((a) => a.nombre.startsWith('Invitado')).every((a) => a.invitado && !a.tienePassword));
    for (const cantidad of [0, 21, 'x', null]) {
      assert.equal((await s.pedir(`/comisiones/${comision.id}/invitados`, { cuerpo: { cantidad } })).status, 400, String(cantidad));
    }
    assert.equal((await s.pedir(`/comisiones/${comision.id}/invitados`, { cuerpo: { cantidad: 1 }, token: null })).status, 401, 'solo el profe');
  });

  it('entra con un toque y se conecta como cualquier alumno', async () => {
    const i1 = await invitado(1);
    const { token, alumno } = await sesion(i1.id);
    assert.equal(alumno.nombre, 'Invitado 1');
    assert.ok(alumno.invitado);
    const c = await s.entrar(token);
    assert.ok(c.socket.connected);
    assert.equal((await s.pedir('/alumno/yo', { token })).status, 200);
    c.cerrar();
  });

  it('no se puede entrar a uno que está en uso, ni con contraseña, ni a un alumno de verdad como invitado', async () => {
    const i2 = await invitado(2);
    const c = await s.entrar((await sesion(i2.id)).token);
    const r = await entrar(i2.id);
    assert.equal(r.status, 409);
    assert.match(((await r.json()) as { error: string }).error, /en uso/);
    c.cerrar();
    assert.equal((await s.pedir('/alumno/crear-password', { cuerpo: { alumnoId: i2.id, password: 'Galaxia#Clave2025' }, token: null })).status, 409);
    assert.equal((await s.pedir('/alumno/login', { cuerpo: { alumnoId: i2.id, password: 'x' }, token: null })).status, 409);
    assert.equal((await s.pedir(`/alumnos/${i2.id}/restaurar`, { cuerpo: {} })).status, 400);
    assert.equal((await entrar(comision.alumnos[0]!.id)).status, 404, 'Zoe tiene contraseña');
    assert.equal((await entrar(999_999)).status, 404);
  });

  it('el mismo día sigue con lo suyo; otro día empieza de cero', async () => {
    const i3 = await invitado(3);
    const primera = await sesion(i3.id);
    await s.api('/drive/carpetas', { nombre: 'Mi carpeta', padreId: null }, { token: primera.token });
    assert.equal((await drive(primera.token)).items.length, 1);

    // Sale y vuelve a entrar el mismo día.
    await s.api('/alumno/logout', {}, { token: primera.token });
    const segunda = await sesion(i3.id);
    assert.equal(segunda.alumno.id, i3.id);
    assert.equal((await drive(segunda.token)).items.length, 1, 'el mismo día no se borra nada');

    ayer(i3.id);
    const otroDia = await sesion(i3.id);
    assert.notEqual(otroDia.alumno.id, i3.id, 'quedó como nuevo');
    assert.equal(otroDia.alumno.nombre, 'Invitado 3');
    assert.equal(otroDia.alumno.avatar, i3.avatar, 'con el mismo emoji');
    assert.equal((await drive(otroDia.token)).items.length, 0, 'el Drive arranca vacío');
    assert.equal((await s.pedir('/alumno/yo', { token: segunda.token })).status, 401, 'la sesión vieja ya no sirve');
    assert.equal((await lista()).filter((a) => a.nombre === 'Invitado 3').length, 1, 'no se duplica');
  });

  it('«Vaciar invitados» los deja como nuevos y saca al que está conectado', async () => {
    const i4 = await invitado(4);
    const { token } = await sesion(i4.id);
    await s.api('/drive/carpetas', { nombre: 'Algo', padreId: null }, { token });
    const c = await s.entrar(token);
    const r = await s.api<{ vaciados: number }>(`/comisiones/${comision.id}/invitados/vaciar`, {});
    assert.equal(r.vaciados, 11);
    await hasta('que lo saque', () => c.expirada);
    const nuevo = await invitado(4);
    assert.notEqual(nuevo.id, i4.id);
    assert.equal((await drive((await sesion(nuevo.id)).token)).items.length, 0);
    assert.ok((await lista()).some((a) => a.nombre === 'Zoe'), 'los alumnos de verdad no se tocan');
  });

  it('si se reinicia el servidor, la sesión del invitado sigue', async () => {
    const i5 = await invitado(5);
    const { token } = await sesion(i5.id);
    await s.reiniciar();
    assert.equal((await s.pedir('/alumno/yo', { token })).status, 200);
  });
});
