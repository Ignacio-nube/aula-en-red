// Mira lo que el alumno arma y hace correr en el editor de Scratch.
import { guionDe, leerProyecto, type BloqueVm, type Guion, type ObjetoVm, type ProyectoLeido } from '@aula/shared';
import type { VmScratch } from '../scratch/editor';

/** Lo que usamos de los personajes de la VM. */
interface TargetVm {
  isOriginal: boolean;
  isStage: boolean;
  getName(): string;
  getCostumes(): unknown[];
  variables: Record<string, { name: string; type: string }>;
  blocks: { _blocks: Record<string, BloqueVm> };
}

/** Un programa que acaba de arrancar. `porEvento`: con la bandera, una tecla o un clic, no tocando los bloques. */
export interface Corrio {
  guion: Guion;
  porEvento: boolean;
}

type PushThread = (id: string, target: TargetVm, opciones?: { stackClick?: boolean; updateMonitor?: boolean }) => unknown;

function objetoDe(t: TargetVm): ObjetoVm {
  return {
    nombre: t.getName(),
    escenario: t.isStage,
    disfraces: t.getCostumes().length,
    variables: Object.values(t.variables)
      .filter((v) => v.type === '')
      .map((v) => v.name),
    bloques: t.blocks._blocks,
  };
}

export function proyectoDe(vm: VmScratch): ProyectoLeido {
  return leerProyecto((vm.runtime.targets as TargetVm[]).filter((t) => t.isOriginal).map(objetoDe));
}

/**
 * Avisa cada vez que arranca un programa, de cualquier personaje. La VM no tiene un evento para eso (el de
 * "brillar" solo avisa del personaje que se está editando), así que se mira cuando crea el hilo.
 */
function alCorrer(vm: VmScratch, aviso: (corrio: Corrio) => void): () => void {
  const runtime = vm.runtime as unknown as { _pushThread: PushThread };
  const original = runtime._pushThread;
  const propio: PushThread = function (this: unknown, id, target, opciones) {
    const hilo = original.call(this, id, target, opciones);
    // Un bloque tocado en la paleta también corre, pero no está en el programa: no cuenta.
    if (!opciones?.updateMonitor && target.blocks._blocks[id]) {
      try {
        aviso({ guion: guionDe(objetoDe(target), id), porEvento: !opciones?.stackClick });
      } catch (e) {
        console.error('No se pudo revisar el programa:', e);
      }
    }
    return hilo;
  };
  runtime._pushThread = propio;
  return () => {
    if (runtime._pushThread === propio) runtime._pushThread = original;
  };
}

/** Avisa cuando cambia el proyecto (sin argumento) y cuando arranca un programa. Devuelve cómo dejar de mirar. */
export function vigilar(vm: VmScratch, revisar: (corrio?: Corrio) => void): () => void {
  let espera: ReturnType<typeof setTimeout> | undefined;
  const alCambiar = () => {
    clearTimeout(espera);
    espera = setTimeout(() => revisar(), 200);
  };
  // La carga misma avisa un cambio: se empieza a escuchar un rato después.
  const t = setTimeout(() => vm.on('PROJECT_CHANGED', alCambiar), 500);
  const soltar = alCorrer(vm, revisar);
  return () => {
    clearTimeout(t);
    clearTimeout(espera);
    vm.off('PROJECT_CHANGED', alCambiar);
    soltar();
  };
}
