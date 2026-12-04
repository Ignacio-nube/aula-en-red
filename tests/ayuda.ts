// Levanta un servidor de verdad con datos temporales (nunca los del aula) y maneja alumnos, profe y pantalla.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { io, type Socket } from 'socket.io-client';
import type {
  AccionActividad,
  Ack,
  AlumnoPublico,
  Atencion,
  ClientToServerEvents,
  EncuestaEnVivo,
  EstadoActividad,
  EstadoJuego,
  EstadoPresentacion,
  MapaActividades,
  QuizEntrada,
  ServerToClientEvents,
  TipoActividad,
} from '@aula/shared';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PIN = '4821';
export const PASSWORD = 'Galaxia#Clave2025';

export const pausa = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Espera a que se cumpla algo. Si no pasa, falla diciendo qué faltó. */
export async function hasta<T>(que: string, fn: () => T | null | undefined | false, ms = 5000): Promise<T> {
  const fin = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > fin) throw new Error(`No pasó en ${ms} ms: ${que}`);
    await pausa(20);
  }
}

function puertoLibre(): Promise<number> {
  return new Promise((r) => {
    const s = createServer();
    s.listen(0, () => {
      const { port } = s.address() as { port: number };
      s.close(() => r(port));
    });
  });
}

/** Un navegador conectado, con lo último que recibió de cada cosa. */
export class Cliente {
  juego: EstadoJuego | null = null;
  actividad: EstadoActividad | null = null;
  encuesta: EncuestaEnVivo | null = null;
  presentacion: EstadoPresentacion | null = null;
  atencion: Atencion | null = null;
  expirada = false;
  readonly socket: Socket<ServerToClientEvents, ClientToServerEvents>;

  constructor(url: string, auth: { rol: 'alumno' | 'profe' | 'pantalla'; token?: string }) {
    this.socket = io(url, { auth, transports: ['websocket'], forceNew: true });
    this.socket.on('juego:estado', (e) => (this.juego = e));
    this.socket.on('actividad:estado', (e) => (this.actividad = e));
    this.socket.on('encuesta:estado', (e) => (this.encuesta = e));
    this.socket.on('presentacion:estado', (e) => (this.presentacion = e));
    this.socket.on('atencion:estado', (e) => (this.atencion = e));
    this.socket.on('sesion:expirada', () => (this.expirada = true));
  }

  async listo(): Promise<this> {
    await hasta('conectarse', () => this.socket.connected);
    await pausa(60);
    return this;
  }

  emitir(evento: string, dato: unknown): Promise<Ack> {
    return new Promise((resolver, rechazar) => {
      const t = setTimeout(() => rechazar(new Error(`El servidor no contestó "${evento}"`)), 5000);
      (this.socket.emit as unknown as (e: string, d: unknown, a: (r: Ack) => void) => void).call(this.socket, evento, dato, (r) => {
        clearTimeout(t);
        resolver(r);
      });
    });
  }

  async bien(evento: string, dato: unknown): Promise<void> {
    const r = await this.emitir(evento, dato);
    if (!r.ok) throw new Error(`"${evento}" falló: ${r.error}`);
  }

  control = (a: AccionActividad) => this.emitir('actividad:control', a);
  accion = (a: MapaActividades[TipoActividad]['accion']) => this.bien('actividad:control', { tipo: 'accion', accion: a });
  enviar = (e: MapaActividades[TipoActividad]['envio']) => this.emitir('actividad:enviar', e);

  /** La vista de la actividad en curso, con su tipo. */
  vista<T extends TipoActividad>(tipo: T): MapaActividades[T]['vista'] {
    if (this.actividad?.tipo !== tipo) throw new Error(`Se esperaba la actividad "${tipo}" y hay "${this.actividad?.tipo ?? 'ninguna'}"`);
    return this.actividad.vista as MapaActividades[T]['vista'];
  }

  cerrar(): void {
    this.socket.close();
  }
}

export class Servidor {
  url = '';
  salida = '';
  token = '';
  private proceso: ChildProcess | null = null;
  private readonly clientes: Cliente[] = [];

  private constructor(
    readonly datos: string,
    private readonly puerto: number,
  ) {
    this.url = `http://localhost:${puerto}`;
  }

  static async nuevo(datos = mkdtempSync(path.join(tmpdir(), 'aula-test-'))): Promise<Servidor> {
    const s = new Servidor(datos, await puertoLibre());
    await s.arrancar();
    return s;
  }

  async arrancar(): Promise<void> {
    this.proceso = spawn(process.execPath, ['--import', 'tsx', path.join(RAIZ, 'server', 'src', 'index.ts')], {
      cwd: RAIZ,
      env: { ...process.env, PORT: String(this.puerto), PROFE_PIN: PIN, AULA_DATA_DIR: this.datos, NODE_ENV: 'production' },
    });
    const juntar = (d: Buffer) => (this.salida += d.toString());
    this.proceso.stdout!.on('data', juntar);
    this.proceso.stderr!.on('data', juntar);
    const fin = Date.now() + 30_000;
    for (;;) {
      if (this.proceso.exitCode !== null) throw new Error(`El servidor se cerró al arrancar:\n${this.salida}`);
      const ok = await fetch(`${this.url}/api/info`).then((r) => r.ok, () => false);
      if (ok) break;
      if (Date.now() > fin) throw new Error(`El servidor no arrancó:\n${this.salida}`);
      await pausa(100);
    }
    if (!this.token) this.token = (await this.api<{ token: string }>('/profe/login', { pin: PIN })).token;
  }

  /** Como cerrar la ventana de iniciar.bat: sin aviso. */
  async apagar(): Promise<void> {
    const p = this.proceso;
    if (!p || p.exitCode !== null || p.signalCode !== null) return;
    const salio = new Promise((r) => p.once('exit', r));
    p.kill('SIGKILL');
    await salio;
  }

  async reiniciar(): Promise<void> {
    await this.apagar();
    await this.arrancar();
  }

  vivo(): boolean {
    return this.proceso !== null && this.proceso.exitCode === null && this.proceso.signalCode === null;
  }

  async parar(): Promise<void> {
    for (const c of this.clientes) c.cerrar();
    await this.apagar();
    try {
      rmSync(this.datos, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // Windows a veces tarda en soltar los archivos: es una carpeta temporal.
    }
  }

  async pedir(ruta: string, o: { metodo?: string; cuerpo?: unknown; token?: string | null; crudo?: Uint8Array; cabeceras?: Record<string, string> } = {}): Promise<Response> {
    const token = o.token === undefined ? this.token : o.token;
    return fetch(`${this.url}/api${ruta}`, {
      method: o.metodo ?? (o.cuerpo !== undefined || o.crudo ? 'POST' : 'GET'),
      headers: {
        ...(o.crudo ? { 'Content-Type': 'application/octet-stream' } : o.cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...o.cabeceras,
      },
      body: o.crudo ? new Blob([o.crudo as BlobPart]) : o.cuerpo !== undefined ? JSON.stringify(o.cuerpo) : undefined,
    });
  }

  async api<T>(ruta: string, cuerpo?: unknown, o: { metodo?: string; token?: string | null } = {}): Promise<T> {
    const r = await this.pedir(ruta, { cuerpo, ...o });
    const texto = await r.text();
    if (!r.ok) throw new Error(`${o.metodo ?? ''} ${ruta}: ${r.status} ${texto}`);
    return (texto ? JSON.parse(texto) : null) as T;
  }

  private async cliente(auth: ConstructorParameters<typeof Cliente>[1]): Promise<Cliente> {
    const c = new Cliente(this.url, auth);
    this.clientes.push(c);
    return c.listo();
  }
  profe = () => this.cliente({ rol: 'profe', token: this.token });
  pantalla = () => this.cliente({ rol: 'pantalla' });
  entrar = (token: string) => this.cliente({ rol: 'alumno', token });

  /** Una comisión con alumnos que ya tienen contraseña. */
  async comision(nombre: string, nombres: string[]): Promise<{ id: number; alumnos: { id: number; nombre: string; token: string }[] }> {
    const { id } = await this.api<{ id: number }>('/comisiones', { nombre });
    for (const n of nombres) await this.api(`/comisiones/${id}/alumnos`, { nombre: n, avatar: '🦊' });
    const lista = await this.api<AlumnoPublico[]>(`/comisiones/${id}/alumnos`);
    const alumnos = [];
    for (const n of nombres) {
      const a = lista.find((x) => x.nombre === n)!;
      const { token } = await this.api<{ token: string }>('/alumno/crear-password', { alumnoId: a.id, password: PASSWORD }, { token: null });
      alumnos.push({ id: a.id, nombre: n, token });
    }
    return { id, alumnos };
  }

  async quiz(titulo: string, preguntas: QuizEntrada['preguntas']): Promise<number> {
    const q = await this.api<{ id: number }>('/quizzes', { titulo });
    await this.api(`/quizzes/${q.id}`, { titulo, descripcion: '', preguntas }, { metodo: 'PUT' });
    return q.id;
  }
}

const base = { imagen: null, tiempoSeg: 20, multiplicador: 1 } as const;
export const PREGUNTAS: QuizEntrada['preguntas'] = [
  { ...base, tipo: 'multiple', texto: '¿Cuánto es 2 + 2?', opciones: [{ texto: '4', esCorrecta: true }, { texto: '5', esCorrecta: false }] },
  { ...base, tipo: 'vf', texto: 'El sol es una estrella', opciones: [{ texto: 'Verdadero', esCorrecta: true }, { texto: 'Falso', esCorrecta: false }] },
  { ...base, tipo: 'varias', texto: '¿Cuáles son pares?', opciones: [{ texto: '2', esCorrecta: true }, { texto: '3', esCorrecta: false }, { texto: '4', esCorrecta: true }] },
  { ...base, tipo: 'ordenar', texto: 'De menor a mayor', opciones: ['1', '2', '3'].map((texto) => ({ texto, esCorrecta: false })) },
];

/** Lo que hay que responder para acertar, mirando las opciones por su texto. */
export function correctaDe(p: { texto: string; opciones: { id: number; texto: string }[] }): number | number[] {
  const id = (t: string) => p.opciones.find((o) => o.texto === t)!.id;
  if (p.texto.startsWith('¿Cuánto')) return id('4');
  if (p.texto.startsWith('El sol')) return id('Verdadero');
  if (p.texto.startsWith('¿Cuáles')) return [id('2'), id('4')];
  return [id('1'), id('2'), id('3')];
}

/** Un .sb3 mínimo: para el servidor alcanza con que sea un ZIP. */
export const SB3 = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new Array(60).fill(0)]);
