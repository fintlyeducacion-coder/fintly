import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { sinDatosPersonales } from './privacidad';
import { vieneDeUnaExtension } from './errores';

/**
 * Registro de errores: lo que falla en el navegador de un alumno o docente
 * queda anotado en la colección 'errores' (sólo el admin la puede leer), así
 * nos enteramos aunque nadie nos avise.
 *
 * Cuidados:
 *  · Sólo con sesión iniciada (lo exige la regla de la base).
 *  · Como mucho 10 por sesión y sin repetir el mismo error: un error en bucle
 *    no llena la base ni genera gasto.
 *  · Se borran correos y datos que parecen correos del texto: son menores.
 *  · Si anotar el error falla, no pasa nada (nunca rompe la app ni se repite).
 *  · Los que vienen de extensiones del navegador no se anotan (no son nuestros).
 */
declare const __VERSION__: string;

const TOPE_POR_SESION = 10;
let enviados = 0;
const vistos = new Set<string>();
let rolActual = 'sin-rol';

export function fijarRolParaErrores(rol: string | undefined) {
  rolActual = (rol || 'sin-rol').slice(0, 20);
}

export function registrarError(error: unknown, donde: string, archivo?: string) {
  try {
    if (!auth.currentUser) return;
    if (vieneDeUnaExtension(archivo, error instanceof Error ? error.stack : undefined)) return;
    const crudo =
      error instanceof Error ? `${error.name}: ${error.message}` : typeof error === 'string' ? error : JSON.stringify(error);
    const mensaje = sinDatosPersonales(String(crudo)).slice(0, 1000);
    const lugar = sinDatosPersonales(donde).slice(0, 200);
    const clave = `${lugar}|${mensaje}`;
    if (enviados >= TOPE_POR_SESION || vistos.has(clave)) return;
    vistos.add(clave);
    enviados++;
    addDoc(collection(db, 'errores'), {
      mensaje,
      donde: lugar,
      rol: rolActual,
      version: typeof __VERSION__ === 'string' ? __VERSION__.slice(0, 40) : 'desconocida',
      navegador: navigator.userAgent.slice(0, 300),
      cuando: serverTimestamp(),
    }).catch(() => {});
  } catch {
    // Nunca dejar que anotar un error genere otro.
  }
}

/** Errores que nadie atrapó: los anota también. Llamar una vez al arrancar. */
export function escucharErroresGlobales() {
  window.addEventListener('error', (e) => registrarError(e.error ?? e.message, 'ventana', e.filename));
  window.addEventListener('unhandledrejection', (e) => registrarError(e.reason, 'promesa'));
}
