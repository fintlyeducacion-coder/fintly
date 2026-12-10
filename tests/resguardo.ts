/**
 * Prueba de punta a punta del resguardo de clases (src/lib/resguardo.ts):
 * versiones y papelera, contra el EMULADOR y con las reglas activadas.
 *   npm run test:reglas   (corre después de tests/reglas.ts)
 *
 * Usa las MISMAS funciones que el panel admin, logueado como admin.
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { addDoc, collection, doc, getDoc, getDocs, setDoc, Timestamp } from 'firebase/firestore';
import {
  borrarSiExisten, guardarClaseConVersion, leerPapelera, leerVersiones, nuevoBorrado, restaurarDePapelera,
} from '../src/lib/resguardo';

const ADMIN = 'fargenti01@gmail.com';
const DOCENTE = 'docente.sg@fintly.test';
const ALUMNO = 'alumno.sg@fintly.test';
const SG = 'SouthGreek';
const PLANTILLA = 'syllabus_l0_m1_w1';
const COPIA = 'SouthGreek_l0_m1_w1';
const ENTREGA = 'alumno.sg_fintly.test_l0_m1_w1';

let env: RulesTestEnvironment;
// El emulador da el tipo "compat"; las funciones de la app usan el modular (compatibles en ejecución).
const como = (email: string): any => env.authenticatedContext(email, { email, email_verified: true }).firestore();
const sinReglas = (fn: (db: any) => Promise<unknown>) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()) as Promise<void>);
const leerDoc = (col: string, id: string) => new Promise<Record<string, unknown> | undefined>((ok) => {
  sinReglas(async (db) => { ok((await getDoc(doc(db, col, id))).data()); });
});

let pasaron = 0;
const fallas: string[] = [];
async function paso(nombre: string, fn: () => Promise<void>) {
  try { await fn(); pasaron++; } catch (e) { fallas.push(`✗ ${nombre}\n    ${(e as Error).message.split('\n')[0]}`); }
}

const CLASE_V1 = { level: 0, module: 1, week: 1, title: 'Primera versión', text: 'Texto original', presentacionId: 'pres-1', isSyllabus: true };
const COPIA_SG = { ...CLASE_V1, isSyllabus: false, school: SG, unlockAt: '2026-12-01T10:00', deadline: '2026-12-08T10:00' };
const ENTREGA_DATOS = { classLevel: 0, classModule: 1, classWeek: 1, studentEmail: ALUMNO, school: SG, submittedAt: 'x', grade: 'Bien', feedback: 'ok' };
const RESPUESTA_DATOS = { studentEmail: ALUMNO, school: SG, classLevel: 0, responseText: 'Mi respuesta' };

async function main() {
  env = await initializeTestEnvironment({
    projectId: 'demo-fintly',
    firestore: { rules: readFileSync(process.env.REGLAS ?? 'firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
  await env.clearFirestore();
  await sinReglas(async (db) => {
    await setDoc(doc(db, 'users', DOCENTE), { email: DOCENTE, role: 'docente', school: SG, colegios: [SG] });
    await setDoc(doc(db, 'users', ALUMNO), { email: ALUMNO, role: 'alumno', school: SG, level: 0, inscripciones: [{ course: 'finanzas', level: 0 }, { course: 'ia', level: 0 }] });
    await setDoc(doc(db, 'classes', PLANTILLA), CLASE_V1);
    await setDoc(doc(db, 'classes', COPIA), COPIA_SG);
    await setDoc(doc(db, 'submissions', ENTREGA), ENTREGA_DATOS);
    await setDoc(doc(db, 'respuestas', ENTREGA), RESPUESTA_DATOS);
  });
  const admin = como(ADMIN);

  // ── Versiones ──
  await paso('editar una clase guarda cómo estaba antes', async () => {
    await guardarClaseConVersion(admin, PLANTILLA, { ...CLASE_V1, title: 'Segunda versión', presentacionId: 'pres-2' }, 'editada');
    const v = await leerVersiones(admin, PLANTILLA);
    assert.equal(v.length, 1);
    assert.equal(v[0].datos.title, 'Primera versión');
    assert.equal(v[0].datos.presentacionId, 'pres-1');
    assert.equal(v[0].motivo, 'editada');
    assert.ok(v[0].guardadoEn > 0, 'tiene fecha');
    assert.equal((await leerDoc('classes', PLANTILLA))?.title, 'Segunda versión');
  });

  await paso('guardar sin cambios no agrega versión', async () => {
    await guardarClaseConVersion(admin, PLANTILLA, { ...CLASE_V1, title: 'Segunda versión', presentacionId: 'pres-2' }, 'editada');
    assert.equal((await leerVersiones(admin, PLANTILLA)).length, 1);
  });

  await paso('volver a una versión deja la actual como versión (se puede deshacer)', async () => {
    const [v] = await leerVersiones(admin, PLANTILLA);
    await guardarClaseConVersion(admin, PLANTILLA, v.datos, 'editada');
    assert.equal((await leerDoc('classes', PLANTILLA))?.presentacionId, 'pres-1');
    const todas = await leerVersiones(admin, PLANTILLA);
    assert.equal(todas.length, 2);
    assert.ok(todas.some((x) => x.datos.presentacionId === 'pres-2'), 'la que se pisó quedó guardada');
  });

  await paso('mover una clase de lugar borra la vieja y guarda su contenido como versión', async () => {
    await sinReglas((db) => setDoc(doc(db, 'classes', 'syllabus_l0_m1_w9'), { ...CLASE_V1, week: 9, title: 'Para mover' }));
    await guardarClaseConVersion(admin, 'syllabus_l0_m1_w8', { ...CLASE_V1, week: 8, title: 'Movida' }, 'editada', ['syllabus_l0_m1_w9']);
    assert.equal(await leerDoc('classes', 'syllabus_l0_m1_w9'), undefined, 'la vieja ya no está');
    const v = await leerVersiones(admin, 'syllabus_l0_m1_w8');
    assert.equal(v.length, 1);
    assert.equal(v[0].datos.title, 'Para mover');
  });

  await paso('volver a publicar en un colegio guarda la copia anterior', async () => {
    await guardarClaseConVersion(admin, COPIA, { ...COPIA_SG, deadline: '2026-12-20T10:00' }, `publicada de nuevo en ${SG}`);
    const v = await leerVersiones(admin, COPIA);
    assert.equal(v.length, 1);
    assert.equal(v[0].datos.deadline, '2026-12-08T10:00');
  });

  await paso('docente y alumno no ven versiones ni pueden crearlas', async () => {
    await assert.rejects(() => leerVersiones(como(DOCENTE), PLANTILLA));
    await assert.rejects(() => leerVersiones(como(ALUMNO), PLANTILLA));
    await assert.rejects(() => addDoc(collection(como(DOCENTE), 'versiones'), { claseId: 'x', datos: {}, motivo: 'x', guardadoEn: Timestamp.now(), venceEn: Timestamp.now() }));
  });

  // ── Papelera ──
  const antes = {
    plantilla: await leerDoc('classes', PLANTILLA),
    copia: await leerDoc('classes', COPIA),
    entrega: await leerDoc('submissions', ENTREGA),
    respuesta: await leerDoc('respuestas', ENTREGA),
  };
  let grupo = '';

  await paso('borrar una clase con su copia y sus entregas la manda a la papelera', async () => {
    const b = nuevoBorrado(admin, 'Clase "Primera versión" de la Biblioteca');
    grupo = b.grupo;
    await borrarSiExisten(admin, b, 'classes', [PLANTILLA, COPIA, 'no_existe']);
    await borrarSiExisten(admin, b, 'submissions', [ENTREGA]);
    await borrarSiExisten(admin, b, 'respuestas', [ENTREGA]);
    assert.equal(b.cantidad, 4, 'lo que no existe se ignora');
    await b.confirmar();
    for (const [c, id] of [['classes', PLANTILLA], ['classes', COPIA], ['submissions', ENTREGA], ['respuestas', ENTREGA]]) {
      assert.equal(await leerDoc(c, id), undefined, `${c}/${id} sigue estando`);
    }
    const p = await leerPapelera(admin);
    assert.equal(p.length, 1);
    assert.equal(p[0].cantidad, 4);
    assert.deepEqual(p[0].porColeccion, { classes: 2, submissions: 1, respuestas: 1 });
    assert.ok(p[0].borradoEn > 0);
  });

  await paso('docente y alumno no ven la papelera ni pueden restaurar', async () => {
    await assert.rejects(() => leerPapelera(como(DOCENTE)));
    await assert.rejects(() => leerPapelera(como(ALUMNO)));
    await assert.rejects(() => restaurarDePapelera(como(DOCENTE), grupo));
  });

  await paso('restaurar devuelve todo idéntico (nota y texto incluidos) y vacía la papelera', async () => {
    const r = await restaurarDePapelera(admin, grupo);
    assert.deepEqual(r, { restauradas: 4, salteadas: 0 });
    assert.deepEqual(await leerDoc('classes', PLANTILLA), antes.plantilla);
    assert.deepEqual(await leerDoc('classes', COPIA), antes.copia);
    assert.deepEqual(await leerDoc('submissions', ENTREGA), antes.entrega);
    assert.deepEqual(await leerDoc('respuestas', ENTREGA), antes.respuesta);
    assert.deepEqual(await leerPapelera(admin), []);
  });

  await paso('si en el medio se creó algo en el mismo lugar, no se pisa: se saltea y queda en la papelera', async () => {
    const b = nuevoBorrado(admin, 'Clase otra vez');
    await borrarSiExisten(admin, b, 'classes', [COPIA]);
    await b.confirmar();
    await sinReglas((db) => setDoc(doc(db, 'classes', COPIA), { ...COPIA_SG, title: 'Nueva en el mismo lugar' }));
    const r = await restaurarDePapelera(admin, b.grupo);
    assert.deepEqual(r, { restauradas: 0, salteadas: 1 });
    assert.equal((await leerDoc('classes', COPIA))?.title, 'Nueva en el mismo lugar');
    assert.equal((await leerPapelera(admin)).length, 1);
  });

  await paso('borrar un curso saca la inscripción y restaurar la devuelve', async () => {
    const b = nuevoBorrado(admin, 'Curso "IA"');
    const insc = [{ course: 'finanzas', level: 0 }, { course: 'ia', level: 0 }];
    b.cambiar('users', ALUMNO, { inscripciones: insc }, { inscripciones: [insc[0]] });
    await b.confirmar();
    assert.deepEqual((await leerDoc('users', ALUMNO))?.inscripciones, [insc[0]]);
    await restaurarDePapelera(admin, b.grupo);
    const u = await leerDoc('users', ALUMNO);
    assert.deepEqual(u?.inscripciones, insc);
    assert.equal(u?.role, 'alumno', 'el resto de la cuenta no se tocó');
  });

  await paso('nadie modifica una entrada de la papelera (ni el admin)', async () => {
    const snap = await getDocs(collection(admin, 'papelera'));
    await assert.rejects(() => setDoc(snap.docs[0].ref, { descripcion: 'cambiada' }, { merge: true }));
  });

  await env.cleanup();
  if (fallas.length) {
    console.error(fallas.join('\n\n'));
    console.error(`\n${fallas.length} pasos del resguardo fallaron, ${pasaron} pasaron`);
    process.exit(1);
  }
  console.log(`✓ ${pasaron} pasos del resguardo pasaron`);
}

main().catch((e) => { console.error(e); process.exit(1); });
