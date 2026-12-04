import { useState } from 'react';
import { motion } from 'motion/react';
import { Check, Lightbulb } from 'lucide-react';
import type { PasoNivel } from '@aula/shared';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { TextoConBloques } from './Bloque';

/** Un paso con su tilde. El que toca ahora tiene una pista. */
export function Paso({ paso, hecho, actual }: { paso: PasoNivel; hecho: boolean; actual: boolean }) {
  const [pista, setPista] = useState(false);
  return (
    <li className="flex gap-2">
      <motion.span
        className={cn(
          'mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ring-2',
          hecho ? 'bg-[#188038] text-white ring-[#188038]' : actual ? 'text-transparent ring-pd-celeste-oscuro' : 'text-transparent ring-foreground/20',
        )}
        animate={hecho ? { scale: [1, 1.3, 1] } : { scale: 1 }}
        transition={{ duration: 0.35 }}
      >
        <Check className="size-3.5" strokeWidth={3} />
      </motion.span>
      <div className={cn('flex min-w-0 flex-col items-start gap-1 leading-relaxed', !hecho && !actual && 'text-muted-foreground')}>
        <p>
          <TextoConBloques texto={paso.texto} />
          <span className="sr-only">{hecho ? ' (hecho)' : ' (falta)'}</span>
        </p>
        {actual &&
          !hecho &&
          (pista ? (
            <p className="rounded-xl bg-muted px-2.5 py-2">
              <TextoConBloques texto={paso.pista} />
            </p>
          ) : (
            <Button variant="ghost" size="sm" className="-ml-2" onClick={() => setPista(true)}>
              <Lightbulb data-icon="inline-start" />
              Pista
            </Button>
          ))}
      </div>
    </li>
  );
}
