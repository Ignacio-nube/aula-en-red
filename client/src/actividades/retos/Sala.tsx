import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Blocks, Keyboard, Puzzle, Swords, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { JUEGOS_RETO, NOMBRE_RETO, type EnvioRetos, type JuegoReto, type PersonaReto } from '@aula/shared';
import { PinAvatar } from '@/components/pd/Pin';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useCuentaAtras } from '@/lib/actividad';
import { emitirConAck } from '@/lib/juego';
import { vibrar } from '@/lib/movimiento';
import type { SocketAula } from '@/lib/socket';
import type { EstadoDe } from '../tipos';

const ICONO: Record<JuegoReto, LucideIcon> = { tipeo: Keyboard, quiz: Puzzle, scratch: Blocks };
const COMO_SE_GANA: Record<JuegoReto, string> = {
  tipeo: 'Gana el primero en terminar',
  quiz: 'Preguntas de quizzes que ya jugaron',
  scratch: 'Gana el primero en completar los pasos',
};

const opcion =
  'flex w-full items-center gap-3 rounded-2xl bg-card p-3 text-left ring-1 ring-border outline-none transition-shadow hover:ring-2 hover:ring-pd-celeste focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50';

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

/** Elegir a quién retar, esperar la respuesta y recibir retos: un solo cuadro, que va cambiando. */
export function DialogoRetos({ estado, recibido, socket, eligiendo, onCerrar }: Props) {
  const yo = estado.vista.yo;
  const [persona, setPersona] = useState<PersonaReto | null>(null);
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

  // Dejó de esperar y no arrancó nada: el otro no pudo, o no contestó a tiempo.
  const antes = useRef(esperando);
  useEffect(() => {
    if (antes.current && !esperando && yo?.duelo?.fase !== 'cuenta' && yo?.duelo?.fase !== 'preparar' && yo?.duelo?.fase !== 'juego') {
      if (!cancele.current) toast.info(`${antes.current.a.nombre} no puede ahora. Retá a otra persona.`);
    }
    if (!esperando) cancele.current = false;
    antes.current = esperando;
  }, [esperando, yo?.duelo?.fase]);

  const cerrar = () => {
    setPersona(null);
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
                {NOMBRE_RETO[invitacion.juego]}. {COMO_SE_GANA[invitacion.juego]}.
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
            <DialogHeader className="items-center text-center sm:text-center">
              <PinAvatar avatar={esperando.a.avatar} tamano={72} />
              <DialogTitle className="text-2xl">Esperando a {esperando.a.nombre}…</DialogTitle>
              <DialogDescription className="text-base">
                {NOMBRE_RETO[esperando.juego]}. Tiene {segundos} segundos para aceptar.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="sm:justify-center">
              <Button variant="outline" disabled={enviando} onClick={cancelar}>
                Cancelar
              </Button>
            </DialogFooter>
          </>
        ) : persona ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-2xl">¿A qué retás a {persona.nombre}?</DialogTitle>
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
                      onClick={() => void enviar({ tipo: 'retar', alumnoId: persona.alumnoId, juego: j }).then((ok) => ok && cerrar())}
                    >
                      <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-pd-celeste-claro text-acento dark:bg-pd-celeste-oscuro/30">
                        <Icono />
                      </span>
                      <span className="flex flex-col">
                        <span className="text-base font-bold">{NOMBRE_RETO[j]}</span>
                        <span className="text-sm text-muted-foreground">{falta ? 'Todavía no jugaron ningún quiz en clase' : COMO_SE_GANA[j]}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <Button variant="ghost" className="self-start" onClick={() => setPersona(null)}>
              <ArrowLeft data-icon="inline-start" />
              Elegir a otra persona
            </Button>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-2xl">¿A quién querés retar?</DialogTitle>
              <DialogDescription className="sr-only">Tus compañeros conectados</DialogDescription>
            </DialogHeader>
            {yo?.companeros.length ? (
              <ul className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto p-1">
                {yo.companeros.map((c) => (
                  <li key={c.alumnoId}>
                    <button type="button" className={opcion} disabled={!c.libre} onClick={() => setPersona(c)}>
                      <PinAvatar avatar={c.avatar} tamano={36} />
                      <span className="min-w-0 flex-1 truncate text-base font-bold">{c.nombre}</span>
                      {!c.libre && <span className="text-sm text-muted-foreground">En otro reto</span>}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-muted-foreground">Todavía no hay nadie más conectado. Apenas entre alguien, aparece acá.</p>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
