import { useEffect, useState } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import { toast } from 'sonner';
import { NIVELES_SCRATCH } from '@aula/shared';
import { cn } from '@/lib/utils';
import { BarraEmpezar } from '@/routes/profe/clase/BarraEmpezar';
import { useProfe } from '@/routes/profe/contexto';
import type { PropsPreparar } from '../tipos';

export function PrepararNiveles({ comisionId, nombreComision }: PropsPreparar) {
  const { pedir, controlarActividad } = useProfe();
  const [tope, setTope] = useState(1);
  const [enviando, setEnviando] = useState(false);

  // Arranca con el que estaba abierto la última clase de esa comisión.
  useEffect(() => {
    if (!comisionId) return;
    let vigente = true;
    pedir<{ tope: number }>(`/scratch/niveles/tope/${comisionId}`)
      .then((r) => vigente && setTope(r.tope))
      .catch(() => {});
    return () => {
      vigente = false;
    };
  }, [comisionId, pedir]);

  const empezar = async () => {
    if (!comisionId) return;
    setEnviando(true);
    const r = await controlarActividad({ tipo: 'iniciar', actividad: 'niveles', comisionId: Number(comisionId), opciones: { tope } });
    setEnviando(false);
    if (!r.ok) toast.error(r.error);
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground">
        Cada uno avanza a su ritmo hasta el nivel que elijas, y sigue desde donde quedó la última vez. Durante la clase podés abrir más.
      </p>
      <ol role="radiogroup" aria-label="Abrir hasta el nivel" className="grid gap-2 sm:grid-cols-2">
        {NIVELES_SCRATCH.map((n, i) => {
          const abierto = i + 1 <= tope;
          return (
            <li key={i}>
              <button
                type="button"
                role="radio"
                aria-checked={i + 1 === tope}
                onClick={() => setTope(i + 1)}
                className={cn(
                  'flex h-full w-full items-center gap-3 rounded-2xl bg-card p-3 text-left ring-1 ring-border outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                  i + 1 === tope && 'ring-2 ring-pd-celeste',
                )}
              >
                <span className={cn('grid size-8 shrink-0 place-items-center rounded-full font-extrabold', abierto ? 'bg-pd-celeste-oscuro text-white' : 'bg-muted')}>{i + 1}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold">{n.titulo}</span>
                  <span className="text-sm text-muted-foreground">{n.idea}</span>
                </span>
                {abierto ? <LockOpen className="size-4 shrink-0 text-acento" aria-label="Abierto" /> : <Lock className="size-4 shrink-0 text-muted-foreground" aria-label="Cerrado" />}
              </button>
            </li>
          );
        })}
      </ol>
      <BarraEmpezar
        resumen={!comisionId ? 'Elegí la comisión arriba' : `Hasta el nivel ${tope}, comisión ${nombreComision ?? ''}`}
        falta={!comisionId}
        texto="Empezar los niveles"
        enviando={enviando}
        onEmpezar={() => void empezar()}
      />
    </div>
  );
}
