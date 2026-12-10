/**
 * Pruebas de las reglas de seguridad de Firestore (firestore.rules).
 *
 * Corren contra el EMULADOR de Firebase, nunca contra la base real:
 *   npm run test:reglas
 *
 * Cada caso dice quién intenta qué y si tiene que poder o no. Si alguien
 * cambia las reglas y abre algo que no debía (o rompe un permiso que el campus
 * necesita), esto falla y el cambio no se publica.
 */
import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';

// ── Personas de prueba ───────────────────────────────────────────
import { borrarErrores, leerErrores } from '../src/lib/errores';

const ADMIN = 'fargenti01@gmail.com';              // dueño (esPropietario)
const ADMIN_ROL = 'admin.rol@fintly.test';         // admin por rol en 'users'
const DOCENTE_SG = 'docente.sg@fintly.test';       // docente de SouthGreek
const DOCENTE_2 = 'docente.dos@fintly.test';       // docente con dos colegios
const DIRECTIVO_SG = 'directivo.sg@fintly.test';   // directivo de SouthGreek
const ALUMNO_SG = 'alumno.sg@fintly.test';         // alumno de SouthGreek
const ALUMNO_FARO = 'alumno.faro@fintly.test';     // alumno de Faro Benavidez
const PAUSADO = 'pausado@fintly.test';             // registrado, sin aprobar
const DESCONOCIDO = 'nadie@fintly.test';           // tiene Google, no está en 'users'

const SG = 'SouthGreek';
const FARO = 'Faro Benavidez';

const idAlumno = (email: string) => email.replace(/[^a-zA-Z0-9_.-]/g, '_');
const idEntrega = (email: string, w: number) => `${idAlumno(email)}_l0_m1_w${w}`;

let env: RulesTestEnvironment;

const como = (email: string | null) =>
  email ? env.authenticatedContext(email, { email, email_verified: true }).firestore() : env.unauthenticatedContext().firestore();

// ── Mini motor de pruebas (igual que tests/run.ts) ───────────────
let pasaron = 0;
const fallas: string[] = [];
async function caso(nombre: string, fn: () => Promise<unknown>) {
  try {
    await fn();
    pasaron++;
  } catch (e) {
    fallas.push(`✗ ${nombre}\n    ${(e as Error).message.split('\n')[0]}`);
  }
}
const puede = (nombre: string, fn: () => Promise<unknown>) => caso(`PUEDE: ${nombre}`, () => assertSucceeds(fn()));
const noPuede = (nombre: string, fn: () => Promise<unknown>) => caso(`NO PUEDE: ${nombre}`, () => assertFails(fn()));

// ── Datos de arranque (se cargan salteando las reglas) ───────────
async function sembrar() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const usuario = (email: string, datos: Record<string, unknown>) =>
      setDoc(doc(db, 'users', email), { email, name: email.split('@')[0], initials: 'X', ...datos });
    await usuario(ADMIN_ROL, { role: 'admin', school: 'Fintly Campus Virtual' });
    await usuario(DOCENTE_SG, { role: 'docente', school: SG, colegios: [SG] });
    await usuario(DOCENTE_2, { role: 'docente', school: SG, colegios: [SG, FARO] });
    await usuario(DIRECTIVO_SG, { role: 'directivo', school: SG });
    await usuario(ALUMNO_SG, { role: 'alumno', school: SG, level: 0 });
    await usuario(ALUMNO_FARO, { role: 'alumno', school: FARO, level: 0 });
    await usuario(PAUSADO, { role: 'pausado', school: SG, level: 0 });

    const alumno = (email: string, school: string) =>
      setDoc(doc(db, 'students', idAlumno(email)), { email, name: 'x', initials: 'X', level: 0, school, progress: 0, total: 0, status: 'ok' });
    await alumno(ALUMNO_SG, SG);
    await alumno(ALUMNO_FARO, FARO);

    const entrega = (email: string, school: string, w: number, extra: Record<string, unknown> = {}) =>
      setDoc(doc(db, 'submissions', idEntrega(email, w)), {
        classLevel: 0, classModule: 1, classWeek: w, studentEmail: email, school,
        responseText: 'mi respuesta', submittedAt: '2026-11-20T10:00:00Z', ...extra,
      });
    await entrega(ALUMNO_SG, SG, 1);
    await entrega(ALUMNO_SG, SG, 2, { grade: 'Bien', feedback: 'ok', correctedBy: DOCENTE_SG, correctedAt: '2026-11-21T10:00:00Z' });
    await entrega(ALUMNO_FARO, FARO, 1);

    await setDoc(doc(db, 'classes', 'syllabus_l0_m1_w1'), { level: 0, module: 1, week: 1, title: 'Plantilla', isSyllabus: true });
    await setDoc(doc(db, 'classes', 'sg_l0_m1_w1'), { level: 0, module: 1, week: 1, title: 'Clase SG', school: SG });
    await setDoc(doc(db, 'classes', 'faro_l0_m1_w1'), { level: 0, module: 1, week: 1, title: 'Clase Faro', school: FARO });
    await setDoc(doc(db, 'contenidos', 'c_1'), { html: '<p>hola</p>', nombre: 'x', tipo: 'lectura', bytes: 11 });
    await setDoc(doc(db, 'courses', 'vida-adulta'), { name: 'Vida Adulta' });
  });
}

async function main() {
  env = await initializeTestEnvironment({
    projectId: 'demo-fintly',
    firestore: { rules: readFileSync(process.env.REGLAS ?? 'firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });

  // ── 1. Cuentas (users) ─────────────────────────────────────────
  await sembrar();
  await puede('cada uno lee su propia cuenta', () => getDoc(doc(como(ALUMNO_SG), 'users', ALUMNO_SG)));
  await noPuede('un alumno lee la cuenta de otro', () => getDoc(doc(como(ALUMNO_SG), 'users', ALUMNO_FARO)));
  await noPuede('un docente lee la cuenta de un alumno', () => getDoc(doc(como(DOCENTE_SG), 'users', ALUMNO_SG)));
  await puede('el admin lee cualquier cuenta', () => getDoc(doc(como(ADMIN), 'users', ALUMNO_SG)));
  await puede('el admin por rol lee cualquier cuenta', () => getDoc(doc(como(ADMIN_ROL), 'users', ALUMNO_SG)));
  await noPuede('alguien sin sesión lee cuentas', () => getDoc(doc(como(null), 'users', ALUMNO_SG)));
  await puede('una cuenta nueva nace "pausado"', () => setDoc(doc(como(DESCONOCIDO), 'users', DESCONOCIDO), { email: DESCONOCIDO, role: 'pausado' }));
  await noPuede('una cuenta nueva nace "alumno" (se saltaría la aprobación)', () => setDoc(doc(como(DESCONOCIDO), 'users', DESCONOCIDO), { email: DESCONOCIDO, role: 'alumno', school: SG }));
  await noPuede('una cuenta nueva nace "admin"', () => setDoc(doc(como(DESCONOCIDO), 'users', DESCONOCIDO), { email: DESCONOCIDO, role: 'admin' }));
  await noPuede('alguien crea la cuenta de OTRO', () => setDoc(doc(como(DESCONOCIDO), 'users', 'otro@fintly.test'), { email: 'otro@fintly.test', role: 'pausado' }));
  await puede('el alumno cambia su nombre', () => updateDoc(doc(como(ALUMNO_SG), 'users', ALUMNO_SG), { name: 'Nuevo nombre' }));
  await noPuede('el alumno se cambia el rol', () => updateDoc(doc(como(ALUMNO_SG), 'users', ALUMNO_SG), { role: 'admin' }));
  await noPuede('el alumno se cambia de colegio', () => updateDoc(doc(como(ALUMNO_SG), 'users', ALUMNO_SG), { school: FARO }));
  await noPuede('el alumno se cambia el nivel', () => updateDoc(doc(como(ALUMNO_SG), 'users', ALUMNO_SG), { level: 3 }));
  await noPuede('el docente se agrega colegios', () => updateDoc(doc(como(DOCENTE_SG), 'users', DOCENTE_SG), { colegios: [SG, FARO] }));
  await noPuede('el directivo se hace admin', () => updateDoc(doc(como(DIRECTIVO_SG), 'users', DIRECTIVO_SG), { role: 'admin' }));
  await noPuede('el pausado se aprueba solo', () => updateDoc(doc(como(PAUSADO), 'users', PAUSADO), { role: 'alumno' }));
  await puede('el admin aprueba una cuenta', () => updateDoc(doc(como(ADMIN), 'users', PAUSADO), { role: 'alumno' }));
  await sembrar();
  await noPuede('un alumno borra su cuenta', () => deleteDoc(doc(como(ALUMNO_SG), 'users', ALUMNO_SG)));
  await noPuede('un docente borra una cuenta', () => deleteDoc(doc(como(DOCENTE_SG), 'users', ALUMNO_SG)));

  // ── 2. Clases ──────────────────────────────────────────────────
  await puede('el alumno lee las clases de su colegio', () => getDocs(query(collection(como(ALUMNO_SG), 'classes'), where('school', '==', SG))));
  await noPuede('el alumno lee las clases de otro colegio', () => getDoc(doc(como(ALUMNO_SG), 'classes', 'faro_l0_m1_w1')));
  await noPuede('el alumno pide TODAS las clases', () => getDocs(collection(como(ALUMNO_SG), 'classes')));
  await noPuede('el alumno lee las plantillas del syllabus', () => getDoc(doc(como(ALUMNO_SG), 'classes', 'syllabus_l0_m1_w1')));
  await puede('el docente con dos colegios lee las clases de ambos', () => getDocs(query(collection(como(DOCENTE_2), 'classes'), where('school', 'in', [SG, FARO]))));
  await noPuede('el docente de SG lee clases de Faro', () => getDoc(doc(como(DOCENTE_SG), 'classes', 'faro_l0_m1_w1')));
  await noPuede('el pausado lee clases', () => getDoc(doc(como(PAUSADO), 'classes', 'sg_l0_m1_w1')));
  await puede('el admin lee toda la biblioteca', () => getDocs(collection(como(ADMIN), 'classes')));
  await noPuede('el docente edita una clase', () => updateDoc(doc(como(DOCENTE_SG), 'classes', 'sg_l0_m1_w1'), { title: 'x' }));
  await noPuede('el directivo borra una clase', () => deleteDoc(doc(como(DIRECTIVO_SG), 'classes', 'sg_l0_m1_w1')));
  await puede('el admin edita una clase', () => updateDoc(doc(como(ADMIN), 'classes', 'sg_l0_m1_w1'), { title: 'x' }));

  // ── 3. Contenidos (lecturas y presentaciones) y cursos ─────────
  await puede('un alumno aprobado lee un contenido', () => getDoc(doc(como(ALUMNO_SG), 'contenidos', 'c_1')));
  await noPuede('un pausado lee un contenido', () => getDoc(doc(como(PAUSADO), 'contenidos', 'c_1')));
  await noPuede('alguien sin sesión lee un contenido', () => getDoc(doc(como(null), 'contenidos', 'c_1')));
  await noPuede('un docente sube un contenido', () => setDoc(doc(como(DOCENTE_SG), 'contenidos', 'c_2'), { html: '<p>x</p>' }));
  await puede('el admin sube un contenido', () => setDoc(doc(como(ADMIN), 'contenidos', 'c_2'), { html: '<p>x</p>', nombre: 'x', tipo: 'lectura', bytes: 8 }));
  await noPuede('el admin sube un contenido de más de 900 KB', () => setDoc(doc(como(ADMIN), 'contenidos', 'c_3'), { html: 'x'.repeat(900_001) }));
  await noPuede('nadie modifica un contenido (son inmutables)', () => updateDoc(doc(como(ADMIN), 'contenidos', 'c_1'), { html: '<p>cambio</p>' }));
  await puede('un aprobado lee los cursos', () => getDoc(doc(como(ALUMNO_SG), 'courses', 'vida-adulta')));
  await noPuede('un docente crea un curso', () => setDoc(doc(como(DOCENTE_SG), 'courses', 'nuevo'), { name: 'x' }));

  // ── 4. Fichas de alumno (students) ─────────────────────────────
  await sembrar();
  await puede('el alumno lee su propia ficha', () => getDoc(doc(como(ALUMNO_SG), 'students', idAlumno(ALUMNO_SG))));
  await noPuede('el alumno lee la ficha de otro', () => getDoc(doc(como(ALUMNO_SG), 'students', idAlumno(ALUMNO_FARO))));
  await puede('el docente lee los alumnos de SU colegio (consulta filtrada)', () => getDocs(query(collection(como(DOCENTE_SG), 'students'), where('school', 'in', [SG]))));
  await noPuede('el docente lee un alumno de OTRO colegio', () => getDoc(doc(como(DOCENTE_SG), 'students', idAlumno(ALUMNO_FARO))));
  await noPuede('el docente pide TODOS los alumnos', () => getDocs(collection(como(DOCENTE_SG), 'students')));
  await puede('el directivo lee los alumnos de su colegio', () => getDocs(query(collection(como(DIRECTIVO_SG), 'students'), where('school', 'in', [SG]))));
  await noPuede('el directivo lee un alumno de otro colegio', () => getDoc(doc(como(DIRECTIVO_SG), 'students', idAlumno(ALUMNO_FARO))));
  await puede('el docente con dos colegios lee alumnos de ambos', () => getDocs(query(collection(como(DOCENTE_2), 'students'), where('school', 'in', [SG, FARO]))));
  await puede('el admin lee todos los alumnos', () => getDocs(collection(como(ADMIN), 'students')));
  await noPuede('el docente modifica una ficha de alumno', () => updateDoc(doc(como(DOCENTE_SG), 'students', idAlumno(ALUMNO_SG)), { progress: 99 }));
  await noPuede('el alumno se cambia de colegio en su ficha', () => updateDoc(doc(como(ALUMNO_SG), 'students', idAlumno(ALUMNO_SG)), { school: FARO }));
  await puede('el alumno marca su ficha como registrada', () => setDoc(doc(como(ALUMNO_SG), 'students', idAlumno(ALUMNO_SG)), { registered: true }, { merge: true }));
  await noPuede('el docente borra un alumno', () => deleteDoc(doc(como(DOCENTE_SG), 'students', idAlumno(ALUMNO_SG))));

  // ── 5. Entregas (submissions) ──────────────────────────────────
  await sembrar();
  await puede('el alumno lee su entrega', () => getDoc(doc(como(ALUMNO_SG), 'submissions', idEntrega(ALUMNO_SG, 1))));
  await puede('el alumno lista sus entregas', () => getDocs(query(collection(como(ALUMNO_SG), 'submissions'), where('studentEmail', '==', ALUMNO_SG))));
  await noPuede('el alumno lee la entrega de otro', () => getDoc(doc(como(ALUMNO_SG), 'submissions', idEntrega(ALUMNO_FARO, 1))));
  await noPuede('el alumno pide TODAS las entregas', () => getDocs(collection(como(ALUMNO_SG), 'submissions')));
  await puede('el docente lee las entregas de su colegio (consulta filtrada)', () => getDocs(query(collection(como(DOCENTE_SG), 'submissions'), where('school', 'in', [SG]))));
  await noPuede('el docente lee una entrega de otro colegio', () => getDoc(doc(como(DOCENTE_SG), 'submissions', idEntrega(ALUMNO_FARO, 1))));
  await noPuede('el docente pide TODAS las entregas', () => getDocs(collection(como(DOCENTE_SG), 'submissions')));
  await puede('el directivo lee las entregas de su colegio', () => getDocs(query(collection(como(DIRECTIVO_SG), 'submissions'), where('school', 'in', [SG]))));
  await puede('el admin lee todas las entregas', () => getDocs(collection(como(ADMIN), 'submissions')));

  await puede('el alumno entrega una actividad', () => setDoc(doc(como(ALUMNO_SG), 'submissions', idEntrega(ALUMNO_SG, 3)), {
    classLevel: 0, classModule: 1, classWeek: 3, studentEmail: ALUMNO_SG, school: SG, responseText: 'hola', submittedAt: 'x' }));
  await noPuede('el alumno entrega a nombre de OTRO', () => setDoc(doc(como(ALUMNO_SG), 'submissions', idEntrega(ALUMNO_FARO, 3)), {
    classLevel: 0, classModule: 1, classWeek: 3, studentEmail: ALUMNO_FARO, school: FARO, responseText: 'hola', submittedAt: 'x' }));
  await noPuede('el alumno entrega con nota ya puesta', () => setDoc(doc(como(ALUMNO_SG), 'submissions', idEntrega(ALUMNO_SG, 4)), {
    classLevel: 0, classModule: 1, classWeek: 4, studentEmail: ALUMNO_SG, school: SG, responseText: 'hola', submittedAt: 'x', grade: 'Excelente' }));
  await noPuede('el alumno entrega diciendo que es de otro colegio', () => setDoc(doc(como(ALUMNO_SG), 'submissions', idEntrega(ALUMNO_SG, 5)), {
    classLevel: 0, classModule: 1, classWeek: 5, studentEmail: ALUMNO_SG, school: FARO, responseText: 'hola', submittedAt: 'x' }));
  await noPuede('el alumno entrega un texto de más de 20.000 caracteres', () => setDoc(doc(como(ALUMNO_SG), 'submissions', idEntrega(ALUMNO_SG, 6)), {
    classLevel: 0, classModule: 1, classWeek: 6, studentEmail: ALUMNO_SG, school: SG, responseText: 'x'.repeat(20_001), submittedAt: 'x' }));
  await puede('el alumno corrige su entrega antes de que la corrijan', () => updateDoc(doc(como(ALUMNO_SG), 'submissions', idEntrega(ALUMNO_SG, 1)), { responseText: 'versión 2' }));
  await noPuede('el alumno reescribe una entrega YA corregida', () => updateDoc(doc(como(ALUMNO_SG), 'submissions', idEntrega(ALUMNO_SG, 2)), { responseText: 'otra cosa' }));
  await noPuede('el alumno se pone la nota', () => updateDoc(doc(como(ALUMNO_SG), 'submissions', idEntrega(ALUMNO_SG, 1)), { grade: 'Excelente' }));

  await sembrar();
  await puede('el docente corrige una entrega de su colegio (nota y devolución)', () => setDoc(doc(como(DOCENTE_SG), 'submissions', idEntrega(ALUMNO_SG, 1)),
    { grade: 'Muy bien', feedback: 'Buen trabajo', correctedBy: DOCENTE_SG, correctedAt: 'x' }, { merge: true }));
  await noPuede('el docente cambia el texto del alumno al corregir', () => setDoc(doc(como(DOCENTE_SG), 'submissions', idEntrega(ALUMNO_SG, 1)),
    { grade: 'Bien', responseText: 'texto inventado' }, { merge: true }));
  await noPuede('el docente corrige una entrega de OTRO colegio', () => setDoc(doc(como(DOCENTE_SG), 'submissions', idEntrega(ALUMNO_FARO, 1)),
    { grade: 'Bien', feedback: 'x', correctedBy: DOCENTE_SG, correctedAt: 'x' }, { merge: true }));
  await noPuede('el docente inventa una entrega', () => setDoc(doc(como(DOCENTE_SG), 'submissions', idEntrega(ALUMNO_SG, 9)), {
    classLevel: 0, classModule: 1, classWeek: 9, studentEmail: ALUMNO_SG, school: SG, responseText: 'x', submittedAt: 'x' }));
  await noPuede('el directivo corrige una entrega', () => setDoc(doc(como(DIRECTIVO_SG), 'submissions', idEntrega(ALUMNO_SG, 1)),
    { grade: 'Bien', feedback: 'x', correctedBy: DIRECTIVO_SG, correctedAt: 'x' }, { merge: true }));
  await noPuede('el docente borra una entrega', () => deleteDoc(doc(como(DOCENTE_SG), 'submissions', idEntrega(ALUMNO_SG, 1))));
  await noPuede('el alumno borra su entrega', () => deleteDoc(doc(como(ALUMNO_SG), 'submissions', idEntrega(ALUMNO_SG, 1))));
  await puede('el admin borra una entrega', () => deleteDoc(doc(como(ADMIN), 'submissions', idEntrega(ALUMNO_SG, 1))));

  // ── 5b. Texto de las entregas (respuestas) ─────────────────────
  // Mismo id que la entrega. El alumno los escribe juntos en un lote.
  await sembrar();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'respuestas', idEntrega(ALUMNO_SG, 1)), { studentEmail: ALUMNO_SG, school: SG, classLevel: 0, responseText: 'mi respuesta' });
    await setDoc(doc(db, 'respuestas', idEntrega(ALUMNO_SG, 2)), { studentEmail: ALUMNO_SG, school: SG, classLevel: 0, responseText: 'mi respuesta' });
    await setDoc(doc(db, 'respuestas', idEntrega(ALUMNO_FARO, 1)), { studentEmail: ALUMNO_FARO, school: FARO, classLevel: 0, responseText: 'mi respuesta' });
  });
  const liviana = (w: number, extra: Record<string, unknown> = {}) =>
    ({ classLevel: 0, classModule: 1, classWeek: w, studentEmail: ALUMNO_SG, school: SG, submittedAt: 'x', ...extra });
  const texto = (extra: Record<string, unknown> = {}) =>
    ({ studentEmail: ALUMNO_SG, school: SG, classLevel: 0, responseText: 'mi texto', ...extra });
  const entregarEnLote = (w: number, entrega: Record<string, unknown>, respuesta: Record<string, unknown>, quien = ALUMNO_SG, id = idEntrega(ALUMNO_SG, w)) => {
    const db = como(quien);
    const lote = writeBatch(db);
    lote.set(doc(db, 'submissions', id), entrega);
    lote.set(doc(db, 'respuestas', id), respuesta);
    return lote.commit();
  };

  await puede('el alumno entrega en lote: entrega sin texto + su respuesta', () => entregarEnLote(3, liviana(3), texto()));
  await puede('el alumno vuelve a entregar en lote antes de la corrección', () => entregarEnLote(3, liviana(3), texto({ responseText: 'versión 2' })));
  await puede('el alumno vuelve a entregar con la versión nueva una entrega VIEJA (con texto adentro)', () => entregarEnLote(1, liviana(1), texto({ responseText: 'nueva' })));
  await noPuede('una respuesta sin su entrega', () => setDoc(doc(como(ALUMNO_SG), 'respuestas', idEntrega(ALUMNO_SG, 8)), texto()));
  await noPuede('el alumno escribe la respuesta de OTRO', () => setDoc(doc(como(ALUMNO_SG), 'respuestas', idEntrega(ALUMNO_FARO, 1)), texto({ studentEmail: ALUMNO_FARO, school: FARO })));
  await noPuede('el alumno pone su texto en la entrega de otro (con su propio correo)', () => setDoc(doc(como(ALUMNO_SG), 'respuestas', idEntrega(ALUMNO_FARO, 1)), texto()));
  await noPuede('respuesta con un colegio distinto al de la entrega', () => entregarEnLote(4, liviana(4), texto({ school: FARO })));
  await noPuede('respuesta sin colegio cuando la entrega lo tiene (el docente no la encontraría)', () => entregarEnLote(4, liviana(4), { studentEmail: ALUMNO_SG, classLevel: 0, responseText: 'x' }));
  await noPuede('respuesta con otro nivel que la entrega', () => entregarEnLote(4, liviana(4), texto({ classLevel: 1 })));
  await noPuede('respuesta con un campo de más (para guardar otra cosa)', () => entregarEnLote(4, liviana(4), texto({ nota: 'Excelente' })));
  await noPuede('respuesta de más de 20.000 caracteres', () => entregarEnLote(4, liviana(4), texto({ responseText: 'x'.repeat(20_001) })));
  // Adjuntos (archivos y links, como en Classroom)
  const unAdjunto = { tipo: 'link', url: 'https://docs.google.com/x' };
  await puede('el alumno entrega sólo con archivos/links y sin texto', () => entregarEnLote(5, liviana(5), texto({ responseText: '', adjuntos: [unAdjunto, { tipo: 'archivo', nombre: 'tp.pdf', url: 'https://firebasestorage.googleapis.com/x', ruta: 'entregas/u/e/tp.pdf', tamano: 1000, mime: 'application/pdf' }] })));
  await noPuede('respuesta con más de 10 adjuntos', () => entregarEnLote(6, liviana(6), texto({ adjuntos: Array(11).fill(unAdjunto) })));
  await noPuede('respuesta con adjuntos que no son una lista', () => entregarEnLote(6, liviana(6), texto({ adjuntos: 'https://x.com' })));
  await noPuede('el alumno cambia el texto de una entrega YA corregida', () => setDoc(doc(como(ALUMNO_SG), 'respuestas', idEntrega(ALUMNO_SG, 2)), texto({ responseText: 'otra cosa' })));
  await noPuede('el docente cambia el texto de un alumno', () => setDoc(doc(como(DOCENTE_SG), 'respuestas', idEntrega(ALUMNO_SG, 3)), texto({ responseText: 'inventado' })));

  await puede('el alumno lista sus respuestas', () => getDocs(query(collection(como(ALUMNO_SG), 'respuestas'), where('studentEmail', '==', ALUMNO_SG))));
  await noPuede('el alumno lee la respuesta de otro', () => getDoc(doc(como(ALUMNO_SG), 'respuestas', idEntrega(ALUMNO_FARO, 1))));
  await noPuede('el alumno pide TODAS las respuestas', () => getDocs(collection(como(ALUMNO_SG), 'respuestas')));
  await puede('el docente lista las respuestas de su colegio y nivel', () => getDocs(query(collection(como(DOCENTE_SG), 'respuestas'), where('school', '==', SG), where('classLevel', '==', 0))));
  await noPuede('el docente lista las respuestas de OTRO colegio', () => getDocs(query(collection(como(DOCENTE_SG), 'respuestas'), where('school', '==', FARO), where('classLevel', '==', 0))));
  await noPuede('el docente lee una respuesta de otro colegio', () => getDoc(doc(como(DOCENTE_SG), 'respuestas', idEntrega(ALUMNO_FARO, 1))));
  await noPuede('el docente pide TODAS las respuestas', () => getDocs(collection(como(DOCENTE_SG), 'respuestas')));
  await puede('el directivo lee las respuestas de su colegio (igual que las entregas)', () => getDocs(query(collection(como(DIRECTIVO_SG), 'respuestas'), where('school', '==', SG))));
  await puede('el admin lee todas las respuestas', () => getDocs(collection(como(ADMIN), 'respuestas')));
  await noPuede('alguien sin sesión lee respuestas', () => getDoc(doc(como(null), 'respuestas', idEntrega(ALUMNO_SG, 1))));

  await puede('el docente corrige una entrega nueva (sin texto adentro)', () => setDoc(doc(como(DOCENTE_SG), 'submissions', idEntrega(ALUMNO_SG, 3)),
    { grade: 'Muy bien', feedback: 'Bien', correctedBy: DOCENTE_SG, correctedAt: 'x' }, { merge: true }));
  await noPuede('el docente corrige mandando el texto en una entrega nueva (por eso la app lo saca)', () => setDoc(doc(como(DOCENTE_SG), 'submissions', idEntrega(ALUMNO_SG, 1)),
    { grade: 'Bien', feedback: 'x', correctedBy: DOCENTE_SG, correctedAt: 'x', responseText: 'nueva' }, { merge: true }));
  await noPuede('el alumno cambia su texto después de la corrección', () => setDoc(doc(como(ALUMNO_SG), 'respuestas', idEntrega(ALUMNO_SG, 3)), texto({ responseText: 'tarde' })));
  await noPuede('el alumno borra su respuesta', () => deleteDoc(doc(como(ALUMNO_SG), 'respuestas', idEntrega(ALUMNO_SG, 1))));
  await noPuede('el docente borra una respuesta', () => deleteDoc(doc(como(DOCENTE_SG), 'respuestas', idEntrega(ALUMNO_SG, 1))));
  await puede('el admin borra una respuesta', () => deleteDoc(doc(como(ADMIN), 'respuestas', idEntrega(ALUMNO_SG, 1))));

  // ── 6. Cola de correos y colecciones que no existen ────────────
  await noPuede('un docente encola un mail', () => setDoc(doc(como(DOCENTE_SG), 'mail', 'm1'), { to: 'x@x.com', message: {} }));
  await noPuede('un alumno lee la cola de mails', () => getDocs(collection(como(ALUMNO_SG), 'mail')));
  await noPuede('alguien escribe en una colección inventada', () => setDoc(doc(como(ALUMNO_SG), 'cualquiera', 'x'), { a: 1 }));
  await noPuede('alguien sin sesión lee entregas', () => getDoc(doc(como(null), 'submissions', idEntrega(ALUMNO_SG, 1))));

  // ── 7. Registro de errores ─────────────────────────────────────
  const error = (extra: Record<string, unknown> = {}) => ({
    mensaje: 'TypeError: x', donde: 'pantalla', rol: 'alumno', version: 'abc1234', navegador: 'Chrome', cuando: serverTimestamp(), ...extra,
  });
  await puede('un alumno anota un error', () => addDoc(collection(como(ALUMNO_SG), 'errores'), error()));
  await puede('un docente anota un error', () => addDoc(collection(como(DOCENTE_SG), 'errores'), error({ rol: 'docente' })));
  await noPuede('alguien sin sesión anota un error', () => addDoc(collection(como(null), 'errores'), error()));
  await noPuede('un error con un campo de más (para guardar otra cosa)', () => addDoc(collection(como(ALUMNO_SG), 'errores'), error({ extra: 'x' })));
  await noPuede('un error con un mensaje enorme', () => addDoc(collection(como(ALUMNO_SG), 'errores'), error({ mensaje: 'x'.repeat(1001) })));
  await noPuede('un error con fecha inventada', () => addDoc(collection(como(ALUMNO_SG), 'errores'), error({ cuando: new Date('2020-01-01') })));
  await noPuede('un alumno lee los errores', () => getDocs(collection(como(ALUMNO_SG), 'errores')));
  await noPuede('un docente lee los errores', () => getDocs(collection(como(DOCENTE_SG), 'errores')));
  await puede('el admin lee los errores', () => getDocs(collection(como(ADMIN), 'errores')));
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'errores', 'e1'), { mensaje: 'x' }));
  await noPuede('un alumno modifica un error', () => setDoc(doc(como(ALUMNO_SG), 'errores', 'e1'), { mensaje: 'y' }, { merge: true }));
  await noPuede('un alumno borra un error', () => deleteDoc(doc(como(ALUMNO_SG), 'errores', 'e1')));
  await puede('el admin borra un error', () => deleteDoc(doc(como(ADMIN), 'errores', 'e1')));
  // Las mismas funciones que usa la sección "Errores del campus" del panel admin
  // ("as any": el emulador da el tipo compat; en ejecución son compatibles).
  await puede('el panel admin lee los errores (más nuevos primero)', async () => {
    const r = await leerErrores(como(ADMIN) as any);
    if (r.errores.length !== 2 || r.hayMas) throw new Error(`esperaba 2 errores, leyó ${r.errores.length}`);
    if (!r.errores.every((e) => e.cuando > 0)) throw new Error('falta la fecha');
  });
  await noPuede('un docente usa la lectura del panel admin', () => leerErrores(como(DOCENTE_SG) as any));
  await noPuede('un docente borra errores con "Ya lo vi"', async () => {
    const { errores } = await leerErrores(como(ADMIN) as any);
    await borrarErrores(como(DOCENTE_SG) as any, errores.map((e) => e.id));
  });
  await puede('el admin borra con "Ya lo vi" y no queda nada', async () => {
    const { errores } = await leerErrores(como(ADMIN) as any);
    await borrarErrores(como(ADMIN) as any, errores.map((e) => e.id));
    const despues = await leerErrores(como(ADMIN) as any);
    if (despues.errores.length !== 0) throw new Error(`quedaron ${despues.errores.length}`);
  });

  await env.cleanup();

  if (fallas.length > 0) {
    console.error(fallas.join('\n'));
    console.error(`\n${fallas.length} reglas fallaron, ${pasaron} pasaron`);
    process.exit(1);
  }
  console.log(`✓ ${pasaron} pruebas de reglas pasaron`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
