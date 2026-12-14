import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Blocks, Check, Keyboard, Puzzle, Swords, X, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { JUEGOS_RETO, MAX_RIVALES, NOMBRE_RETO, type EnvioRetos, type JuegoReto, type PersonaReto } from '@aula/shared';
import { PinAvatar } from '@/components/pd/Pin';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useCuentaAtras } from '@/lib/actividad';
import { emitirConAck } from '@/lib/juego';
import { vibrar } from '@/lib/movimiento';
import type { SocketAula } from '@/lib/socket';
import { cn } from '@/lib/utils';
import type { EstadoDe } from '../tipos';

const ICONO: Record<JuegoReto, LucideIcon> = { tipeo: Keyboard, quiz: Puzzle, scratch: Blocks };
const COMO_SE_GANA: Record<JuegoReto, string> = {
  tipeo: 'Gana el primero en terminar',
  quiz: 'Gana el que más responda bien',
  scratch: 'Gana el primero en completar los pasos',
};

const opcion =
  'flex w-full items-center gap-3 rounded-2xl bg-card p-3 text-left ring-1 ring-border outline-none transition-shadow hover:ring-2 hover:ring-pd-celeste focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50';

/** "Ana", "Ana y Beto", "Ana, Beto y Caro". */
export function nombres(personas: { nombre: string }[]): string {
  const n = personas.map((p) => p.nombre);
  return n.length <= 1 ? (n[0] ?? '') : `${n.slice(0, -1).join(', ')} y ${n.at(-1)}`;
}

export function BotonRetar({ onClick }: { onClick: () => void }) {
  return (
    <Button size="lg" className="rounded-full" onClick={onClick}>
      <Swords data-icon="inline-start" />
      Retar a alguien
    </Button>
  );
}

interface Props {
  estado: EstadoDe<'retos'>;
  recibido: number;
  socket: SocketAula | null;
  /** Está eligiendo a quién retar. */
  eligiendo: boolean;
  onCerrar: () => void;
}

/** Elegir a quién retar, esperar las respuestas y recibir retos: un solo cuadro, que va cambiando. */
export function DialogoRetos({ estado, recibido, socket, eligiendo, onCerrar }: Props) {
  const yo = estado.vista.yo;
  const [elegidos, setElegidos] = useState<PersonaReto[]>([]);
  const [paso, setPaso] = useState<'quienes' | 'juego'>('quienes');
  const [enviando, setEnviando] = useState(false);
  const cancele = useRef(false);
  const invitacion = yo?.invitacion ?? null;
  const esperando = yo?.esperando ?? null;
  const restante = useCuentaAtras((invitacion ?? esperando)?.restanteMs ?? null, recibido, 500);
  const segundos = Math.ceil((restante ?? 0) / 1000);

  useEffect(() => {
    if (invitacion) vibrar([40, 60, 40]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invitacion?.de.alumnoId]);

  // Dejó de esperar y no arrancó nada: nadie pudo, o el que retó lo canceló.
  const antes = useRef(esperando);
  useEffect(() => {
    const a = antes.current;
    const arranco = yo?.duelo && yo.duelo.fase !== 'fin';
    if (a && !esperando && !arranco && !cancele.current) {
      if (!a.organizo) toast.info(`${a.de.nombre} canceló el reto.`);
      else if (a.invitados.length === 1) toast.info(`${a.invitados[0]!.nombre} no puede ahora. Retá a otra persona.`);
      else toast.info('Nadie pudo ahora. Retá a otras personas.');
    }
    if (!esperando) cancele.current = false;
    antes.current = esperando;
  }, [esperando, yo?.duelo]);

  // Si alguno de los elegidos se fue o empezó a jugar con otro, sale de la lista.
  const libres = new Set(yo?.companeros.filter((c) => c.libre).map((c) => c.alumnoId));
  const vigentes = elegidos.filter((e) => libres.has(e.alumnoId));

  const cerrar = () => {
    setElegidos([]);
    setPaso('quienes');
    onCerrar();
  };
  const enviar = async (e: EnvioRetos) => {
    setEnviando(true);
    const r = await emitirConAck(socket, 'actividad:enviar', e);
    setEnviando(false);
    if (!r.ok) toast.error(r.error);
    return r.ok;
  };
  const cancelar = () => {
    cancele.current = true;
    void enviar({ tipo: 'cancelar' });
  };
  const alternar = (c: PersonaReto) =>
    setElegidos((l) => (l.some((x) => x.alumnoId === c.alumnoId) ? l.filter((x) => x.alumnoId !== c.alumnoId) : l.length >= MAX_RIVALES ? l : [...l, c]));

  const abierto = invitacion !== null || esperando !== null || eligiendo;
  const alCerrar = () => {
    if (invitacion) void enviar({ tipo: 'contestar', acepta: false });
    else if (esperando) cancelar();
    else cerrar();
  };

  return (
    <Dialog open={abierto} onOpenChange={(a) => !a && alCerrar()}>
      {/* Un clic afuera no rechaza ni cancela, y ningún botón arranca con el foco: si justo estaba escribiendo, un Enter no contesta por él. */}
      <DialogContent className="sm:max-w-md" showCloseButton={!invitacion && !esperando} onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => (invitacion || esperando) && e.preventDefault()}>
        {invitacion ? (
          <>
            <DialogHeader className="items-center text-center sm:text-center">
              <PinAvatar avatar={invitacion.de.avatar} tamano={72} />
              <DialogTitle className="text-2xl">{invitacion.de.nombre} te reta</DialogTitle>
              <DialogDescription className="text-base">
                {NOMBRE_RETO[invitacion.juego]}
                {invitacion.otros.length > 0 && <>, junto con {nombres(invitacion.otros)}</>}. {COMO_SE_GANA[invitacion.juego]}.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="sm:justify-center">
              <Button variant="outline" size="lg" disabled={enviando} onClick={() => void enviar({ tipo: 'contestar', acepta: false })}>
                Ahora no
              </Button>
              <Button size="lg" disabled={enviando} onClick={() => void enviar({ tipo: 'contestar', acepta: true }).then(() => cerrar())}>
                Aceptar ({segundos})
              </Button>
            </DialogFooter>
          </>
        ) : esperando ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-2xl">{esperando.organizo ? 'Esperando respuestas…' : `Aceptaste el reto de ${esperando.de.nombre}`}</DialogTitle>
              <DialogDescription className="text-base">
                {NOMBRE_RETO[esperando.juego]}. {esperando.organizo ? `Tienen ${segundos} segundos para aceptar.` : 'Arranca cuando contesten todos.'}
              </DialogDescription>
            </DialogHeader>
            <ul className="flex flex-col gap-2">
              {esperando.invitados.map((i) => (
                <li key={i.alumnoId} className="flex items-center gap-3 rounded-2xl bg-muted/60 px-3 py-2">
                  <PinAvatar avatar={i.avatar} tamano={32} />
                  <span className="min-w-0 flex-1 truncate font-bold">{i.nombre}</span>
                  {i.acepta === true ? (
                    <span className="flex items-center gap-1 text-sm font-semibold text-[#188038] dark:text-emerald-400">
                      <Check className="size-4" /> Acepta
                    </span>
                  ) : i.acepta === false ? (
                    <span className="flex items-center gap-1 text-sm text-muted-foreground">
                      <X className="size-4" /> No puede
                    </span>
                  ) : (
                    <span className="text-sm text-muted-foreground">Pensando…</span>
                  )}
                </li>
              ))}
            </ul>
            <DialogFooter>
              <Button variant="outline" disabled={enviando} onClick={cancelar}>
                {esperando.organizo ? 'Cancelar' : 'Me bajo'}
              </Button>
              {esperando.organizo && esperando.invitados.some((i) => i.acepta === true) && (
                <Button disabled={enviando} onClick={() => void enviar({ tipo: 'empezar' })}>
                  Empezar ya
                </Button>
              )}
            </DialogFooter>
          </>
        ) : paso === 'juego' && vigentes.length > 0 ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-2xl">¿A qué retás a {nombres(vigentes)}?</DialogTitle>
              <DialogDescription className="sr-only">Elegí el juego</DialogDescription>
            </DialogHeader>
            <ul className="flex flex-col gap-2">
              {JUEGOS_RETO.map((j) => {
                const Icono = ICONO[j];
                const falta = j === 'quiz' && !yo?.hayQuiz;
                return (
                  <li key={j}>
                    <button
                      type="button"
                      className={opcion}
                      disabled={enviando || falta}
                      onClick={() => void enviar({ tipo: 'retar', alumnoIds: vigentes.map((v) => v.alumnoId), juego: j }).then((ok) => ok && cerrar())}
                    >
                      <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-pd-celeste-claro text-acento dark:bg-pd-celeste-oscuro/30">
                        <Icono />
                      </span>
                      <span className="flex flex-col">
                        <span className="text-base font-bold">{NOMBRE_RETO[j]}</span>
                        <span className="text-sm text-muted-foreground">{falta ? 'El profe todavía no eligió preguntas' : COMO_SE_GANA[j]}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <Button variant="ghost" className="self-start" onClick={() => setPaso('quienes')}>
              <ArrowLeft data-icon="inline-start" />
              Cambiar a quién
            </Button>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-2xl">¿A quién querés retar?</DialogTitle>
              <DialogDescription>Podés elegir hasta {MAX_RIVALES}.</DialogDescription>
            </DialogHeader>
            {yo?.companeros.length ? (
              <ul className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto p-1">
                {yo.companeros.map((c) => {
                  const marcado = vigentes.some((v) => v.alumnoId === c.alumnoId);
                  const lleno = !marcado && vigentes.length >= MAX_RIVALES;
                  return (
                    <li key={c.alumnoId}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={marcado}
                        className={cn(opcion, marcado && 'bg-pd-celeste-claro ring-2 ring-pd-celeste dark:bg-pd-celeste-oscuro/30')}
                        disabled={!c.libre || lleno}
                        onClick={() => alternar(c)}
                      >
                        <span
                          className={cn('grid size-6 shrink-0 place-items-center rounded-md ring-2', marcado ? 'bg-acento text-white ring-acento' : 'ring-border')}
                          aria-hidden
                        >
                          {marcado && <Check className="size-4" />}
                        </span>
                        <PinAvatar avatar={c.avatar} tamano={36} />
                        <span className="min-w-0 flex-1 truncate text-base font-bold">{c.nombre}</span>
                        {!c.libre && <span className="text-sm text-muted-foreground">En otro reto</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-4 text-muted-foreground">Todavía no hay nadie más conectado. Apenas entre alguien, aparece acá.</p>
            )}
            <DialogFooter>
              <Button size="lg" disabled={vigentes.length === 0} onClick={() => setPaso('juego')}>
                {vigentes.length === 0 ? 'Elegí a alguien' : `Siguiente (${vigentes.length})`}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
