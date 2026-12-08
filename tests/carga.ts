/**
 * Prueba de carga del campus, contra el EMULADOR (nunca la base real):
 *   npm run test:carga
 *
 * Arma un campus del tamaño al que apuntamos (6 colegios, 720 alumnos, cada
 * uno con 20 entregas de texto realista) y mide, CON las reglas de seguridad
 * activas, lo que baja cada rol al entrar: cuántos documentos, cuántos KB y
 * cuánto tarda. También simula 120 alumnos entrando a la vez.
 *
 * El emulador corre en esta compu: los tiempos NO son los de internet real.
 * Lo que importa son los documentos y los KB (eso es lo que paga la base y lo
 * que tarda en bajar un celular con wifi de colegio) y que las reglas aguanten.
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection, doc, getDoc, getDocs, query, where, writeBatch, type Query,
} from 'firebase/firestore';
import { copiarRespuestas, limpiarTextosViejos, verificarRespuestas } from '../src/lib/respuestas';

const COLEGIOS = ['SouthGreek', 'Faro Benavidez', 'Colegio Tres', 'Colegio Cuatro', 'Colegio Cinco', 'Colegio Seis'];
const ALUMNOS_POR_COLEGIO = 120;
const NIVELES = 4;
const CLASES_POR_NIVEL = 8;
const ENTREGAS_POR_ALUMNO = 20;
const TEXTO = 'Lo que aprendí en esta clase es que conviene separar lo que quiero de lo que necesito. '.repeat(14); // ~1.200 caracteres

const idAlumno = (email: string) => email.replace(/[^a-zA-Z0-9_.-]/g, '_');
const emailAlumno = (c: number, i: number) => `alumno${i}.c${c}@carga.test`;
const DOCENTE = 'docente@carga.test';
const DIRECTIVO_2 = 'directivo2@carga.test';
const ADMIN = 'admin@carga.test';

let env: RulesTestEnvironment;
// El tipo que devuelve el emulador es el "compat"; las funciones de la app usan el modular (son compatibles en ejecución).
const como = (email: string): any => env.authenticatedContext(email, { email, email_verified: true }).firestore();

async function sembrar() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    let lote = writeBatch(db);
    let n = 0;
    const poner = async (ruta: string, id: string, datos: Record<string, unknown>) => {
      lote.set(doc(db, ruta, id), datos);
      if (++n % 450 === 0) { await lote.commit(); lote = writeBatch(db); }
    };
    await poner('users', ADMIN, { email: ADMIN, role: 'admin', school: 'Fintly Campus Virtual', name: 'a', initials: 'A' });
    await poner('users', DOCENTE, { email: DOCENTE, role: 'docente', school: COLEGIOS[0], colegios: [COLEGIOS[0]], name: 'd', initials: 'D' });
    await poner('users', DIRECTIVO_2, { email: DIRECTIVO_2, role: 'directivo', school: COLEGIOS[0], colegios: [COLEGIOS[0], COLEGIOS[1]], name: 'd', initials: 'D' });

    for (let c = 0; c < COLEGIOS.length; c++) {
      const school = COLEGIOS[c];
      for (let l = 0; l < NIVELES; l++)
        for (let w = 1; w <= CLASES_POR_NIVEL; w++)
          await poner('classes', `c${c}_l${l}_m1_w${w}`, {
            level: l, module: 1, week: w, school, title: `Clase ${w}`, desc: 'x'.repeat(300),
            unlockAt: '2026-11-01T10:00', deadline: '2026-12-30T23:59',
          });
      for (let i = 0; i < ALUMNOS_POR_COLEGIO; i++) {
        const email = emailAlumno(c, i);
        const level = i % NIVELES;
        await poner('users', email, { email, role: 'alumno', school, level, name: `Alumno ${i}`, initials: 'AL' });
        await poner('students', idAlumno(email), { email, name: `Alumno ${i}`, initials: 'AL', level, school, progress: 0, total: 8, status: 'ok' });
        for (let e = 0; e < ENTREGAS_POR_ALUMNO; e++) {
          const w = (e % CLASES_POR_NIVEL) + 1;
          await poner('submissions', `${idAlumno(email)}_l${level}_m1_w${w}_${e}`, {
            classLevel: level, classModule: 1, classWeek: w, studentEmail: email, school,
            responseText: TEXTO, submittedAt: '2026-11-20T10:00:00Z',
            ...(e % 2 ? { grade: 'Bien', feedback: 'Muy buen trabajo, seguí así.', correctedBy: DOCENTE, correctedAt: '2026-11-21T10:00:00Z' } : {}),
          });
        }
      }
    }
    await lote.commit();
    console.log(`  sembrados ${n} documentos`);
  });
}

type Medida = { docs: number; kb: number; ms: number };
async function medir(consultas: Array<Query | ReturnType<typeof doc>>): Promise<Medida> {
  const t = performance.now();
  let docs = 0;
  let bytes = 0;
  for (const r of await Promise.all(consultas.map((q) => ('type' in q && q.type === 'document' ? getDoc(q as any) : getDocs(q as Query))))) {
    const lista = 'docs' in r ? r.docs : r.exists() ? [r] : [];
    docs += lista.length;
    for (const d of lista) bytes += JSON.stringify(d.data()).length;
  }
  return { docs, kb: Math.round(bytes / 1024), ms: Math.round(performance.now() - t) };
}

const fila = (quien: string, m: Medida) =>
  console.log(`  ${quien.padEnd(34)} ${String(m.docs).padStart(6)} docs  ${String(m.kb).padStart(6)} KB  ${String(m.ms).padStart(6)} ms`);

/** Lo mismo que pide App.tsx al entrar, según el rol. Después de la mudanza el alumno también pide sus textos. */
function consultasAlumno(db: any, email: string, school: string, level: number, conRespuestas = false) {
  return [
    query(collection(db, 'classes'), where('school', '==', school), where('level', '==', level)),
    query(collection(db, 'submissions'), where('studentEmail', '==', email)),
    ...(conRespuestas ? [query(collection(db, 'respuestas'), where('studentEmail', '==', email))] : []),
    doc(db, 'students', idAlumno(email)),
    doc(db, 'users', email),
    collection(db, 'courses'),
  ];
}
function consultasEquipo(db: any, colegios: string[]) {
  return [
    colegios.length === 1 ? query(collection(db, 'classes'), where('school', '==', colegios[0])) : query(collection(db, 'classes'), where('school', 'in', colegios)),
    query(collection(db, 'students'), where('school', 'in', colegios)),
    query(collection(db, 'submissions'), where('school', 'in', colegios)),
    collection(db, 'courses'),
  ];
}

async function main() {
  env = await initializeTestEnvironment({
    projectId: 'demo-fintly',
    firestore: { rules: readFileSync(process.env.REGLAS ?? 'firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
  console.log('Sembrando campus de prueba…');
  await sembrar();

  console.log('\nLo que baja cada rol al entrar (con reglas de seguridad):');
  fila('Alumno', await medir(consultasAlumno(como(emailAlumno(0, 5)), emailAlumno(0, 5), COLEGIOS[0], 5 % NIVELES)));
  fila('Docente ANTES (todo el colegio)', await medir(consultasEquipo(como(DOCENTE), [COLEGIOS[0]])));
  // Como pide ahora el panel docente: alumnos y clases del colegio + entregas
  // sólo del nivel que mira (lib/entregasDelNivel.ts).
  const dbDoc = como(DOCENTE);
  const consultasDocente = (conRespuestas: boolean) => [
    query(collection(dbDoc, 'classes'), where('school', '==', COLEGIOS[0])),
    query(collection(dbDoc, 'students'), where('school', 'in', [COLEGIOS[0]])),
    query(collection(dbDoc, 'submissions'), where('school', '==', COLEGIOS[0]), where('classLevel', '==', 0)),
    ...(conRespuestas ? [query(collection(dbDoc, 'respuestas'), where('school', '==', COLEGIOS[0]), where('classLevel', '==', 0))] : []),
    collection(dbDoc, 'courses'),
  ];
  fila('Docente AHORA (un nivel)', await medir(consultasDocente(false)));
  // Y no puede pedir el mismo nivel de OTRO colegio.
  let ajenoRechazado = false;
  try {
    await getDocs(query(collection(dbDoc, 'submissions'), where('school', '==', COLEGIOS[1]), where('classLevel', '==', 0)));
  } catch {
    ajenoRechazado = true;
  }
  console.log(`  Docente pidiendo un nivel de OTRO colegio: ${ajenoRechazado ? 'rechazado por las reglas ✓' : 'PERMITIDO ✗'}`);
  if (!ajenoRechazado) process.exitCode = 1;
  fila('Directivo (2 colegios)', await medir(consultasEquipo(como(DIRECTIVO_2), [COLEGIOS[0], COLEGIOS[1]])));
  const dbAdmin = como(ADMIN);
  const consultasAdmin = () => [collection(dbAdmin, 'classes'), collection(dbAdmin, 'students'), collection(dbAdmin, 'submissions'), collection(dbAdmin, 'users'), collection(dbAdmin, 'courses')];
  fila('Admin (todo)', await medir(consultasAdmin()));

  // ── Mudanza de los textos a 'respuestas', con las funciones del panel admin ──
  console.log('\nMudanza de textos a "respuestas" (como admin, con reglas):');
  let t0 = performance.now();
  const copia = await copiarRespuestas(dbAdmin);
  console.log(`  1. copiar: ${copia.copiadas} copiadas en ${Math.round((performance.now() - t0) / 1000)} s`);
  t0 = performance.now();
  const ver = await verificarRespuestas(dbAdmin);
  console.log(`  2. verificar: ${ver.copiadas}/${ver.conTexto} idénticas, ${ver.faltan.length} faltan, ${ver.distintas.length} distintas (${Math.round((performance.now() - t0) / 1000)} s)`);
  t0 = performance.now();
  const limpieza = await limpiarTextosViejos(dbAdmin);
  console.log(`  3. limpiar: ${limpieza.limpiadas} limpiadas, ${limpieza.salteadas.length} salteadas en ${Math.round((performance.now() - t0) / 1000)} s`);
  const final = await verificarRespuestas(dbAdmin);
  const mudanzaOk = ver.faltan.length === 0 && ver.distintas.length === 0 && limpieza.salteadas.length === 0 && final.conTexto === 0 && final.sinTextoEnNingunLado.length === 0;
  console.log(`  ${mudanzaOk ? 'mudanza completa ✓' : 'MUDANZA INCOMPLETA ✗'}`);
  if (!mudanzaOk) process.exitCode = 1;

  console.log('\nDespués de la mudanza:');
  fila('Alumno (con sus textos)', await medir(consultasAlumno(como(emailAlumno(0, 5)), emailAlumno(0, 5), COLEGIOS[0], 5 % NIVELES, true)));
  fila('Docente (un nivel, con textos)', await medir(consultasDocente(true)));
  fila('Directivo (2 colegios)', await medir(consultasEquipo(como(DIRECTIVO_2), [COLEGIOS[0], COLEGIOS[1]])));
  fila('Admin (todo)', await medir(consultasAdmin()));

  console.log('\n120 alumnos entrando a la vez (un curso entero de un colegio):');
  const t = performance.now();
  const resultados = await Promise.allSettled(
    Array.from({ length: 120 }, (_, i) => medir(consultasAlumno(como(emailAlumno(1, i)), emailAlumno(1, i), COLEGIOS[1], i % NIVELES, true))),
  );
  const fallidos = resultados.filter((r) => r.status === 'rejected');
  const ok = resultados.filter((r): r is PromiseFulfilledResult<Medida> => r.status === 'fulfilled').map((r) => r.value);
  const lecturas = ok.reduce((s, m) => s + m.docs, 0);
  console.log(`  ${ok.length} entraron bien, ${fallidos.length} fallaron, ${lecturas} lecturas en total, ${Math.round(performance.now() - t)} ms`);
  if (fallidos.length) console.log('  primer error:', (fallidos[0] as PromiseRejectedResult).reason?.message);

  await env.cleanup();
  if (fallidos.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
