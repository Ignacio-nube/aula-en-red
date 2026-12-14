// Retos de 2 a 4: invitar, jugar los tres juegos, y todo lo que puede salir mal en el medio.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { correctaDe, hasta, pausa, PREGUNTAS, Servidor, type Cliente } from './ayuda';

let s: Servidor;
let profe: Cliente;
let pantalla: Cliente;
let ana: Cliente;
let beto: Cliente;
let caro: Cliente;
let eli: Cliente;
let comision: Awaited<ReturnType<Servidor['comision']>>;
let quizCorto = 0;

const yo = (c: Cliente) => c.vista('retos').yo!;
const duelo = (c: Cliente) => yo(c).duelo;
const id = (i: number) => comision.alumnos[i]!.id;
const prender = () => profe.control({ tipo: 'iniciar', actividad: 'retos', comisionId: comision.id, opciones: null });

/** Ana reta a los que se le pasen (por defecto, Beto), todos aceptan, y arranca. */
async function empezar(juego: 'tipeo' | 'quiz' | 'scratch', rivales: Cliente[] = [beto]): Promise<number> {
  const ids = rivales.map((c) => id([ana, beto, caro, eli].indexOf(c)));
  assert.deepEqual(await ana.enviar({ tipo: 'retar', alumnoIds: ids, juego }), { ok: true });
  for (const c of rivales) {
    await hasta('que le llegue el reto', () => yo(c).invitacion);
    assert.deepEqual(await c.enviar({ tipo: 'contestar', acepta: true }), { ok: true });
  }
  const d = await hasta('que arranque', () => duelo(ana));
  if (juego === 'scratch') for (const c of [ana, ...rivales]) await c.enviar({ tipo: 'listo', retoId: d.id });
  await hasta('que termine la cuenta', () => [ana, ...rivales].every((c) => duelo(c)?.fase === 'juego'), 6000);
  return d.id;
}

before(async () => {
  s = await Servidor.nuevo();
  comision = await s.comision('Martes', ['Ana', 'Beto', 'Caro', 'Eli']);
  profe = await s.profe();
  pantalla = await s.pantalla();
  [ana, beto, caro, eli] = (await Promise.all(comision.alumnos.map((a) => s.entrar(a.token)))) as [Cliente, Cliente, Cliente, Cliente];
});
after(() => s.parar());

describe('retos', { concurrency: false }, () => {
  beforeEach(async () => {
    await profe.control({ tipo: 'cerrar' });
    assert.deepEqual(await prender(), { ok: true });
    await hasta('que se prendan', () => [ana, beto, caro, eli].every((c) => c.actividad?.tipo === 'retos'));
  });

  it('sin quizzes jugados ni elegidos no se puede retar a un quiz', async () => {
    assert.equal(yo(ana).hayQuiz, false);
    assert.equal((await ana.enviar({ tipo: 'retar', alumnoIds: [id(1)], juego: 'quiz' })).ok, false);
  });

  it('tipeo: gana el primero en terminar, y la pantalla lo muestra', async () => {
    const reto = await empezar('tipeo');
    const texto = duelo(ana)!.tipeo!.texto;
    assert.equal(texto, duelo(beto)!.tipeo!.texto, 'los dos tipean lo mismo');
    assert.ok(texto.length >= 20 && texto.length <= 160 && texto === texto.toLowerCase());
    await ana.enviar({ tipo: 'tipeo', retoId: reto, posicion: texto.length, errores: 0 });
    await pausa(300);
    assert.equal(duelo(ana)!.fase, 'juego', 'no se puede llegar al final de golpe');
    await hasta(
      'que Ana termine',
      () => {
        void ana.enviar({ tipo: 'tipeo', retoId: reto, posicion: texto.length, errores: 2 });
        return duelo(ana)?.fase === 'fin';
      },
      20_000,
    );
    assert.equal(duelo(ana)!.resultado!.puesto, 1);
    assert.equal(duelo(beto)!.resultado!.puesto, 2);
    assert.equal(pantalla.vista('retos').retos[0]!.jugadores[0]!.puesto, 1);
    assert.equal(profe.vista('retos').jugados, 1);
    await ana.enviar({ tipo: 'salir', retoId: reto });
    await hasta('que Ana vuelva a la sala', () => duelo(ana) === null);
    assert.ok(duelo(beto), 'Beto sigue viendo el resultado');
  });

  it('de a cuatro: todos tipean lo mismo y quedan en orden de cuánto avanzaron', async () => {
    const reto = await empezar('tipeo', [beto, caro, eli]);
    assert.equal(duelo(ana)!.rivales.length, 3);
    assert.equal(pantalla.vista('retos').retos[0]!.jugadores.length, 4);
    const texto = duelo(ana)!.tipeo!.texto;
    for (const c of [beto, caro, eli]) assert.equal(duelo(c)!.tipeo!.texto, texto);
    await beto.enviar({ tipo: 'tipeo', retoId: reto, posicion: 3, errores: 0 });
    await caro.enviar({ tipo: 'tipeo', retoId: reto, posicion: 1, errores: 0 });
    await hasta(
      'que Ana termine',
      () => {
        void ana.enviar({ tipo: 'tipeo', retoId: reto, posicion: texto.length, errores: 0 });
        return duelo(ana)?.fase === 'fin';
      },
      20_000,
    );
    const tabla = duelo(eli)!.resultado!.tabla;
    assert.deepEqual(
      tabla.map((t) => [t.nombre, t.puesto]),
      [['Ana', 1], ['Beto', 2], ['Caro', 3], ['Eli', 4]],
    );
    assert.equal(tabla.find((t) => t.yo)!.nombre, 'Eli');
    assert.equal(duelo(eli)!.resultado!.puesto, 4);
  });

  it('de a tres: arranca cuando contestan todos, con los que aceptaron', async () => {
    await ana.enviar({ tipo: 'retar', alumnoIds: [id(1), id(2)], juego: 'tipeo' });
    await hasta('las invitaciones', () => yo(beto).invitacion && yo(caro).invitacion);
    assert.deepEqual(yo(beto).invitacion!.otros.map((o) => o.nombre), ['Caro']);
    await beto.enviar({ tipo: 'contestar', acepta: true });
    await hasta('que Ana vea que Beto aceptó', () => yo(ana).esperando?.invitados.find((i) => i.nombre === 'Beto')?.acepta === true);
    assert.equal(yo(beto).esperando?.organizo, false, 'Beto espera a que arranque');
    assert.equal(duelo(ana), null, 'todavía falta Caro');
    await caro.enviar({ tipo: 'contestar', acepta: false });
    await hasta('que arranque', () => duelo(ana) && duelo(beto));
    assert.deepEqual(duelo(ana)!.rivales.map((r) => r.nombre), ['Beto']);
    assert.equal(duelo(caro), null);
  });

  it('«Empezar ya»: arranca con los que aceptaron y a los demás se les va la invitación', async () => {
    await ana.enviar({ tipo: 'retar', alumnoIds: [id(1), id(2)], juego: 'tipeo' });
    await hasta('las invitaciones', () => yo(beto).invitacion && yo(caro).invitacion);
    assert.equal((await ana.enviar({ tipo: 'empezar' })).ok, false, 'sin nadie que aceptó, no');
    await beto.enviar({ tipo: 'contestar', acepta: true });
    await hasta('que acepte', () => yo(ana).esperando?.invitados.some((i) => i.acepta));
    assert.equal((await beto.enviar({ tipo: 'empezar' })).ok, false, 'solo el que retó');
    assert.deepEqual(await ana.enviar({ tipo: 'empezar' }), { ok: true });
    await hasta('que arranque y a Caro se le vaya', () => duelo(ana) && duelo(beto) && yo(caro).invitacion === null);
  });

  it('nadie acepta: no arranca y quedan todos libres', async () => {
    await ana.enviar({ tipo: 'retar', alumnoIds: [id(1), id(2)], juego: 'tipeo' });
    await hasta('las invitaciones', () => yo(beto).invitacion && yo(caro).invitacion);
    await beto.enviar({ tipo: 'contestar', acepta: false });
    await caro.enviar({ tipo: 'contestar', acepta: false });
    await hasta('que se libere', () => yo(ana).esperando === null && yo(eli).companeros.every((c) => c.libre));
    assert.equal(duelo(ana), null);
  });

  it('uno que aceptó se baja: el resto sigue esperando', async () => {
    await ana.enviar({ tipo: 'retar', alumnoIds: [id(1), id(2)], juego: 'tipeo' });
    await hasta('las invitaciones', () => yo(beto).invitacion && yo(caro).invitacion);
    await beto.enviar({ tipo: 'contestar', acepta: true });
    await hasta('que espere', () => yo(beto).esperando);
    await beto.enviar({ tipo: 'cancelar' });
    await hasta('que Beto quede afuera', () => yo(beto).esperando === null && yo(ana).esperando?.invitados.find((i) => i.nombre === 'Beto')?.acepta === false);
    assert.ok(yo(caro).invitacion, 'a Caro le sigue la invitación');
    await caro.enviar({ tipo: 'contestar', acepta: true });
    await hasta('que arranque con Caro', () => duelo(ana)?.rivales.map((r) => r.nombre).join() === 'Caro');
  });

  it('de a tres, uno abandona y los demás siguen; si queda uno, gana', async () => {
    const reto = await empezar('tipeo', [beto, caro]);
    await beto.enviar({ tipo: 'salir', retoId: reto });
    await hasta('que Ana lo vea', () => duelo(ana)!.rivales.find((r) => r.nombre === 'Beto')?.fuera === 'abandono');
    assert.equal(duelo(ana)!.fase, 'juego', 'sigue el reto');
    assert.equal(duelo(beto), null, 'Beto volvió a la sala');
    assert.ok(yo(eli).companeros.find((c) => c.nombre === 'Beto')!.libre, 'y se lo puede retar');
    await caro.enviar({ tipo: 'salir', retoId: reto });
    await hasta('que gane Ana', () => duelo(ana)?.resultado?.puesto === 1);
    assert.equal(duelo(ana)!.resultado!.motivo, 'abandono');
  });

  it('no se puede retar a alguien ocupado, a uno mismo, a alguien de afuera ni a más de 3', async () => {
    await ana.enviar({ tipo: 'retar', alumnoIds: [id(1)], juego: 'tipeo' });
    await hasta('que figuren ocupados', () => yo(caro).companeros.filter((c) => c.nombre !== 'Eli').every((c) => !c.libre));
    for (const [c, a] of [[caro, [id(0)]], [caro, [id(1)]], [caro, [id(2)]], [caro, [9999]], [ana, [id(2)]], [caro, [id(3), id(1)]], [caro, []]] as const) {
      assert.equal((await c.enviar({ tipo: 'retar', alumnoIds: [...a], juego: 'tipeo' })).ok, false, JSON.stringify(a));
    }
    assert.equal((await eli.enviar({ tipo: 'retar', alumnoIds: [id(2), 9001, 9002, 9003], juego: 'tipeo' })).ok, false, 'más de 3');
    assert.equal((await eli.enviar({ tipo: 'retar', alumnoIds: 'x' as unknown as number[], juego: 'tipeo' })).ok, false, 'datos raros');
    await ana.enviar({ tipo: 'cancelar' });
    await hasta('que se libere', () => yo(caro).companeros.every((c) => c.libre));
    assert.equal((await beto.enviar({ tipo: 'contestar', acepta: true })).ok, false, 'ya no hay nada que aceptar');
  });

  it('Scratch: no arranca hasta que todos abrieron el editor', async () => {
    await ana.enviar({ tipo: 'retar', alumnoIds: [id(1)], juego: 'scratch' });
    await hasta('la invitación', () => yo(beto).invitacion);
    await beto.enviar({ tipo: 'contestar', acepta: true });
    const d = await hasta('el duelo', () => duelo(ana));
    await ana.enviar({ tipo: 'listo', retoId: d.id });
    await pausa(400);
    assert.equal(duelo(ana)!.fase, 'preparar');
    await beto.enviar({ tipo: 'listo', retoId: d.id });
    await hasta('que arranque', () => duelo(ana)!.fase === 'juego', 6000);
    assert.equal(d.scratch!.nivel, 1);
    await beto.enviar({ tipo: 'pasos', retoId: d.id, hechos: [true, false] });
    await hasta('que Ana vea el avance', () => duelo(ana)!.rivales[0]!.avance === 0.5);
    await beto.enviar({ tipo: 'pasos', retoId: d.id, hechos: [false, true] });
    await hasta('que termine', () => duelo(beto)!.resultado?.puesto === 1);
  });

  it('dos se retan a la vez: arranca sin que nadie acepte', async () => {
    await Promise.all([ana.enviar({ tipo: 'retar', alumnoIds: [id(1)], juego: 'tipeo' }), beto.enviar({ tipo: 'retar', alumnoIds: [id(0)], juego: 'tipeo' })]);
    await hasta('que arranque', () => duelo(ana) && duelo(beto));
    assert.equal(yo(ana).invitacion, null);
    assert.equal(yo(beto).esperando, null);
  });

  it('"Ahora no": no puede insistir, pero el otro sí lo puede retar', async () => {
    await ana.enviar({ tipo: 'retar', alumnoIds: [id(1)], juego: 'tipeo' });
    await hasta('la invitación', () => yo(beto).invitacion);
    await beto.enviar({ tipo: 'contestar', acepta: false });
    await hasta('que Ana deje de esperar', () => yo(ana).esperando === null);
    assert.equal((await ana.enviar({ tipo: 'retar', alumnoIds: [id(1)], juego: 'tipeo' })).ok, false);
    assert.equal((await beto.enviar({ tipo: 'retar', alumnoIds: [id(0)], juego: 'tipeo' })).ok, true);
  });

  it('abandonar de a dos: gana el otro. Y se puede pedir la revancha', async () => {
    const reto = await empezar('tipeo');
    await ana.enviar({ tipo: 'salir', retoId: reto });
    await hasta('que gane Beto', () => duelo(beto)?.resultado?.puesto === 1 && duelo(beto)?.resultado?.motivo === 'abandono');
    assert.equal(duelo(ana), null);
    assert.equal((await beto.enviar({ tipo: 'retar', alumnoIds: [id(0)], juego: 'tipeo' })).ok, true);
    await hasta('la revancha', () => yo(ana).invitacion);
    await ana.enviar({ tipo: 'contestar', acepta: true });
    await hasta('que arranque', () => duelo(beto)?.fase === 'cuenta');
  });

  it('recargar la página en el medio: sigue jugando', async () => {
    const reto = await empezar('tipeo');
    await beto.enviar({ tipo: 'tipeo', retoId: reto, posicion: 3, errores: 1 });
    beto.cerrar();
    await hasta('que Ana vea que se fue', () => duelo(ana)!.rivales[0]!.conectado === false);
    beto = await s.entrar(comision.alumnos[1]!.token);
    assert.equal(duelo(beto)!.fase, 'juego');
    assert.equal(duelo(beto)!.tipeo!.posicion, 3);
    assert.ok(duelo(ana)!.rivales[0]!.conectado);
  });

  it('si no vuelve en 20 segundos, gana el otro', async () => {
    await empezar('tipeo');
    beto.cerrar();
    await hasta('que gane Ana', () => duelo(ana)?.resultado?.motivo === 'desconexion', 23_000);
    assert.equal(duelo(ana)!.resultado!.puesto, 1);
    beto = await s.entrar(comision.alumnos[1]!.token);
  });

  it('si no contesta en 30 segundos, se libera', async () => {
    await ana.enviar({ tipo: 'retar', alumnoIds: [id(1)], juego: 'tipeo' });
    await hasta('la invitación', () => yo(beto).invitacion);
    await hasta('que venza', () => yo(ana).esperando === null && yo(beto).invitacion === null && yo(caro).companeros.every((c) => c.libre), 33_000);
  });

  it('el profe corta uno y después los apaga', async () => {
    const reto = await empezar('tipeo');
    await profe.accion({ tipo: 'cortar', retoId: reto });
    await hasta('que se corte', () => duelo(ana)?.resultado?.motivo === 'cortado');
    assert.equal(duelo(ana)!.resultado!.puesto, null);
    assert.deepEqual(await profe.control({ tipo: 'cerrar' }), { ok: true });
    await hasta('que desaparezca', () => ana.actividad === null && pantalla.actividad === null);
  });

  it('cualquier otra cosa que empiece el profe los apaga; un quiz jugado queda elegido', async () => {
    await empezar('tipeo');
    quizCorto = await s.quiz('Corto', PREGUNTAS);
    await profe.bien('juego:control', { tipo: 'iniciar', quizId: quizCorto, comisionId: comision.id, bonusRacha: true, equipos: null });
    await hasta('que vean el quiz', () => ana.juego?.fase === 'lobby' && ana.actividad === null);

    // Se juega el quiz entero: desde ahí, sus preguntas sirven para los retos.
    for (let i = 0; i < PREGUNTAS.length; i++) {
      await profe.bien('juego:control', { tipo: 'siguiente' });
      await hasta(`la pregunta ${i + 1}`, () => ana.juego?.fase === 'pregunta' && ana.juego.indice === i, 6000);
      for (const c of [ana, beto, caro, eli]) await c.emitir('juego:responder', correctaDe(c.juego!.pregunta!));
      await hasta('que cierre', () => ana.juego?.fase === 'resultado');
      await profe.bien('juego:control', { tipo: 'siguiente' });
      await hasta('que avance', () => ana.juego?.fase === 'ranking' || ana.juego?.fase === 'podio');
    }
    if (ana.juego?.fase !== 'podio') await profe.bien('juego:control', { tipo: 'siguiente' });
    await hasta('el podio', () => ana.juego?.fase === 'podio');

    await prender();
    await hasta('los retos, sin el podio', () => ana.actividad?.tipo === 'retos' && ana.juego === null);
    assert.ok(yo(ana).hayQuiz);
    assert.deepEqual(profe.vista('retos').quizIds, [quizCorto]);
    await profe.bien('encuesta:control', { tipo: 'iniciar', comisionId: comision.id, pregunta: '¿Se entendió?', tipoEncuesta: 'escala', opciones: [], anonima: true });
    await hasta('que vean la encuesta', () => ana.encuesta && ana.actividad === null && pantalla.actividad === null);
    await profe.bien('encuesta:control', { tipo: 'quitar' });
  });

  it('el profe elige los quizzes, y se recuerda al volver a prenderlos', async () => {
    const otro = await s.quiz('Sin jugar', PREGUNTAS);
    await profe.accion({ tipo: 'quizzes', quizIds: [] });
    await hasta('que se apague el quiz', () => yo(ana).hayQuiz === false);
    assert.equal((await ana.enviar({ tipo: 'retar', alumnoIds: [id(1)], juego: 'quiz' })).ok, false);
    await profe.accion({ tipo: 'quizzes', quizIds: [otro, 999_999] });
    await hasta('que se prenda', () => yo(ana).hayQuiz);
    for (const raro of [null, 'x', [1.5, -3, 'a']]) await profe.control({ tipo: 'accion', accion: { tipo: 'quizzes', quizIds: raro as unknown as number[] } });
    assert.ok(s.vivo());
    await profe.accion({ tipo: 'quizzes', quizIds: [quizCorto] });
    await profe.control({ tipo: 'cerrar' });
    await prender();
    await hasta('que vuelva con lo elegido', () => ana.actividad?.tipo === 'retos' && profe.vista('retos').quizIds?.join() === String(quizCorto));
  });

  it('quiz de a tres: las mismas preguntas, sin la respuesta, y quedan en orden de aciertos', async () => {
    const reto = await empezar('quiz', [beto, caro]);
    const total = duelo(ana)!.quiz!.total;
    assert.equal(total, 4);
    for (let i = 0; i < total; i++) {
      for (const c of [ana, beto, caro]) {
        const p = await hasta(`la pregunta ${i + 1}`, () => duelo(c)!.quiz!.indice === i && duelo(c)!.quiz!.pregunta);
        assert.ok(!JSON.stringify(c.vista('retos')).includes('orrecta":'), 'no viaja cuál es la correcta');
        const bien = correctaDe(p);
        const mal = Array.isArray(bien) ? [bien[0]!] : p.opciones.find((o) => o.id !== bien)!.id;
        // Ana acierta todas, Beto todas menos la primera, Caro ninguna.
        const respuesta = c === ana || (c === beto && i > 0) ? bien : mal;
        // Doble toque: la segunda no cuenta para la que sigue.
        await Promise.all([1, 2].map(() => c.enviar({ tipo: 'respuesta', retoId: reto, indice: i, respuesta })));
      }
    }
    await hasta('que termine', () => duelo(ana)?.fase === 'fin');
    const r = duelo(caro)!.resultado!;
    assert.deepEqual(
      r.tabla.map((t) => [t.nombre, t.puesto, t.puntos]),
      [['Ana', 1, 4], ['Beto', 2, 3], ['Caro', 3, 0]],
    );
  });

  it('borrar a un alumno que está jugando no rompe nada', async () => {
    await s.api(`/comisiones/${comision.id}/alumnos`, { nombre: 'Dani', avatar: '🐸' });
    const lista = await s.api<{ id: number; nombre: string }[]>(`/comisiones/${comision.id}/alumnos`);
    const a = lista.find((x) => x.nombre === 'Dani')!;
    const { token } = await s.api<{ token: string }>('/alumno/crear-password', { alumnoId: a.id, password: 'Galaxia#Clave2025' }, { token: null });
    const dani = await s.entrar(token);
    await ana.enviar({ tipo: 'retar', alumnoIds: [a.id, id(1)], juego: 'tipeo' });
    await hasta('las invitaciones', () => yo(dani).invitacion && yo(beto).invitacion);
    await dani.enviar({ tipo: 'contestar', acepta: true });
    await beto.enviar({ tipo: 'contestar', acepta: true });
    await hasta('el reto', () => duelo(ana));
    await s.api(`/alumnos/${a.id}`, undefined, { metodo: 'DELETE' });
    await hasta('que Ana vea que se fue', () => duelo(ana)!.rivales.find((r) => r.nombre === 'Dani')!.conectado === false);
    assert.ok(s.vivo());
  });

  it('si se reinicia el servidor, vuelven prendidos', async () => {
    await empezar('tipeo');
    await s.reiniciar();
    await hasta('que vuelvan', () => ana.socket.connected && ana.actividad?.tipo === 'retos' && duelo(ana) === null, 15_000);
  });
});
