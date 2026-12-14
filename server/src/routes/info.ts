import { networkInterfaces } from 'node:os';
import { Router, type Request } from 'express';
import QRCode from 'qrcode';
import type { InfoServidor, RedLocal } from '@aula/shared';
import { PUERTO } from '../config';
import { getConfig, guardarEstado, leerEstado } from '../db';

export const info = Router();

// Una notebook suele tener más de una dirección: el WiFi, el cable, y adaptadores virtuales que
// crean VirtualBox, Hyper-V, WSL, VPNs… Desde otra compu solo anda la de la red del aula. Para
// mostrar la buena en la pantalla grande:
// 1. Si el profe eligió una (Ajustes del curso), esa.
// 2. Si no, la última por la que entró alguien desde otra compu: esa seguro anda.
// 3. Si no, las de adaptadores reales antes que las virtuales, y las 192.168.x primero.

/** Nombres de adaptadores que no son la red del aula. El hotspot de Windows («Conexión de área
 *  local* N») no está: con la notebook de hotspot, esa es justo la buena. */
const VIRTUAL = /vEthernet|Hyper-V|VirtualBox|VMware|VMnet|WSL|Docker|Loopback|Bluetooth|Tailscale|ZeroTier|Hamachi|Radmin|TAP-|OpenVPN|WireGuard|NordLynx|VPN|Npcap|Default Switch/i;

const CLAVE_ELEGIDA = 'ip-elegida';
const CLAVE_ANDA = 'ip-que-anda';

let ipQueAnda: string | null = leerEstado<string>(CLAVE_ANDA);

/** Las IPv4 de esta compu, la que va en la pantalla primero. */
export function redesLocales(): RedLocal[] {
  const redes: RedLocal[] = [];
  for (const [nombre, lista] of Object.entries(networkInterfaces())) {
    for (const ni of lista ?? []) {
      if (ni.family === 'IPv4' && !ni.internal && !ni.address.startsWith('169.254.')) {
        redes.push({ ip: ni.address, nombre, virtual: VIRTUAL.test(nombre) });
      }
    }
  }
  const elegida = leerEstado<string>(CLAVE_ELEGIDA);
  const rango = (ip: string) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  const puntaje = (r: RedLocal) => (r.ip === elegida ? -200 : 0) + (r.ip === ipQueAnda ? -100 : 0) + (r.virtual ? 10 : 0) + rango(r.ip);
  return redes.sort((a, b) => puntaje(a) - puntaje(b));
}

export function ipsLocales(): string[] {
  return redesLocales().map((r) => r.ip);
}

export function urlsLocales(): string[] {
  return ipsLocales().map((ip) => `http://${ip}:${PUERTO}`);
}

/** La que eligió el profe, o null si es automática. */
export function ipElegida(): string | null {
  return leerEstado<string>(CLAVE_ELEGIDA);
}

export function elegirIp(ip: string | null): void {
  guardarEstado(CLAVE_ELEGIDA, ip);
}

/** Anota la dirección por la que llegó un pedido desde otra compu: esa anda seguro. */
export function anotarIpQueAnda(req: Request): void {
  const local = (req.socket.localAddress ?? '').replace(/^::ffff:/, '');
  const remota = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  if (!local || local === ipQueAnda || local === remota || local.startsWith('127.') || local.includes(':')) return;
  ipQueAnda = local;
  guardarEstado(CLAVE_ANDA, local);
}

const cacheQr = new Map<string, string>();

info.get('/info', async (_req, res) => {
  const redes = redesLocales();
  const urls = redes.map((r) => `http://${r.ip}:${PUERTO}`);
  const url = urls[0] ?? `http://localhost:${PUERTO}`;
  let qr = cacheQr.get(url);
  if (!qr) {
    qr = await QRCode.toDataURL(url, {
      margin: 1,
      width: 480,
      color: { dark: '#3C3C3B', light: '#FFFFFF' },
    });
    cacheQr.set(url, qr);
  }
  const respuesta: InfoServidor = { ...getConfig(), url, urls, redes, ipElegida: ipElegida(), qr };
  res.json(respuesta);
});

// Errores de pantalla de los navegadores (ver client/src/components/pd/Fallo.tsx): se muestran en
// la consola del server, que es lo único que el profe tiene a mano para contarnos qué pasó.
let ultimosErrores: number[] = [];
info.post('/errores', (req, res) => {
  const ahora = Date.now();
  ultimosErrores = ultimosErrores.filter((t) => ahora - t < 60_000);
  if (ultimosErrores.length < 20) {
    ultimosErrores.push(ahora);
    const { vista, mensaje, detalle } = (req.body ?? {}) as Record<string, unknown>;
    const corto = (v: unknown, n: number) => String(v ?? '').slice(0, n);
    console.error(`\n⚠️  Falló la pantalla de ${corto(vista, 20)}: ${corto(mensaje, 300)}\n${corto(detalle, 1500)}\n`);
  }
  res.status(204).end();
});
