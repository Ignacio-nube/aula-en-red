import { useEffect, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { NOMBRE_RETO, type QuizResumen } from '@aula/shared';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useProfe } from '@/routes/profe/contexto';
import type { EstadoDe } from '../tipos';
import { nombres } from './Sala';

/** Los retos que se están jugando y de dónde salen las preguntas. Va adentro de las herramientas de la clase, debajo del interruptor. */
export function ControlRetos({ estado }: { estado: EstadoDe<'retos'>; recibido: number }) {
  const { controlarActividad } = useProfe();
  const enJuego = estado.vista.retos.filter((r) => r.fase !== 'fin');
  const cortar = async (retoId: number) => {
    const r = await controlarActividad({ tipo: 'accion', accion: { tipo: 'cortar', retoId } });
    if (!r.ok) toast.error(r.error);
  };
  return (
    <div className="flex flex-col gap-3">
      <ElegirQuizzes elegidos={estado.vista.quizIds ?? []} />
      {enJuego.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {estado.vista.jugados === 0 ? 'Todavía no se retó nadie.' : `Ya jugaron ${estado.vista.jugados}. Ahora no hay ninguno en curso.`}
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {enJuego.map((r) => (
            <li key={r.id} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{nombres(r.jugadores)}</span>
                <span className="text-muted-foreground">, {NOMBRE_RETO[r.juego].toLowerCase()}</span>
              </span>
              <Button variant="ghost" size="sm" aria-label={`Cortar el reto de ${nombres(r.jugadores)}`} onClick={() => void cortar(r.id)}>
                Cortar
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Qué quizzes se usan para los retos de quiz. Se recuerda por comisión. */
function ElegirQuizzes({ elegidos }: { elegidos: number[] }) {
  const { pedir, controlarActividad } = useProfe();
  const [abierto, setAbierto] = useState(false);
  const [quizzes, setQuizzes] = useState<QuizResumen[] | null>(null);

  useEffect(() => {
    let vigente = true;
    pedir<QuizResumen[]>('/quizzes')
      .then((q) => vigente && setQuizzes(q))
      .catch(() => vigente && setQuizzes([]));
    return () => {
      vigente = false;
    };
  }, [pedir]);

  // Solo cuentan los que todavía existen.
  const existentes = elegidos.filter((id) => quizzes?.some((q) => q.id === id));
  const alternar = async (id: number) => {
    const nuevos = existentes.includes(id) ? existentes.filter((x) => x !== id) : [...existentes, id];
    const r = await controlarActividad({ tipo: 'accion', accion: { tipo: 'quizzes', quizIds: nuevos } });
    if (!r.ok) toast.error(r.error);
  };

  const resumen =
    quizzes === null
      ? 'Cargando…'
      : quizzes.length === 0
        ? 'Todavía no armaste ningún quiz.'
        : existentes.length === 0
          ? 'Ninguno elegido: el reto de quiz está apagado.'
          : existentes.length === 1
            ? `De «${quizzes.find((q) => q.id === existentes[0])?.titulo}».`
            : `De ${existentes.length} quizzes.`;

  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-card p-3">
      <button
        type="button"
        className="flex items-center gap-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        aria-expanded={abierto}
        disabled={!quizzes?.length}
        onClick={() => setAbierto((a) => !a)}
      >
        <span className="min-w-0 flex-1 text-sm">
          <span className="font-bold">Preguntas del quiz.</span> <span className="text-muted-foreground">{resumen}</span>
        </span>
        {!!quizzes?.length && (
          <span className="flex items-center gap-1 text-sm font-semibold text-acento">
            Elegir <ChevronDown className={cn('size-4 transition-transform', abierto && 'rotate-180')} />
          </span>
        )}
      </button>
      {abierto && quizzes && (
        <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
          {quizzes.map((q) => {
            const marcado = existentes.includes(q.id);
            return (
              <li key={q.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={marcado}
                  onClick={() => void alternar(q.id)}
                  className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span className={cn('grid size-5 shrink-0 place-items-center rounded-md ring-2', marcado ? 'bg-acento text-white ring-acento' : 'ring-border')} aria-hidden>
                    {marcado && <Check className="size-3.5" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-semibold">{q.titulo}</span>
                  <span className="shrink-0 text-muted-foreground">{q.problemas > 0 ? 'Le faltan cosas' : `${q.cantidadPreguntas} preg.`}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
