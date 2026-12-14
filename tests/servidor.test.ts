// El servidor de punta a punta: permisos, cada actividad, datos basura y cortes.
import assert from 'node:assert/strict';
import { after, afterEach, before, describe, it } from 'node:test';
import type { InfoServidor, ItemDrive, TextoTipeo } from '@aula/shared';
import { correctaDe, hasta, PASSWORD, pausa, PREGUNTAS, SB3, Servidor, type Cliente } from './ayuda';

let s: Servidor;
let profe: Cliente;
let pantalla: Cliente;
let ana: Cliente;
let beto: Cliente;
let comision: Awaited<ReturnType<Servidor['comision']>>;
let textoId: number;
let quizId: number;

const cerrarTodo = async () => {
  await profe.control({ tipo: 'cerrar' });
  await profe.emitir('juego:control', { tipo: 'terminar' });
  await profe.emitir('juego:control', { tipo: 'cerrar' });
  await profe.emitir('encuesta:control', { tipo: 'quitar' });
  await profe.emitir('presentacion:control', { tipo: 'terminar' });
  await hasta('que no quede nada en curso', () => !ana.juego && !ana.actividad && !ana.encuesta && !ana.presentacion);
};

before(async () => {
  s = await Servidor.nuevo();
  comision = await s.comision('Martes', ['Ana', 'Beto']);
  profe = await s.profe();
  pantalla = await s.pantalla();
  [ana, beto] = (await Promise.all(comision.alumnos.map((a) => s.entrar(a.token)))) as [Cliente, Cliente];
  textoId = (await s.api<TextoTipeo[]>('/tipeo/textos'))[0]!.id;
  quizId = await s.quiz('Repaso', PREGUNTAS);
});
after(() => s.parar());

describe('permisos', () => {
  it('sin PIN no se puede nada del profe', async () => {
    const rutas = ['/quizzes', '/config', '/presentaciones', '/resultados/sesiones', '/encuestas', '/scratch/iniciales', '/tipeo/textos', '/tipeo/historial', '/profe/drive/imagenes'];
    for (const r of rutas) {
      for (const token of [null, 'cualquiera', comision.alumnos[0]!.token]) assert.equal((await s.pedir(r, { token })).status, 401, r);
    }
    assert.equal((await s.pedir('/comisiones', { cuerpo: { nombre: 'X' }, token: comision.alumnos[0]!.token })).status, 401);
    assert.equal((await s.pedir('/profe/login', { cuerpo: { pin: '0000' }, token: null })).status, 401);
  });
  it('la dirección de la pantalla: solo el profe la elige, y solo una de esta compu', async () => {
    const info = await s.api<InfoServidor>('/info', undefined, { token: null });
    assert.equal(info.ipElegida, null);
    assert.deepEqual(info.urls, info.redes.map((r) => `${info.url.slice(0, info.url.indexOf('//') + 2)}${r.ip}:${new URL(info.url).port}`));
    assert.equal((await s.pedir('/direccion', { metodo: 'PUT', cuerpo: { ip: null }, token: comision.alumnos[0]!.token })).status, 401);
    for (const ip of ['8.8.8.8', 'x', 42, '127.0.0.1']) {
      assert.equal((await s.pedir('/direccion', { metodo: 'PUT', cuerpo: { ip } })).status, 400, String(ip));
    }
    const ultima = info.redes.at(-1);
    if (ultima) {
      assert.ok((await s.pedir('/direccion', { metodo: 'PUT', cuerpo: { ip: ultima.ip } })).ok);
      const ahora = await s.api<InfoServidor>('/info', undefined, { token: null });
      assert.equal(ahora.ipElegida, ultima.ip);
      assert.ok(ahora.url.includes(`//${ultima.ip}:`), 'la elegida va primero');
    }
    assert.ok((await s.pedir('/direccion', { metodo: 'PUT', cuerpo: { ip: null } })).ok);
    assert.equal((await s.api<InfoServidor>('/info', undefined, { token: null })).ipElegida, null);
  });
  it('un alumno no entra con la contraseña de otro ni pisa una que ya existe', async () => {
    const [a] = comision.alumnos;
    assert.ok((await s.pedir('/alumno/login', { cuerpo: { alumnoId: a!.id, password: 'Otra#Clave9999' }, token: null })).status >= 400);
    assert.ok((await s.pedir('/alumno/crear-password', { cuerpo: { alumnoId: a!.id, password: PASSWORD }, token: null })).status >= 400);
  });
  it('nadie ve archivos del Drive de otro', async () => {
    const subir = await s.pedir('/drive/archivos', { crudo: new TextEncoder().encode('hola'), token: comision.alumnos[0]!.token, cabeceras: { 'X-Nombre': 'secreto.txt', 'X-Tipo': 'text/plain' } });
    assert.ok(subir.ok, `subir: ${subir.status}`);
    const { items } = await s.api<{ items: ItemDrive[] }>('/drive', undefined, { token: comision.alumnos[0]!.token });
    const f = items.find((i) => i.nombre === 'secreto.txt')!;
    assert.ok((await fetch(`${s.url}/api/drive/archivo/${f.id}?t=${comision.alumnos[0]!.token}`)).ok);
    assert.ok((await fetch(`${s.url}/api/drive/archivo/${f.id}?t=${comision.alumnos[1]!.token}`)).status >= 400);
    assert.ok((await fetch(`${s.url}/api/drive/archivo/${f.id}`)).status >= 400);
  });
  it('un alumno no recibe las respuestas ni la lista de los demás', async () => {
    await profe.bien('juego:control', { tipo: 'iniciar', quizId, comisionId: comision.id, bonusRacha: false, equipos: null });
    await profe.bien('juego:control', { tipo: 'siguiente' });
    await hasta('la pregunta', () => ana.juego?.fase === 'pregunta', 6000);
    assert.ok(ana.juego!.pregunta!.opciones.every((o) => o.correcta === undefined));
    assert.deepEqual(ana.juego!.ranking, []);
    assert.ok(pantalla.juego!.pregunta!.opciones.every((o) => o.correcta === undefined), 'la pantalla grande tampoco');
    await cerrarTodo();
  });
  it('no se sale de las carpetas con rutas raras', async () => {
    for (const r of ['/scratch/..%2f..%2fpackage.json', '/scratch/js/..%2f..%2f..%2fpackage.json', '/scratch/biblioteca/miniaturas/..%2f..%2fVERSION.json', '/uploads/..%2fapp.db', '/api/scratch/proyectos/..%2f..%2fapp.db', '/presentaciones/..%2fapp.db']) {
      const res = await fetch(s.url + r);
      const t = await res.text();
      assert.ok(!t.includes('SQLite format') && !t.includes('"workspaces"') && !t.includes('"commit"'), `${r} devolvió un archivo de afuera`);
    }
  });
});

describe('una clase de punta a punta', { concurrency: false }, () => {
  afterEach(cerrarTodo);

  it('quiz completo y, con el podio a la vista, un ticket de salida', async () => {
    await profe.bien('juego:control', { tipo: 'iniciar', quizId, comisionId: comision.id, bonusRacha: true, equipos: null });
    for (let i = 0; i < PREGUNTAS.length; i++) {
      await profe.bien('juego:control', { tipo: 'siguiente' });
      await hasta(`la pregunta ${i + 1}`, () => ana.juego?.fase === 'pregunta' && ana.juego.indice === i, 6000);
      await ana.bien('juego:responder', correctaDe(ana.juego!.pregunta!));
      await beto.bien('juego:responder', correctaDe(beto.juego!.pregunta!));
      await hasta('que cierre', () => ana.juego?.fase === 'resultado');
      await profe.bien('juego:control', { tipo: 'siguiente' });
      await hasta('que avance', () => ana.juego?.fase !== 'resultado');
    }
    if (ana.juego!.fase !== 'podio') await profe.emitir('juego:control', { tipo: 'terminar' });
    await hasta('el podio', () => ana.juego?.fase === 'podio');
    await profe.bien('encuesta:control', { tipo: 'iniciar', comisionId: comision.id, pregunta: '¿Qué te llevás?', tipoEncuesta: 'texto', opciones: [], anonima: false });
    // El podio tapa la encuesta en la compu del alumno: se tiene que ir.
    await hasta('que el alumno vea la encuesta y no el podio', () => ana.encuesta && !ana.juego && !pantalla.juego);
    await ana.bien('encuesta:responder', 'Todo');
    await cerrarTodo();
  });

  it('carrera de tipeo, y después una encuesta', async () => {
    await profe.bien('actividad:control', { tipo: 'iniciar', actividad: 'tipeo', comisionId: comision.id, opciones: { textoId, facil: true, limiteSeg: 60 } });
    await profe.accion({ tipo: 'empezar' });
    await hasta('que arranque', () => ana.actividad?.tipo === 'tipeo' && ana.vista('tipeo').fase === 'carrera', 6000);
    await ana.enviar({ posicion: 5, errores: 1 });
    await profe.accion({ tipo: 'terminar' });
    await hasta('el final', () => ana.vista('tipeo').fase === 'fin');
    await profe.bien('encuesta:control', { tipo: 'iniciar', comisionId: comision.id, pregunta: '¿Se entendió?', tipoEncuesta: 'escala', opciones: [], anonima: true });
    await hasta('que vean la encuesta y no la carrera', () => ana.encuesta && !ana.actividad && !pantalla.actividad);
    await cerrarTodo();
  });

  it('taller de Scratch: entregar, mostrar, descargar y seguir tras un reinicio', async () => {
    await profe.bien('actividad:control', { tipo: 'iniciar', actividad: 'scratch', comisionId: comision.id, opciones: { titulo: 'Taller', inicialId: null } });
    assert.equal((await s.pedir('/scratch/entregas', { crudo: new Uint8Array([1, 2, 3]), token: comision.alumnos[0]!.token })).status, 400);
    assert.equal((await s.pedir('/scratch/entregas', { crudo: SB3, token: comision.alumnos[0]!.token })).status, 201);
    await hasta('la entrega', () => profe.actividad?.tipo === 'scratch' && profe.vista('scratch').entregaron === 1);
    await profe.accion({ tipo: 'mostrar', alumnoId: comision.alumnos[0]!.id });
    await s.reiniciar();
    await hasta('que se retome', () => ana.socket.connected && ana.actividad?.tipo === 'scratch' && Boolean(ana.vista('scratch').miEntrega), 15_000);
    assert.ok((await fetch(s.url + ana.vista('scratch').miEntrega!.url)).ok);
    assert.equal((await fetch(`${s.url}/api/scratch/entregas/${comision.alumnos[0]!.id}/descargar?t=${s.token}`)).status, 200);
    await cerrarTodo();
  });

  it('niveles: tope, avance, proyecto guardado y reinicio', async () => {
    await profe.bien('actividad:control', { tipo: 'iniciar', actividad: 'niveles', comisionId: comision.id, opciones: { tope: 1 } });
    const yo = (await hasta('su nivel', () => ana.actividad?.tipo === 'niveles' && ana.vista('niveles').yo)) as NonNullable<ReturnType<typeof ana.vista<'niveles'>>['yo']>;
    const a = comision.alumnos[0]!;
    assert.equal((await s.pedir(`/scratch/niveles/1/${yo.intento}`, { crudo: SB3, token: a.token })).status, 201);
    assert.equal((await s.pedir(`/scratch/niveles/1/${yo.intento + 1}`, { crudo: SB3, token: a.token })).status, 409, 'un intento viejo no pisa');
    await ana.enviar({ tipo: 'avance', nivel: 1, intento: yo.intento, hechos: [true, true], desafio: false });
    await hasta('que se complete', () => ana.vista('niveles').yo!.niveles[0]!.completo);
    assert.equal((await ana.enviar({ tipo: 'entrar', nivel: 2 })).ok, false);
    await profe.accion({ tipo: 'tope', nivel: 2 });
    assert.equal((await ana.enviar({ tipo: 'entrar', nivel: 2 })).ok, true);
    assert.equal((await beto.enviar({ tipo: 'entrar', nivel: 2 })).ok, false, 'Beto no terminó el 1');
    await s.reiniciar();
    await hasta('que se retome', () => ana.socket.connected && ana.actividad?.tipo === 'niveles' && ana.vista('niveles').yo?.actual === 2, 15_000);
    assert.ok(ana.vista('niveles').yo!.niveles[0]!.completo);
    await cerrarTodo();
  });

  it('niveles: el proyecto se guarda aunque el profe justo haya terminado la actividad', async () => {
    await profe.bien('actividad:control', { tipo: 'iniciar', actividad: 'niveles', comisionId: comision.id, opciones: { tope: 2 } });
    const yo = (await hasta('su nivel', () => ana.actividad?.tipo === 'niveles' && ana.vista('niveles').yo)) as { actual: number; intento: number };
    await cerrarTodo();
    const r = await s.pedir(`/scratch/niveles/${yo.actual}/${yo.intento}`, { crudo: SB3, token: comision.alumnos[0]!.token });
    assert.equal(r.status, 201);
  });

  it('presentación: la siguen todos y no convive con un quiz', async () => {
    const pdf = new TextEncoder().encode('%PDF-1.4\n%%EOF');
    const r = await fetch(`${s.url}/api/presentaciones?titulo=Clase&paginas=3`, { method: 'POST', headers: { Authorization: `Bearer ${s.token}`, 'Content-Type': 'application/pdf' }, body: pdf });
    const { id } = (await r.json()) as { id: number };
    await profe.bien('presentacion:control', { tipo: 'iniciar', presentacionId: id, comisionId: comision.id });
    await profe.bien('presentacion:control', { tipo: 'ir', pagina: 2 });
    await hasta('la diapositiva 2', () => ana.presentacion?.pagina === 2 && pantalla.presentacion?.pagina === 2);
    assert.equal((await profe.emitir('juego:control', { tipo: 'iniciar', quizId, comisionId: comision.id, bonusRacha: false, equipos: null })).ok, false);
    await cerrarTodo();
  });

  it('otra comisión no ve ni puede tocar lo de esta', async () => {
    const otra = await s.comision('Jueves', ['Zoe']);
    const zoe = await s.entrar(otra.alumnos[0]!.token);
    await profe.bien('actividad:control', { tipo: 'iniciar', actividad: 'niveles', comisionId: comision.id, opciones: { tope: 3 } });
    await hasta('que le llegue a Ana', () => ana.actividad?.tipo === 'niveles');
    assert.equal(zoe.actividad, null);
    assert.equal((await zoe.enviar({ tipo: 'entrar', nivel: 1 })).ok, false);
    assert.equal((await profe.emitir('actividad:control', { tipo: 'accion', accion: { tipo: 'reiniciar', alumnoId: otra.alumnos[0]!.id } })).ok, false);
    zoe.cerrar();
    await cerrarTodo();
  });

  it('a mitad de una pregunta: recargar, dos pestañas y reiniciar el servidor', async () => {
    await profe.bien('juego:control', { tipo: 'iniciar', quizId, comisionId: comision.id, bonusRacha: true, equipos: null });
    await profe.bien('juego:control', { tipo: 'siguiente' });
    await hasta('la pregunta', () => ana.juego?.fase === 'pregunta', 6000);
    const otraPestana = await s.entrar(comision.alumnos[0]!.token);
    await ana.bien('juego:responder', correctaDe(ana.juego!.pregunta!));
    await hasta('que la otra pestaña se entere', () => otraPestana.juego?.yo?.respondio);
    otraPestana.cerrar();
    await pausa(100);
    assert.equal(profe.juego!.conectados, 2, 'cerrar una pestaña no lo desconecta');
    await s.reiniciar();
    await hasta('que el profe vuelva', () => profe.socket.connected && profe.juego === null, 15_000);
    const [pendiente] = await s.api<{ id: number }[]>('/juego/interrumpidas');
    await profe.bien('juego:control', { tipo: 'retomar', sesionId: pendiente!.id });
    await hasta('que los alumnos vuelvan', () => ana.juego !== null);
    await cerrarTodo();
  });
});

describe('borrar cosas en plena clase', { concurrency: false }, () => {
  for (const que of ['quiz', 'tipeo', 'niveles', 'retos', 'scratch', 'drive', 'encuesta'] as const) {
    it(`borrar la comisión con ${que} en curso`, async () => {
      const c = await s.comision(`Borrar ${que}`, ['Uno', 'Dos']);
      const [uno, dos] = await Promise.all(c.alumnos.map((a) => s.entrar(a.token)));
      const opciones = { tipeo: { textoId, facil: true, limiteSeg: 60 }, niveles: { tope: 3 }, retos: null, scratch: { titulo: 'T', inicialId: null }, drive: { titulo: 'M', pasos: [{ tipo: 'destacar' }] } };
      if (que === 'quiz') {
        await profe.bien('juego:control', { tipo: 'iniciar', quizId, comisionId: c.id, bonusRacha: true, equipos: null });
        await profe.bien('juego:control', { tipo: 'siguiente' });
        await hasta('la pregunta', () => uno!.juego?.fase === 'pregunta', 6000);
        await uno!.bien('juego:responder', correctaDe(uno!.juego!.pregunta!));
      } else if (que === 'encuesta') {
        await profe.bien('encuesta:control', { tipo: 'iniciar', comisionId: c.id, pregunta: '¿Qué tal?', tipoEncuesta: 'texto', opciones: [], anonima: false });
        await uno!.emitir('encuesta:responder', 'Bien');
      } else {
        await profe.bien('actividad:control', { tipo: 'iniciar', actividad: que, comisionId: c.id, opciones: opciones[que] });
        if (que === 'tipeo') {
          await profe.accion({ tipo: 'empezar' });
          await hasta('la carrera', () => uno!.actividad?.tipo === 'tipeo' && uno!.vista('tipeo').fase === 'carrera', 6000);
        }
        if (que === 'retos') await uno!.enviar({ tipo: 'retar', alumnoIds: [c.alumnos[1]!.id], juego: 'tipeo' });
      }
      const r = await s.pedir(`/comisiones/${c.id}`, { metodo: 'DELETE' });
      await pausa(300);
      // Se puede borrar o puede pedir que termine antes, pero el servidor tiene que seguir y dejar continuar la clase.
      assert.ok(r.status < 500, `borrar: ${r.status}`);
      await profe.emitir('juego:control', { tipo: 'siguiente' });
      await profe.emitir('actividad:control', { tipo: 'accion', accion: { tipo: 'terminar' } });
      await cerrarTodo();
      await profe.emitir('juego:control', { tipo: 'cerrar' });
      await hasta('que el profe quede libre', () => !profe.juego && !profe.actividad && !profe.encuesta);
      assert.ok(s.vivo(), s.salida.slice(-1500));
      uno!.cerrar();
      dos!.cerrar();
    });
  }
});

describe('borrar a un alumno que está corriendo', () => {
  it('la carrera termina igual y guarda a los demás', async () => {
    const c = await s.comision('Corren', ['Uno', 'Dos']);
    const [uno] = await Promise.all(c.alumnos.map((a) => s.entrar(a.token)));
    await profe.bien('actividad:control', { tipo: 'iniciar', actividad: 'tipeo', comisionId: c.id, opciones: { textoId, facil: true, limiteSeg: 60 } });
    await profe.accion({ tipo: 'empezar' });
    await hasta('la carrera', () => uno!.actividad?.tipo === 'tipeo' && uno!.vista('tipeo').fase === 'carrera', 6000);
    await uno!.enviar({ posicion: 3, errores: 0 });
    await s.api(`/alumnos/${c.alumnos[1]!.id}`, undefined, { metodo: 'DELETE' });
    await profe.accion({ tipo: 'terminar' });
    await hasta('el final', () => uno!.vista('tipeo').fase === 'fin');
    const { alumnos } = await s.api<{ alumnos: { nombre: string }[] }>('/tipeo/historial');
    assert.ok(alumnos.some((a) => a.nombre === 'Uno'));
    await profe.control({ tipo: 'cerrar' });
  });
});

describe('datos basura', { concurrency: false }, () => {
  const BASURA: unknown[] = [null, undefined, 0, -1, 1e308, NaN, '', 'x', 'a'.repeat(100_000), true, [], [[[]]], [null], {}, { tipo: null }, { tipo: 'x' }, { tipo: '__proto__' }, { tipo: 'constructor' }];
  const TIPOS = [
    'iniciar', 'siguiente', 'empezar', 'terminar', 'otraVuelta', 'mostrar', 'ocultar', 'tope', 'explicar', 'aprobar', 'reiniciar', 'revelar', 'podio', 'cortar', 'reabrir', 'accion',
    'retar', 'empezar', 'quizzes', 'cancelar', 'contestar', 'listo', 'tipeo', 'respuesta', 'pasos', 'salir', 'entrar', 'avance', 'ir', 'libre', 'moverEquipo', 'cantidadEquipos', 'mezclarEquipos', 'modoRanking', 'retomar', 'descartar',
  ];
  const ALUMNO = ['juego:responder', 'juego:tipeo', 'mano:cambiar', 'senal:cambiar', 'pregunta:enviar', 'encuesta:responder', 'actividad:enviar'];
  const PROFE = ['juego:control', 'presentacion:control', 'manos:bajar', 'senales:limpiar', 'preguntas:accion', 'atencion:cambiar', 'encuesta:control', 'actividad:control'];

  /** Manda de todo y revisa que conteste y que el servidor siga vivo. */
  async function bombardear(c: Cliente, eventos: string[], donde: string): Promise<void> {
    for (const e of eventos) {
      const envios = [...BASURA, ...TIPOS.flatMap((tipo) => [{ tipo }, { tipo, accion: { tipo }, nivel: 'x', alumnoId: {}, retoId: [], hechos: 'x', opciones: null, actividad: 'nada', comisionId: 'x' }])];
      for (const d of envios) {
        // "Cerrar" y "terminar" del profe son válidos: acá interesa lo inválido.
        if (c === profe && typeof d === 'object' && d && 'tipo' in d && ['terminar', 'siguiente', 'podio'].includes(String(d.tipo))) continue;
        (c.socket.emit as unknown as (e: string, d: unknown) => void).call(c.socket, e, d); // sin ack
        await c.emitir(e, d).catch(() => assert.fail(`${donde}: "${e}" no contestó a ${JSON.stringify(d)?.slice(0, 80)}`));
      }
    }
    assert.ok(s.vivo(), `${donde}: el servidor se cayó\n${s.salida.slice(-1500)}`);
  }

  it('sin nada en curso', async () => {
    await bombardear(ana, ALUMNO, 'alumno en la sala');
    await bombardear(profe, PROFE, 'profe');
    await cerrarTodo();
  });
  for (const [actividad, opciones] of [
    ['tipeo', () => ({ textoId, facil: false, limiteSeg: null })],
    ['drive', () => ({ titulo: 'M', pasos: [{ tipo: 'destacar' }] })],
    ['scratch', () => ({ titulo: 'T', inicialId: null })],
    ['niveles', () => ({ tope: 10 })],
    ['retos', () => null],
  ] as const) {
    it(`con ${actividad} en curso`, async () => {
      await profe.bien('actividad:control', { tipo: 'iniciar', actividad, comisionId: comision.id, opciones: opciones() });
      await bombardear(ana, ['actividad:enviar'], actividad);
      await bombardear(profe, ['actividad:control'], `${actividad} (profe)`);
      await cerrarTodo();
    });
  }
  it('en medio de una pregunta', async () => {
    await profe.bien('juego:control', { tipo: 'iniciar', quizId, comisionId: comision.id, bonusRacha: true, equipos: null });
    await profe.bien('juego:control', { tipo: 'siguiente' });
    await hasta('la pregunta', () => ana.juego?.fase === 'pregunta', 6000);
    await bombardear(ana, ['juego:responder', 'juego:tipeo'], 'pregunta');
    await cerrarTodo();
  });
  it('por HTTP', async () => {
    const rutas = ['/alumno/login', '/alumno/crear-password', '/profe/login', '/comisiones', '/comisiones/1/alumnos', '/comisiones/1/alumnos/lote', '/quizzes', '/tipeo/textos', '/errores', '/scratch/entregas', '/scratch/iniciales', '/scratch/niveles/x/y', '/drive/carpetas'];
    for (const r of rutas) {
      for (const cuerpo of BASURA) {
        const res = await s.pedir(r, { cuerpo: cuerpo === undefined ? null : cuerpo });
        assert.ok(res.status !== 500, `${r} con ${JSON.stringify(cuerpo)?.slice(0, 60)}: ${res.status}`);
      }
    }
    assert.ok(s.vivo());
  });
  it('en la consola no quedó ningún error inesperado', () => {
    const errores = s.salida.split('\n').filter((l) => /TypeError|ReferenceError|SqliteError|Unhandled/.test(l));
    assert.deepEqual([...new Set(errores)], []);
  });
});
