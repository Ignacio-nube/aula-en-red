// Las reglas del juego, sin servidor: puntajes, niveles de Scratch, tipeo, importar preguntas y retos.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  bonusPorRacha,
  calcularPpm,
  CATEGORIAS_BLOQUE,
  cumplePaso,
  esRespuestaCorrecta,
  puestosReto,
  guionDe,
  importarPreguntas,
  leerProyecto,
  mezclar,
  NIVELES_SCRATCH,
  partesDe,
  proyectoInicial,
  puntaje,
  textoFacil,
  type BloqueVm,
  type ObjetoVm,
} from '@aula/shared';
import { RAIZ } from './ayuda';

describe('quiz', () => {
  it('más rápido son más puntos, y nunca menos de la mitad', () => {
    assert.equal(puntaje(0, 20_000, 1), 1000);
    assert.equal(puntaje(20_000, 20_000, 1), 500);
    assert.equal(puntaje(99_000, 20_000, 1), 500);
    assert.equal(puntaje(0, 20_000, 2), 2000);
    assert.equal(puntaje(0, 20_000, 0), 0);
  });
  it('el bonus por racha tiene tope', () => {
    assert.deepEqual([0, 1, 2, 3, 50].map(bonusPorRacha), [0, 0, 100, 200, 500]);
  });
  it('corrige cada tipo de pregunta', () => {
    const o = (id: number, esCorrecta: boolean) => ({ id, texto: String(id), esCorrecta });
    const varias = { tipo: 'varias' as const, opciones: [o(1, true), o(2, false), o(3, true)] };
    assert.ok(esRespuestaCorrecta(varias, [3, 1]));
    assert.ok(!esRespuestaCorrecta(varias, [1]));
    assert.ok(!esRespuestaCorrecta(varias, [1, 2, 3]));
    assert.ok(!esRespuestaCorrecta(varias, [1, 1]), 'repetir una correcta no vale por dos');
    const ordenar = { tipo: 'ordenar' as const, opciones: [o(1, false), o(2, false), o(3, false)] };
    assert.ok(esRespuestaCorrecta(ordenar, [1, 2, 3]));
    assert.ok(!esRespuestaCorrecta(ordenar, [2, 1, 3]));
  });
  it('los pasos para ordenar nunca salen ya ordenados', () => {
    for (let s = 0; s < 500; s++) assert.notDeepEqual(mezclar([1, 2, 3], s), [1, 2, 3]);
  });
});

describe('tipeo', () => {
  it('mide palabras por minuto', () => {
    assert.equal(calcularPpm(100, 60_000), 20);
    assert.equal(calcularPpm(0, 60_000), 0);
  });
  it('el modo fácil saca tildes y mayúsculas, pero deja la ñ', () => {
    assert.equal(textoFacil('¿Mañana Él vendrá?'), 'mañana el vendra?');
  });
});

describe('importar preguntas', () => {
  it('lee el formato de las instrucciones', () => {
    const r = importarPreguntas('? ¿Cuánto es 2+2?\n* 4\n- 5\n\n? ¿Capital de Francia?\n- Roma\n* París');
    assert.equal(r.preguntas.length, 2);
    assert.ok(r.preguntas[1]!.opciones.find((o) => o.texto === 'París')!.esCorrecta);
  });
  it('no se rompe con cualquier cosa', () => {
    for (const t of ['', '   ', '{', '[]', 'null', '?\n?\n?', '\u0000', 'a'.repeat(50_000), '{"preguntas":[null,1,{}]}']) importarPreguntas(t);
  });
});

describe('retos: puestos', () => {
  it('más puntos; si empatan, el más rápido', () => {
    assert.deepEqual(puestosReto([{ puntos: 4, tiempoMs: 90 }, { puntos: 3, tiempoMs: 10 }]), [1, 2]);
    assert.deepEqual(puestosReto([{ puntos: 3, tiempoMs: 90 }, { puntos: 3, tiempoMs: 10 }]), [2, 1]);
    assert.deepEqual(puestosReto([{ puntos: 3, tiempoMs: null }, { puntos: 3, tiempoMs: 10 }]), [2, 1]);
    assert.deepEqual(puestosReto([{ puntos: 0, tiempoMs: null }, { puntos: 0, tiempoMs: null }]), [1, 1]);
  });

  it('de a cuatro: los empatados comparten puesto y el siguiente salta', () => {
    assert.deepEqual(
      puestosReto([
        { puntos: 2, tiempoMs: 50 },
        { puntos: 5, tiempoMs: 80 },
        { puntos: 2, tiempoMs: 50 },
        { puntos: 1, tiempoMs: 10 },
      ]),
      [2, 1, 2, 4],
    );
  });

  it('el que se fue queda detrás, aunque tenga más puntos', () => {
    assert.deepEqual(
      puestosReto([
        { puntos: 9, tiempoMs: null, fuera: true },
        { puntos: 1, tiempoMs: null },
        { puntos: 0, tiempoMs: null },
      ]),
      [3, 1, 2],
    );
  });
});

// --- niveles de Scratch ------------------------------------------------------------------------

interface B {
  op: string;
  /** Campos (la tecla, la variable). */
  f?: Record<string, string>;
  /** Valores escritos o elegidos en un hueco. */
  v?: Record<string, string>;
  /** Lo que abraza. */
  s?: B[];
  /** La condición. */
  c?: B;
}

let n = 0;
function armar(bloques: Record<string, BloqueVm>, pila: B[], arriba: boolean): string {
  const ids = pila.map(() => `b${++n}`);
  pila.forEach((b, i) => {
    const inputs: BloqueVm['inputs'] = {};
    for (const [k, v] of Object.entries(b.v ?? {})) {
      const id = `b${++n}`;
      bloques[id] = { opcode: 'sombra', next: null, topLevel: false, shadow: true, inputs: {}, fields: { X: { value: v } } };
      inputs[k] = { block: id };
    }
    if (b.s) inputs.SUBSTACK = { block: armar(bloques, b.s, false) };
    if (b.c) inputs.CONDITION = { block: armar(bloques, [b.c], false) };
    bloques[ids[i]!] = {
      opcode: b.op,
      next: ids[i + 1] ?? null,
      topLevel: arriba && i === 0,
      shadow: false,
      inputs,
      fields: Object.fromEntries(Object.entries(b.f ?? {}).map(([k, value]) => [k, { value }])),
    };
  });
  return ids[0]!;
}

function objeto(nombre: string, pilas: B[][], extra: Partial<ObjetoVm> = {}): ObjetoVm {
  const bloques: Record<string, BloqueVm> = {};
  for (const p of pilas) armar(bloques, p, true);
  return { nombre, escenario: false, disfraces: 1, variables: [], bloques, ...extra };
}

const F: B = { op: 'event_whenflagclicked' };
const M: B = { op: 'motion_movesteps', v: { STEPS: '10' } };
const D: B = { op: 'looks_sayforsecs', v: { MESSAGE: 'Hola' } };
const K = (t: string): B => ({ op: 'event_whenkeypressed', f: { KEY_OPTION: t } });
const DX = (x: string): B => ({ op: 'motion_changexby', v: { DX: x } });
const SI = (que: string, ...s: B[]): B => ({ op: 'control_if', c: { op: 'sensing_touchingobject', v: { TOUCHINGOBJECTMENU: que } }, s });
const SIEMPRE = (...s: B[]): B => ({ op: 'control_forever', s });
const CLIC: B = { op: 'event_whenthisspriteclicked' };
const FIJAR: B = { op: 'data_setvariableto' };
const SUMAR: B = { op: 'data_changevariableby' };
const escenario = (disfraces = 1, variables: string[] = []) => objeto('Stage', [], { escenario: true, disfraces, variables });

/** Una solución de cada nivel, y otra a medias que no tiene que alcanzar. */
const SOLUCIONES: Record<number, { bien: ObjetoVm[]; medias: ObjetoVm[] }> = {
  1: { bien: [escenario(), objeto('Perro', [[M]])], medias: [escenario(), objeto('Perro', [[D]])] },
  2: { bien: [escenario(), objeto('Perro', [[F, M]])], medias: [escenario(), objeto('Perro', [[F], [M]])] },
  3: { bien: [escenario(), objeto('Perro', [[F, D, M, D]])], medias: [escenario(), objeto('Perro', [[F, D, D, M]])] },
  4: { bien: [escenario(2), objeto('Perro', []), objeto('Zorro', [[F, D]])], medias: [escenario(2), objeto('Perro', [[F, D]]), objeto('Zorro', [])] },
  5: {
    bien: [escenario(), objeto('Avery', [[F, { op: 'control_repeat', s: [M, { op: 'looks_nextcostume' }] }]])],
    medias: [escenario(), objeto('Avery', [[F, { op: 'control_repeat', s: [] }, M, { op: 'looks_nextcostume' }]])],
  },
  6: {
    bien: [escenario(), objeto('Pez', [[F, SIEMPRE(M, { op: 'motion_ifonedgebounce' })]])],
    medias: [escenario(), objeto('Pez', [[F, SIEMPRE(M)]])],
  },
  7: {
    bien: [escenario(), objeto('Zorro', [[K('right arrow'), DX('10')], [K('left arrow'), DX('-10')]])],
    medias: [escenario(), objeto('Zorro', [[K('right arrow'), DX('10')], [K('left arrow'), DX('10')]])],
  },
  8: {
    bien: [escenario(), objeto('Zorro', [[F, SIEMPRE(SI('Estrella', D))]])],
    medias: [escenario(), objeto('Zorro', [[F, SI('Estrella', D)]])],
  },
  9: {
    bien: [escenario(1, ['☁ Puntos']), objeto('Manzana', [[F, FIJAR], [CLIC, SUMAR]])],
    medias: [escenario(1, ['Puntos']), objeto('Manzana', [[F, FIJAR, SUMAR]])],
  },
  10: {
    bien: [
      escenario(1, ['Puntos']),
      objeto('Zorro', [[K('right arrow'), DX('10')], [K('left arrow'), DX('-10')]]),
      objeto('Estrella', [[F, FIJAR, SIEMPRE(SI('Zorro', SUMAR, { op: 'motion_goto' }))]]),
    ],
    medias: [escenario(1, ['Puntos']), objeto('Zorro', [[K('right arrow'), DX('10')]]), objeto('Estrella', [[F, FIJAR]])],
  },
};

/** Los pasos que quedan tildados. Si `corre`, arrancan todos los programas, uno por uno. */
function tildados(nivel: number, objetos: ObjetoVm[], corre: boolean): boolean[] {
  const p = leerProyecto(objetos);
  const corridos = objetos.flatMap((o) =>
    Object.entries(o.bloques)
      .filter(([, b]) => b.topLevel)
      .map(([id]) => guionDe(o, id)),
  );
  return NIVELES_SCRATCH[nivel - 1]!.pasos.map(
    (paso) => cumplePaso(paso, p) || (corre && corridos.some((guion) => cumplePaso(paso, p, { guion, porEvento: true }))),
  );
}

describe('niveles de Scratch', () => {
  NIVELES_SCRATCH.forEach((nivel, i) => {
    it(`nivel ${i + 1}: ${nivel.titulo}`, () => {
      const { bien, medias } = SOLUCIONES[i + 1]!;
      assert.ok(tildados(i + 1, bien, true).every(Boolean), 'con la solución se completa');
      assert.ok(!tildados(i + 1, bien, false).every(Boolean), 'sin probarlo no se completa');
      assert.ok(!tildados(i + 1, medias, true).every(Boolean), 'a medias no se completa');
    });
  });

  it('el proyecto con el que arranca no trae ningún paso hecho', () => {
    NIVELES_SCRATCH.forEach((_, i) => {
      const json = JSON.parse(proyectoInicial(i + 1)) as { targets: { name: string; isStage: boolean; costumes: unknown[]; blocks: Record<string, { opcode: string; next: string | null; topLevel: boolean; fields: Record<string, [string]> }> }[] };
      const objetos = json.targets.map((t) => ({
        nombre: t.name,
        escenario: t.isStage,
        disfraces: t.costumes.length,
        variables: [],
        bloques: Object.fromEntries(
          Object.entries(t.blocks).map(([id, b]) => [
            id,
            { opcode: b.opcode, next: b.next, topLevel: b.topLevel, shadow: false, inputs: {}, fields: Object.fromEntries(Object.entries(b.fields).map(([k, v]) => [k, { value: v[0] }])) },
          ]),
        ),
      }));
      assert.deepEqual(tildados(i + 1, objetos, true).filter(Boolean), [], `nivel ${i + 1}`);
    });
  });

  it('los textos están bien escritos: no queda ningún corchete suelto', () => {
    for (const nivel of NIVELES_SCRATCH) {
      for (const t of [...nivel.ejemplo, ...[...nivel.pasos, nivel.desafio].flatMap((p) => [p.texto, p.pista])]) {
        for (const p of partesDe(t.replace(/^>+/, ''))) {
          if (p.tipo === 'texto') assert.ok(!/[[\]]/.test(p.texto), t);
          else assert.ok(CATEGORIAS_BLOQUE[p.categoria], t);
        }
      }
    }
  });

  const biblioteca = path.join(RAIZ, 'scratch', 'biblioteca');
  it('los personajes y fondos están en la biblioteca', { skip: !existsSync(biblioteca) && 'falta npm run scratch:compilar' }, () => {
    NIVELES_SCRATCH.forEach((_, i) => {
      for (const [archivo] of proyectoInicial(i + 1).matchAll(/[a-f0-9]{32}\.(svg|png|wav)/g)) {
        // El fondo blanco viene adentro del editor.
        if (archivo !== 'cd21514d0531fdffb22204e0ec5ed84a.svg') assert.ok(existsSync(path.join(biblioteca, archivo)), archivo);
      }
    });
  });
});
