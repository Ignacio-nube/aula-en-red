import { useEffect, useRef, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { PinAvatar } from '@/components/pd/Pin';
import { Spinner } from '@/components/ui/spinner';
import { URL_REPRODUCTOR, useEditorScratch, type VmScratch } from './editor';

const arrancar = (vm: VmScratch) => {
  vm.start();
  vm.greenFlag();
};

/** Alto de la barra de la bandera verde del reproductor (no escala con el escenario). */
const BARRA_REPRODUCTOR = 48;

/** El tamaño más grande que entra: escenario 4:3 más la barra de arriba. */
function useTamanoReproductor() {
  const caja = useRef<HTMLDivElement>(null);
  const [tamano, setTamano] = useState<{ ancho: number; alto: number } | null>(null);
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const medir = () => {
      const ancho = Math.floor(Math.min(el.clientWidth, ((el.clientHeight - BARRA_REPRODUCTOR) * 4) / 3));
      setTamano({ ancho, alto: Math.floor((ancho * 3) / 4) + BARRA_REPRODUCTOR });
    };
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return { caja, tamano };
}

/** El proyecto de un alumno en la pantalla grande, arrancado con la bandera verde. */
export function Reproductor({ autor: m, detalle }: { autor: { nombre: string; avatar: string; url: string }; detalle: string }) {
  const { iframe, estado: reproductor } = useEditorScratch(m.url, arrancar);
  const { caja, tamano } = useTamanoReproductor();
  return (
    <>
      <div className="flex items-center justify-between gap-[2vw]">
        <div className="flex min-w-0 items-center gap-[1vw]">
          <PinAvatar avatar={m.avatar} tamano={72} />
          <h1 className="truncate text-[clamp(1.8rem,3.4vw,4rem)] font-extrabold">{m.nombre}</h1>
        </div>
        <p className="shrink-0 truncate text-[clamp(1.1rem,1.8vw,2.2rem)] font-semibold text-muted-foreground">{detalle}</p>
      </div>
      <div ref={caja} className="relative min-h-0 flex-1">
        <div className="absolute inset-0 grid place-items-center">
          <div
            className="overflow-hidden rounded-[1.75rem] bg-black shadow-[var(--pd-sombra-flotante)]"
            style={tamano ? { width: tamano.ancho, height: tamano.alto } : { width: '100%', height: '100%' }}
          >
            <iframe ref={iframe} src={URL_REPRODUCTOR} title={`Proyecto de ${m.nombre}`} className="size-full border-0" />
          </div>
        </div>
        {reproductor.fase !== 'listo' && (
          <div className="absolute inset-0 grid place-items-center">
            <p className="flex items-center gap-3 rounded-full bg-card px-6 py-3 text-[clamp(1.1rem,1.6vw,2rem)] font-semibold shadow-[var(--pd-sombra-flotante)]">
              {reproductor.fase === 'cargando' ? <Spinner /> : <CircleAlert className="text-destructive" />}
              {reproductor.fase === 'cargando' ? 'Abriendo el proyecto…' : reproductor.mensaje}
            </p>
          </div>
        )}
      </div>
    </>
  );
}
