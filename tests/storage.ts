/**
 * Reglas de Storage (storage.rules): archivos de las entregas.
 * Corre con el emulador: npm run test:reglas
 */
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteObject, getBytes, listAll, ref, uploadBytes } from 'firebase/storage';

const env = await initializeTestEnvironment({
  projectId: 'demo-fintly',
  storage: { rules: readFileSync('storage.rules', 'utf8'), host: '127.0.0.1', port: 9199 },
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const como = (uid: string | null, verificado = true): any =>
  uid ? env.authenticatedContext(uid, { email: `${uid}@x.com`, email_verified: verificado }).storage() : env.unauthenticatedContext().storage();

let pasaron = 0;
const fallas: string[] = [];
const paso = async (nombre: string, f: () => Promise<unknown>, debe: boolean) => {
  try { await (debe ? assertSucceeds(f()) : assertFails(f())); pasaron++; } catch { fallas.push(`${debe ? 'debería poder' : 'NO debería poder'}: ${nombre}`); }
};
const puede = (n: string, f: () => Promise<unknown>) => paso(n, f, true);
const noPuede = (n: string, f: () => Promise<unknown>) => paso(n, f, false);

const pdf = new Uint8Array([37, 80, 68, 70, 45]);
const PDF = { contentType: 'application/pdf' };
const ruta = (uid: string, archivo = 'tp.pdf') => `entregas/${uid}/entrega1/${archivo}`;

await puede('el alumno sube un PDF a su carpeta', () => uploadBytes(ref(como('ana'), ruta('ana')), pdf, PDF));
await puede('el alumno sube una foto', () => uploadBytes(ref(como('ana'), ruta('ana', 'f.jpg')), pdf, { contentType: 'image/jpeg' }));
await puede('el alumno sube un Word', () => uploadBytes(ref(como('ana'), ruta('ana', 'a.docx')), pdf, { contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
await puede('el alumno lee su archivo', () => getBytes(ref(como('ana'), ruta('ana'))));
await noPuede('otro alumno lee el archivo', () => getBytes(ref(como('beto'), ruta('ana'))));
await noPuede('alguien sin sesión lee el archivo', () => getBytes(ref(como(null), ruta('ana'))));
await noPuede('el alumno sube a la carpeta de OTRO', () => uploadBytes(ref(como('beto'), ruta('ana', 'x.pdf')), pdf, PDF));
await noPuede('alguien sin sesión sube', () => uploadBytes(ref(como(null), ruta('ana', 'x.pdf')), pdf, PDF));
await noPuede('cuenta sin correo verificado sube', () => uploadBytes(ref(como('ana', false), ruta('ana', 'x.pdf')), pdf, PDF));
await noPuede('sube un video', () => uploadBytes(ref(como('ana'), ruta('ana', 'v.mp4')), pdf, { contentType: 'video/mp4' }));
await noPuede('sube una página web (podría tener código)', () => uploadBytes(ref(como('ana'), ruta('ana', 'p.html')), pdf, { contentType: 'text/html' }));
await noPuede('sube un SVG (podría tener código)', () => uploadBytes(ref(como('ana'), ruta('ana', 'i.svg')), pdf, { contentType: 'image/svg+xml' }));
await noPuede('sube un archivo de más de 10 MB', () => uploadBytes(ref(como('ana'), ruta('ana', 'g.pdf')), new Uint8Array(10 * 1024 * 1024 + 1), PDF));
await noPuede('sube un archivo vacío', () => uploadBytes(ref(como('ana'), ruta('ana', 'v.pdf')), new Uint8Array(0), PDF));
await noPuede('pisa un archivo que ya subió', () => uploadBytes(ref(como('ana'), ruta('ana')), pdf, PDF));
await noPuede('sube fuera de "entregas"', () => uploadBytes(ref(como('ana'), 'otra/cosa.pdf'), pdf, PDF));
await noPuede('el alumno lista su carpeta', () => listAll(ref(como('ana'), 'entregas/ana')));
await noPuede('alguien lista todas las entregas', () => listAll(ref(como('ana'), 'entregas')));
await noPuede('otro alumno borra el archivo', () => deleteObject(ref(como('beto'), ruta('ana'))));
await noPuede('el alumno borra su archivo (la entrega corregida queda congelada)', () => deleteObject(ref(como('ana'), ruta('ana'))));

await env.cleanup();
if (fallas.length) { console.error(`✗ ${fallas.length} pruebas de Storage fallaron:\n  ` + fallas.join('\n  ')); process.exit(1); }
console.log(`✓ ${pasaron} pruebas de Storage pasaron`);
