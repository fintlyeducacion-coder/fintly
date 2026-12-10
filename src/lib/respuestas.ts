/**
 * respuestas.ts
 * El texto de cada entrega vive aparte de la entrega.
 *
 * Por qué: los paneles de directivo y admin calculan métricas (quién entregó,
 * cuándo, qué nota) y no muestran nunca el texto del alumno, pero bajaban el
 * texto completo de cada entrega. En la prueba de carga eran 6,8 MB para un
 * directivo y 20 MB para el admin en cada ingreso.
 *
 * Cómo:
 *   submissions/{id}  → lo liviano (nivel, clase, alumno, colegio, fecha, nota).
 *   respuestas/{id}   → el texto. MISMO id que la entrega.
 *
 * Transición: las entregas viejas tienen el texto adentro, y una pestaña
 * abierta con la versión anterior del campus lo sigue escribiendo ahí. Por eso
 * el texto de la entrega, si existe, MANDA sobre el de 'respuestas' (ver
 * textoDeEntrega). Una entrega nueva se guarda entera (setDoc sin merge), así
 * que al volver a entregar con la versión nueva el texto viejo desaparece de
 * la entrega y queda sólo el de 'respuestas'.
 *
 * Mudanza de las entregas existentes, en tres pasos separados (panel admin):
 *   1. copiarRespuestas  — copia, no borra nada. Se puede repetir.
 *   2. verificarRespuestas — compara una por una. Si algo no coincide, se frena.
 *   3. limpiarTextosViejos — saca el texto de la entrega, de a una, dentro de
 *      una transacción que vuelve a comparar justo antes de borrar.
 */
import {
  collection, deleteField, doc, Firestore, getDocs, query, runTransaction, where, writeBatch,
} from 'firebase/firestore';
import type { ActivitySubmission } from '../types';
import type { Adjunto } from './adjuntos';

export const RESPUESTAS = 'respuestas';

/** Lo que se guarda en respuestas/{id}. */
export interface Respuesta {
  studentEmail: string;
  /** Igual que en la entrega: aísla por colegio en consultas y reglas. */
  school?: string;
  /** Para que el docente pida sólo el nivel que mira (igual que las entregas). */
  classLevel: number;
  responseText: string;
  /** Archivos y links (src/lib/adjuntos.ts). */
  adjuntos?: Adjunto[];
}

/** Entrega tal como está guardada: el texto puede estar o no. */
export type EntregaGuardada = Omit<ActivitySubmission, 'responseText'> & { responseText?: string };

/** El texto vigente de una entrega: el de la entrega si lo tiene; si no, el de 'respuestas'. */
export function textoDeEntrega(entrega: EntregaGuardada, respuesta?: Pick<Respuesta, 'responseText'>): string {
  if (typeof entrega.responseText === 'string') return entrega.responseText;
  return respuesta?.responseText ?? '';
}

/** Junta entregas y respuestas por id (el mismo en las dos colecciones). */
export function unirTextos(
  entregas: { id: string; data: EntregaGuardada }[],
  respuestas: Map<string, Pick<Respuesta, 'responseText' | 'adjuntos'>>,
): ActivitySubmission[] {
  return entregas.map(({ id, data }) => {
    const r = respuestas.get(id);
    const unida: ActivitySubmission = { ...data, responseText: textoDeEntrega(data, r) };
    if (r?.adjuntos?.length) unida.adjuntos = r.adjuntos;
    return unida;
  });
}

/**
 * Lo que se manda al guardar una corrección. Nunca lleva el texto: el docente
 * sólo puede tocar la nota y la devolución, y si el texto viajara en una
 * entrega que ya no lo tiene, las reglas rechazarían la corrección entera.
 */
export function sinTexto<T extends { responseText?: string; pendiente?: boolean; adjuntos?: Adjunto[] }>(entrega: T): Omit<T, 'responseText' | 'pendiente' | 'adjuntos'> {
  // 'pendiente' tampoco: es una marca del navegador, nunca se guarda.
  // Y los adjuntos van con el texto, en 'respuestas'.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { responseText, pendiente, adjuntos, ...resto } = entrega;
  return resto;
}

/** La entrega y su respuesta, listas para guardar. */
export function partirEntrega(entrega: ActivitySubmission): { liviana: EntregaGuardada; respuesta: Respuesta } {
  const respuesta: Respuesta = {
    studentEmail: entrega.studentEmail,
    classLevel: entrega.classLevel,
    responseText: entrega.responseText,
  };
  if (entrega.school) respuesta.school = entrega.school;
  if (entrega.adjuntos?.length) respuesta.adjuntos = entrega.adjuntos;
  return { liviana: sinTexto(entrega), respuesta };
}

/** La respuesta que le corresponde a una entrega vieja (con el texto adentro). */
function respuestaDe(entrega: EntregaGuardada): Respuesta | null {
  if (typeof entrega.responseText !== 'string') return null;
  const r: Respuesta = { studentEmail: entrega.studentEmail, classLevel: entrega.classLevel, responseText: entrega.responseText };
  if (entrega.school) r.school = entrega.school;
  return r;
}

/** ¿La respuesta guardada es copia exacta de lo que tiene la entrega? */
export function coinciden(entrega: EntregaGuardada, respuesta: Respuesta | undefined): boolean {
  const esperada = respuestaDe(entrega);
  if (!esperada || !respuesta) return false;
  return (
    respuesta.responseText === esperada.responseText &&
    respuesta.studentEmail === esperada.studentEmail &&
    respuesta.classLevel === esperada.classLevel &&
    (respuesta.school ?? '') === (esperada.school ?? '')
  );
}

export interface InformeDeVerificacion {
  /** Entregas en la base. */
  entregas: number;
  /** Entregas que todavía tienen el texto adentro (las que hay que mudar). */
  conTexto: number;
  /** De ésas, cuántas ya tienen su copia idéntica en 'respuestas'. */
  copiadas: number;
  /** Con texto adentro y sin copia en 'respuestas'. */
  faltan: string[];
  /** Con copia, pero distinta (texto, alumno, nivel o colegio). */
  distintas: string[];
  /** Sin texto adentro y sin respuesta: no tienen texto en ningún lado. */
  sinTextoEnNingunLado: string[];
}

/** Compara entregas y respuestas. Lógica pura: la usan la verificación y las pruebas. */
export function compararTodo(
  entregas: Map<string, EntregaGuardada>,
  respuestas: Map<string, Respuesta>,
): InformeDeVerificacion {
  const informe: InformeDeVerificacion = {
    entregas: entregas.size, conTexto: 0, copiadas: 0, faltan: [], distintas: [], sinTextoEnNingunLado: [],
  };
  for (const [id, e] of entregas) {
    const r = respuestas.get(id);
    if (typeof e.responseText !== 'string') {
      if (!r) informe.sinTextoEnNingunLado.push(id);
      continue;
    }
    informe.conTexto++;
    if (!r) informe.faltan.push(id);
    else if (coinciden(e, r)) informe.copiadas++;
    else informe.distintas.push(id);
  }
  return informe;
}

async function leerTodo(db: Firestore) {
  const [entregasSnap, respuestasSnap] = await Promise.all([
    getDocs(collection(db, 'submissions')),
    getDocs(collection(db, RESPUESTAS)),
  ]);
  const entregas = new Map(entregasSnap.docs.map((d) => [d.id, d.data() as EntregaGuardada]));
  const respuestas = new Map(respuestasSnap.docs.map((d) => [d.id, d.data() as Respuesta]));
  return { entregas, respuestas };
}

/** Escrituras por lote: el máximo de Firestore es 500. */
const POR_LOTE = 400;

/**
 * Paso 1. Copia a 'respuestas' el texto de cada entrega que lo tiene adentro.
 * No borra nada. Las que ya están copiadas idénticas se saltean, así que se
 * puede correr las veces que haga falta.
 */
export async function copiarRespuestas(db: Firestore): Promise<{ copiadas: number; yaEstaban: number }> {
  const { entregas, respuestas } = await leerTodo(db);
  const aCopiar: [string, Respuesta][] = [];
  let yaEstaban = 0;
  for (const [id, e] of entregas) {
    const r = respuestaDe(e);
    if (!r) continue;
    if (coinciden(e, respuestas.get(id))) yaEstaban++;
    else aCopiar.push([id, r]);
  }
  for (let i = 0; i < aCopiar.length; i += POR_LOTE) {
    const lote = writeBatch(db);
    for (const [id, r] of aCopiar.slice(i, i + POR_LOTE)) lote.set(doc(db, RESPUESTAS, id), r);
    await lote.commit();
  }
  return { copiadas: aCopiar.length, yaEstaban };
}

/** Paso 2. Lee todo y compara. No escribe nada. */
export async function verificarRespuestas(db: Firestore): Promise<InformeDeVerificacion> {
  const { entregas, respuestas } = await leerTodo(db);
  return compararTodo(entregas, respuestas);
}

/**
 * Paso 3. Saca el texto de las entregas que ya tienen su copia idéntica.
 *
 * Se niega si la verificación encuentra una sola diferencia o una faltante.
 * Además, cada entrega se limpia en una transacción que vuelve a leer la
 * entrega y su copia y compara justo antes de borrar: si un alumno entregó de
 * nuevo en el medio, esa entrega se deja como está (cuenta en 'salteadas').
 */
export async function limpiarTextosViejos(db: Firestore): Promise<{ limpiadas: number; salteadas: string[] }> {
  const informe = await verificarRespuestas(db);
  if (informe.faltan.length || informe.distintas.length) {
    throw new Error(
      `No se limpia nada: ${informe.faltan.length} sin copiar y ${informe.distintas.length} distintas. Corré "Copiar" y "Verificar" de nuevo.`,
    );
  }
  const { entregas } = await leerTodo(db);
  const ids = [...entregas].filter(([, e]) => typeof e.responseText === 'string').map(([id]) => id);

  let limpiadas = 0;
  const salteadas: string[] = [];
  const limpiarUna = async (id: string) => {
    const borrada = await runTransaction(db, async (tx) => {
      const [eSnap, rSnap] = await Promise.all([
        tx.get(doc(db, 'submissions', id)),
        tx.get(doc(db, RESPUESTAS, id)),
      ]);
      if (!eSnap.exists() || !rSnap.exists()) return false;
      const e = eSnap.data() as EntregaGuardada;
      if (typeof e.responseText !== 'string') return false;
      if (!coinciden(e, rSnap.data() as Respuesta)) return false;
      tx.update(doc(db, 'submissions', id), { responseText: deleteField() });
      return true;
    });
    if (borrada) limpiadas++;
    else salteadas.push(id);
  };
  // De a 10 a la vez: cada transacción toca una sola entrega, no chocan entre sí.
  for (let i = 0; i < ids.length; i += 10) {
    await Promise.all(ids.slice(i, i + 10).map(limpiarUna));
  }
  return { limpiadas, salteadas };
}

/**
 * Renombrar un colegio en las entregas y en sus textos. Los paneles del
 * docente y del directivo los buscan por colegio: con el nombre viejo dejarían
 * de verse. Busca por el nombre viejo, así que si se corta a la mitad, al
 * repetir aparece sólo lo que falta. Sólo cambia 'school'.
 */
export async function renombrarColegioEnEntregas(
  db: Firestore, viejo: string, nuevo: string,
): Promise<{ entregas: number; textos: number }> {
  const cambiar = async (coleccion: string) => {
    const snap = await getDocs(query(collection(db, coleccion), where('school', '==', viejo)));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const lote = writeBatch(db);
      snap.docs.slice(i, i + 400).forEach((d) => lote.update(d.ref, { school: nuevo }));
      await lote.commit();
    }
    return snap.size;
  };
  const entregas = await cambiar('submissions');
  const textos = await cambiar(RESPUESTAS);
  return { entregas, textos };
}
