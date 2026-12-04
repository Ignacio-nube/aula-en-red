// Niveles de Scratch: de a una idea por vez. Los pasos se revisan solos en el navegador del alumno, mirando
// los bloques que armó y los programas que hizo correr. El avance queda guardado por alumno entre clases.
//
// En los textos, [m:mover 10 pasos] se dibuja como un bloque de Scratch. La letra es la categoría (ver CATEGORIAS_BLOQUE).
import { nombreComparable } from './drive';

/** Los colores de Scratch (algunos un tono más oscuro, para que se lea la letra blanca). */
export const CATEGORIAS_BLOQUE = {
  m: { nombre: 'Movimiento', color: '#3373CC', letra: '#fff' },
  a: { nombre: 'Apariencia', color: '#774DCB', letra: '#fff' },
  s: { nombre: 'Sonido', color: '#A63FA6', letra: '#fff' },
  e: { nombre: 'Eventos', color: '#FFBF00', letra: '#2b2b2a' },
  c: { nombre: 'Control', color: '#FFAB19', letra: '#2b2b2a' },
  n: { nombre: 'Sensores', color: '#5CB1D6', letra: '#2b2b2a' },
  v: { nombre: 'Variables', color: '#FF8C1A', letra: '#2b2b2a' },
} as const;
export type CategoriaBloque = keyof typeof CATEGORIAS_BLOQUE;

export type ParteTexto = { tipo: 'texto'; texto: string } | { tipo: 'bloque'; categoria: CategoriaBloque; texto: string };

/** Separa un texto en palabras y bloques. */
export function partesDe(texto: string): ParteTexto[] {
  return texto
    .split(/(\[[masecnv]:[^\]]+\])/)
    .filter(Boolean)
    .map((t) => {
      const b = /^\[([masecnv]):([^\]]+)\]$/.exec(t);
      return b ? { tipo: 'bloque', categoria: b[1] as CategoriaBloque, texto: b[2]! } : { tipo: 'texto', texto: t };
    });
}

// --- lo que armó el alumno -------------------------------------------------------------------

/** Lo que se usa de un bloque de la VM de Scratch. */
export interface BloqueVm {
  opcode: string;
  next: string | null;
  topLevel: boolean;
  shadow: boolean;
  inputs: Record<string, { block: string | null }>;
  fields: Record<string, { value: unknown }>;
}

export interface ObjetoVm {
  nombre: string;
  escenario: boolean;
  disfraces: number;
  variables: string[];
  bloques: Record<string, BloqueVm>;
}

export interface Nodo {
  op: string;
  /** Lo escrito o elegido en el bloque: { STEPS: '10' }, { KEY_OPTION: 'right arrow' }. */
  valores: Record<string, string>;
  /** Los bloques que abraza (repetir, si…). */
  ramas: Nodo[][];
  /** Los bloques encajados en sus huecos (¿tocando…?). */
  partes: Nodo[];
}

/** Una pila de bloques enganchados. */
export interface Guion {
  objeto: string;
  bloques: Nodo[];
}

export interface ProyectoLeido {
  objetos: ObjetoVm[];
  guiones: Guion[];
}

function cadena(bloques: Record<string, BloqueVm>, desde: string | null): Nodo[] {
  const lista: Nodo[] = [];
  const vistos = new Set<string>();
  for (let id = desde; id && bloques[id] && !vistos.has(id); id = bloques[id]!.next) {
    vistos.add(id);
    const b = bloques[id]!;
    const nodo: Nodo = { op: b.opcode, valores: {}, ramas: [], partes: [] };
    for (const [k, f] of Object.entries(b.fields ?? {})) nodo.valores[k] = String(f.value);
    for (const [k, entrada] of Object.entries(b.inputs ?? {})) {
      const hijo = entrada.block ? bloques[entrada.block] : undefined;
      if (!hijo) continue;
      if (k.startsWith('SUBSTACK')) nodo.ramas.push(cadena(bloques, entrada.block));
      else if (hijo.shadow) nodo.valores[k] = String(Object.values(hijo.fields ?? {})[0]?.value ?? '');
      else nodo.partes.push(...cadena(bloques, entrada.block));
    }
    lista.push(nodo);
  }
  return lista;
}

export function guionDe(objeto: ObjetoVm, idPrimero: string): Guion {
  return { objeto: objeto.nombre, bloques: cadena(objeto.bloques, idPrimero) };
}

export function leerProyecto(objetos: ObjetoVm[]): ProyectoLeido {
  return {
    objetos,
    guiones: objetos.flatMap((o) =>
      Object.entries(o.bloques)
        .filter(([, b]) => b.topLevel && !b.shadow)
        .map(([id]) => guionDe(o, id)),
    ),
  };
}

// --- para escribir los pasos -----------------------------------------------------------------

type Busca = string | readonly string[] | ((n: Nodo) => boolean);

const es = (n: Nodo, b: Busca): boolean => (typeof b === 'function' ? b(n) : typeof b === 'string' ? n.op === b : b.includes(n.op));
const todos = (nodos: Nodo[]): Nodo[] => nodos.flatMap((n) => [n, ...n.ramas.flatMap(todos), ...todos(n.partes)]);
/** ¿Están todos, en cualquier lugar de la pila? */
const tiene = (nodos: Nodo[], ...buscados: Busca[]): boolean => {
  const t = todos(nodos);
  return buscados.every((b) => t.some((n) => es(n, b)));
};
const empieza = (g: Guion, b: Busca): boolean => g.bloques[0] !== undefined && es(g.bloques[0], b);
/** Un bloque de los que abrazan, con todo eso adentro. */
const abraza = (g: Guion, afuera: Busca, ...adentro: Busca[]): boolean =>
  todos(g.bloques).some((n) => es(n, afuera) && tiene(n.ramas.flat(), ...adentro));
/** ¿Aparecen en ese orden en la pila? */
const enOrden = (g: Guion, ...buscados: Busca[]): boolean => {
  let i = 0;
  for (const n of g.bloques) if (i < buscados.length && es(n, buscados[i]!)) i++;
  return i === buscados.length;
};

const BANDERA = 'event_whenflagclicked';
const TECLA = 'event_whenkeypressed';
const CLIC = 'event_whenthisspriteclicked';
const MOVER = [
  'motion_movesteps',
  'motion_changexby',
  'motion_changeyby',
  'motion_gotoxy',
  'motion_goto',
  'motion_glidesecstoxy',
  'motion_glideto',
  'motion_setx',
  'motion_sety',
] as const;
const DECIR = ['looks_sayforsecs', 'looks_say', 'looks_thinkforsecs', 'looks_think'] as const;
const DECIR_RATO = ['looks_sayforsecs', 'looks_thinkforsecs'] as const;
const SONIDO = ['sound_play', 'sound_playuntildone'] as const;
const REPETIR = ['control_repeat', 'control_repeat_until', 'control_forever'] as const;
const SI = ['control_if', 'control_if_else'] as const;
const GIRAR = ['motion_turnright', 'motion_turnleft', 'motion_pointindirection', 'motion_ifonedgebounce'] as const;

const conTecla =
  (...teclas: string[]) =>
  (n: Nodo): boolean =>
    n.op === TECLA && teclas.includes(n.valores.KEY_OPTION ?? '');
const negativo = (n: Nodo): boolean => ['STEPS', 'DX', 'DY'].some((k) => Number(n.valores[k]) < 0);
const siTocando = (n: Nodo): boolean => es(n, SI) && tiene(n.partes, 'sensing_touchingobject');

export interface PasoNivel {
  texto: string;
  pista: string;
  /** Se cumple con algún programa así (o, si es `probar`, cuando un programa así corre). */
  guion?: (g: Guion) => boolean;
  /** Se cumple mirando el proyecto entero. */
  proyecto?: (p: ProyectoLeido) => boolean;
  /** Hay que hacerlo correr. Con 'evento' tiene que ser con la bandera, la tecla o el clic: no vale tocar los bloques. */
  probar?: 'como-sea' | 'evento';
}

export interface Nivel {
  titulo: string;
  /** Para qué sirve, en una frase. */
  idea: string;
  aprendiste: string;
  /** Para la explicación en la pantalla grande: cómo queda armado. Cada ">" es un escalón más adentro. */
  ejemplo: string[];
  pasos: PasoNivel[];
  desafio: PasoNivel;
  inicial: InicialNivel;
}

// --- proyectos para arrancar -----------------------------------------------------------------

// Los disfraces y sonidos salen de la biblioteca del editor (scratch/biblioteca), por su MD5.
type Disfraz = [md5ext: string, x: number, y: number];
type Sonido = [md5: string, nombre: string, rate: number, muestras: number, formato?: string];
interface Personaje {
  nombre: string;
  disfraces: Disfraz[];
  sonidos: Sonido[];
}
interface EnEscena {
  personaje: Personaje;
  x: number;
  y: number;
  tamano?: number;
  /** Ya se mueve con las flechas (para los niveles que dan eso por sabido). */
  conFlechas?: boolean;
}
export interface InicialNivel {
  fondo?: Disfraz;
  objetos: EnEscena[];
}

const POP: Sonido = ['83a9787d4cb6f3b7632b4ddfebf74367', 'pop', 44100, 1032];
const PERRO: Personaje = {
  nombre: 'Perro',
  disfraces: [
    ['35cd78a8a71546a16c530d0b2d7d5a7f.svg', 83, 80],
    ['d5a72e1eb23a91df4b53c0b16493d1e6.svg', 83, 80],
  ],
  sonidos: [['b15adefc3c12f758b6dc6a045362532f', 'ladrido', 44100, 7344]],
};
const AVERY: Personaje = {
  nombre: 'Avery',
  disfraces: [
    ['dc6a584704c09a3fbafb9825635a9fd4.svg', 50, 95],
    ['448e54fb14b13d492885fc247e76b7f4.svg', 50, 102],
    ['3a935fe75ac999e22b93d06b3081a271.svg', 48, 95],
    ['8f439476a738251043d488d7a4bc6870.svg', 50, 101],
  ],
  sonidos: [POP],
};
const PEZ: Personaje = {
  nombre: 'Pez',
  disfraces: [
    ['a9b3d163756621f8395592ad77fb9369.svg', 63, 45],
    ['886e0bb732453eb8d3a849b4eab54943.svg', 63, 45],
  ],
  sonidos: [POP],
};
const ZORRO: Personaje = { nombre: 'Zorro', disfraces: [['9dd59a4514b5373d4f665db78e145636.svg', 86, 44]], sonidos: [POP] };
const ESTRELLA: Personaje = {
  nombre: 'Estrella',
  disfraces: [['551629f2a64c1f3703e57aaa133effa6.svg', 22, 23]],
  sonidos: [['32514c51e03db680e9c63857b840ae78', 'premio', 22050, 14225, 'adpcm']],
};
const MANZANA: Personaje = {
  nombre: 'Manzana',
  disfraces: [['3826a4091a33e4d26f87a2fac7cf796b.svg', 31, 31]],
  sonidos: [['0b1e3033140d094563248e61de4039e5', 'mordida', 44100, 11648]],
};
const MAR: Disfraz = ['d3344650f594bcecdf46aa4a9441badd.svg', 240, 180];
const CIELO: Disfraz = ['e7c147730f19d284bcd7b3f00af19bb6.svg', 240, 180];
const BLANCO: Disfraz = ['cd21514d0531fdffb22204e0ec5ed84a.svg', 240, 180];

function bloquesFlechas(): Record<string, unknown> {
  const bloques: Record<string, unknown> = {};
  const teclas: [tecla: string, op: string, entrada: string, n: string][] = [
    ['right arrow', 'motion_changexby', 'DX', '10'],
    ['left arrow', 'motion_changexby', 'DX', '-10'],
    ['up arrow', 'motion_changeyby', 'DY', '10'],
    ['down arrow', 'motion_changeyby', 'DY', '-10'],
  ];
  teclas.forEach(([tecla, op, entrada, n], i) => {
    bloques[`tecla${i}`] = {
      opcode: TECLA,
      next: `mover${i}`,
      parent: null,
      inputs: {},
      fields: { KEY_OPTION: [tecla, null] },
      shadow: false,
      topLevel: true,
      x: 40,
      y: 320 + i * 150,
    };
    bloques[`mover${i}`] = { opcode: op, next: null, parent: `tecla${i}`, inputs: { [entrada]: [1, [4, n]] }, fields: {}, shadow: false, topLevel: false };
  });
  return bloques;
}

/** El project.json con el que arranca el nivel. El editor baja los disfraces de la biblioteca. */
export function proyectoInicial(nivel: number): string {
  const { fondo, objetos } = NIVELES_SCRATCH[nivel - 1]!.inicial;
  const disfraz = ([md5ext, x, y]: Disfraz, nombre: string) => ({
    assetId: md5ext.split('.')[0],
    name: nombre,
    bitmapResolution: 1,
    md5ext,
    dataFormat: md5ext.split('.')[1],
    rotationCenterX: x,
    rotationCenterY: y,
  });
  const comun = { variables: {}, lists: {}, broadcasts: {}, comments: {}, currentCostume: 0, volume: 100 };
  return JSON.stringify({
    targets: [
      {
        ...comun,
        isStage: true,
        name: 'Stage',
        blocks: {},
        costumes: [disfraz(fondo ?? BLANCO, 'fondo1')],
        sounds: [],
        layerOrder: 0,
        tempo: 60,
        videoTransparency: 50,
        videoState: 'on',
        textToSpeechLanguage: null,
      },
      ...objetos.map((o, i) => ({
        ...comun,
        isStage: false,
        name: o.personaje.nombre,
        blocks: o.conFlechas ? bloquesFlechas() : {},
        costumes: o.personaje.disfraces.map((d, n) => disfraz(d, `${o.personaje.nombre.toLowerCase()}${n + 1}`)),
        sounds: o.personaje.sonidos.map(([id, name, rate, sampleCount, format = '']) => ({
          assetId: id,
          name,
          dataFormat: 'wav',
          format,
          rate,
          sampleCount,
          md5ext: `${id}.wav`,
        })),
        layerOrder: i + 1,
        visible: true,
        x: o.x,
        y: o.y,
        size: o.tamano ?? 100,
        direction: 90,
        draggable: false,
        rotationStyle: 'left-right',
      })),
    ],
    monitors: [],
    extensions: [],
    meta: { semver: '3.0.0', vm: '0.2.0', agent: '' },
  });
}

// --- los niveles -----------------------------------------------------------------------------

export const NIVELES_SCRATCH: readonly Nivel[] = [
  {
    titulo: 'Tu primer bloque',
    idea: 'Un bloque es una orden. El personaje hace lo que dice el bloque.',
    aprendiste: 'Cada bloque es una orden para el personaje.',
    ejemplo: ['[m:mover 10 pasos]'],
    pasos: [
      {
        texto: 'Arrastrá [m:mover 10 pasos] hasta la zona vacía del medio.',
        pista: 'Está en la columna de bloques, en Movimiento (el círculo azul). Apretalo, llevalo al medio y soltalo.',
        guion: (g) => tiene(g.bloques, MOVER),
      },
      {
        texto: 'Tocá el bloque que pusiste y mirá al perro.',
        pista: 'Hacé clic en la parte azul del bloque del medio, no en el número.',
        guion: (g) => tiene(g.bloques, MOVER),
        probar: 'como-sea',
      },
    ],
    desafio: {
      texto: 'Cambiá el 10 para que dé un paso más largo y probalo.',
      pista: 'Hacé clic en el número, escribí 50 y apretá Enter. Después tocá el bloque.',
      guion: (g) => tiene(g.bloques, (n) => n.op === 'motion_movesteps' && Number(n.valores.STEPS) > 10),
      probar: 'como-sea',
    },
    inicial: { objetos: [{ personaje: PERRO, x: -100, y: 0 }] },
  },
  {
    titulo: 'La bandera verde',
    idea: 'La bandera le dice al programa cuándo empezar.',
    aprendiste: 'Con la bandera verde arranca el programa.',
    ejemplo: ['[e:al presionar 🏳]', '[m:mover 10 pasos]'],
    pasos: [
      {
        texto: 'Poné en el medio [e:al presionar 🏳].',
        pista: 'Está en Eventos (el círculo amarillo).',
        guion: (g) => empieza(g, BANDERA),
      },
      {
        texto: 'Enganchale abajo [m:mover 10 pasos].',
        pista: 'Acercalo por abajo hasta que aparezca una sombra gris y soltalo: quedan pegados.',
        guion: (g) => empieza(g, BANDERA) && tiene(g.bloques, MOVER),
      },
      {
        texto: 'Tocá la bandera verde que está arriba del perro.',
        pista: 'Está a la derecha, arriba del escenario, al lado del botón rojo.',
        guion: (g) => empieza(g, BANDERA) && tiene(g.bloques, MOVER),
        probar: 'evento',
      },
    ],
    desafio: {
      texto: 'Hacé que también salude con [a:decir ¡Hola!].',
      pista: 'Está en Apariencia. Enganchalo debajo de mover y tocá la bandera.',
      guion: (g) => empieza(g, BANDERA) && tiene(g.bloques, MOVER, DECIR),
      probar: 'evento',
    },
    inicial: { objetos: [{ personaje: PERRO, x: -100, y: 0 }] },
  },
  {
    titulo: 'Una cosa después de otra',
    idea: 'La compu sigue las órdenes en el orden en que están, de arriba para abajo.',
    aprendiste: 'El orden de los bloques importa.',
    ejemplo: ['[e:al presionar 🏳]', '[a:decir ¡Hola! durante 2 segundos]', '[m:mover 100 pasos]', '[a:decir ¡Llegué! durante 2 segundos]'],
    pasos: [
      {
        texto: 'Debajo de [e:al presionar 🏳], poné [a:decir ¡Hola! durante 2 segundos].',
        pista: 'La bandera está en Eventos y decir está en Apariencia. Elegí el que dice "durante 2 segundos".',
        guion: (g) => empieza(g, BANDERA) && tiene(g.bloques, DECIR_RATO),
      },
      {
        texto: 'Sumale [m:mover 10 pasos] y después otro [a:decir ¡Hola! durante 2 segundos].',
        pista: 'Tiene que quedar así: bandera, decir, mover, decir. En el último escribí otra cosa.',
        guion: (g) => empieza(g, BANDERA) && enOrden(g, DECIR_RATO, MOVER, DECIR),
      },
      {
        texto: 'Tocá la bandera y mirá el orden.',
        pista: 'Si no se nota cuándo se mueve, cambiá el 10 por 100.',
        guion: (g) => empieza(g, BANDERA) && enOrden(g, DECIR_RATO, MOVER, DECIR),
        probar: 'evento',
      },
    ],
    desafio: {
      texto: 'Hacé que ladre al final con [s:iniciar sonido ladrido].',
      pista: 'Está en Sonido (el círculo rosa). Enganchalo último y tocá la bandera.',
      guion: (g) => empieza(g, BANDERA) && enOrden(g, DECIR, MOVER, SONIDO),
      probar: 'evento',
    },
    inicial: { objetos: [{ personaje: PERRO, x: -120, y: -20 }] },
  },
  {
    titulo: 'Tu escena',
    idea: 'Con personajes y un fondo armás el lugar donde pasa tu historia.',
    aprendiste: 'Cada personaje tiene sus propios bloques.',
    ejemplo: ['[e:al presionar 🏳]', '[a:decir ¡Hola! durante 2 segundos]'],
    pasos: [
      {
        texto: 'Elegí un fondo con el botón redondo de abajo a la derecha de todo.',
        pista: 'Es el que tiene un paisaje, debajo de "Escenario".',
        proyecto: (p) => p.objetos.some((o) => o.escenario && o.disfraces > 1),
      },
      {
        texto: 'Agregá otro personaje con el botón redondo de al lado, el del gatito.',
        pista: 'Está a la izquierda del botón del fondo. Elegí el que más te guste.',
        proyecto: (p) => p.objetos.filter((o) => !o.escenario).length > 1,
      },
      {
        texto: 'Hacé que tu personaje nuevo hable al tocar la bandera, y probalo.',
        pista: 'Primero tocá al personaje nuevo en la lista de abajo a la derecha. Después poné [e:al presionar 🏳] y [a:decir ¡Hola!].',
        guion: (g) => g.objeto !== PERRO.nombre && g.objeto !== 'Stage' && empieza(g, BANDERA) && tiene(g.bloques, DECIR),
        probar: 'evento',
      },
    ],
    desafio: {
      texto: 'Hacé que los dos conversen.',
      pista: 'Tocá al perro en la lista y hacelo hablar también. Con [c:esperar 2 segundos] no hablan a la vez.',
      proyecto: (p) => new Set(p.guiones.filter((g) => empieza(g, BANDERA) && tiene(g.bloques, DECIR)).map((g) => g.objeto)).size > 1,
    },
    inicial: { objetos: [{ personaje: PERRO, x: -120, y: -60 }] },
  },
  {
    titulo: 'Repetir',
    idea: 'Repetir sirve para no poner el mismo bloque muchas veces.',
    aprendiste: 'Lo que va adentro de repetir se hace varias veces.',
    ejemplo: ['[e:al presionar 🏳]', '[c:repetir 10]', '>[m:mover 10 pasos]', '>[a:siguiente disfraz]'],
    pasos: [
      {
        texto: 'Debajo de [e:al presionar 🏳], poné [c:repetir 10].',
        pista: 'Repetir está en Control (el círculo naranja).',
        guion: (g) => empieza(g, BANDERA) && tiene(g.bloques, REPETIR),
      },
      {
        texto: 'Adentro de repetir, poné [m:mover 10 pasos] y [a:siguiente disfraz].',
        pista: 'Repetir tiene una boca: soltá los bloques ahí adentro. Siguiente disfraz está en Apariencia.',
        guion: (g) => abraza(g, REPETIR, MOVER, 'looks_nextcostume'),
      },
      {
        texto: 'Tocá la bandera. ¡Camina!',
        pista: 'Si va muy rápido, sumá [c:esperar 0.1 segundos] adentro de repetir.',
        guion: (g) => empieza(g, BANDERA) && abraza(g, REPETIR, MOVER, 'looks_nextcostume'),
        probar: 'evento',
      },
    ],
    desafio: {
      texto: 'Hacé que vaya y vuelva.',
      pista: 'Después del primer repetir, poné [m:apuntar en dirección -90] y otro repetir igual.',
      guion: (g) =>
        empieza(g, BANDERA) && todos(g.bloques).filter((n) => es(n, REPETIR)).length > 1 && (tiene(g.bloques, GIRAR) || tiene(g.bloques, negativo)),
      probar: 'evento',
    },
    inicial: { objetos: [{ personaje: AVERY, x: -150, y: -20 }] },
  },
  {
    titulo: 'Por siempre',
    idea: 'Por siempre sirve para lo que no termina nunca, como un pez nadando.',
    aprendiste: 'Por siempre repite hasta que tocás el botón rojo.',
    ejemplo: ['[e:al presionar 🏳]', '[c:por siempre]', '>[m:mover 10 pasos]', '>[m:si toca un borde, rebotar]'],
    pasos: [
      {
        texto: 'Debajo de [e:al presionar 🏳], poné [c:por siempre].',
        pista: 'Está en Control, cerca de repetir.',
        guion: (g) => empieza(g, BANDERA) && tiene(g.bloques, 'control_forever'),
      },
      {
        texto: 'Adentro, poné [m:mover 10 pasos] y [m:si toca un borde, rebotar].',
        pista: 'Rebotar está en Movimiento, más abajo. Sin ese bloque, el pez se queda trabado en el borde.',
        guion: (g) => abraza(g, 'control_forever', MOVER, 'motion_ifonedgebounce'),
      },
      {
        texto: 'Tocá la bandera y mirá cómo nada. Para frenarlo, tocá el botón rojo.',
        pista: 'Si va muy rápido, cambiá el 10 por 3.',
        guion: (g) => empieza(g, BANDERA) && abraza(g, 'control_forever', MOVER, 'motion_ifonedgebounce'),
        probar: 'evento',
      },
    ],
    desafio: {
      texto: 'Agregá otro pez que nade a otra velocidad.',
      pista: 'En la lista de abajo a la derecha, hacé clic derecho en el pez y elegí duplicar. Después cambiale el número de pasos.',
      proyecto: (p) => {
        const nadan = p.guiones.filter((g) => empieza(g, BANDERA) && abraza(g, 'control_forever', 'motion_movesteps'));
        const pasos = nadan.map((g) => todos(g.bloques).find((n) => n.op === 'motion_movesteps')?.valores.STEPS);
        return new Set(nadan.map((g) => g.objeto)).size > 1 && new Set(pasos).size > 1;
      },
    },
    inicial: { fondo: MAR, objetos: [{ personaje: PEZ, x: -80, y: 20 }] },
  },
  {
    titulo: 'Vos lo manejás',
    idea: 'Con los eventos, el programa responde a lo que hacés con el teclado.',
    aprendiste: 'Un evento es algo que pasa y pone en marcha los bloques.',
    ejemplo: ['[e:al presionar tecla flecha derecha]', '[m:cambiar x en 10]'],
    pasos: [
      {
        texto: 'Armá [e:al presionar tecla flecha derecha] con [m:cambiar x en 10] abajo.',
        pista: 'El bloque dice "espacio": tocá esa palabra y elegí flecha derecha.',
        guion: (g) => empieza(g, conTecla('right arrow')) && tiene(g.bloques, MOVER),
      },
      {
        texto: 'Armá otro para la flecha izquierda, con [m:cambiar x en -10].',
        pista: 'El menos hace que vaya para el otro lado.',
        guion: (g) =>
          empieza(g, conTecla('left arrow')) && (tiene(g.bloques, negativo) || (tiene(g.bloques, 'motion_pointindirection') && tiene(g.bloques, MOVER))),
      },
      {
        texto: 'Movelo con las flechas del teclado.',
        pista: 'Si no se mueve, hacé clic en el escenario y probá de nuevo.',
        guion: (g) => empieza(g, conTecla('right arrow', 'left arrow')) && tiene(g.bloques, MOVER),
        probar: 'evento',
      },
    ],
    desafio: {
      texto: 'Hacé que también suba y baje.',
      pista: 'Para subir usá [m:cambiar y en 10] con flecha arriba. Para bajar, -10 con flecha abajo.',
      proyecto: (p) => ['up arrow', 'down arrow'].every((t) => p.guiones.some((g) => empieza(g, conTecla(t)) && tiene(g.bloques, MOVER))),
    },
    inicial: { fondo: CIELO, objetos: [{ personaje: ZORRO, x: 0, y: -60 }] },
  },
  {
    titulo: 'Si… entonces',
    idea: 'Con si… entonces, el programa decide qué hacer según lo que pasa.',
    aprendiste: 'Lo de adentro del si se hace solamente cuando la respuesta es que sí.',
    ejemplo: ['[e:al presionar 🏳]', '[c:por siempre]', '>[c:si ¿tocando Estrella? entonces]', '>>[a:decir ¡La encontré!]'],
    pasos: [
      {
        texto: 'Armá [e:al presionar 🏳] con [c:por siempre], y adentro [c:si … entonces].',
        pista: 'El zorro ya se mueve con las flechas: dejá esos bloques y armá esto en un lugar libre.',
        guion: (g) => empieza(g, BANDERA) && abraza(g, 'control_forever', SI),
      },
      {
        texto: 'En el hueco del si, poné [n:¿tocando Estrella?].',
        pista: 'Está en Sensores. Dice "puntero del ratón": tocá esas palabras y elegí Estrella.',
        guion: (g) =>
          abraza(g, 'control_forever', (n) => siTocando(n) && tiene(n.partes, (t) => t.valores.TOUCHINGOBJECTMENU === ESTRELLA.nombre)),
      },
      {
        texto: 'Adentro del si, poné [a:decir ¡Hola!] o un sonido.',
        pista: 'Va en la boca del si, no en la de por siempre. Podés escribir "¡La encontré!".',
        guion: (g) => abraza(g, 'control_forever', (n) => siTocando(n) && tiene(n.ramas.flat(), [...DECIR, ...SONIDO])),
      },
      {
        texto: 'Tocá la bandera y llevá al zorro hasta la estrella.',
        pista: 'Usá las flechas del teclado.',
        guion: (g) => empieza(g, BANDERA) && abraza(g, 'control_forever', (n) => siTocando(n) && tiene(n.ramas.flat(), [...DECIR, ...SONIDO])),
        probar: 'evento',
      },
    ],
    desafio: {
      texto: 'Hacé que el zorro se esconda al tocar la estrella.',
      pista: 'Sumá [a:esconder] adentro del si. Para que vuelva, poné [a:mostrar] debajo de la bandera.',
      guion: (g) => empieza(g, BANDERA) && abraza(g, siTocando, 'looks_hide'),
      probar: 'evento',
    },
    inicial: {
      fondo: CIELO,
      objetos: [
        { personaje: ZORRO, x: -120, y: -60, tamano: 80, conFlechas: true },
        { personaje: ESTRELLA, x: 160, y: 80, tamano: 150 },
      ],
    },
  },
  {
    titulo: 'Puntos',
    idea: 'Una variable es una cajita que guarda un dato, como los puntos de un juego.',
    aprendiste: 'Una variable guarda un dato, y lo podés cambiar.',
    ejemplo: ['[e:al hacer clic en este objeto]', '[v:cambiar Puntos en 1]'],
    pasos: [
      {
        texto: 'Creá una variable que se llame Puntos.',
        pista: 'En Variables, tocá "Crear una variable", escribí Puntos y tocá "De acuerdo".',
        proyecto: (p) => p.objetos.some((o) => o.variables.some((v) => nombreComparable(v).split(' ').includes('puntos'))),
      },
      {
        texto: 'Debajo de [e:al presionar 🏳], poné [v:fijar Puntos a 0].',
        pista: 'Así cada partida empieza de cero.',
        guion: (g) => empieza(g, BANDERA) && tiene(g.bloques, 'data_setvariableto'),
      },
      {
        texto: 'Aparte, armá [e:al hacer clic en este objeto] con [v:cambiar Puntos en 1].',
        pista: 'Son dos pilas separadas. "Al hacer clic" está en Eventos.',
        guion: (g) => empieza(g, CLIC) && tiene(g.bloques, 'data_changevariableby'),
      },
      {
        texto: 'Tocá la bandera y después la manzana. ¡Sumás puntos!',
        pista: 'La manzana que hay que tocar es la del escenario.',
        guion: (g) => empieza(g, CLIC) && tiene(g.bloques, 'data_changevariableby'),
        probar: 'evento',
      },
    ],
    desafio: {
      texto: 'Hacé que la manzana salte a otro lugar cuando la tocás.',
      pista: 'Sumá [m:ir a posición aleatoria] debajo de cambiar Puntos.',
      guion: (g) => empieza(g, CLIC) && tiene(g.bloques, MOVER),
      probar: 'evento',
    },
    inicial: { fondo: CIELO, objetos: [{ personaje: MANZANA, x: 0, y: 0, tamano: 150 }] },
  },
  {
    titulo: 'Tu primer juego',
    idea: 'Con todo lo que aprendiste ya podés hacer un juego: juntar estrellas.',
    aprendiste: 'Un juego se arma con eventos, decisiones y variables.',
    ejemplo: [
      '[e:al presionar 🏳]',
      '[v:fijar Puntos a 0]',
      '[c:por siempre]',
      '>[c:si ¿tocando Zorro? entonces]',
      '>>[v:cambiar Puntos en 1]',
      '>>[m:ir a posición aleatoria]',
    ],
    pasos: [
      {
        texto: 'Hacé que el zorro se mueva con las flechas.',
        pista: 'Como en el nivel 7: [e:al presionar tecla flecha derecha] con [m:cambiar x en 10], y lo mismo con las otras.',
        proyecto: (p) =>
          p.guiones.filter((g) => empieza(g, TECLA) && tiene(g.bloques, MOVER)).length > 1 ||
          p.guiones.some((g) => abraza(g, (n) => es(n, SI) && tiene(n.partes, 'sensing_keypressed'), MOVER)),
      },
      {
        texto: 'Elegí la estrella. Creá la variable Puntos y ponela en 0 al tocar la bandera.',
        pista: 'Como en el nivel 9: [e:al presionar 🏳] con [v:fijar Puntos a 0].',
        guion: (g) => empieza(g, BANDERA) && tiene(g.bloques, 'data_setvariableto'),
      },
      {
        texto: 'Por siempre, si la estrella toca al zorro, sumá 1 punto y mandala a otro lugar.',
        pista: 'Como en el nivel 8: [c:por siempre] con [c:si ¿tocando Zorro? entonces]. Adentro, [v:cambiar Puntos en 1] y [m:ir a posición aleatoria].',
        guion: (g) => abraza(g, REPETIR, (n) => siTocando(n) && tiene(n.ramas.flat(), 'data_changevariableby', MOVER)),
      },
      {
        texto: 'Tocá la bandera y jugá.',
        pista: 'Después invitá a alguien a que pruebe tu juego.',
        guion: (g) => empieza(g, BANDERA) && abraza(g, REPETIR, (n) => siTocando(n) && tiene(n.ramas.flat(), 'data_changevariableby')),
        probar: 'evento',
      },
    ],
    desafio: {
      texto: 'Ponele un final: que se termine al llegar a 10 puntos.',
      pista: 'Con [c:si Puntos = 10 entonces], poné [a:decir ¡Ganaste!] y [c:detener todos]. El igual está en Operadores.',
      guion: (g) => abraza(g, (n) => es(n, SI) && tiene(n.partes, ['operator_equals', 'operator_gt']), 'control_stop'),
    },
    inicial: {
      fondo: CIELO,
      objetos: [
        { personaje: ZORRO, x: -120, y: -60, tamano: 80 },
        { personaje: ESTRELLA, x: 140, y: 80, tamano: 150 },
      ],
    },
  },
];

/**
 * ¿Está cumplido el paso? `corrio` es el programa que acaba de arrancar, si fue eso lo que pasó: los pasos
 * de probar solo se miran en ese momento.
 */
export function cumplePaso(paso: PasoNivel, p: ProyectoLeido, corrio?: { guion: Guion; porEvento: boolean }): boolean {
  if (paso.probar) return corrio !== undefined && (paso.probar === 'como-sea' || corrio.porEvento) && paso.guion?.(corrio.guion) === true;
  return paso.guion ? p.guiones.some(paso.guion) : paso.proyecto?.(p) === true;
}

// --- la actividad ----------------------------------------------------------------------------

export interface OpcionesNiveles {
  /** Hasta qué nivel pueden llegar (desde 1). */
  tope: number;
}

export type AccionNiveles =
  | { tipo: 'tope'; nivel: number }
  /** Muestra la idea de un nivel en la pantalla grande (null = la saca). */
  | { tipo: 'explicar'; nivel: number | null }
  /** Muestra el proyecto de un alumno en la pantalla grande (null = lo saca). */
  | { tipo: 'mostrar'; alumnoId: number | null }
  /** Le da por hecho el nivel en el que está. */
  | { tipo: 'aprobar'; alumnoId: number }
  /** Le vuelve a dar el nivel en el que está, desde cero. */
  | { tipo: 'reiniciar'; alumnoId: number };

export type EnvioNiveles =
  | { tipo: 'entrar'; nivel: number }
  /** `intento` es el de la vista: si el profe se lo reinició en el medio, lo viejo no cuenta. */
  | { tipo: 'avance'; nivel: number; intento: number; hechos: boolean[]; desafio: boolean };

export interface ProgresoNivel {
  hechos: boolean[];
  completo: boolean;
  desafio: boolean;
}

export interface FilaNiveles {
  alumnoId: number;
  nombre: string;
  avatar: string;
  conectado: boolean;
  /** En qué nivel está. */
  actual: number;
  /** Uno por nivel (null = todavía no entró). */
  niveles: (ProgresoNivel | null)[];
  /** Hace cuánto que no avanza, si está conectado y con el nivel sin terminar. */
  quietoMs: number | null;
  tieneProyecto: boolean;
}

export interface VistaNiveles {
  tope: number;
  explicando: number | null;
  mostrando: { alumnoId: number; nombre: string; avatar: string; nivel: number; url: string } | null;
  /** Profe y pantalla: todos los de la comisión. Alumno: vacío. */
  alumnos: FilaNiveles[];
  yo?: {
    actual: number;
    niveles: (ProgresoNivel | null)[];
    /** Cambia si el profe le reinicia el nivel. */
    intento: number;
    /** Su proyecto guardado en este nivel (null = arranca con el inicial). */
    url: string | null;
  };
}
