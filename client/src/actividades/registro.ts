import { Blocks, HardDrive, Keyboard, Milestone, Swords, Vote } from 'lucide-react';
import type { EstadoActividad, TipoActividad } from '@aula/shared';
import { AlumnoMisiones } from './drive/Alumno';
import { ControlMisiones } from './drive/Control';
import { PantallaMisiones } from './drive/Pantalla';
import { PrepararMisiones } from './drive/Preparar';
import { AlumnoGaleria } from './galeria/Alumno';
import { ControlGaleria } from './galeria/Control';
import { PantallaGaleria } from './galeria/Pantalla';
import { PrepararGaleria } from './galeria/Preparar';
import { AlumnoNiveles } from './niveles/Alumno';
import { ControlNiveles } from './niveles/Control';
import { PantallaNiveles } from './niveles/Pantalla';
import { PrepararNiveles } from './niveles/Preparar';
import { AlumnoRetos } from './retos/Alumno';
import { ControlRetos } from './retos/Control';
import { PantallaRetos } from './retos/Pantalla';
import { AlumnoScratch } from './scratch/Alumno';
import { ControlScratch } from './scratch/Control';
import { PantallaScratch } from './scratch/Pantalla';
import { PrepararScratch } from './scratch/Preparar';
import { AlumnoTipeo } from './tipeo/Alumno';
import { ControlTipeo } from './tipeo/Control';
import { PantallaTipeo } from './tipeo/Pantalla';
import { PrepararTipeo } from './tipeo/Preparar';
import type { DefinicionActividad } from './tipos';

/** Para sumar una actividad: su carpeta en actividades/ y una entrada acá. */
export const ACTIVIDADES: { [T in TipoActividad]: DefinicionActividad<T> } = {
  tipeo: {
    nombre: 'Carrera de tipeo',
    descripcion: 'Todos tipean el mismo texto y en la pantalla grande se ve la carrera en vivo.',
    icono: Keyboard,
    paso3: '¿Con qué texto?',
    enCurso: (e) => e.vista.fase !== 'fin',
    Preparar: PrepararTipeo,
    Control: ControlTipeo,
    Alumno: AlumnoTipeo,
    Pantalla: PantallaTipeo,
  },
  drive: {
    nombre: 'Misiones en Drive',
    descripcion: 'Practican crear carpetas, subir y compartir archivos en un Drive simulado. Se tildan solas.',
    icono: HardDrive,
    paso3: '¿Qué misiones?',
    // Se puede salir en cualquier momento: lo que hicieron queda en su Drive.
    enCurso: () => false,
    Preparar: PrepararMisiones,
    Control: ControlMisiones,
    Alumno: AlumnoMisiones,
    Pantalla: PantallaMisiones,
  },
  galeria: {
    nombre: 'Votación de dibujos',
    descripcion: 'Mostrás los dibujos que subieron al Drive uno por uno y la clase los vota con caritas.',
    icono: Vote,
    paso3: '¿Qué dibujos?',
    enCurso: (e) => e.vista.fase !== 'podio',
    Preparar: PrepararGaleria,
    Control: ControlGaleria,
    Alumno: AlumnoGaleria,
    Pantalla: PantallaGaleria,
  },
  scratch: {
    nombre: 'Taller de Scratch',
    descripcion: 'Programan en Scratch, con un proyecto tuyo para arrancar o desde cero, y te entregan el .sb3.',
    icono: Blocks,
    paso3: '¿Con qué proyecto?',
    // Mientras dure el taller no se ofrece salir: perderían lo que no entregaron.
    enCurso: () => true,
    barraPropia: true,
    Preparar: PrepararScratch,
    Control: ControlScratch,
    Alumno: AlumnoScratch,
    Pantalla: PantallaScratch,
  },
  niveles: {
    nombre: 'Niveles de Scratch',
    descripcion: 'Aprenden Scratch desde cero, de a una idea por vez. Los pasos se tildan solos.',
    icono: Milestone,
    paso3: '¿Hasta qué nivel?',
    enCurso: () => true,
    barraPropia: true,
    Preparar: PrepararNiveles,
    Control: ControlNiveles,
    Alumno: AlumnoNiveles,
    Pantalla: PantallaNiveles,
  },
  retos: {
    nombre: 'Retos',
    descripcion: 'Se retan de a dos a una carrera de tipeo, un quiz o un nivel de Scratch.',
    icono: Swords,
    paso3: '',
    enCurso: () => true,
    barraPropia: true,
    deFondo: true,
    Preparar: () => null,
    Control: ControlRetos,
    Alumno: AlumnoRetos,
    Pantalla: PantallaRetos,
  },
};

/** La definición de la actividad de un estado, con los tipos ya acomodados. */
export function definicionDe(estado: EstadoActividad): DefinicionActividad<TipoActividad> {
  return ACTIVIDADES[estado.tipo] as DefinicionActividad<TipoActividad>;
}
