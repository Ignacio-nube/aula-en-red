// Retos de a dos: invitar, jugar los tres juegos, y todo lo que puede salir mal en el medio.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { correctaDe, hasta, pausa, PREGUNTAS, Servidor, type Cliente } from './ayuda';

let s: Servidor;
let profe: Cliente;
let pantalla: Cliente;
let ana: Cliente;
let beto: Cliente;
let caro: Cliente;
let comision: Awaited<ReturnType<Servidor['comision']>>;

const yo = (c: Cliente) => c.vista('retos').yo!;
const duelo = (c: Cliente) => yo(c).duelo;
const id = (i: number) => comision.alumnos[i]!.id;
const prender = () => profe.control({ tipo: 'iniciar', actividad: 'retos', comisionId: comision.id, opciones: null });

/** Ana reta a Beto, Beto acepta, y arranca. */
async function empezar(juego: 'tipeo' | 'quiz' | 'scratch'): Promise<number> {
  assert.deepEqual(await ana.enviar({ tipo: 'retar', alumnoId: id(1), juego }), { ok: true });
  await hasta('que a Beto le llegue el reto', () => yo(beto).invitacion);
  assert.deepEqual(await beto.enviar({ tipo: 'contestar', acepta: true }), { ok: true });
  const d = await hasta('que arranque', () => duelo(ana));
  if (juego === 'scratch') for (const c of [ana, beto]) await c.enviar({ tipo: 'listo', retoId: d.id });
  await hasta('que termine la cuenta', () => duelo(ana)?.fase === 'juego' && duelo(beto)?.fase === 'juego', 6000);
  return d.id;
}

before(async () => {
  s = await Servidor.nuevo();
  comision = await s.comision('Martes', ['Ana', 'Beto', 'Caro']);
  profe = await s.profe();
  pantalla = await s.pantalla();
  [ana, beto, caro] = (await Promise.all(comision.alumnos.map((a) => s.entrar(a.token)))) as [Cliente, Cliente, Cliente];
});
after(() => s.parar());

describe('retos', { concurrency: false }, () => {
  beforeEach(async () => {
    await profe.control({ tipo: 'cerrar' });
    assert.deepEqual(await prender(), { ok: true });
    await hasta('que se prendan', () => ana.actividad?.tipo === 'retos' && beto.actividad?.tipo === 'retos' && caro.actividad?.tipo === 'retos');
  });

  it('sin quizzes jugados no se puede retar a un quiz', async () => {
    assert.equal(yo(ana).hayQuiz, false);
    assert.equal((await ana.enviar({ tipo: 'retar', alumnoId: id(1), juego: 'quiz' })).ok, false);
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
    assert.equal(duelo(ana)!.resultado!.salida, 'gano');
    assert.equal(duelo(beto)!.resultado!.salida, 'perdio');
    assert.ok(pantalla.vista('retos').retos[0]!.jugadores[0]!.gano);
    assert.equal(profe.vista('retos').jugados, 1);
    await ana.enviar({ tipo: 'salir', retoId: reto });
    await hasta('que Ana vuelva a la sala', () => duelo(ana) === null);
    assert.ok(duelo(beto), 'Beto sigue viendo el resultado');
  });

  it('Scratch: no arranca hasta que los dos abrieron el editor', async () => {
    await ana.enviar({ tipo: 'retar', alumnoId: id(1), juego: 'scratch' });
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
    await hasta('que Ana vea el avance', () => duelo(ana)!.rival.avance === 0.5);
    await beto.enviar({ tipo: 'pasos', retoId: d.id, hechos: [false, true] });
    await hasta('que termine', () => duelo(beto)!.resultado?.salida === 'gano');
  });

  it('los dos se retan a la vez: arranca sin que nadie acepte', async () => {
    await Promise.all([ana.enviar({ tipo: 'retar', alumnoId: id(1), juego: 'tipeo' }), beto.enviar({ tipo: 'retar', alumnoId: id(0), juego: 'tipeo' })]);
    await hasta('que arranque', () => duelo(ana) && duelo(beto));
    assert.equal(yo(ana).invitacion, null);
    assert.equal(yo(beto).esperando, null);
  });

  it('"Ahora no": no puede insistir, pero el otro sí lo puede retar', async () => {
    await ana.enviar({ tipo: 'retar', alumnoId: id(1), juego: 'tipeo' });
    await hasta('la invitación', () => yo(beto).invitacion);
    await beto.enviar({ tipo: 'contestar', acepta: false });
    await hasta('que Ana deje de esperar', () => yo(ana).esperando === null);
    assert.equal((await ana.enviar({ tipo: 'retar', alumnoId: id(1), juego: 'tipeo' })).ok, false);
    assert.equal((await beto.enviar({ tipo: 'retar', alumnoId: id(0), juego: 'tipeo' })).ok, true);
  });

  it('no se puede retar a alguien ocupado, a uno mismo ni a alguien de afuera', async () => {
    await ana.enviar({ tipo: 'retar', alumnoId: id(1), juego: 'tipeo' });
    await hasta('que figure ocupado', () => yo(caro).companeros.every((c) => !c.libre));
    for (const [c, a] of [[caro, id(0)], [caro, id(1)], [caro, id(2)], [caro, 9999], [ana, id(2)]] as const) {
      assert.equal((await c.enviar({ tipo: 'retar', alumnoId: a, juego: 'tipeo' })).ok, false);
    }
    await ana.enviar({ tipo: 'cancelar' });
    await hasta('que se libere', () => yo(caro).companeros.every((c) => c.libre));
    assert.equal((await beto.enviar({ tipo: 'contestar', acepta: true })).ok, false, 'ya no hay nada que aceptar');
  });

  it('abandonar: gana el otro. Y se puede pedir la revancha', async () => {
    const reto = await empezar('tipeo');
    await ana.enviar({ tipo: 'salir', retoId: reto });
    await hasta('que gane Beto', () => duelo(beto)?.resultado?.salida === 'gano' && duelo(beto)?.resultado?.motivo === 'abandono');
    assert.equal(duelo(ana), null);
    assert.equal((await beto.enviar({ tipo: 'retar', alumnoId: id(0), juego: 'tipeo' })).ok, true);
    await hasta('la revancha', () => yo(ana).invitacion);
    await ana.enviar({ tipo: 'contestar', acepta: true });
    await hasta('que arranque', () => duelo(beto)?.fase === 'cuenta');
  });

  it('recargar la página en el medio: sigue jugando', async () => {
    const reto = await empezar('tipeo');
    await beto.enviar({ tipo: 'tipeo', retoId: reto, posicion: 3, errores: 1 });
    beto.cerrar();
    await hasta('que Ana vea que se fue', () => duelo(ana)!.rival.conectado === false);
    beto = await s.entrar(comision.alumnos[1]!.token);
    assert.equal(duelo(beto)!.fase, 'juego');
    assert.equal(duelo(beto)!.tipeo!.posicion, 3);
    assert.ok(duelo(ana)!.rival.conectado);
  });

  it('si no vuelve en 20 segundos, gana el otro', async () => {
    await empezar('tipeo');
    beto.cerrar();
    await hasta('que gane Ana', () => duelo(ana)?.resultado?.motivo === 'desconexion', 23_000);
    assert.equal(duelo(ana)!.resultado!.salida, 'gano');
    beto = await s.entrar(comision.alumnos[1]!.token);
  });

  it('si no contesta en 30 segundos, se libera', async () => {
    await ana.enviar({ tipo: 'retar', alumnoId: id(1), juego: 'tipeo' });
    await hasta('la invitación', () => yo(beto).invitacion);
    await hasta('que venza', () => yo(ana).esperando === null && yo(beto).invitacion === null && yo(caro).companeros.every((c) => c.libre), 33_000);
  });

  it('el profe corta uno y después los apaga', async () => {
    const reto = await empezar('tipeo');
    await profe.accion({ tipo: 'cortar', retoId: reto });
    await hasta('que se corte', () => duelo(ana)?.resultado?.motivo === 'cortado');
    assert.deepEqual(await profe.control({ tipo: 'cerrar' }), { ok: true });
    await hasta('que desaparezca', () => ana.actividad === null && pantalla.actividad === null);
  });

  it('cualquier otra cosa que empiece el profe los apaga: quiz, actividad y encuesta', async () => {
    await empezar('tipeo');
    const quizId = await s.quiz('Corto', PREGUNTAS);
    await profe.bien('juego:control', { tipo: 'iniciar', quizId, comisionId: comision.id, bonusRacha: true, equipos: null });
    await hasta('que vean el quiz', () => ana.juego?.fase === 'lobby' && ana.actividad === null);

    // Se juega el quiz entero: desde ahí, sus preguntas sirven para los retos.
    for (let i = 0; i < PREGUNTAS.length; i++) {
      await profe.bien('juego:control', { tipo: 'siguiente' });
      await hasta(`la pregunta ${i + 1}`, () => ana.juego?.fase === 'pregunta' && ana.juego.indice === i, 6000);
      for (const c of [ana, beto, caro]) await c.emitir('juego:responder', correctaDe(c.juego!.pregunta!));
      await hasta('que cierre', () => ana.juego?.fase === 'resultado');
      await profe.bien('juego:control', { tipo: 'siguiente' });
      await hasta('que avance', () => ana.juego?.fase === 'ranking' || ana.juego?.fase === 'podio');
    }
    if (ana.juego?.fase !== 'podio') await profe.bien('juego:control', { tipo: 'siguiente' });
    await hasta('el podio', () => ana.juego?.fase === 'podio');

    await prender();
    await hasta('los retos, sin el podio', () => ana.actividad?.tipo === 'retos' && ana.juego === null);
    assert.ok(yo(ana).hayQuiz);
    await profe.bien('encuesta:control', { tipo: 'iniciar', comisionId: comision.id, pregunta: '¿Se entendió?', tipoEncuesta: 'escala', opciones: [], anonima: true });
    await hasta('que vean la encuesta', () => ana.encuesta && ana.actividad === null && pantalla.actividad === null);
    await profe.bien('encuesta:control', { tipo: 'quitar' });
  });

  it('quiz: las mismas preguntas, sin la respuesta, y gana el que más acierta', async () => {
    const reto = await empezar('quiz');
    const total = duelo(ana)!.quiz!.total;
    assert.equal(total, 4);
    for (let i = 0; i < total; i++) {
      for (const c of [ana, beto]) {
        const p = await hasta(`la pregunta ${i + 1}`, () => duelo(c)!.quiz!.indice === i && duelo(c)!.quiz!.pregunta);
        assert.ok(!JSON.stringify(c.vista('retos')).includes('orrecta":'), 'no viaja cuál es la correcta');
        const bien = correctaDe(p);
        const respuesta = c === ana || i > 0 ? bien : Array.isArray(bien) ? [bien[0]!] : p.opciones.find((o) => o.id !== bien)!.id;
        // Doble toque: la segunda no cuenta para la que sigue.
        await Promise.all([1, 2].map(() => c.enviar({ tipo: 'respuesta', retoId: reto, indice: i, respuesta })));
      }
    }
    await hasta('que termine', () => duelo(ana)?.fase === 'fin');
    const r = duelo(ana)!.resultado!;
    assert.deepEqual([r.salida, r.mios, r.suyos], ['gano', 4, 3]);
  });

  it('borrar a un alumno que está jugando no rompe nada', async () => {
    const { alumnos } = await (async () => {
      await s.api(`/comisiones/${comision.id}/alumnos`, { nombre: 'Dani', avatar: '🐸' });
      const lista = await s.api<{ id: number; nombre: string }[]>(`/comisiones/${comision.id}/alumnos`);
      const a = lista.find((x) => x.nombre === 'Dani')!;
      const { token } = await s.api<{ token: string }>('/alumno/crear-password', { alumnoId: a.id, password: 'Galaxia#Clave2025' }, { token: null });
      return { alumnos: [{ id: a.id, token }] };
    })();
    const dani = await s.entrar(alumnos[0]!.token);
    await ana.enviar({ tipo: 'retar', alumnoId: alumnos[0]!.id, juego: 'tipeo' });
    await hasta('la invitación', () => yo(dani).invitacion);
    await dani.enviar({ tipo: 'contestar', acepta: true });
    await hasta('el duelo', () => duelo(ana));
    await s.api(`/alumnos/${alumnos[0]!.id}`, undefined, { metodo: 'DELETE' });
    await hasta('que Ana vea que se fue', () => duelo(ana)!.rival.conectado === false);
    assert.ok(s.vivo());
  });

  it('si se reinicia el servidor, vuelven prendidos', async () => {
    await empezar('tipeo');
    await s.reiniciar();
    await hasta('que vuelvan', () => ana.socket.connected && ana.actividad?.tipo === 'retos' && duelo(ana) === null, 15_000);
  });
});
