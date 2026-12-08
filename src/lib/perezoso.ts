import { lazy, type ComponentType } from 'react';

/**
 * Carga diferida de una pantalla, a prueba de publicaciones.
 *
 * Cada pantalla grande (panel admin, panel docente, clase…) se baja recién
 * cuando hace falta: el alumno no descarga el panel del admin.
 *
 * El riesgo de partir la app: un alumno abre el campus a las 10:00, a las 10:05
 * publicamos una versión nueva y a las 10:10 entra a una clase. Su página vieja
 * pide un pedazo que ya no existe en el servidor y la carga falla. En ese caso
 * recargamos la página UNA vez (trae la versión nueva). Si vuelve a fallar
 * (sin internet, por ejemplo), dejamos pasar el error para que lo muestre la
 * pantalla de error, sin quedar en un bucle de recargas.
 */
export const CLAVE_RECARGA = 'fintly-recarga-por-version';

export type Entorno = {
  almacen: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  recargar: () => void;
};

export function cargarConRecarga<M>(cargar: () => Promise<M>, entorno: Entorno): Promise<M> {
  return cargar().then(
    (modulo) => {
      entorno.almacen.removeItem(CLAVE_RECARGA);
      return modulo;
    },
    (error) => {
      if (!entorno.almacen.getItem(CLAVE_RECARGA)) {
        entorno.almacen.setItem(CLAVE_RECARGA, String(Date.now()));
        entorno.recargar();
        // No resuelve nunca: la página se está recargando.
        return new Promise<M>(() => {});
      }
      throw error;
    },
  );
}

export function perezoso<T extends ComponentType<any>>(cargar: () => Promise<{ default: T }>) {
  return lazy(() =>
    cargarConRecarga(cargar, {
      almacen: window.sessionStorage,
      recargar: () => window.location.reload(),
    }),
  );
}
