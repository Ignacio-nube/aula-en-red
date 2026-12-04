import { AnimatePresence, motion } from 'motion/react';
import { Check } from 'lucide-react';
import type { InfoServidor } from '@aula/shared';
import { PinAvatar } from '@/components/pd/Pin';
import { MOVIMIENTO } from '@/lib/movimiento';
import { cn } from '@/lib/utils';
import type { EstadoDe } from '../tipos';
import { Reproductor } from './Reproductor';

export function PantallaScratch({ estado }: { estado: EstadoDe<'scratch'>; recibido: number; info: InfoServidor | null }) {
  const v = estado.vista;
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={v.mostrando ? `entrega-${v.mostrando.url}` : 'entregas'}
        className="flex h-full min-h-0 flex-col gap-[2vh]"
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0, transition: MOVIMIENTO.suave }}
        exit={{ opacity: 0, y: -30, transition: MOVIMIENTO.salida }}
      >
        {v.mostrando ? <Reproductor autor={v.mostrando} detalle={v.titulo} /> : <Entregas estado={estado} />}
      </motion.div>
    </AnimatePresence>
  );
}

/** Mientras no se muestra ninguna: quién ya entregó. */
function Entregas({ estado }: { estado: EstadoDe<'scratch'> }) {
  const v = estado.vista;
  return (
    <>
      <div className="flex items-baseline justify-between gap-[2vw]">
        <h1 className="truncate text-[clamp(1.8rem,3.4vw,4rem)] font-extrabold">{v.titulo}</h1>
        <p className="shrink-0 text-[clamp(1.2rem,2vw,2.4rem)] font-bold tabular-nums">
          {v.entregaron}
          <span className="text-muted-foreground">/{v.total} entregaron</span>
        </p>
      </div>
      <ul className="grid min-h-0 flex-1 content-start gap-[1.5vw] overflow-hidden [grid-template-columns:repeat(auto-fill,minmax(clamp(9rem,13vw,16rem),1fr))]">
        {v.entregas.map((e, i) => {
          const entrego = e.entregadaEn !== null;
          return (
            <motion.li
              key={e.alumnoId}
              className={cn(
                'relative flex flex-col items-center gap-[1vh] rounded-[1.75rem] bg-card p-[1.2vw] shadow-[var(--pd-sombra-tarjeta)] transition-opacity',
                !entrego && 'opacity-45',
              )}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: entrego ? 1 : 0.45, scale: 1 }}
              transition={{ ...MOVIMIENTO.rebote, delay: i * 0.03 }}
            >
              <PinAvatar avatar={e.avatar} tamano={64} />
              <span className="w-full truncate text-center text-[clamp(1rem,1.4vw,1.7rem)] font-bold">{e.nombre}</span>
              {entrego && (
                <motion.span
                  className="absolute top-[1vh] right-[1vh] grid size-[clamp(1.6rem,2.2vw,2.6rem)] place-items-center rounded-full bg-pd-resp-d text-white"
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={MOVIMIENTO.rebote}
                >
                  <Check className="size-[60%]" strokeWidth={3} />
                </motion.span>
              )}
            </motion.li>
          );
        })}
      </ul>
    </>
  );
}
