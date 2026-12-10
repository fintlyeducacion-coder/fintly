/**
 * errores.ts
 * Lectura de la colección 'errores' para el panel admin (la escribe
 * src/lib/registroErrores.ts desde el navegador de cada usuario).
 *
 * El mismo error suele repetirse en muchos navegadores: se agrupan por lugar
 * y mensaje para ver "qué falla y cuánto", no una lista interminable.
 * Se lee sólo cuando el admin abre la sección (no hay escucha en vivo): así
 * entrar al panel no gasta lecturas.
 */
import {
  collection, doc, Firestore, getDocs, limit, orderBy, query, writeBatch,
} from 'firebase/firestore';

export const ERRORES = 'errores';
/** Cuántos errores (los más nuevos) se leen como máximo al abrir la sección. */
export const MAXIMO_A_LEER = 300;

export interface ErrorRegistrado {
  id: string;
  mensaje: string;
  donde: string;
  rol: string;
  version: string;
  navegador: string;
  /** Milisegundos. 0 si todavía no tiene fecha (recién escrito). */
  cuando: number;
}

export interface GrupoDeErrores {
  clave: string;
  mensaje: string;
  donde: string;
  veces: number;
  primera: number;
  ultima: number;
  roles: string[];
  versiones: string[];
  dispositivos: string[];
  ids: string[];
}

/** "Chrome · Android", "Safari · iPhone"… a partir del navegador completo. */
export function navegadorCorto(ua: string): string {
  const sistema =
    /iPhone|iPod/.test(ua) ? 'iPhone' :
    /iPad/.test(ua) ? 'iPad' :
    /Android/.test(ua) ? 'Android' :
    /CrOS/.test(ua) ? 'Chromebook' :
    /Windows/.test(ua) ? 'Windows' :
    /Mac OS X|Macintosh/.test(ua) ? 'Mac' :
    /Linux/.test(ua) ? 'Linux' : 'otro';
  const navegador =
    /Edg\//.test(ua) ? 'Edge' :
    /OPR\/|Opera/.test(ua) ? 'Opera' :
    /SamsungBrowser/.test(ua) ? 'Samsung' :
    /Firefox|FxiOS/.test(ua) ? 'Firefox' :
    /Chrome|CriOS/.test(ua) ? 'Chrome' :
    /Safari/.test(ua) ? 'Safari' : 'otro';
  return `${navegador} · ${sistema}`;
}

/**
 * Errores que no son del campus: los tiran extensiones del navegador del
 * usuario (traductores, bloqueadores…) que corren dentro de la página.
 * No los podemos arreglar y sólo ensucian la lista.
 */
export function vieneDeUnaExtension(...rastros: unknown[]): boolean {
  return rastros.some(
    (r) => typeof r === 'string' && /(chrome|moz|safari(-web)?|ms-browser)-extension:\/\//.test(r),
  );
}

const sinRepetir = (lista: string[]) => [...new Set(lista)].sort();

/** Agrupa por lugar + mensaje. Primero el que pasó más recientemente. */
export function agruparErrores(lista: ErrorRegistrado[]): GrupoDeErrores[] {
  const grupos = new Map<string, ErrorRegistrado[]>();
  for (const e of lista) {
    const clave = `${e.donde}|${e.mensaje}`;
    grupos.set(clave, [...(grupos.get(clave) ?? []), e]);
  }
  return [...grupos.entries()]
    .map(([clave, es]) => {
      // Sin fecha = recién escrito: cuenta como "ahora".
      const fechas = es.map((e) => e.cuando || Date.now());
      return {
        clave,
        mensaje: es[0].mensaje,
        donde: es[0].donde,
        veces: es.length,
        primera: Math.min(...fechas),
        ultima: Math.max(...fechas),
        roles: sinRepetir(es.map((e) => e.rol)),
        versiones: sinRepetir(es.map((e) => e.version)),
        dispositivos: sinRepetir(es.map((e) => navegadorCorto(e.navegador))),
        ids: es.map((e) => e.id),
      };
    })
    .sort((a, b) => b.ultima - a.ultima || b.veces - a.veces);
}

/** Los errores más nuevos (hasta MAXIMO_A_LEER). Sólo el admin puede leerlos. */
export async function leerErrores(db: Firestore): Promise<{ errores: ErrorRegistrado[]; hayMas: boolean }> {
  const snap = await getDocs(query(collection(db, ERRORES), orderBy('cuando', 'desc'), limit(MAXIMO_A_LEER)));
  const errores = snap.docs.map((d) => {
    const x = d.data();
    return {
      id: d.id,
      mensaje: String(x.mensaje ?? ''),
      donde: String(x.donde ?? ''),
      rol: String(x.rol ?? ''),
      version: String(x.version ?? ''),
      navegador: String(x.navegador ?? ''),
      cuando: typeof x.cuando?.toMillis === 'function' ? x.cuando.toMillis() : 0,
    };
  });
  return { errores, hayMas: snap.size >= MAXIMO_A_LEER };
}

/** Borra los errores indicados (de a 400). Sólo el admin puede. */
export async function borrarErrores(db: Firestore, ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += 400) {
    const lote = writeBatch(db);
    ids.slice(i, i + 400).forEach((id) => lote.delete(doc(db, ERRORES, id)));
    await lote.commit();
  }
}
