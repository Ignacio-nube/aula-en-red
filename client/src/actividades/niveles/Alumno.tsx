import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Check, CircleAlert, Lock, PanelLeftClose, PanelLeftOpen, Star } from 'lucide-react';
import confetti from 'canvas-confetti';
import { toast } from 'sonner';
import { cumplePaso, NIVELES_SCRATCH, proyectoInicial, type AlumnoPublico, type MiMano } from '@aula/shared';
import { PinAvatar } from '@/components/pd/Pin';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { emitirConAck } from '@/lib/juego';
import { esLiviano } from '@/lib/liviano';
import { vibrar } from '@/lib/movimiento';
import type { SocketAula } from '@/lib/socket';
import { cn } from '@/lib/utils';
import { SoloCompu } from '../scratch/SoloCompu';
import { horaCorta, URL_EDITOR, useEditorScratch, type VmScratch } from '../scratch/editor';
import type { EstadoDe } from '../tipos';
import { Paso } from './Paso';
import { proyectoDe, vigilar, type Corrio } from './revisar';

interface Props {
  estado: EstadoDe<'niveles'>;
  recibido: number;
  socket: SocketAula | null;
  alumno: AlumnoPublico;
  token: string;
  mano: MiMano;
}

/** Se guarda cuando hace un ratito que no cambia nada, y cada tanto aunque no pare. */
const GUARDAR_TRAS_MS = 4_000;
const GUARDAR_CADA_MS = 30_000;

type Yo = NonNullable<EstadoDe<'niveles'>['vista']['yo']>;

export function AlumnoNiveles(props: Props) {
  const yo = props.estado.vista.yo;
  return yo ? <Niveles {...props} yo={yo} /> : null;
}

function Niveles({ estado, socket, alumno, token, mano, yo }: Props & { yo: Yo }) {
  const { tope } = estado.vista;
  const nivel = NIVELES_SCRATCH[yo.actual - 1]!;
  const progreso = yo.niveles[yo.actual - 1];
  const hechos = progreso?.hechos ?? nivel.pasos.map(() => false);
  const completo = progreso?.completo ?? false;
  const desafio = progreso?.desafio ?? false;

  // El proyecto se carga al entrar al nivel (o si el profe lo reinicia), no cada vez que se guarda.
  // Lo que va después del # no se pide: hace que la dirección cambie aunque el proyecto sea el mismo.
  const clave = `${yo.actual}-${yo.intento}`;
  const fuente = useMemo(
    () => `${yo.url ?? `data:application/json;charset=utf-8,${encodeURIComponent(proyectoInicial(yo.actual))}`}#${clave}`,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clave],
  );
  const [listo, setListo] = useState<{ vm: VmScratch; clave: string } | null>(null);
  const { iframe, estado: editor } = useEditorScratch(fuente, (vm) => setListo({ vm, clave }));
  const vm = listo?.clave === clave ? listo.vm : null;

  // --- guardar solo ---
  const cambios = useRef(false);
  const [guardadoEn, setGuardadoEn] = useState<string | null>(null);
  const guardar = useCallback(async () => {
    if (!vm || !cambios.current) return;
    cambios.current = false;
    try {
      const res = await fetch(`/api/scratch/niveles/${yo.actual}/${yo.intento}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
        body: await vm.saveProjectSb3(),
      });
      if (res.ok) setGuardadoEn(new Date().toISOString());
      else if (res.status >= 500) cambios.current = true;
    } catch {
      // Sin conexión: queda para la próxima vuelta.
      cambios.current = true;
    }
  }, [vm, yo.actual, yo.intento, token]);

  useEffect(() => {
    const id = setInterval(() => void guardar(), GUARDAR_CADA_MS);
    const alEsconder = () => document.visibilityState === 'hidden' && void guardar();
    document.addEventListener('visibilitychange', alEsconder);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', alEsconder);
    };
  }, [guardar]);

  // --- revisar ---
  // Lo que se ve cumplido acá. Si se corta la conexión, se manda cuando vuelve (ver el efecto de abajo).
  const visto = useRef({ clave, hechos, desafio });
  if (visto.current.clave !== clave) visto.current = { clave, hechos, desafio };

  const mandar = useCallback(() => {
    const { hechos, desafio } = visto.current;
    void emitirConAck(socket, 'actividad:enviar', { tipo: 'avance', nivel: yo.actual, intento: yo.intento, hechos, desafio });
  }, [socket, yo.actual, yo.intento]);

  useEffect(() => {
    if (!vm) return;
    let aGuardar: ReturnType<typeof setTimeout> | undefined;
    const guardarEn = (ms: number) => {
      cambios.current = true;
      clearTimeout(aGuardar);
      aGuardar = setTimeout(() => void guardar(), ms);
    };
    const revisar = (corrio?: Corrio) => {
      if (!corrio) guardarEn(GUARDAR_TRAS_MS);
      const antes = visto.current;
      if (antes.desafio && antes.hechos.every(Boolean)) return;
      const p = proyectoDe(vm);
      const hechos = nivel.pasos.map((paso, i) => antes.hechos[i] || cumplePaso(paso, p, corrio));
      const desafio = antes.desafio || (hechos.every(Boolean) && cumplePaso(nivel.desafio, p, corrio));
      if (desafio === antes.desafio && hechos.every((h, i) => h === antes.hechos[i])) return;
      visto.current = { clave, hechos, desafio };
      mandar();
      guardarEn(1000);
    };
    const soltar = vigilar(vm, revisar);
    return () => {
      clearTimeout(aGuardar);
      soltar();
    };
  }, [vm, clave, nivel, mandar, guardar]);

  // Llegó un estado al que le falta algo que acá ya se cumplió (se había cortado la conexión): se manda de nuevo.
  useEffect(() => {
    const v = visto.current;
    if (v.clave === clave && (v.hechos.some((h, i) => h && !hechos[i]) || (v.desafio && !desafio))) {
      const t = setTimeout(mandar, 1500);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado]);

  // --- festejar ---
  const antes = useRef({ clave, cuantos: hechos.filter(Boolean).length, completo, desafio });
  useEffect(() => {
    const a = antes.current;
    const cuantos = hechos.filter(Boolean).length;
    antes.current = { clave, cuantos, completo, desafio };
    if (a.clave !== clave) return;
    const gano = (completo && !a.completo) || (desafio && !a.desafio);
    if (gano || cuantos > a.cuantos) vibrar(gano ? [40, 60, 40, 60, 120] : 40);
    if (gano && !esLiviano()) void confetti({ particleCount: 90, spread: 80, origin: { x: 0.15, y: 0.5 }, disableForReducedMotion: true, ticks: 180 });
    if (completo && !a.completo) setAbierto(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, hechos.join(), completo, desafio]);

  const [abierto, setAbierto] = useState(true);
  const [entrando, setEntrando] = useState(false);
  const ir = async (n: number) => {
    if (n === yo.actual || entrando) return;
    setEntrando(true);
    await guardar();
    const r = await emitirConAck(socket, 'actividad:enviar', { tipo: 'entrar', nivel: n });
    setEntrando(false);
    if (!r.ok) toast.error(r.error);
    else setGuardadoEn(null);
  };
  const puedeIr = (n: number) => Boolean(yo.niveles[n - 1]) || (n <= tope && yo.niveles[n - 2]?.completo === true);

  const manoArriba = async () => {
    const r = await emitirConAck(socket, 'mano:cambiar', !mano.arriba);
    if (!r.ok) toast.error(r.error);
  };

  const actual = hechos.findIndex((h) => !h);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-4 px-3 py-1 text-sm">
        <div className="flex min-w-0 items-center gap-2">
          <PinAvatar avatar={alumno.avatar} tamano={24} />
          <span className="max-w-[25vw] truncate font-semibold">{alumno.nombre}</span>
        </div>
        <nav aria-label="Niveles" className="flex items-center gap-1 max-md:hidden">
          {NIVELES_SCRATCH.map((n, i) => {
            const p = yo.niveles[i];
            const aca = i + 1 === yo.actual;
            return (
              <button
                key={i}
                type="button"
                disabled={!puedeIr(i + 1) || entrando}
                aria-current={aca ? 'step' : undefined}
                aria-label={`Nivel ${i + 1}: ${n.titulo}${p?.completo ? ' (hecho)' : ''}`}
                title={n.titulo}
                onClick={() => void ir(i + 1)}
                className={cn(
                  'grid size-7 place-items-center rounded-full text-xs font-bold tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40',
                  aca ? 'bg-pd-celeste-oscuro text-white' : p?.completo ? 'bg-[#188038] text-white' : 'bg-foreground/10',
                )}
              >
                {p?.desafio && !aca ? <Star className="size-3.5 fill-current" /> : p?.completo && !aca ? <Check className="size-4" strokeWidth={3} /> : i + 1}
              </button>
            );
          })}
        </nav>
        <p className="min-w-28 text-right text-muted-foreground" role="status">
          {guardadoEn ? `Guardado ${horaCorta(guardadoEn)}` : 'Se guarda solo'}
        </p>
      </div>

      <div className="flex min-h-0 flex-1">
        {abierto ? (
          <section aria-label={`Nivel ${yo.actual}`} className="flex w-[260px] shrink-0 flex-col bg-card max-md:hidden">
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 text-sm">
              <header className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-acento">Nivel {yo.actual}</p>
                  <Button variant="ghost" size="icon-sm" aria-label="Achicar las instrucciones" title="Achicar" onClick={() => setAbierto(false)}>
                    <PanelLeftClose />
                  </Button>
                </div>
                <h1 className="text-xl leading-tight font-extrabold">{nivel.titulo}</h1>
                <p className="text-muted-foreground">{nivel.idea}</p>
              </header>

              <ol className="flex flex-col gap-2">
                {nivel.pasos.map((paso, i) => (
                  <Paso key={`${clave}-${i}`} paso={paso} hecho={hechos[i]!} actual={i === actual} />
                ))}
              </ol>

              {completo && (
                <motion.div
                  className="flex flex-col gap-2 rounded-2xl bg-pd-celeste-claro p-3 dark:bg-pd-celeste-oscuro/25"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                >
                  <p className="font-extrabold">¡Nivel completado!</p>
                  <p>{nivel.aprendiste}</p>
                  {yo.actual === NIVELES_SCRATCH.length ? (
                    <p className="font-semibold">Terminaste todos los niveles.</p>
                  ) : puedeIr(yo.actual + 1) ? (
                    <Button disabled={entrando} onClick={() => void ir(yo.actual + 1)}>
                      Siguiente nivel
                      {entrando ? <Spinner data-icon="inline-end" /> : <ArrowRight data-icon="inline-end" />}
                    </Button>
                  ) : (
                    <p className="flex items-center gap-1.5 font-semibold">
                      <Lock className="size-4 shrink-0" /> El profe ya abre el que sigue.
                    </p>
                  )}
                </motion.div>
              )}

              {completo && (
                <div className="flex flex-col gap-1.5">
                  <p className="flex items-center gap-1.5 font-bold">
                    <Star className={cn('size-4', desafio ? 'fill-amber-400 text-amber-500' : 'text-amber-500')} /> Desafío
                  </p>
                  <ul>
                    <Paso key={`${clave}-desafio`} paso={nivel.desafio} hecho={desafio} actual={!desafio} />
                  </ul>
                </div>
              )}
            </div>
            <div className="p-3 pt-0">
              <Button variant={mano.arriba ? 'default' : 'outline'} size="sm" className="w-full" aria-pressed={mano.arriba} onClick={() => void manoArriba()}>
                <span aria-hidden>✋</span>
                {mano.arriba ? 'Ya le avisaste al profe' : 'Pedir ayuda'}
              </Button>
            </div>
          </section>
        ) : (
          <div className="flex w-10 shrink-0 flex-col items-center gap-2 bg-card py-2">
            <Button variant="ghost" size="icon-sm" aria-label="Mostrar las instrucciones" title="Instrucciones" onClick={() => setAbierto(true)}>
              <PanelLeftOpen />
            </Button>
            {hechos.map((h, i) => (
              <span key={i} className={cn('size-2.5 rounded-full', h ? 'bg-[#188038]' : 'bg-foreground/20')} />
            ))}
          </div>
        )}

        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-card">
          <iframe ref={iframe} src={URL_EDITOR} title="Editor de Scratch" className="size-full border-0" allow="microphone; camera" />
          <SoloCompu />
          {editor.fase !== 'listo' && (
            <div className="absolute inset-0 grid place-items-center bg-card/90">
              {editor.fase === 'cargando' ? (
                <p className="flex items-center gap-2 font-semibold">
                  <Spinner /> Preparando el nivel…
                </p>
              ) : (
                <div className="flex max-w-sm flex-col items-center gap-3 text-center">
                  <CircleAlert className="size-8 text-destructive" />
                  <p className="font-semibold">{editor.mensaje}</p>
                  <Button variant="outline" onClick={() => location.reload()}>
                    Volver a intentar
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
