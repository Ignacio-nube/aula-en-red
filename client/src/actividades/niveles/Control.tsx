import { useEffect, useState } from 'react';
import { Check, CheckCheck, Download, Ellipsis, EyeOff, Lock, LockOpen, MonitorPlay, MonitorUp, Presentation, RotateCcw, Star, X } from 'lucide-react';
import { toast } from 'sonner';
import { NIVELES_SCRATCH, type AccionNiveles, type FilaNiveles } from '@aula/shared';
import { PinAvatar } from '@/components/pd/Pin';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { CLAVES, leer } from '@/lib/almacen';
import { cn } from '@/lib/utils';
import { Confirmar, type PedidoConfirmacion } from '@/routes/profe/Confirmar';
import { useProfe } from '@/routes/profe/contexto';
import type { EstadoDe } from '../tipos';

/** Cuánto sin avanzar se considera trabado. */
const TRABADO_MS = 5 * 60_000;

/** Se vuelve a dibujar cada tanto, para que corran los minutos. */
function useAhora(cadaMs: number): number {
  const [ahora, setAhora] = useState(() => performance.now());
  useEffect(() => {
    const id = setInterval(() => setAhora(performance.now()), cadaMs);
    return () => clearInterval(id);
  }, [cadaMs]);
  return ahora;
}

export function ControlNiveles({ estado, recibido }: { estado: EstadoDe<'niveles'>; recibido: number }) {
  const { controlarActividad, manos } = useProfe();
  const token = leer(CLAVES.tokenProfe) ?? '';
  const v = estado.vista;
  const ahora = useAhora(15_000);
  const [ocupado, setOcupado] = useState(false);
  const [confirmacion, setConfirmacion] = useState<PedidoConfirmacion | null>(null);

  const accion = async (a: AccionNiveles) => {
    setOcupado(true);
    const r = await controlarActividad({ tipo: 'accion', accion: a });
    setOcupado(false);
    if (!r.ok) toast.error(r.error);
  };
  const terminar = () =>
    setConfirmacion({
      titulo: '¿Terminar por hoy?',
      descripcion: 'El avance de cada uno queda guardado. La próxima clase siguen desde donde quedaron.',
      accion: 'Terminar',
      onConfirmar: () =>
        void controlarActividad({ tipo: 'cerrar' }).then((r) => {
          if (!r.ok) toast.error(r.error);
        }),
    });
  const reiniciar = (a: FilaNiveles) =>
    setConfirmacion({
      titulo: `¿Reiniciar el nivel ${a.actual} de ${a.nombre}?`,
      descripcion: 'Se borra lo que hizo en ese nivel y arranca de nuevo. Los otros niveles no cambian.',
      accion: 'Reiniciar',
      destructiva: true,
      onConfirmar: () => void accion({ tipo: 'reiniciar', alumnoId: a.alumnoId }),
    });

  const situacion = (a: FilaNiveles) => {
    if (!a.conectado) return null;
    if (a.niveles.every((n) => n?.completo)) return <Badge variant="secondary">Terminó todo</Badge>;
    if (a.niveles[a.actual - 1]?.completo) {
      // Si el que sigue ya lo empezó, no espera nada: volvió a mirar uno anterior.
      return a.actual >= v.tope && !a.niveles[a.actual] ? <Badge variant="secondary">Esperando el nivel {a.actual + 1}</Badge> : null;
    }
    const quieto = a.quietoMs === null ? 0 : a.quietoMs + Math.max(0, ahora - recibido);
    return quieto >= TRABADO_MS ? <Badge variant="destructive">Trabado hace {Math.floor(quieto / 60_000)} min</Badge> : null;
  };

  return (
    <Card>
      <CardHeader>
        <CardDescription className="flex flex-wrap items-center gap-2">
          <Badge>En curso</Badge>
          Niveles de Scratch, comisión {estado.comisionNombre}
        </CardDescription>
        <CardTitle className="text-2xl">
          Abierto hasta el nivel {v.tope}: {NIVELES_SCRATCH[v.tope - 1]!.titulo}
        </CardTitle>
        <CardAction>
          <Button variant="ghost" size="sm" onClick={() => window.open('/pantalla', 'aula-pantalla')}>
            <MonitorPlay data-icon="inline-start" />
            Pantalla grande
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          {v.tope < NIVELES_SCRATCH.length && (
            <Button disabled={ocupado} onClick={() => void accion({ tipo: 'tope', nivel: v.tope + 1 })}>
              <LockOpen data-icon="inline-start" />
              Abrir el nivel {v.tope + 1}
            </Button>
          )}
          {v.tope > 1 && (
            <Button variant="outline" disabled={ocupado} onClick={() => void accion({ tipo: 'tope', nivel: v.tope - 1 })}>
              <Lock data-icon="inline-start" />
              Cerrar el {v.tope}
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" disabled={ocupado}>
                <Presentation data-icon="inline-start" />
                Explicar un nivel
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {NIVELES_SCRATCH.map((n, i) => (
                <DropdownMenuItem key={i} onSelect={() => void accion({ tipo: 'explicar', nivel: i + 1 })}>
                  {i + 1}. {n.titulo}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {(v.explicando !== null || v.mostrando) && (
            <Button variant="secondary" disabled={ocupado} onClick={() => void accion({ tipo: 'explicar', nivel: null })}>
              <EyeOff data-icon="inline-start" />
              {v.mostrando ? `Sacar el proyecto de ${v.mostrando.nombre}` : `Sacar la explicación del nivel ${v.explicando}`}
            </Button>
          )}
        </div>

        {v.alumnos.length === 0 ? (
          <p className="text-muted-foreground">Esta comisión no tiene alumnos.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-1 pr-3 font-medium">Alumno</th>
                  {NIVELES_SCRATCH.map((n, i) => (
                    <th key={i} className={cn('hidden w-10 px-1 py-1 text-center font-medium md:table-cell', i + 1 > v.tope && 'opacity-50')} title={n.titulo}>
                      {i + 1}
                    </th>
                  ))}
                  <th className="hidden py-1 pl-3 font-medium md:table-cell">Cómo viene</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {v.alumnos.map((a) => (
                  <tr key={a.alumnoId} className={cn('odd:bg-muted/50', !a.conectado && 'opacity-50')}>
                    <td className="rounded-l-xl py-1.5 pr-3 pl-2">
                      <span className="flex items-center gap-2">
                        <PinAvatar avatar={a.avatar} tamano={26} />
                        <span className="flex min-w-0 flex-col items-start">
                          <span className="font-semibold">{a.nombre}</span>
                          {/* En el celu no entran las diez columnas: alcanza con dónde está y cómo viene. */}
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground md:hidden">
                            Nivel {a.actual}: {a.niveles[a.actual - 1]?.hechos.filter(Boolean).length ?? 0} de {NIVELES_SCRATCH[a.actual - 1]!.pasos.length}
                            {situacion(a)}
                          </span>
                        </span>
                        {manos.some((m) => m.alumnoId === a.alumnoId) && (
                          <span role="img" aria-label="Pide ayuda" title="Pide ayuda">
                            ✋
                          </span>
                        )}
                      </span>
                    </td>
                    {a.niveles.map((n, i) => (
                      <td key={i} className="hidden px-1 text-center md:table-cell">
                        <span className={cn('mx-auto grid h-7 min-w-7 place-items-center rounded-lg px-1', a.actual === i + 1 && 'ring-2 ring-pd-celeste')}>
                          {n?.desafio ? (
                            <Star className="size-5 fill-amber-400 text-amber-500" aria-label="Hecho, con desafío" />
                          ) : n?.completo ? (
                            <Check className="size-5 text-bien-texto" strokeWidth={3} aria-label="Hecho" />
                          ) : n ? (
                            <span className="font-semibold tabular-nums">
                              {n.hechos.filter(Boolean).length}/{n.hechos.length}
                            </span>
                          ) : (
                            <span className="size-1.5 rounded-full bg-foreground/20" aria-label="Sin empezar" />
                          )}
                        </span>
                      </td>
                    ))}
                    <td className="hidden pl-3 whitespace-nowrap md:table-cell">{situacion(a)}</td>
                    <td className="rounded-r-xl pr-1 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`Más opciones para ${a.nombre}`}>
                            <Ellipsis />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem disabled={!a.tieneProyecto} onSelect={() => void accion({ tipo: 'mostrar', alumnoId: a.alumnoId })}>
                            <MonitorUp /> Mostrar en la pantalla grande
                          </DropdownMenuItem>
                          <DropdownMenuItem disabled={!a.tieneProyecto} asChild>
                            <a href={`/api/scratch/niveles/${a.alumnoId}/descargar?t=${encodeURIComponent(token)}`} download>
                              <Download /> Descargar su proyecto
                            </a>
                          </DropdownMenuItem>
                          <DropdownMenuItem disabled={a.niveles[a.actual - 1]?.completo} onSelect={() => void accion({ tipo: 'aprobar', alumnoId: a.alumnoId })}>
                            <CheckCheck /> Dar por hecho el nivel {a.actual}
                          </DropdownMenuItem>
                          <DropdownMenuItem variant="destructive" onSelect={() => reiniciar(a)}>
                            <RotateCcw /> Reiniciar el nivel {a.actual}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>

      <CardFooter className="justify-end border-t-0 bg-transparent">
        <Button variant="ghost" onClick={terminar}>
          <X data-icon="inline-start" />
          Terminar por hoy
        </Button>
      </CardFooter>
      <Confirmar pedido={confirmacion} onCerrar={() => setConfirmacion(null)} />
    </Card>
  );
}
