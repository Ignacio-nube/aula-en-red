import { Fragment } from 'react';
import { Flag } from 'lucide-react';
import { CATEGORIAS_BLOQUE, partesDe, type CategoriaBloque } from '@aula/shared';
import { cn } from '@/lib/utils';

/** Un bloque de Scratch, con su color, para encontrarlo rápido en el editor. */
function Bloque({ categoria, texto, className }: { categoria: CategoriaBloque; texto: string; className?: string }) {
  const { color, letra } = CATEGORIAS_BLOQUE[categoria];
  const [antes, despues] = texto.split('🏳');
  return (
    <span className={cn('inline rounded-[0.4em] box-decoration-clone px-[0.45em] py-[0.15em] font-semibold', className)} style={{ background: color, color: letra }}>
      {antes}
      {despues !== undefined && (
        <>
          <Flag className="inline size-[1em] -translate-y-[0.1em] fill-[#188038] text-[#188038]" aria-label="bandera verde" />
          {despues}
        </>
      )}
    </span>
  );
}

/** Texto con bloques adentro: "Arrastrá [m:mover 10 pasos]". */
export function TextoConBloques({ texto }: { texto: string }) {
  return (
    <>
      {partesDe(texto).map((p, i) => (p.tipo === 'texto' ? <Fragment key={i}>{p.texto}</Fragment> : <Bloque key={i} categoria={p.categoria} texto={p.texto} />))}
    </>
  );
}

/** Cómo queda armado el programa, un bloque por renglón. */
export function EjemploBloques({ lineas }: { lineas: string[] }) {
  return (
    <div className="flex flex-col items-start gap-[0.25em]">
      {lineas.map((linea, i) => {
        const adentro = /^>*/.exec(linea)![0].length;
        const p = partesDe(linea.slice(adentro))[0];
        if (p?.tipo !== 'bloque') return null;
        return (
          <span key={i} style={{ marginLeft: `${adentro * 1.2}em` }}>
            <Bloque categoria={p.categoria} texto={p.texto} className="inline-block px-[0.7em] py-[0.35em]" />
          </span>
        );
      })}
    </div>
  );
}
