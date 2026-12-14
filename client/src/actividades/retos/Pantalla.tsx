import { AnimatePresence, motion } from 'motion/react';
import { NOMBRE_RETO, type InfoServidor } from '@aula/shared';
import { PinAvatar } from '@/components/pd/Pin';
import { MOVIMIENTO } from '@/lib/movimiento';
import { cn } from '@/lib/utils';
import { colorJugador, medalla } from './colores';
import type { EstadoDe } from '../tipos';

/** Los retos en vivo: quién juega contra quién y cómo vienen. Sin tabla de posiciones. */
export function PantallaRetos({ estado, info }: { estado: EstadoDe<'retos'>; recibido: number; info: InfoServidor | null }) {
  const { retos } = estado.vista;
  const direccion = info?.url.replace(/^https?:\/\//, '') ?? '';
  return (
    <div className="flex h-full min-h-0 flex-col gap-[3vh]">
      <div className="flex items-baseline justify-between gap-[2vw]">
        <h1 className="text-[clamp(1.8rem,3.4vw,4rem)] font-extrabold">Retos</h1>
        {direccion && (
          <p className="text-[clamp(1rem,1.6vw,2rem)] font-semibold">
            Entrá a <span className="font-extrabold text-acento">{direccion}</span>
          </p>
        )}
      </div>
      {retos.length === 0 ? (
        <div className="m-auto flex flex-col items-center gap-[2vh] text-center">
          <span className="text-[clamp(4rem,9vw,11rem)] leading-none" aria-hidden>
            ⚔️
          </span>
          <p className="text-[clamp(2rem,4.5vw,5.5rem)] font-extrabold">¿A quién vas a retar?</p>
          <p className="text-[clamp(1.2rem,2vw,2.4rem)] text-muted-foreground">Tocá «Retar a alguien» en tu compu</p>
        </div>
      ) : (
        <ul className={cn('grid min-h-0 flex-1 content-start gap-[1.5vw]', retos.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
          <AnimatePresence mode="popLayout">
            {retos.map((r) => (
              <motion.li
                key={r.id}
                layout
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={MOVIMIENTO.suave}
                className="flex flex-col gap-[1.4vh] rounded-[1.75rem] bg-card px-[1.8vw] py-[2vh] shadow-[var(--pd-sombra-tarjeta)]"
              >
                <p className="text-[clamp(0.9rem,1.2vw,1.5rem)] font-semibold text-muted-foreground">
                  {NOMBRE_RETO[r.juego]}
                  {r.fase === 'fin' && r.jugadores.filter((j) => j.puesto === 1).length > 1 && ': ¡empate!'}
                </p>
                {r.jugadores.map((j, i) => (
                  <div key={j.alumnoId} className="flex items-center gap-[1vw]">
                    <PinAvatar avatar={j.avatar} tamano={44} />
                    <span className={cn('w-[11vw] truncate text-[clamp(1.1rem,1.6vw,2rem)] font-bold', j.fuera && 'opacity-50')}>{j.nombre}</span>
                    <span className="h-[1.8vh] flex-1 overflow-hidden rounded-full bg-foreground/10">
                      <motion.span
                        className={cn('block h-full rounded-full', colorJugador(i), j.fuera && 'opacity-40')}
                        initial={false}
                        animate={{ width: `${j.avance * 100}%` }}
                        transition={MOVIMIENTO.suave}
                      />
                    </span>
                    <span className="w-[2.5vw] text-[clamp(1.4rem,2vw,2.4rem)]" aria-label={j.puesto ? `Puesto ${j.puesto}` : undefined}>
                      {medalla(j.puesto, r.jugadores.length)}
                    </span>
                  </div>
                ))}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </div>
  );
}
