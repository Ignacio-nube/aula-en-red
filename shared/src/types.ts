// Modelos compartidos entre cliente y servidor.

export type NivelPassword = 'debil' | 'media' | 'fuerte' | 'muy-fuerte';

export interface Comision {
  id: number;
  nombre: string;
  cantidadAlumnos: number;
}

/** Lo que ve cualquiera en la pantalla de ingreso: nunca incluye el hash. */
/** La sesión de un alumno dura esto desde que ingresa; después tiene que volver a poner su contraseña. */
export const DURACION_SESION_ALUMNO_MS = 2 * 60 * 60 * 1000;

export interface AlumnoPublico {
  id: number;
  comisionId: number;
  nombre: string;
  avatar: string;
  tienePassword: boolean;
  /** Cuenta de invitado: entra sin contraseña y empieza de cero cada día. */
  invitado: boolean;
}

export interface AlumnoConectado {
  id: number;
  comisionId: number;
  nombre: string;
  avatar: string;
}

/** comisionId → alumnos conectados ahora, en orden de llegada. */
export type Presencia = Record<number, AlumnoConectado[]>;

export interface ConfigPublica {
  nombreCurso: string;
  nivelMinimoPassword: NivelPassword;
  /** Ranking en la pantalla grande: todos o solo el top 3. */
  modoRanking: 'todos' | 'top3';
  /** Si al iniciar un quiz se suma bonus por racha de correctas. */
  bonusRacha: boolean;
}

/** Una dirección de la notebook en la red. */
export interface RedLocal {
  ip: string;
  /** Nombre del adaptador en Windows: «Wi-Fi», «Ethernet»… */
  nombre: string;
  /** VirtualBox, Hyper-V, VPN…: desde otra compu casi nunca anda. */
  virtual: boolean;
}

export interface InfoServidor extends ConfigPublica {
  /** URL principal para unirse, por ejemplo http://192.168.0.15:3000 */
  url: string;
  urls: string[];
  /** Las mismas, con el nombre del adaptador (WiFi, Ethernet…), para que el profe elija. */
  redes: RedLocal[];
  /** La que eligió el profe, o null si se elige sola. */
  ipElegida: string | null;
  /** QR de `url`, como data URL PNG generado localmente. */
  qr: string;
}

export interface SesionAlumno {
  token: string;
  alumno: AlumnoPublico;
}

export interface ApiError {
  error: string;
}
