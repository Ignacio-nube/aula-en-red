import { AnimatePresence, motion } from 'motion/react';
import { Lock } from 'lucide-react';
import { NIVELES_SCRATCH, type InfoServidor } from '@aula/shared';
import { PinAvatar } from '@/components/pd/Pin';
import { MOVIMIENTO } from '@/lib/movimiento';
import { nombresCortos } from '@/lib/nombres';
import { cn } from '@/lib/utils';
import { Reproductor } from '../scratch/Reproductor';
import type { EstadoDe } from '../tipos';
import { EjemploBloques } from './Bloque';

export function PantallaNiveles({ estado, info }: { estado: EstadoDe<'niveles'>; recibido: number; info: InfoServidor | null }) {
  const v = estado.vista;
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={v.mostrando ? v.mostrando.url : v.explicando !== null ? `explicar-${v.explicando}` : 'camino'}
        className="flex h-full min-h-0 flex-col gap-[2vh]"
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0, transition: MOVIMIENTO.suave }}
        exit={{ opacity: 0, y: -30, transition: MOVIMIENTO.salida }}
      >
        {v.mostrando ? (
          <Reproductor autor={v.mostrando} detalle={`Nivel ${v.mostrando.nivel}: ${NIVELES_SCRATCH[v.mostrando.nivel - 1]!.titulo}`} />
        ) : v.explicando !== null ? (
          <Explicacion nivel={v.explicando} />
        ) : (
          <Camino estado={estado} info={info} />
        )}
      </motion.div>
    </AnimatePresence>
  );
}

function Explicacion({ nivel }: { nivel: number }) {
  const n = NIVELES_SCRATCH[nivel - 1]!;
  return (
    <div className="grid min-h-0 flex-1 grid-cols-2 items-center gap-[4vw]">
      <div className="flex flex-col gap-[2.5vh]">
        <p className="text-[clamp(1.4rem,2.2vw,2.8rem)] font-bold text-acento">Nivel {nivel}</p>
        <h1 className="text-[clamp(2.4rem,5vw,6rem)] leading-[1.05] font-extrabold text-balance">{n.titulo}</h1>
        <p className="text-[clamp(1.5rem,2.5vw,3.2rem)] leading-snug text-pretty">{n.idea}</p>
      </div>
      <div className="rounded-[2.5rem] bg-card px-[3vw] py-[5vh] text-[clamp(1.2rem,1.9vw,2.4rem)] shadow-[var(--pd-sombra-tarjeta)]">
        <EjemploBloques lineas={n.ejemplo} />
      </div>
    </div>
  );
}

/** Los niveles y quién está en cada uno. Sin puestos: no es una carrera. */
function Camino({ estado, info }: { estado: EstadoDe<'niveles'>; info: InfoServidor | null }) {
  const v = estado.vista;
  const conectados = v.alumnos.filter((a) => a.conectado);
  const cortos = nombresCortos(conectados.map((a) => ({ id: a.alumnoId, nombre: a.nombre })));
  const direccion = info?.url.replace(/^https?:\/\//, '') ?? '';
  return (
    <>
      <div className="flex items-baseline justify-between gap-[2vw]">
        <h1 className="text-[clamp(1.8rem,3.4vw,4rem)] font-extrabold">Niveles de Scratch</h1>
        {direccion && (
          <p className="text-[clamp(1rem,1.6vw,2rem)] font-semibold">
            Entrá a <span className="font-extrabold text-acento">{direccion}</span>
          </p>
        )}
      </div>
      <ol className="grid min-h-0 flex-1 grid-cols-5 grid-rows-2 gap-[1.2vw]">
        {NIVELES_SCRATCH.map((n, i) => {
          const cerrado = i + 1 > v.tope;
          return (
            <li
              key={i}
              className={cn(
                'flex min-h-0 flex-col gap-[1.2vh] overflow-hidden rounded-[1.75rem] p-[1.1vw]',
                cerrado ? 'bg-foreground/5 text-muted-foreground' : 'bg-card shadow-[var(--pd-sombra-tarjeta)]',
              )}
            >
              <div className="flex items-center gap-[0.7vw]">
                <span
                  className={cn(
                    'grid size-[clamp(2rem,2.6vw,3.2rem)] shrink-0 place-items-center rounded-full text-[clamp(1rem,1.4vw,1.8rem)] font-extrabold',
                    cerrado ? 'bg-foreground/10' : 'bg-pd-celeste-oscuro text-white',
                  )}
                >
                  {cerrado ? <Lock className="size-[45%]" aria-label="Cerrado" /> : i + 1}
                </span>
                <span className="text-[clamp(1rem,1.35vw,1.7rem)] leading-tight font-bold">{n.titulo}</span>
              </div>
              <ul className="flex min-h-0 flex-wrap content-start gap-[0.6vw]">
                {conectados
                  .filter((a) => a.actual === i + 1)
                  .map((a) => (
                    <motion.li key={a.alumnoId} layoutId={`alumno-${a.alumnoId}`} transition={MOVIMIENTO.suave} className="flex w-[clamp(4rem,5.4vw,7rem)] flex-col items-center">
                      <PinAvatar avatar={a.avatar} tamano={60} />
                      <span className="w-full truncate text-center text-[clamp(0.9rem,1.2vw,1.5rem)] font-semibold text-foreground">{cortos.get(a.alumnoId)}</span>
                    </motion.li>
                  ))}
              </ul>
            </li>
          );
        })}
      </ol>
    </>
  );
}
