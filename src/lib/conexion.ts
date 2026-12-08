import { useSyncExternalStore } from 'react';

/**
 * ¿Hay internet? Se actualiza solo cuando el dispositivo se conecta o se corta.
 *
 * Sin conexión, Firestore guarda en memoria lo que se envía y lo manda cuando
 * vuelve internet: la entrega no se pierde, pero tarda. Esto sirve para
 * avisarle al alumno qué está pasando en vez de dejarlo mirando "Enviando…".
 */
function suscribir(avisar: () => void) {
  window.addEventListener('online', avisar);
  window.addEventListener('offline', avisar);
  return () => {
    window.removeEventListener('online', avisar);
    window.removeEventListener('offline', avisar);
  };
}

export function useEnLinea(): boolean {
  return useSyncExternalStore(
    suscribir,
    () => navigator.onLine,
    () => true,
  );
}
