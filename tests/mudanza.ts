/**
 * Prueba de punta a punta de la mudanza de textos a 'respuestas'
 * (src/lib/respuestas.ts), contra el EMULADOR y con las reglas activadas:
 *   npm run test:reglas   (corre después de tests/reglas.ts)
 *
 * Usa las MISMAS funciones que el botón del panel admin, logueado como admin,
 * así que también prueba que las reglas dejan hacer la mudanza.
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, setDoc, where, writeBatch } from 'firebase/firestore';
import {
  copiarRespuestas, limpiarTextosViejos, renombrarColegioEnEntregas, unirTextos, verificarRespuestas,
} from '../src/lib/respuestas';
import type { EntregaGuardada, Respuesta } from '../src/lib/respuestas';

const ADMIN = 'fargenti01@gmail.com';
const ALUMNO = 'alumno.sg@fintly.test';
const DOCENTE = 'docente.sg@fintly.test';
const SG = 'SouthGreek';

let env: RulesTestEnvironment;
// El tipo que devuelve el emulador es el "compat"; las funciones de la app usan el modular (son compatibles en ejecución).
const como = (email: string): any => env.authenticatedContext(email, { email, email_verified: true }).firestore();
const idDe = (w: number) => `alumno.sg_fintly.test_l0_m1_w${w}`;

let pasaron = 0;
const fallas: string[] = [];
async function paso(nombre: string, fn: () => Promise<void>) {
  try { await fn(); pasaron++; } catch (e) { fallas.push(`✗ ${nombre}\n    ${(e as Error).message.split('\n')[0]}`); }
}

/** Entregas de arranque: viejas (texto adentro) en todas sus variantes. */
const ORIGINALES: Record<string, string> = {
  [idDe(1)]: 'Primera respuesta, con tildes: acá, también, ñandú.',
  [idDe(2)]: 'Segunda (ya corregida).',
  [idDe(3)]: 'Tercera\ncon saltos de línea\n\ny "comillas".',
  [idDe(4)]: '', // entregó vacío: también es un texto
  [idDe(5)]: 'Sin colegio (entrega muy vieja).',
};

async function sembrar() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users', ALUMNO), { email: ALUMNO, role: 'alumno', school: SG, level: 0 });
    await setDoc(doc(db, 'users', DOCENTE), { email: DOCENTE, role: 'docente', school: SG, colegios: [SG] });
    const vieja = (w: number, extra: Record<string, unknown> = {}) =>
      setDoc(doc(db, 'submissions', idDe(w)), {
        classLevel: 0, classModule: 1, classWeek: w, studentEmail: ALUMNO, school: SG,
        responseText: ORIGINALES[idDe(w)], submittedAt: '2026-11-20T10:00:00Z', ...extra,
      });
    await vieja(1);
    await vieja(2, { grade: 'Bien', feedback: 'ok', correctedBy: DOCENTE, correctedAt: 'x' });
    await vieja(3);
    await vieja(4);
    await setDoc(doc(db, 'submissions', idDe(5)), {
      classLevel: 0, classWeek: 5, studentEmail: ALUMNO, responseText: ORIGINALES[idDe(5)], submittedAt: 'x',
    });
    // Una entrega ya en formato nuevo.
    await setDoc(doc(db, 'submissions', idDe(6)), { classLevel: 0, classModule: 1, classWeek: 6, studentEmail: ALUMNO, school: SG, submittedAt: 'x' });
    await setDoc(doc(db, 'respuestas', idDe(6)), { studentEmail: ALUMNO, school: SG, classLevel: 0, responseText: 'nueva' });
  });
}

const sinReglas = (fn: (db: any) => Promise<unknown>) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()) as Promise<void>);

async function main() {
  env = await initializeTestEnvironment({
    projectId: 'demo-fintly',
    firestore: { rules: readFileSync(process.env.REGLAS ?? 'firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
  await sembrar();
  const admin = como(ADMIN);

  await paso('antes de copiar: la verificación ve 5 entregas para mudar y ninguna copiada', async () => {
    const r = await verificarRespuestas(admin);
    assert.equal(r.entregas, 6);
    assert.equal(r.conTexto, 5);
    assert.equal(r.copiadas, 0);
    assert.equal(r.faltan.length, 5);
    assert.deepEqual(r.sinTextoEnNingunLado, []);
  });

  await paso('limpiar ANTES de copiar se niega y no toca nada', async () => {
    await assert.rejects(() => limpiarTextosViejos(admin), /No se limpia nada/);
    const r = await verificarRespuestas(admin);
    assert.equal(r.conTexto, 5);
  });

  await paso('copiar copia las 5 (incluida la vacía y la que no tiene colegio)', async () => {
    const r = await copiarRespuestas(admin);
    assert.deepEqual(r, { copiadas: 5, yaEstaban: 0 });
  });

  await paso('copiar de nuevo no vuelve a escribir nada', async () => {
    const r = await copiarRespuestas(admin);
    assert.deepEqual(r, { copiadas: 0, yaEstaban: 5 });
  });

  await paso('verificar después de copiar: todo idéntico', async () => {
    const r = await verificarRespuestas(admin);
    assert.equal(r.copiadas, 5);
    assert.deepEqual(r.faltan, []);
    assert.deepEqual(r.distintas, []);
  });

  await paso('si una copia se altera, verificar la marca y limpiar se niega', async () => {
    await sinReglas((db) => setDoc(doc(db, 'respuestas', idDe(3)), { studentEmail: ALUMNO, school: SG, classLevel: 0, responseText: 'alterada' }));
    const r = await verificarRespuestas(admin);
    assert.deepEqual(r.distintas, [idDe(3)]);
    await assert.rejects(() => limpiarTextosViejos(admin), /No se limpia nada/);
    const e = (await getDoc(doc(admin, 'submissions', idDe(3)))).data() as EntregaGuardada;
    assert.equal(e.responseText, ORIGINALES[idDe(3)], 'la entrega sigue intacta');
  });

  await paso('si una pestaña vieja re-entrega después de copiar, limpiar se niega', async () => {
    await copiarRespuestas(admin); // arregla la alterada
    await sinReglas((db) => setDoc(doc(db, 'submissions', idDe(1)), { responseText: 'reescrita desde pestaña vieja' }, { merge: true }));
    await assert.rejects(() => limpiarTextosViejos(admin), /No se limpia nada/);
    ORIGINALES[idDe(1)] = 'reescrita desde pestaña vieja';
    const r = await copiarRespuestas(admin);
    assert.equal(r.copiadas, 1, 'copiar toma el texto nuevo');
  });

  await paso('limpiar saca el texto de las 5 y nada más', async () => {
    const r = await limpiarTextosViejos(admin);
    assert.deepEqual(r, { limpiadas: 5, salteadas: [] });
    const entregas = await getDocs(collection(admin, 'submissions'));
    assert.equal(entregas.size, 6, 'no se borró ninguna entrega');
    for (const d of entregas.docs) assert.equal('responseText' in d.data(), false, `${d.id} todavía tiene texto`);
    const corregida = (await getDoc(doc(admin, 'submissions', idDe(2)))).data()!;
    assert.equal(corregida.grade, 'Bien', 'la nota sigue');
    assert.equal(corregida.feedback, 'ok', 'la devolución sigue');
  });

  await paso('después de limpiar, cada texto está idéntico en respuestas', async () => {
    for (const [id, original] of Object.entries(ORIGINALES)) {
      const r = (await getDoc(doc(admin, 'respuestas', id))).data() as Respuesta;
      assert.equal(r.responseText, original, id);
    }
    const r = await verificarRespuestas(admin);
    assert.equal(r.conTexto, 0);
    assert.deepEqual(r.sinTextoEnNingunLado, []);
  });

  await paso('limpiar otra vez no hace nada', async () => {
    assert.deepEqual(await limpiarTextosViejos(admin), { limpiadas: 0, salteadas: [] });
  });

  await paso('el alumno ve sus textos como antes (misma consulta que la app)', async () => {
    const db = como(ALUMNO);
    const [e, r] = await Promise.all([
      getDocs(query(collection(db, 'submissions'), where('studentEmail', '==', ALUMNO))),
      getDocs(query(collection(db, 'respuestas'), where('studentEmail', '==', ALUMNO))),
    ]);
    const unidas = unirTextos(
      e.docs.map((d) => ({ id: d.id, data: d.data() as EntregaGuardada })),
      new Map(r.docs.map((d) => [d.id, d.data() as Respuesta])),
    );
    for (const [id, original] of Object.entries(ORIGINALES)) {
      const u = unidas.find((x) => x.classWeek === Number(id.slice(-1)));
      assert.equal(u?.responseText, original, id);
    }
  });

  await paso('el docente ve los textos de su colegio y nivel (misma consulta que la app)', async () => {
    const db = como(DOCENTE);
    const filtro = (c: string) => query(collection(db, c), where('school', '==', SG), where('classLevel', '==', 0));
    const [e, r] = await Promise.all([getDocs(filtro('submissions')), getDocs(filtro('respuestas'))]);
    const unidas = unirTextos(
      e.docs.map((d) => ({ id: d.id, data: d.data() as EntregaGuardada })),
      new Map(r.docs.map((d) => [d.id, d.data() as Respuesta])),
    );
    // La w5 no tiene colegio: hoy tampoco la ve el docente (igual que antes).
    assert.equal(unidas.length, 5);
    assert.equal(unidas.find((x) => x.classWeek === 3)?.responseText, ORIGINALES[idDe(3)]);
  });

  await paso('un alumno no puede correr la mudanza', async () => {
    await assert.rejects(() => copiarRespuestas(como(ALUMNO)));
  });

  // ── Renombrar el colegio también mueve entregas y textos ──
  const NUEVO = 'SouthGreek School';
  const DOCENTE_NUEVO = 'docente.nuevo@fintly.test';

  await paso('un docente no puede renombrar el colegio en las entregas', async () => {
    await assert.rejects(() => renombrarColegioEnEntregas(como(DOCENTE), SG, NUEVO));
  });

  await paso('renombrar cambia el colegio en las 5 entregas y los 5 textos que lo tenían', async () => {
    const r = await renombrarColegioEnEntregas(admin, SG, NUEVO);
    assert.deepEqual(r, { entregas: 5, textos: 5 });
    const corregida = (await getDoc(doc(admin, 'submissions', idDe(2)))).data()!;
    assert.equal(corregida.school, NUEVO);
    assert.equal(corregida.grade, 'Bien', 'la nota sigue');
    assert.equal(((await getDoc(doc(admin, 'respuestas', idDe(3)))).data() as Respuesta).responseText, ORIGINALES[idDe(3)], 'el texto sigue');
  });

  await paso('repetir el renombrado no encuentra nada', async () => {
    assert.deepEqual(await renombrarColegioEnEntregas(admin, SG, NUEVO), { entregas: 0, textos: 0 });
  });

  await paso('un docente del colegio renombrado ve entregas y textos; el del nombre viejo ya no', async () => {
    await sinReglas((db) => setDoc(doc(db, 'users', DOCENTE_NUEVO), { email: DOCENTE_NUEVO, role: 'docente', school: NUEVO, colegios: [NUEVO] }));
    const leer = async (email: string, colegio: string) => {
      const db = como(email);
      const filtro = (c: string) => query(collection(db, c), where('school', '==', colegio), where('classLevel', '==', 0));
      const [e, r] = await Promise.all([getDocs(filtro('submissions')), getDocs(filtro('respuestas'))]);
      return { entregas: e.size, textos: r.size };
    };
    assert.deepEqual(await leer(DOCENTE_NUEVO, NUEVO), { entregas: 5, textos: 5 });
    assert.deepEqual(await leer(DOCENTE, SG), { entregas: 0, textos: 0 });
  });

  await paso('el alumno (con el colegio nuevo) puede volver a entregar una no corregida', async () => {
    await sinReglas((db) => setDoc(doc(db, 'users', ALUMNO), { school: NUEVO }, { merge: true }));
    const db = como(ALUMNO);
    const lote = writeBatch(db);
    lote.set(doc(db, 'submissions', idDe(1)), { classLevel: 0, classModule: 1, classWeek: 1, studentEmail: ALUMNO, school: NUEVO, submittedAt: 'y' });
    lote.set(doc(db, 'respuestas', idDe(1)), { studentEmail: ALUMNO, school: NUEVO, classLevel: 0, responseText: 'otra vez' });
    await lote.commit();
  });

  await env.cleanup();
  if (fallas.length) {
    console.error(fallas.join('\n\n'));
    console.error(`\n${fallas.length} pasos de la mudanza fallaron, ${pasaron} pasaron`);
    process.exit(1);
  }
  console.log(`✓ ${pasaron} pasos de la mudanza pasaron`);
}

main().catch((e) => { console.error(e); process.exit(1); });
