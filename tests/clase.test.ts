// Una clase completa: 24 alumnos a la vez (3 comisiones de 8), con recargas al azar, midiendo demoras.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import Database from 'better-sqlite3';
import type { TextoTipeo } from '@aula/shared';
import { correctaDe, hasta, pausa, PREGUNTAS, RAIZ, SB3, Servidor, type Cliente } from './ayuda';

describe('24 alumnos a la vez', { concurrency: false }, () => {
  let s: Servidor;
  let profe: Cliente;
  const tokens: { token: string; id: number; comision: number }[] = [];
  let clase: Cliente[] = [];
  const demoras: number[] = [];

  const medido = async (c: Cliente, evento: string, dato: unknown) => {
    const t = performance.now();
    const r = await c.emitir(evento, dato);
    demoras.push(performance.now() - t);
    return r;
  };

  before(async () => {
    s = await Servidor.nuevo();
    for (const nombre of ['Martes', 'Miércoles', 'Jueves']) {
      const c = await s.comision(nombre, Array.from({ length: 8 }, (_, i) => `${nombre} ${i + 1}`));
      tokens.push(...c.alumnos.map((a) => ({ ...a, comision: c.id })));
    }
    profe = await s.profe();
    clase = await Promise.all(tokens.map((t) => s.entrar(t.token)));
  });
  after(() => s.parar());

  it('quiz con los 24 respondiendo juntos, y uno que recarga en cada pregunta', async () => {
    // Los 24 en la misma comisión es el peor caso.
    const grande = await s.comision('Todos juntos', Array.from({ length: 24 }, (_, i) => `Persona ${i + 1}`));
    const todos = await Promise.all(grande.alumnos.map((a) => s.entrar(a.token)));
    const quizId = await s.quiz('Grande', PREGUNTAS);
    await profe.bien('juego:control', { tipo: 'iniciar', quizId, comisionId: grande.id, bonusRacha: true, equipos: 4 });
    for (let i = 0; i < PREGUNTAS.length; i++) {
      await profe.bien('juego:control', { tipo: 'siguiente' });
      await hasta(`la pregunta ${i + 1}`, () => todos.every((c) => c.juego?.fase === 'pregunta' && c.juego.indice === i), 8000);
      todos[i]!.cerrar();
      todos[i] = await s.entrar(grande.alumnos[i]!.token);
      const rs = await Promise.all(todos.map((c) => medido(c, 'juego:responder', correctaDe(c.juego!.pregunta!))));
      assert.ok(rs.every((r) => r.ok), JSON.stringify(rs.find((r) => !r.ok)));
      await hasta('que cierre solo', () => todos.every((c) => c.juego?.fase === 'resultado'));
      await profe.bien('juego:control', { tipo: 'siguiente' });
      await pausa(100);
    }
    await profe.emitir('juego:control', { tipo: 'terminar' });
    await hasta('el podio', () => profe.juego?.fase === 'podio');
    assert.equal(profe.juego!.ranking.filter((r) => r.aciertos === PREGUNTAS.length).length, 24);
    await profe.bien('juego:control', { tipo: 'cerrar' });

    const textoId = (await s.api<TextoTipeo[]>('/tipeo/textos'))[0]!.id;
    await profe.bien('actividad:control', { tipo: 'iniciar', actividad: 'tipeo', comisionId: grande.id, opciones: { textoId, facil: true, limiteSeg: null } });
    await profe.accion({ tipo: 'empezar' });
    await hasta('la carrera', () => todos.every((c) => c.actividad?.tipo === 'tipeo' && c.vista('tipeo').fase === 'carrera'), 8000);
    for (let v = 1; v <= 20; v++) {
      await Promise.all(todos.map((c) => medido(c, 'actividad:enviar', { posicion: v, errores: 0 })));
      await pausa(50);
    }
    await profe.bien('actividad:control', { tipo: 'cerrar' });

    // Niveles: los 24 guardan su proyecto a la vez.
    await profe.bien('actividad:control', { tipo: 'iniciar', actividad: 'niveles', comisionId: grande.id, opciones: { tope: 3 } });
    await hasta('los niveles', () => todos.every((c) => c.actividad?.tipo === 'niveles' && c.vista('niveles').yo));
    const pesado = new Uint8Array(600_000);
    pesado.set(SB3);
    const guardados = await Promise.all(
      todos.map((c, i) => s.pedir(`/scratch/niveles/1/${c.vista('niveles').yo!.intento}`, { crudo: pesado, token: grande.alumnos[i]!.token })),
    );
    assert.ok(guardados.every((r) => r.status === 201));
    await profe.bien('actividad:control', { tipo: 'cerrar' });

    // 6 retos de a 4, a la vez.
    await profe.bien('actividad:control', { tipo: 'iniciar', actividad: 'retos', comisionId: grande.id, opciones: null });
    await hasta('los retos', () => todos.every((c) => c.actividad?.tipo === 'retos'));
    for (let i = 0; i < 24; i += 4) {
      const alumnoIds = [1, 2, 3].map((k) => grande.alumnos[i + k]!.id);
      assert.ok((await medido(todos[i]!, 'actividad:enviar', { tipo: 'retar', alumnoIds, juego: 'quiz' })).ok);
    }
    await hasta('las invitaciones', () => todos.every((c, i) => i % 4 === 0 || c.vista('retos').yo!.invitacion));
    await Promise.all(todos.map((c, i) => (i % 4 ? medido(c, 'actividad:enviar', { tipo: 'contestar', acepta: true }) : null)));
    await hasta('que jueguen los 24', () => todos.every((c) => c.vista('retos').yo!.duelo?.fase === 'juego'), 8000);
    assert.ok(todos.every((c) => c.vista('retos').yo!.duelo!.rivales.length === 3));
    await Promise.all(
      todos.map(async (c) => {
        const d = c.vista('retos').yo!.duelo!;
        for (let i = 0; i < d.quiz!.total; i++) {
          const p = await hasta('la pregunta', () => c.vista('retos').yo!.duelo!.quiz!.indice === i && c.vista('retos').yo!.duelo!.quiz!.pregunta);
          await medido(c, 'actividad:enviar', { tipo: 'respuesta', retoId: d.id, indice: i, respuesta: correctaDe(p) });
        }
      }),
    );
    await hasta('que terminen los 6', () => profe.vista('retos').jugados === 6);
    for (const c of todos) c.cerrar();
  });

  it('recargas al azar mientras pasa de todo: nadie queda colgado', async () => {
    const id = tokens[0]!.comision;
    const mios = tokens.map((t, i) => ({ ...t, i })).filter((t) => t.comision === id);
    await profe.bien('actividad:control', { tipo: 'iniciar', actividad: 'retos', comisionId: id, opciones: null });
    for (let v = 0; v < 60; v++) {
      const a = mios[Math.floor(Math.random() * mios.length)]!;
      // A uno, dos o tres al azar (a veces repetidos o él mismo: el servidor tiene que aguantarlo).
      const otros = Array.from({ length: 1 + Math.floor(Math.random() * 3) }, () => mios[Math.floor(Math.random() * mios.length)]!.id);
      const azar = Math.random();
      if (azar < 0.3) {
        clase[a.i]!.cerrar();
        clase[a.i] = await s.entrar(a.token);
      } else if (azar < 0.65) await clase[a.i]!.enviar({ tipo: 'retar', alumnoIds: otros, juego: 'tipeo' });
      else if (azar < 0.7) await clase[a.i]!.enviar({ tipo: 'empezar' });
      else if (azar < 0.9) await clase[a.i]!.enviar({ tipo: 'contestar', acepta: Math.random() < 0.7 });
      else {
        const d = clase[a.i]!.actividad?.tipo === 'retos' ? clase[a.i]!.vista('retos').yo?.duelo : null;
        if (d) await clase[a.i]!.enviar({ tipo: 'salir', retoId: d.id });
      }
    }
    // Todos abandonan o cancelan: tiene que quedar todo el mundo libre.
    for (const m of mios) {
      await clase[m.i]!.enviar({ tipo: 'cancelar' });
      await clase[m.i]!.enviar({ tipo: 'contestar', acepta: false });
      await pausa(30);
      const d = clase[m.i]!.vista('retos').yo?.duelo;
      if (d) await clase[m.i]!.enviar({ tipo: 'salir', retoId: d.id });
    }
    await hasta('que queden todos libres', () => mios.every((m) => clase[m.i]!.vista('retos').yo!.companeros.every((c) => c.libre)));
  });

  it('las respuestas del servidor son rápidas', (t) => {
    const orden = [...demoras].sort((a, b) => a - b);
    const p95 = orden[Math.floor(orden.length * 0.95)]!;
    t.diagnostic(`${orden.length} mensajes: la mitad en menos de ${orden[orden.length >> 1]!.toFixed(0)} ms, el 95 % en menos de ${p95.toFixed(0)} ms, el peor ${orden.at(-1)!.toFixed(0)} ms`);
    assert.ok(p95 < 250, `el 95 % tardó ${p95} ms`);
    assert.ok(s.vivo());
  });
});

// Los datos de verdad, si están en esta compu: se prueban sobre una copia.
const REAL = path.join(RAIZ, 'server', 'data');
describe('tus datos', { skip: !existsSync(path.join(REAL, 'app.db')) && 'no hay datos en esta compu' }, () => {
  it('la versión nueva abre una copia de tu base sin perder nada', async () => {
    const copia = mkdtempSync(path.join(tmpdir(), 'aula-copia-'));
    for (const f of readdirSync(REAL)) if (f.startsWith('app.db')) copyFileSync(path.join(REAL, f), path.join(copia, f));
    const contar = () => {
      const db = new Database(path.join(copia, 'app.db'));
      const tablas = db.prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
      const filas = Object.fromEntries(tablas.map((t) => [t.name, (db.prepare(`SELECT COUNT(*) AS n FROM "${t.name}"`).get() as { n: number }).n]));
      assert.deepEqual(db.pragma('foreign_key_check'), []);
      assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
      db.close();
      return filas;
    };
    const antes = contar();
    const s = await Servidor.nuevo(copia);
    try {
      await s.api('/comisiones');
      await s.api('/resultados/sesiones');
      await s.apagar();
      const ahora = contar();
      // Las sesiones abiertas vencen solas; lo demás no puede achicarse.
      for (const [t, n] of Object.entries(antes)) if (t !== 'tokens' && t !== 'config') assert.ok(ahora[t]! >= n, `${t}: había ${n} y quedaron ${ahora[t]}`);
    } finally {
      await s.parar();
    }
  });
});

describe('copiar la base', () => {
  it('con copiar solo app.db alcanza: no quedan datos en el archivo -wal', async () => {
    const s = await Servidor.nuevo();
    const copia = path.join(s.datos, 'copia.db');
    try {
      await s.comision('Martes', ['Ana']);
      await s.reiniciar();
      copyFileSync(path.join(s.datos, 'app.db'), copia);
      const db = new Database(copia, { readonly: true });
      const { n } = db.prepare('SELECT COUNT(*) AS n FROM alumnos').get() as { n: number };
      db.close();
      assert.equal(n, 1);
    } finally {
      await s.parar();
    }
  });
});
