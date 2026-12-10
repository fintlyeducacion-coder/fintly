/**
 * adjuntos.ts
 * Archivos y links en las entregas, como en Classroom: el alumno escribe,
 * adjunta archivos (PDF, Word, Excel, PowerPoint, imágenes) y/o pega links.
 *
 *  · Los archivos van a Storage en entregas/{uid}/{entregaId}/… (sin correos
 *    en la ruta). Tope: 10 MB cada uno, 5 por entrega. Videos, por link.
 *  · La lista de adjuntos se guarda en respuestas/{id} junto al texto: la
 *    leen los mismos que leen el texto (el alumno y el docente de su colegio).
 *  · Los archivos no se borran desde el navegador: una entrega corregida
 *    queda congelada. Quitar uno antes de entregar sólo lo saca de la lista.
 *  · El docente abre cada archivo con su link de descarga (con clave
 *    imposible de adivinar). Las reglas de Storage no dejan listar ni leer
 *    nada de otro (storage.rules).
 */
import { FirebaseStorage, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';

export const LIMITE_BYTES = 10 * 1024 * 1024;
export const MAX_ARCHIVOS = 5;
export const MAX_LINKS = 5;

export type Adjunto =
  | { tipo: 'archivo'; nombre: string; url: string; ruta: string; tamano: number; mime: string }
  | { tipo: 'link'; url: string };

/** Tipos aceptados, por extensión (para el selector de archivos) y por tipo MIME (para validar). */
export const EXTENSIONES = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.jpg,.jpeg,.png,.webp,.heic,.heif,.gif';
const MIME_OK = /^(application\/pdf|image\/(jpeg|png|webp|heic|heif|gif)|application\/msword|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml|spreadsheetml|presentationml)\.[a-z.]+|application\/vnd\.ms-(excel|powerpoint)|application\/vnd\.oasis\.opendocument\.(text|spreadsheet|presentation))$/;
/** Si el navegador no informa el tipo (pasa en algunos celulares), se deduce de la extensión. */
const MIME_POR_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  heic: 'image/heic', heif: 'image/heif', gif: 'image/gif',
};

/** El tipo MIME a usar para un archivo, o null si no se acepta. */
export function tipoDeArchivo(f: { name: string; type: string }): string | null {
  if (MIME_OK.test(f.type)) return f.type;
  const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
  return MIME_POR_EXTENSION[ext] ?? null;
}

/** El motivo por el que no se puede subir, o null si está bien. */
export function problemaDelArchivo(f: { name: string; size: number; type: string }, yaHay: number): string | null {
  if (yaHay >= MAX_ARCHIVOS) return `Podés adjuntar hasta ${MAX_ARCHIVOS} archivos.`;
  if (!tipoDeArchivo(f)) {
    return /^video\//.test(f.type)
      ? 'Los videos no se suben: subilo a Drive o YouTube y pegá el link.'
      : `"${f.name}" no es un tipo aceptado. Se puede: PDF, Word, Excel, PowerPoint o imágenes.`;
  }
  if (f.size > LIMITE_BYTES) return `"${f.name}" pesa ${tamanoLegible(f.size)}: el máximo es 10 MB.`;
  if (f.size === 0) return `"${f.name}" está vacío.`;
  return null;
}

/** "3,2 MB", "850 KB". */
export function tamanoLegible(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toLocaleString('es-AR', { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Un link pegado por el alumno, listo para guardar, o null si no sirve.
 * Sólo http/https (nunca "javascript:" ni otros esquemas). Sin esquema, se le
 * agrega https://.
 */
export function normalizarLink(texto: string): string | null {
  const t = texto.trim();
  if (!t || /\s/.test(t) || t.length > 2000) return null;
  const conEsquema = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(conEsquema);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!u.hostname.includes('.')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** ¿Se puede abrir este link al mostrarlo? (Defensa extra: sólo http/https.) */
export function esLinkSeguro(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Texto corto para mostrar un link: "docs.google.com/…". */
export function linkCorto(url: string): string {
  try {
    const u = new URL(url);
    const resto = (u.pathname + u.search).replace(/^\/$/, '');
    return u.hostname.replace(/^www\./, '') + (resto ? (resto.length > 24 ? resto.slice(0, 24) + '…' : resto) : '');
  } catch {
    return url;
  }
}

/** Nombre apto para la ruta en Storage (sin barras ni caracteres raros). */
export function nombreParaRuta(nombre: string): string {
  const limpio = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_');
  return limpio.slice(-80) || 'archivo';
}

/** Sube un archivo de una entrega. Avisa el progreso de 0 a 1. */
export async function subirAdjunto(
  storage: FirebaseStorage, uid: string, entregaId: string, archivo: File, onProgreso?: (p: number) => void,
): Promise<Adjunto> {
  const mime = tipoDeArchivo(archivo);
  if (!mime) throw new Error('Tipo de archivo no aceptado.');
  const ruta = `entregas/${uid}/${entregaId}/${Date.now()}_${nombreParaRuta(archivo.name)}`;
  const tarea = uploadBytesResumable(ref(storage, ruta), archivo, { contentType: mime });
  await new Promise<void>((ok, mal) =>
    tarea.on('state_changed', (s) => onProgreso?.(s.totalBytes ? s.bytesTransferred / s.totalBytes : 0), mal, () => ok()),
  );
  const url = await getDownloadURL(tarea.snapshot.ref);
  return { tipo: 'archivo', nombre: archivo.name.slice(0, 200), url, ruta, tamano: archivo.size, mime };
}

/**
 * ¿Este "archivo" viene de verdad de nuestro Storage? Si no (alguien lo armó a
 * mano), se muestra como un link común, con la dirección a la vista, para que
 * un nombre como "tp.pdf" no disfrace una página cualquiera.
 */
export function esArchivoNuestro(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'firebasestorage.googleapis.com';
  } catch {
    return false;
  }
}
