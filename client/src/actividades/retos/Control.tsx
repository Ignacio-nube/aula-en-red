import { toast } from 'sonner';
import { NOMBRE_RETO } from '@aula/shared';
import { Button } from '@/components/ui/button';
import { useProfe } from '@/routes/profe/contexto';
import type { EstadoDe } from '../tipos';

/** Los retos que se están jugando. Va adentro de las herramientas de la clase, debajo del interruptor. */
export function ControlRetos({ estado }: { estado: EstadoDe<'retos'>; recibido: number }) {
  const { controlarActividad } = useProfe();
  const enJuego = estado.vista.retos.filter((r) => r.fase !== 'fin');
  const cortar = async (retoId: number) => {
    const r = await controlarActividad({ tipo: 'accion', accion: { tipo: 'cortar', retoId } });
    if (!r.ok) toast.error(r.error);
  };
  if (enJuego.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {estado.vista.jugados === 0 ? 'Todavía no se retó nadie.' : `Ya jugaron ${estado.vista.jugados}. Ahora no hay ninguno en curso.`}
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-1">
      {enJuego.map((r) => (
        <li key={r.id} className="flex items-center gap-2 text-sm">
          <span className="min-w-0 flex-1">
            <span className="font-semibold">{r.jugadores.map((j) => j.nombre).join(' y ')}</span>
            <span className="text-muted-foreground">, {NOMBRE_RETO[r.juego].toLowerCase()}</span>
          </span>
          <Button variant="ghost" size="sm" aria-label={`Cortar el reto de ${r.jugadores.map((j) => j.nombre).join(' y ')}`} onClick={() => void cortar(r.id)}>
            Cortar
          </Button>
        </li>
      ))}
    </ul>
  );
}
