import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CircleAlert, Flag, RotateCcw } from 'lucide-react';
import confetti from 'canvas-confetti';
import { toast } from 'sonner';
import {
  cumplePaso,
  NIVELES_SCRATCH,
  NOMBRE_RETO,
  proyectoInicial,
  TIEMPOS_RETO,
  type AlumnoPublico,
  type DueloReto,
  type EnvioRetos,
  type RespuestaJuego,
} from '@aula/shared';
import { PinAvatar } from '@/components/pd/Pin';
import { PreguntaAlumno } from '@/components/pd/PreguntaAlumno';
import { Tipeador } from '@/components/pd/Tipeador';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { formatoReloj, useCuentaAtras } from '@/lib/actividad';
import { emitirConAck } from '@/lib/juego';
import { esLiviano } from '@/lib/liviano';
import { MOVIMIENTO, vibrar } from '@/lib/movimiento';
import type { SocketAula } from '@/lib/socket';
import { cn } from '@/lib/utils';
import { Confirmar, type PedidoConfirmacion } from '@/routes/profe/Confirmar';
import { Paso } from '../niveles/Paso';
import { colorJugador } from './colores';
import { nombres } from './Sala';
import { proyectoDe, vigilar, type Corrio } from '../niveles/revisar';
import { SoloCompu } from '../scratch/SoloCompu';
import { URL_EDITOR, useEditorScratch, type VmScratch } from '../scratch/editor';
import type { EstadoDe } from '../tipos';

interface Props {
  estado: EstadoDe<'retos'>;
  recibido: number;
  socket: SocketAula | null;
  alumno: AlumnoPublico;
}

interface PropsDuelo {
  d: DueloReto;
  recibido: number;
  enviar: (e: EnvioRetos) => Promise<boolean>;
}

/** El reto que está jugando. La sala (a quién retar, las invitaciones) está en Sala.tsx. */
export function AlumnoRetos({ estado, recibido, socket, alumno }: Props) {
  const d = estado.vista.yo?.duelo;
  const [confirmacion, setConfirmacion] = useState<PedidoConfirmacion | null>(null);
  const restante = useCuentaAtras(d?.fase === 'juego' ? d.restanteMs : null, recibido, 500);
  if (!d) return null;

  const enviar = async (e: EnvioRetos) => {
    const r = await emitirConAck(socket, 'actividad:enviar', e);
    // El avance se manda solo: si justo terminó el reto, no es un error para mostrar.
    if (!r.ok && e.tipo !== 'tipeo' && e.tipo !== 'pasos' && e.tipo !== 'listo') toast.error(r.error);
    return r.ok;
  };
  const abandonar = () =>
    setConfirmacion({
      titulo: '¿Abandonar el reto?',
      descripcion: d.rivales.length === 1 ? `Gana ${d.rivales[0]!.nombre}.` : 'Los demás siguen jugando.',
      accion: 'Abandonar',
      destructiva: true,
      onConfirmar: () => void enviar({ tipo: 'salir', retoId: d.id }),
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {d.fase !== 'fin' && (
        <div className="flex items-center gap-3 px-3 py-1.5 text-sm">
          <Corredor avatar={alumno.avatar} nombre="Vos" avance={d.avance} color={d.orden} />
          <span className="min-w-12 text-center font-bold tabular-nums" aria-label="Tiempo que queda">
            {/* El quiz ya trae su reloj grande. */}
            {restante === null || d.juego === 'quiz' ? 'vs' : formatoReloj(restante)}
          </span>
          {d.rivales.map((r, i) => (
            <Corredor
              key={r.alumnoId}
              avatar={r.avatar}
              nombre={r.fuera === 'abandono' ? `${r.nombre} (abandonó)` : r.fuera || !r.conectado ? `${r.nombre} (se desconectó)` : r.nombre}
              avance={r.avance}
              color={i < d.orden ? i : i + 1}
              apagado={r.fuera !== null}
            />
          ))}
          <Button variant="ghost" size="sm" onClick={abandonar}>
            <Flag data-icon="inline-start" />
            <span className="max-sm:sr-only">Abandonar</span>
          </Button>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {d.fase === 'fin' ? (
          <Resultado key={d.id} d={d} enviar={enviar} />
        ) : d.juego === 'scratch' ? (
          <Scratch key={d.id} d={d} recibido={recibido} enviar={enviar} />
        ) : d.fase !== 'juego' ? (
          <Cuenta d={d} recibido={recibido} />
        ) : d.juego === 'tipeo' ? (
          <Tipeo key={d.id} d={d} recibido={recibido} enviar={enviar} />
        ) : (
          <Quiz key={`${d.id}-${d.quiz?.indice}`} d={d} recibido={recibido} enviar={enviar} />
        )}
      </div>
      <Confirmar pedido={confirmacion} onCerrar={() => setConfirmacion(null)} />
    </div>
  );
}

function Corredor({ avatar, nombre, avance, color, apagado }: { avatar: string; nombre: string; avance: number; color: number; apagado?: boolean }) {
  return (
    <div className={cn('flex min-w-0 flex-1 items-center gap-2', apagado && 'opacity-50')}>
      <PinAvatar avatar={avatar} tamano={24} />
      <span className="max-w-[14vw] truncate font-semibold">{nombre}</span>
      <span
        className="flex h-2.5 flex-1 overflow-hidden rounded-full bg-foreground/10"
        role="progressbar"
        aria-label={`Avance: ${nombre}`}
        aria-valuenow={Math.round(avance * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <motion.span
          className={cn('h-full rounded-full', colorJugador(color))}
          initial={false}
          animate={{ width: `${avance * 100}%` }}
          transition={MOVIMIENTO.suave}
        />
      </span>
    </div>
  );
}

function Centro({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-4 text-center">
      <div className="m-auto flex w-full max-w-2xl flex-col items-center gap-4 bajo:gap-2">{children}</div>
    </div>
  );
}

function Cuenta({ d, recibido }: { d: DueloReto; recibido: number }) {
  const restante = useCuentaAtras(d.fase === 'cuenta' ? d.restanteMs : null, recibido, 100);
  const n = Math.max(1, Math.ceil((restante ?? 3000) / 1000));
  return (
    <Centro>
      <p className="text-xl font-semibold text-muted-foreground sm:text-2xl">
        {NOMBRE_RETO[d.juego]} contra {nombres(d.rivales)}
      </p>
      <AnimatePresence mode="popLayout">
        <motion.span
          key={n}
          className="text-[8rem] leading-none font-extrabold text-acento bajo:text-[5rem]"
          initial={{ scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 1.6, opacity: 0, transition: MOVIMIENTO.salida }}
          transition={MOVIMIENTO.rebote}
        >
          {n}
        </motion.span>
      </AnimatePresence>
      <p className="text-lg text-muted-foreground">
        {d.juego === 'tipeo' ? 'Gana el primero en terminar el texto.' : d.juego === 'quiz' ? 'Gana el que más responda bien.' : 'Gana el primero en completar los pasos.'}
      </p>
    </Centro>
  );
}

function Tipeo({ d, recibido, enviar }: PropsDuelo) {
  if (!d.tipeo) return null;
  return (
    <Tipeador
      texto={d.tipeo.texto}
      servidor={d.tipeo}
      transcurridoMs={d.transcurridoMs}
      recibido={recibido}
      enviar={(p) => void enviar({ tipo: 'tipeo', retoId: d.id, ...p })}
      terminado={() => (
        <Centro>
          <h1 className="text-4xl font-extrabold">¡Llegaste!</h1>
        </Centro>
      )}
    />
  );
}

function Quiz({ d, recibido, enviar }: PropsDuelo) {
  const q = d.quiz!;
  const restante = useCuentaAtras(d.restanteMs, recibido, 250) ?? 0;
  const [elegida, setElegida] = useState<RespuestaJuego | null>(null);
  if (!q.pregunta) {
    return (
      <Centro>
        <h1 className="text-3xl font-extrabold sm:text-4xl">Terminaste</h1>
        <Aciertos aciertos={q.aciertos} total={q.total} />
        <p className="flex items-center gap-2 text-lg text-muted-foreground">
          <Spinner /> {d.rivales.length === 1 ? `Esperando a que termine ${d.rivales[0]!.nombre}…` : 'Esperando a que terminen los demás…'}
        </p>
      </Centro>
    );
  }
  const responder = async (respuesta: RespuestaJuego) => {
    if (elegida !== null) return;
    vibrar(15);
    setElegida(respuesta);
    if (!(await enviar({ tipo: 'respuesta', retoId: d.id, indice: q.indice, respuesta }))) setElegida(null);
  };
  return (
    <>
      <Aciertos aciertos={q.aciertos} total={q.total} />
      <div className="min-h-0 flex-1">
        <PreguntaAlumno
          pregunta={q.pregunta}
          indice={q.indice}
          total={q.total}
          restanteMs={restante}
          totalMs={TIEMPOS_RETO.duracionMs.quiz}
          elegida={typeof elegida === 'number' ? elegida : null}
          bloqueado={elegida !== null}
          onResponder={(r) => void responder(r)}
        />
      </div>
    </>
  );
}

/** Un punto por pregunta: verde si la respondió bien, rojo si no. */
function Aciertos({ aciertos, total }: { aciertos: boolean[]; total: number }) {
  return (
    <p className="flex justify-center gap-2" aria-label={`${aciertos.filter(Boolean).length} bien de ${aciertos.length} respondidas`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={cn('size-3 rounded-full', aciertos[i] === undefined ? 'bg-foreground/15' : aciertos[i] ? 'bg-[#188038]' : 'bg-destructive')} />
      ))}
    </p>
  );
}

function Scratch({ d, recibido, enviar }: PropsDuelo) {
  const { nivel: n, hechos } = d.scratch!;
  const nivel = NIVELES_SCRATCH[n - 1]!;
  const fuente = useMemo(() => `data:application/json;charset=utf-8,${encodeURIComponent(proyectoInicial(n))}#reto-${d.id}`, [n, d.id]);
  const [vm, setVm] = useState<VmScratch | null>(null);
  const { iframe, estado: editor } = useEditorScratch(fuente, setVm);
  const jugando = d.fase === 'juego';

  const enviarRef = useRef(enviar);
  enviarRef.current = enviar;
  // Se repite mientras no arranque: si se cortó la conexión justo ahí, el servidor igual se entera.
  useEffect(() => {
    if (vm && d.fase === 'preparar') void enviarRef.current({ tipo: 'listo', retoId: d.id });
  }, [vm, d.fase, d.id, recibido]);

  const visto = useRef(hechos);
  useEffect(() => {
    if (!vm || !jugando) return;
    return vigilar(vm, (corrio?: Corrio) => {
      const p = proyectoDe(vm);
      const ahora = nivel.pasos.map((paso, i) => visto.current[i] || cumplePaso(paso, p, corrio));
      if (ahora.every((h, i) => h === visto.current[i])) return;
      visto.current = ahora;
      void enviarRef.current({ tipo: 'pasos', retoId: d.id, hechos: ahora });
    });
  }, [vm, jugando, nivel, d.id]);

  // Algo que se cumplió acá no le llegó al servidor (se había cortado la conexión): se manda de nuevo.
  useEffect(() => {
    if (!jugando || !visto.current.some((h, i) => h && !hechos[i])) return;
    const t = setTimeout(() => void enviarRef.current({ tipo: 'pasos', retoId: d.id, hechos: visto.current }), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recibido, jugando]);

  const actual = hechos.findIndex((h) => !h);
  return (
    <div className="flex min-h-0 flex-1">
      <section aria-label="Pasos" className="max-md:hidden flex w-[260px] shrink-0 flex-col gap-3 overflow-y-auto bg-card p-3 text-sm">
        <h1 className="text-xl leading-tight font-extrabold">{nivel.titulo}</h1>
        <ol className="flex flex-col gap-2">
          {nivel.pasos.map((paso, i) => (
            <Paso key={i} paso={paso} hecho={hechos[i]!} actual={i === actual} />
          ))}
        </ol>
      </section>
      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-card">
        <iframe ref={iframe} src={URL_EDITOR} title="Editor de Scratch" className="size-full border-0" />
        <SoloCompu />
      </div>
      {!jugando && (
        <div className="absolute inset-0 z-10 flex flex-col bg-background">
          {editor.fase === 'error' ? (
            <Centro>
              <CircleAlert className="size-8 text-destructive" />
              <p className="font-semibold">{editor.mensaje}</p>
            </Centro>
          ) : d.fase === 'preparar' ? (
            <Centro>
              <h1 className="text-3xl font-extrabold">{vm ? 'Ya estás' : 'Abriendo Scratch…'}</h1>
              <p className="flex items-center gap-2 text-lg text-muted-foreground">
                <Spinner /> {vm ? `Esperando a ${nombres(d.rivales)}. Arrancan a la vez.` : 'Arrancan cuando estén todos.'}
              </p>
            </Centro>
          ) : (
            <Cuenta d={d} recibido={recibido} />
          )}
        </div>
      )}
    </div>
  );
}

function Resultado({ d, enviar }: Omit<PropsDuelo, 'recibido'>) {
  const r = d.resultado!;
  const cortado = r.motivo === 'cortado';
  const total = r.tabla.length;
  const primeros = r.tabla.filter((t) => t.puesto === 1);
  const gano = !cortado && r.puesto === 1 && r.fuera === null;
  const empate = gano && primeros.length > 1;
  const otro = d.rivales[0]!;
  const ganador = primeros.find((t) => !t.yo);
  useEffect(() => {
    vibrar(gano ? [40, 60, 40, 60, 120] : 40);
    if (gano && !empate && !esLiviano()) void confetti({ particleCount: 90, spread: 80, origin: { y: 0.6 }, disableForReducedMotion: true, ticks: 180 });
  }, [gano, empate]);

  const mios = r.tabla.find((t) => t.yo)?.puntos ?? 0;
  const detalle = cortado
    ? 'El profe cortó el reto.'
    : r.fuera === 'abandono'
      ? 'Abandonaste.'
      : r.fuera === 'desconexion'
        ? 'Se te cortó la conexión.'
        : r.motivo === 'abandono' || r.motivo === 'desconexion'
          ? total === 2
            ? r.motivo === 'abandono'
              ? `${otro.nombre} abandonó.`
              : `A ${otro.nombre} se le cortó la conexión.`
            : 'Los demás se fueron.'
          : d.juego === 'quiz'
            ? total === 2
              ? `Respondiste bien ${mios} y ${otro.nombre}, ${r.tabla.find((t) => !t.yo)!.puntos}.`
              : `Respondiste bien ${mios}.`
            : r.motivo === 'tiempo'
              ? 'Se terminó el tiempo.'
              : gano
                ? 'Terminaste primero.'
                : `${ganador?.nombre ?? otro.nombre} terminó primero.`;
  const titulo = cortado
    ? 'Se cortó el reto'
    : empate
      ? '¡Empate!'
      : gano
        ? '¡Ganaste!'
        : total === 2 || r.puesto === null
          ? `Esta vez ganó ${ganador?.nombre ?? otro.nombre}`
          : `Saliste ${r.puesto}.º de ${total}`;
  const emoji = cortado ? '✋' : empate ? '🤝' : gano ? '🏆' : total > 2 && r.puesto === 2 ? '🥈' : total > 2 && r.puesto === 3 ? '🥉' : '💪';
  const revancha = d.rivales.filter((x) => x.conectado);
  const puntos = (n: number) => (d.juego === 'quiz' ? `${n} bien` : d.juego === 'scratch' ? `${n} ${n === 1 ? 'paso' : 'pasos'}` : '');

  return (
    <Centro>
      <motion.span className="text-7xl bajo:text-5xl" aria-hidden initial={{ scale: 0, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={MOVIMIENTO.rebote}>
        {emoji}
      </motion.span>
      <h1 className="text-4xl font-extrabold sm:text-5xl bajo:text-3xl">{titulo}</h1>
      <p className="text-lg text-muted-foreground sm:text-xl">{detalle}</p>
      {total > 2 && !cortado && (
        <ol className="flex w-full max-w-sm flex-col gap-1.5 text-left" aria-label="Cómo quedaron">
          {r.tabla.map((t) => (
            <li key={t.alumnoId} className={cn('flex items-center gap-3 rounded-2xl px-3 py-1.5', t.yo ? 'bg-pd-celeste-claro dark:bg-pd-celeste-oscuro/30' : 'bg-muted/60')}>
              <span className="w-6 text-center font-extrabold tabular-nums">{t.puesto}.º</span>
              <PinAvatar avatar={t.avatar} tamano={28} />
              <span className="min-w-0 flex-1 truncate font-bold">{t.yo ? 'Vos' : t.nombre}</span>
              <span className="text-sm text-muted-foreground">{t.fuera === 'abandono' ? 'abandonó' : t.fuera ? 'se desconectó' : puntos(t.puntos)}</span>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap justify-center gap-3">
        <Button size="lg" onClick={() => void enviar({ tipo: 'salir', retoId: d.id })}>
          Volver a la sala
        </Button>
        {!cortado && (
          <Button
            size="lg"
            variant="outline"
            disabled={revancha.length === 0}
            onClick={() => void enviar({ tipo: 'retar', alumnoIds: revancha.map((x) => x.alumnoId), juego: d.juego })}
          >
            <RotateCcw data-icon="inline-start" />
            Revancha
          </Button>
        )}
      </div>
    </Centro>
  );
}
