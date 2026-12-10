/**
 * resguardo.ts
 * Que nunca se pierda una clase (ni las entregas que se borran con ella).
 *
 *  · versiones/  — antes de pisar una clase (editarla, volver a publicarla,
 *    moverla) se guarda cómo estaba. Se leen sólo al abrir "Versiones" de una
 *    clase. Firebase las borra solas a los 6 meses (política TTL en 'venceEn').
 *  · papelera/   — borrar ya no borra: copia a la papelera y recién ahí saca
 *    el original, en el MISMO lote (o pasan las dos cosas o ninguna). Todo lo
 *    de un mismo borrado comparte 'grupo' y se restaura junto. Firebase las
 *    borra solas a los 30 días ('venceEn').
 *
 * Nada de esto se lee al entrar al panel: no suma lecturas al uso normal.
 * Sólo el admin lee y escribe estas colecciones (firestore.rules).
 */
import {
  collection, doc, Firestore, getDoc, getDocs, limit, orderBy, query,
  serverTimestamp, Timestamp, where, writeBatch, WriteBatch,
} from 'firebase/firestore';
import type { ClassItem } from '../types';

export const VERSIONES = 'versiones';
export const PAPELERA = 'papelera';
export const DIAS_VERSIONES = 180;
export const DIAS_PAPELERA = 30;
const DIA = 24 * 60 * 60 * 1000;

const vence = (dias: number) => Timestamp.fromMillis(Date.now() + dias * DIA);
const enMilis = (t: unknown) =>
  t && typeof (t as Timestamp).toMillis === 'function' ? (t as Timestamp).toMillis() : 0;

// ── Versiones ───────────────────────────────────────────────────

export interface Version {
  id: string;
  claseId: string;
  datos: ClassItem;
  motivo: string;
  /** Milisegundos (0 si recién se escribió). */
  guardadoEn: number;
}

/** Iguales para el resguardo: mismo contenido, sin importar el orden de los campos. */
export function mismosDatos(a: object, b: object): boolean {
  const ordenado = (o: object): unknown =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).sort(([x], [y]) => x.localeCompare(y)));
  return JSON.stringify(ordenado(a)) === JSON.stringify(ordenado(b));
}

/** Anota, dentro del lote, cómo estaba la clase antes de pisarla. */
export function anotarVersion(lote: WriteBatch, db: Firestore, claseId: string, datos: object, motivo: string) {
  lote.set(doc(collection(db, VERSIONES)), {
    claseId, datos, motivo, guardadoEn: serverTimestamp(), venceEn: vence(DIAS_VERSIONES),
  });
}

/**
 * Guarda una clase en 'classes/{id}' dejando antes la versión anterior.
 * Si se movió de lugar (otro nivel/módulo/clase), 'idsViejos' se borran y su
 * contenido queda como versión de la clase en su lugar nuevo. Todo en un lote.
 */
export async function guardarClaseConVersion(
  db: Firestore, id: string, datos: object, motivo: string, idsViejos: string[] = [],
): Promise<void> {
  const viejos = [...new Set(idsViejos.filter((v) => v && v !== id))];
  const [actual, ...anteriores] = await Promise.all([id, ...viejos].map((x) => getDoc(doc(db, 'classes', x))));
  const lote = writeBatch(db);
  if (actual.exists() && !mismosDatos(actual.data(), datos)) anotarVersion(lote, db, id, actual.data(), motivo);
  anteriores.forEach((snap, i) => {
    if (!snap.exists()) return;
    anotarVersion(lote, db, id, snap.data(), 'movida de lugar');
    lote.delete(doc(db, 'classes', viejos[i]));
  });
  lote.set(doc(db, 'classes', id), datos);
  await lote.commit();
}

/** Las versiones guardadas de una clase, la más nueva primero. */
export async function leerVersiones(db: Firestore, claseId: string): Promise<Version[]> {
  // Sólo filtro por clase (sin orden en la consulta: no necesita índice compuesto).
  const snap = await getDocs(query(collection(db, VERSIONES), where('claseId', '==', claseId)));
  return snap.docs
    .map((d) => {
      const x = d.data();
      return { id: d.id, claseId: x.claseId, datos: x.datos as ClassItem, motivo: String(x.motivo ?? ''), guardadoEn: enMilis(x.guardadoEn) };
    })
    .sort((a, b) => (b.guardadoEn || Infinity) - (a.guardadoEn || Infinity));
}

/** Qué cambia entre dos versiones de una clase, en palabras. */
export function queCambio(antes: Partial<ClassItem>, despues: Partial<ClassItem>): string[] {
  const campos: [keyof ClassItem, string][] = [
    ['title', 'título'], ['text', 'texto'], ['lecturaId', 'lectura'], ['presentacionId', 'presentación'],
    ['slidesUrl', 'presentación (link)'], ['videoId', 'video'], ['actTitle', 'actividad'], ['actDesc', 'consigna'],
    ['unlockAt', 'fecha de apertura'], ['deadline', 'fecha de entrega'],
  ];
  return campos.filter(([k]) => (antes[k] ?? '') !== (despues[k] ?? '')).map(([, nombre]) => nombre);
}

// ── Papelera ────────────────────────────────────────────────────

export interface GrupoDePapelera {
  grupo: string;
  descripcion: string;
  borradoEn: number;
  /** Cuántas cosas se borraron juntas (clases, entregas, textos…). */
  cantidad: number;
  porColeccion: Record<string, number>;
}

/**
 * Un borrado que se puede deshacer. Se arma con borrar()/cambiar() y se
 * aplica con confirmar(). Cada cosa va a la papelera en el MISMO lote en que
 * se saca el original: nunca queda algo borrado sin su copia.
 */
export function nuevoBorrado(db: Firestore, descripcion: string) {
  const grupo = doc(collection(db, PAPELERA)).id;
  const operaciones: ((lote: WriteBatch, cuando: Timestamp) => void)[] = [];
  const copia = (lote: WriteBatch, cuando: Timestamp, coleccion: string, docId: string, datos: object, modo: 'doc' | 'merge') =>
    lote.set(doc(collection(db, PAPELERA)), {
      grupo, descripcion, coleccion, docId, datos, modo, borradoEn: cuando, venceEn: vence(DIAS_PAPELERA),
    });
  return {
    grupo,
    get cantidad() { return operaciones.length; },
    /** Borra 'coleccion/docId' guardando 'datos' (lo que tenía) en la papelera. */
    borrar(coleccion: string, docId: string, datos: object) {
      operaciones.push((lote, cuando) => {
        copia(lote, cuando, coleccion, docId, datos, 'doc');
        lote.delete(doc(db, coleccion, docId));
      });
    },
    /** Cambia campos de un documento guardando cómo estaban ('antes'). */
    cambiar(coleccion: string, docId: string, antes: object, despues: object) {
      operaciones.push((lote, cuando) => {
        copia(lote, cuando, coleccion, docId, antes, 'merge');
        lote.set(doc(db, coleccion, docId), despues, { merge: true });
      });
    },
    async confirmar() {
      const cuando = Timestamp.now();
      // 2 escrituras por operación: de a 200 queda en 400 por lote (máx. 500).
      for (let i = 0; i < operaciones.length; i += 200) {
        const lote = writeBatch(db);
        operaciones.slice(i, i + 200).forEach((op) => op(lote, cuando));
        await lote.commit();
      }
    },
  };
}

/** Borra con papelera los documentos que existan de la lista (los que no, se ignoran). */
export async function borrarSiExisten(
  db: Firestore, borrado: ReturnType<typeof nuevoBorrado>, coleccion: string, ids: string[],
): Promise<void> {
  const unicos = [...new Set(ids.filter(Boolean))];
  const snaps = await Promise.all(unicos.map((id) => getDoc(doc(db, coleccion, id))));
  snaps.forEach((s) => { if (s.exists()) borrado.borrar(coleccion, s.id, s.data()); });
}

/** Lo que hay en la papelera, agrupado por borrado. El más nuevo primero. */
export async function leerPapelera(db: Firestore): Promise<GrupoDePapelera[]> {
  const snap = await getDocs(query(collection(db, PAPELERA), orderBy('borradoEn', 'desc'), limit(2000)));
  const grupos = new Map<string, GrupoDePapelera>();
  for (const d of snap.docs) {
    const x = d.data();
    const g = grupos.get(x.grupo) ?? {
      grupo: x.grupo, descripcion: String(x.descripcion ?? ''), borradoEn: enMilis(x.borradoEn), cantidad: 0, porColeccion: {},
    };
    g.cantidad++;
    g.porColeccion[x.coleccion] = (g.porColeccion[x.coleccion] ?? 0) + 1;
    grupos.set(x.grupo, g);
  }
  return [...grupos.values()].sort((a, b) => b.borradoEn - a.borradoEn);
}

/**
 * Devuelve a su lugar todo lo de un borrado. Si en el medio alguien creó algo
 * nuevo en el mismo lugar, eso NO se pisa: se saltea y queda en la papelera.
 */
export async function restaurarDePapelera(db: Firestore, grupo: string): Promise<{ restauradas: number; salteadas: number }> {
  const snap = await getDocs(query(collection(db, PAPELERA), where('grupo', '==', grupo)));
  const entradas = snap.docs.map((d) => ({ ref: d.ref, ...(d.data() as { coleccion: string; docId: string; datos: object; modo: 'doc' | 'merge' }) }));
  const ocupados = await Promise.all(
    entradas.map((e) => (e.modo === 'doc' ? getDoc(doc(db, e.coleccion, e.docId)).then((s) => s.exists()) : Promise.resolve(false))),
  );
  let restauradas = 0;
  let salteadas = 0;
  const lista = entradas.filter((e, i) => {
    if (ocupados[i]) { salteadas++; return false; }
    return true;
  });
  for (let i = 0; i < lista.length; i += 200) {
    const lote = writeBatch(db);
    for (const e of lista.slice(i, i + 200)) {
      if (e.modo === 'merge') lote.set(doc(db, e.coleccion, e.docId), e.datos, { merge: true });
      else lote.set(doc(db, e.coleccion, e.docId), e.datos);
      lote.delete(e.ref);
      restauradas++;
    }
    await lote.commit();
  }
  return { restauradas, salteadas };
}
