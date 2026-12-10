/**
 * Pruebas de la lógica pura. Se corren con:  npm test
 *
 * No hay framework: son afirmaciones de node:assert. Alcanza para lo que hay
 * que cuidar acá, que es que las reglas de desbloqueo, el avance y la
 * conversión de contenido no se rompan en silencio.
 */
import assert from 'node:assert/strict';
import { ActivitySubmission, ClassItem, Student } from '../src/types';
import {
  agruparPorModulo,
  calcularProgresos,
  construirRecorrido,
  etiquetaClase,
  porcentajeDe,
  resumir,
  sePuedeAbrir,
} from '../src/lib/recorrido';
import { colegiosDe, esEquipoDeColegio } from '../src/lib/roles';
import { calcularMetricas, entregasPorSemana, metricasDeCurso, metricasGenerales, metricasPorNivel, notaPromedio, recorridoPorClase, resumenDeEntregas } from '../src/lib/metricas';
import { avisoPrincipal, cuantoFalta, tonoDePaso } from '../src/lib/avisos';
import { alcanceDeBorrado } from '../src/lib/borrado';
import { contarPalabras, htmlATexto, textoAHtml, tieneTexto } from '../src/lib/contenido';
import { idDeYoutube, urlDeEmbed, urlDeYoutube } from '../src/lib/embeds';
import { esArchivoNuestro, esLinkSeguro, nombreParaRuta, normalizarLink, problemaDelArchivo, tipoDeArchivo } from '../src/lib/adjuntos';
import { aInputLocal, todaviaNo, urgencia, yaPaso } from '../src/lib/fechas';
import { alcanceDeCurso, etiquetaNivel, idDeCurso, inscripcionesDe, listaDeCursos, nivelEn, nivelesEn, nombreModulo } from '../src/lib/cursos';
import { esMazo, extraerHtmlDeArtifact, prepararMazo, prepararParaMostrar, problemaDelHtml, LIMITE_HTML_BYTES } from '../src/lib/htmlClase';
import { nivelesConActividad, seguimientoDelNivel } from '../src/lib/seguimiento';
import { assignedId, entregaEsDeLaClase, submissionId, submissionIdExistente, syllabusId } from '../src/classKeys';
import { CLAVE_RECARGA, cargarConRecarga } from '../src/lib/perezoso';
import { sinDatosPersonales } from '../src/lib/privacidad';
import { compararTodo, partirEntrega, sinTexto, textoDeEntrega, unirTextos } from '../src/lib/respuestas';
import type { EntregaGuardada, Respuesta } from '../src/lib/respuestas';
import { agruparErrores, navegadorCorto, vieneDeUnaExtension } from '../src/lib/errores';
import type { ErrorRegistrado } from '../src/lib/errores';
import { mismosDatos, queCambio } from '../src/lib/resguardo';

let pasaron = 0;
const fallas: string[] = [];
function prueba(nombre: string, fn: () => void) {
  try {
    fn();
    pasaron++;
  } catch (e) {
    fallas.push(`✗ ${nombre}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}

// ── Datos de prueba ─────────────────────────────────────────────
const AHORA = new Date('2026-11-09T12:00');
const COLE = 'Faro Benavidez';
const ANA = 'ana@faro.edu.ar';

const clase = (module: number, week: number, extra: Partial<ClassItem> = {}): ClassItem => ({
  level: 0,
  module,
  week,
  title: `M${module} C${week}`,
  text: '<p>x</p>',
  school: COLE,
  unlockAt: '2026-10-01T08:00',
  deadline: '2026-12-01T23:59',
  ...extra,
});

const entrega = (module: number | undefined, week: number, extra: Partial<ActivitySubmission> = {}): ActivitySubmission => ({
  classLevel: 0,
  classModule: module,
  classWeek: week,
  studentEmail: ANA,
  responseText: 'respuesta',
  submittedAt: '2026-10-20T10:00',
  ...extra,
});

const CURSO = [clase(2, 1), clase(1, 2), clase(1, 1), clase(1, 3), clase(1, 4)]; // desordenado a propósito
const alumna = { email: ANA, school: COLE, level: 0 };

// ── Recorrido ───────────────────────────────────────────────────
prueba('ordena por módulo y después por clase', () => {
  const orden = construirRecorrido(CURSO, [], alumna, AHORA).map((p) => etiquetaClase(p.clase));
  assert.deepEqual(orden, [
    'Módulo 1, clase 1', 'Módulo 1, clase 2', 'Módulo 1, clase 3', 'Módulo 1, clase 4', 'Módulo 2, clase 1',
  ]);
});

prueba('sin entregas: sólo la primera está disponible, el resto bloqueado', () => {
  const estados = construirRecorrido(CURSO, [], alumna, AHORA).map((p) => p.estado);
  assert.deepEqual(estados, ['disponible', 'bloqueada', 'bloqueada', 'bloqueada', 'bloqueada']);
});

prueba('entregar una clase destraba la siguiente', () => {
  const pasos = construirRecorrido(CURSO, [entrega(1, 1)], alumna, AHORA);
  assert.deepEqual(pasos.map((p) => p.estado), ['entregada', 'disponible', 'bloqueada', 'bloqueada', 'bloqueada']);
  assert.equal(pasos[2].anterior?.week, 2, 'la bloqueada dice cuál hay que entregar');
});

prueba('la clase 1 del módulo 2 NO se destraba con la clase 1 del módulo 1', () => {
  // Este era el bug de origen: cuatro "clase 1" distintas tratadas como la misma.
  const pasos = construirRecorrido(CURSO, [entrega(1, 1)], alumna, AHORA);
  const m2c1 = pasos.find((p) => p.clase.module === 2)!;
  assert.equal(m2c1.estado, 'bloqueada');
  assert.equal(m2c1.entrega, undefined);
});

prueba('una entrega vieja sin módulo cuenta como del módulo 1 y de ningún otro', () => {
  const pasos = construirRecorrido(CURSO, [entrega(undefined, 1)], alumna, AHORA);
  assert.equal(pasos[0].estado, 'entregada');
  assert.equal(pasos.find((p) => p.clase.module === 2)!.estado, 'bloqueada');
});

prueba('una clase con fecha de apertura futura está programada', () => {
  const curso = [clase(1, 1), clase(1, 2, { unlockAt: '2026-11-20T08:00' })];
  const pasos = construirRecorrido(curso, [entrega(1, 1)], alumna, AHORA);
  assert.equal(pasos[1].estado, 'programada');
  assert.equal(sePuedeAbrir(pasos[1]), false);
});

prueba('una clase ya entregada se puede abrir aunque le hayan corrido la fecha', () => {
  const curso = [clase(1, 1, { unlockAt: '2026-12-25T08:00' })];
  const pasos = construirRecorrido(curso, [entrega(1, 1)], alumna, AHORA);
  assert.equal(pasos[0].estado, 'entregada');
  assert.equal(sePuedeAbrir(pasos[0]), true);
});

prueba('no mezcla colegios, niveles ni plantillas del syllabus', () => {
  const mezcla = [
    clase(1, 1),
    clase(1, 2, { school: 'Faro Escobar' }),
    clase(1, 3, { level: 1 }),
    clase(1, 4, { school: undefined, isSyllabus: true }),
  ];
  assert.equal(construirRecorrido(mezcla, [], alumna, AHORA).length, 1);
});

prueba('no cuenta entregas de otro alumno', () => {
  const pasos = construirRecorrido(CURSO, [entrega(1, 1, { studentEmail: 'otro@faro.edu.ar' })], alumna, AHORA);
  assert.equal(pasos[0].estado, 'disponible');
});

prueba('el correo se compara sin distinguir mayúsculas', () => {
  const pasos = construirRecorrido(CURSO, [entrega(1, 1, { studentEmail: 'ANA@Faro.edu.ar' })], alumna, AHORA);
  assert.equal(pasos[0].estado, 'entregada');
});

prueba('resumen: cuenta, porcentaje y próxima clase', () => {
  const r = resumir(construirRecorrido(CURSO, [entrega(1, 1), entrega(1, 2)], alumna, AHORA));
  assert.equal(r.total, 5);
  assert.equal(r.entregadas, 2);
  assert.equal(r.disponibles, 1);
  assert.equal(r.porcentaje, 40);
  assert.equal(r.siguiente?.clase.week, 3);
});

prueba('resumen sin clases: 0 de 0 y 0%, no "0 de 1"', () => {
  const r = resumir(construirRecorrido([], [], alumna, AHORA));
  assert.deepEqual([r.total, r.entregadas, r.porcentaje, r.siguiente], [0, 0, 0, null]);
});

prueba('agrupa por módulo en orden', () => {
  const grupos = agruparPorModulo(construirRecorrido(CURSO, [], alumna, AHORA));
  assert.deepEqual(grupos.map((g) => [g.modulo, g.pasos.length]), [[1, 4], [2, 1]]);
});

// ── Avance calculado para el staff ──────────────────────────────
const alumno = (email: string, school: string, level = 0): Student => ({
  name: email, email, initials: 'XX', level, school, progress: 99, total: 99, status: 'warn',
});

prueba('el avance sale de clases y entregas, no del valor guardado', () => {
  const [s] = calcularProgresos([alumno(ANA, COLE)], CURSO, [entrega(1, 1), entrega(1, 2)], AHORA);
  assert.deepEqual([s.progress, s.total, s.status], [2, 5, 'ok']);
  assert.equal(porcentajeDe(s), 40);
});

prueba('una entrega de otro nivel no suma avance en éste', () => {
  const [s] = calcularProgresos([alumno(ANA, COLE)], CURSO, [entrega(1, 1, { classLevel: 2 })], AHORA);
  assert.equal(s.progress, 0);
});

prueba('"demorado" sólo si debe una clase con el plazo vencido', () => {
  const curso = [clase(1, 1, { deadline: '2026-11-01T23:59' }), clase(1, 2)];
  const [debe] = calcularProgresos([alumno(ANA, COLE)], curso, [], AHORA);
  const [alDia] = calcularProgresos([alumno(ANA, COLE)], curso, [entrega(1, 1)], AHORA);
  assert.equal(debe.status, 'warn');
  assert.equal(alDia.status, 'ok');
});

prueba('un alumno cuyo colegio no tiene clases cargadas queda en 0 de 0 sin romper nada', () => {
  const [s] = calcularProgresos([alumno('b@x.com', 'Global School')], CURSO, [], AHORA);
  assert.deepEqual([s.progress, s.total, s.status, porcentajeDe(s)], [0, 0, 'ok', 0]);
});

// ── Métricas ────────────────────────────────────────────────────
prueba('métricas: sin plazos vencidos no inventa un 100%', () => {
  const st = calcularProgresos([alumno(ANA, COLE)], CURSO, [], AHORA);
  const m = calcularMetricas(st, CURSO, [], [COLE, 'Faro Escobar'], AHORA);
  assert.equal(m.esperadas, 0);
  assert.equal(m.pctATiempo, null);
  assert.equal(m.pctEntregadas, null);
  assert.equal(m.colegiosConAlumnos, 1);
  assert.equal(m.porColegio[1].progresoPromedio, null, 'colegio sin alumnos: sin promedio');
});

prueba('métricas: sin alumnos, cero colegios activos (no los seis del convenio)', () => {
  const m = calcularMetricas([], CURSO, [], [COLE], AHORA);
  assert.equal(m.colegiosConAlumnos, 0);
  assert.equal(m.progresoPromedio, null);
});

prueba('métricas: distingue entregado a tiempo de entregado tarde', () => {
  const curso = [clase(1, 1, { deadline: '2026-10-15T23:59' }), clase(1, 2, { deadline: '2026-10-25T23:59' })];
  const entregas = [
    entrega(1, 1, { submittedAt: '2026-10-10T10:00' }), // a tiempo
    entrega(1, 2, { submittedAt: '2026-10-30T10:00' }), // tarde
  ];
  const st = calcularProgresos([alumno(ANA, COLE), alumno('b@faro.edu.ar', COLE)], curso, entregas, AHORA);
  const m = calcularMetricas(st, curso, entregas, [COLE], AHORA);
  assert.equal(m.esperadas, 4);
  assert.equal(m.entregadas, 2);
  assert.equal(m.aTiempo, 1);
  assert.equal(m.pctEntregadas, 50);
  assert.equal(m.pctATiempo, 25);
});

prueba('métricas por curso: cada curso cuenta sus clases, sus entregas y su nivel', () => {
  // Ana: Finanzas nivel 0 y Vida Adulta nivel 2. Beto: sólo Finanzas.
  const ana = { ...alumno(ANA, COLE), inscripciones: [{ course: 'finanzas', level: 0 }, { course: 'vida-adulta', level: 2 }] };
  const beto = alumno('b@faro.edu.ar', COLE);
  const clases = [
    clase(1, 1, { deadline: '2026-10-15T23:59' }),                                     // Finanzas N0, vencida
    clase(1, 1, { course: 'vida-adulta', level: 2, deadline: '2026-10-15T23:59' }),    // Vida Adulta N2, vencida
    clase(1, 2, { course: 'vida-adulta', level: 2, deadline: '2026-10-25T23:59' }),    // Vida Adulta N2, vencida
  ];
  const entregas = [
    entrega(1, 1, { classLevel: 2, classCourse: 'vida-adulta', submittedAt: '2026-10-10T10:00' }),
  ];
  const fin = metricasDeCurso('finanzas', [ana, beto], clases, entregas, [COLE], AHORA);
  assert.equal(fin.alumnos, 2);
  assert.equal(fin.esperadas, 2, 'una clase vencida de Finanzas por alumno');
  assert.equal(fin.entregadas, 0, 'la entrega de Vida Adulta no cuenta en Finanzas');
  const va = metricasDeCurso('vida-adulta', [ana, beto], clases, entregas, [COLE], AHORA);
  assert.equal(va.alumnos, 1, 'Beto no cursa Vida Adulta');
  assert.equal(va.esperadas, 2);
  assert.equal(va.entregadas, 1);
  assert.equal(va.pctATiempo, 50);
  assert.equal(va.porColegio[0].progresoPromedio, 50);
});

prueba('métricas: el avance promedio no cuenta como 0% a quien todavía no tiene clases', () => {
  const st = calcularProgresos([alumno(ANA, COLE), alumno('b@x.com', 'Global School')], CURSO, [entrega(1, 1)], AHORA);
  const m = calcularMetricas(st, CURSO, [entrega(1, 1)], [COLE, 'Global School'], AHORA);
  assert.equal(m.progresoPromedio, 20, 'Ana: 1 de 5. El de Global School no tiene clases y no baja el promedio');
  assert.equal(m.sinClases, 1);
  assert.equal(m.porColegio[1].progresoPromedio, null, 'colegio con alumnos pero sin clases: sin promedio');
});

prueba('métricas: cuenta los alumnos atrasados', () => {
  const curso = [clase(1, 1, { deadline: '2026-10-15T23:59' })];
  const st = calcularProgresos([alumno(ANA, COLE), alumno('b@faro.edu.ar', COLE)], curso, [entrega(1, 1)], AHORA);
  assert.equal(calcularMetricas(st, curso, [entrega(1, 1)], [COLE], AHORA).demorados, 1);
});

prueba('entregas para el admin: sin corregir, espera, demora de corrección y notas', () => {
  const curso = [clase(1, 1, { deadline: '2026-10-15T23:59' }), clase(1, 2, { deadline: '2026-10-25T23:59' }), clase(1, 3)];
  const entregas = [
    entrega(1, 1, { submittedAt: '2026-10-10T10:00', school: COLE, grade: 'Excelente', correctedAt: '2026-10-12T10:00' }),
    entrega(1, 2, { submittedAt: '2026-10-30T10:00', school: COLE, grade: 'Muy bueno' as never, correctedAt: '2026-10-31T10:00' }),
    entrega(1, 3, { submittedAt: '2026-11-06T12:00', school: COLE }),
    entrega(1, 1, { classCourse: 'vida-adulta', submittedAt: '2026-11-08T10:00' }), // otro curso: no cuenta
  ];
  const r = resumenDeEntregas('finanzas', [{ ...alumno(ANA, COLE), name: 'Ana' }], curso, entregas, AHORA);
  assert.equal(r.total, 3);
  assert.equal(r.sinCorregir, 1);
  assert.equal(r.corregidas, 2);
  assert.equal(r.esperaMasLarga, 3, 'la sin corregir es del 6/11 y hoy es 9/11');
  assert.equal(r.diasDeCorreccion, 1.5, '2 días y 1 día');
  assert.equal(r.notas.Excelente, 1);
  assert.equal(r.notas['Muy bien'], 1, 'las notas viejas "Muy bueno" se cuentan como "Muy bien"');
  assert.equal(r.ultimaSemana, 1);
  assert.equal(r.sinCorregirPorColegio[COLE], 1);
  assert.deepEqual(r.recientes.map((x) => [x.semana, x.aTiempo, x.alumno]), [[3, true, 'Ana'], [2, false, 'Ana'], [1, true, 'Ana']]);
});

prueba('entregas para el admin: sin entregas no inventa demoras', () => {
  const r = resumenDeEntregas('finanzas', [], CURSO, [], AHORA);
  assert.deepEqual([r.total, r.esperaMasLarga, r.diasDeCorreccion, r.recientes.length], [0, null, null, 0]);
});

prueba('entregas por semana: lunes a domingo, la actual al final, sin otros cursos', () => {
  // AHORA es lunes 9/11/2026 12:00.
  const entregas = [
    entrega(1, 1, { submittedAt: '2026-11-09T09:00' }),  // esta semana
    entrega(1, 2, { submittedAt: '2026-11-08T23:00' }),  // domingo: semana anterior
    entrega(1, 3, { submittedAt: '2026-11-02T00:30' }),  // lunes de la semana anterior
    entrega(1, 4, { submittedAt: '2026-09-01T10:00' }),  // fuera de las 8 semanas
    entrega(1, 1, { submittedAt: '2026-11-09T10:00', classCourse: 'vida-adulta' }),
  ];
  const s = entregasPorSemana('finanzas', entregas, AHORA, 8);
  assert.equal(s.length, 8);
  assert.equal(s[7].inicio.getDate(), 9);
  assert.deepEqual(s.map((x) => x.entregas), [0, 0, 0, 0, 0, 0, 2, 1]);
});

prueba('recorrido por clase: de los que la tienen abierta, cuántos la entregaron', () => {
  const curso = [clase(1, 1), clase(1, 2), clase(1, 3, { unlockAt: '2026-12-01T08:00' }), clase(1, 1, { school: 'Otro' })];
  const st = [alumno(ANA, COLE), alumno('b@faro.edu.ar', COLE), alumno('c@otro.com', 'Otro')];
  const entregas = [entrega(1, 1), entrega(1, 2), entrega(1, 1, { studentEmail: 'b@faro.edu.ar' })];
  const r = recorridoPorClase('finanzas', st, curso, entregas, AHORA);
  assert.deepEqual(r.map((p) => [p.semana, p.alumnos, p.entregaron, p.pct]), [[1, 3, 2, 67], [2, 2, 1, 50]], 'la clase 3 todavía no abrió');
});

prueba('varios niveles: un alumno puede hacer más de un nivel del mismo curso', () => {
  const ana = { ...alumno(ANA, COLE), inscripciones: [{ course: 'finanzas', level: 2 }, { course: 'finanzas', level: 0 }, { course: 'ia', level: 1 }] };
  assert.deepEqual(nivelesEn(ana, 'finanzas'), [0, 2]);
  assert.equal(nivelEn(ana, 'finanzas'), 0, 'el primero es el más bajo');
  assert.deepEqual(nivelesEn(ana, 'vida-adulta'), []);
  // Avance: suma las clases de los dos niveles.
  const clases = [clase(1, 1, { deadline: '2026-10-15T23:59' }), clase(1, 1, { level: 2, deadline: '2026-10-15T23:59' }), clase(1, 1, { level: 1 })];
  const entregas = [entrega(1, 1)];
  const [s] = calcularProgresos([ana], clases, entregas, AHORA);
  assert.deepEqual([s.progress, s.total, s.status], [1, 2, 'warn'], 'nivel 0 entregada, nivel 2 vencida; el nivel 1 no lo cursa');
  // Métricas: espera una entrega por cada nivel con plazo vencido.
  const m = metricasDeCurso('finanzas', [ana], clases, entregas, [COLE], AHORA);
  assert.deepEqual([m.esperadas, m.entregadas, m.progresoPromedio], [2, 1, 50]);
  // Recorrido: aparece en las clases de los dos niveles.
  const r = recorridoPorClase('finanzas', [ana], clases, entregas, AHORA);
  assert.deepEqual(r.map((p) => [p.nivel, p.alumnos, p.entregaron]), [[0, 1, 1], [2, 1, 0]]);
});

prueba('colegios de una cuenta: la lista si tiene varios, si no el suyo', () => {
  assert.deepEqual(colegiosDe({ school: 'A', colegios: ['A', 'B'] }), ['A', 'B']);
  assert.deepEqual(colegiosDe({ school: 'A' }), ['A'], 'cuentas de antes: un solo colegio');
  assert.deepEqual(colegiosDe({ school: 'A', colegios: [] }), ['A']);
  assert.deepEqual(colegiosDe({}), []);
  assert.equal(esEquipoDeColegio('docente'), true);
  assert.equal(esEquipoDeColegio('directivo'), true);
  assert.equal(esEquipoDeColegio('alumno'), false);
});

// ── Avisos del alumno ───────────────────────────────────────────
prueba('avisos: lo vencido sin entregar va primero, en rojo, y se puede abrir', () => {
  const curso = [clase(1, 1, { deadline: '2026-11-05T23:59' }), clase(1, 2, { deadline: '2026-11-09T20:00' })];
  const pasos = construirRecorrido(curso, [], alumna, AHORA);
  assert.equal(tonoDePaso(pasos[0], AHORA), 'vencida');
  assert.equal(tonoDePaso(pasos[1], AHORA), 'bloqueada');
  const a = avisoPrincipal(pasos, AHORA);
  assert.equal(a.tono, 'vencida');
  assert.equal(a.clase?.week, 1);
});

prueba('avisos: vence hoy, mañana o con tiempo, según lo que falta', () => {
  const con = (deadline: string) => avisoPrincipal(construirRecorrido([clase(1, 1, { deadline })], [], alumna, AHORA), AHORA);
  const hoy = con('2026-11-09T20:00');
  assert.equal(hoy.tono, 'hoy');
  assert.ok(hoy.titulo.includes('8 h'), hoy.titulo);
  assert.equal(con('2026-11-10T20:00').tono, 'manana');
  assert.equal(con('2026-11-20T20:00').tono, 'disponible');
});

prueba('avisos: al día con una clase por abrir avisa cuándo abre; sin nada, al día', () => {
  const curso = [clase(1, 1), clase(1, 2, { unlockAt: '2026-11-11T12:00' })];
  const pasos = construirRecorrido(curso, [entrega(1, 1)], alumna, AHORA);
  const a = avisoPrincipal(pasos, AHORA);
  assert.equal(a.tono, 'programada');
  assert.ok(a.titulo.includes('2 días'), a.titulo);
  assert.equal(a.clase, undefined, 'no hay botón para una clase que no abrió');
  assert.equal(avisoPrincipal(construirRecorrido([clase(1, 1)], [entrega(1, 1)], alumna, AHORA), AHORA).tono, 'aldia');
  assert.equal(avisoPrincipal([], AHORA).tono, 'vacio');
});

prueba('avisos: el botón siempre lleva a una clase que el campus deja abrir', () => {
  const casos = [
    { curso: [clase(1, 1, { deadline: '2026-11-05T23:59' }), clase(1, 2)], entregas: [] },          // vencida
    { curso: [clase(1, 1), clase(1, 2, { deadline: '2026-11-09T20:00' })], entregas: [entrega(1, 1)] }, // vence hoy
    { curso: [clase(1, 1), clase(1, 2)], entregas: [entrega(1, 1)] },                                // disponible
  ];
  for (const { curso, entregas } of casos) {
    const pasos = construirRecorrido(curso, entregas, alumna, AHORA);
    const a = avisoPrincipal(pasos, AHORA);
    const paso = pasos.find((p) => p.clase === a.clase);
    assert.ok(paso && sePuedeAbrir(paso), `${a.tono}: la clase del botón tiene que poder abrirse`);
    assert.equal(paso!.estado, 'disponible', 'lleva a la que le falta entregar, no a una ya entregada');
  }
});

prueba('avisos: cuánto falta, en palabras', () => {
  assert.equal(cuantoFalta('2026-11-09T12:40', AHORA), '40 min');
  assert.equal(cuantoFalta('2026-11-09T17:00', AHORA), '5 h');
  assert.equal(cuantoFalta('2026-11-10T12:00', AHORA), '1 día');
  assert.equal(cuantoFalta('2026-11-08T12:00', AHORA), '');
});

// ── Alcance de un borrado ───────────────────────────────────────
prueba('borrar una plantilla se lleva sus copias y las entregas de ESA clase, no de otro módulo', () => {
  const plantilla = clase(1, 1, { school: undefined, isSyllabus: true });
  const classes = [
    plantilla,
    clase(1, 1),                               // copia en Faro Benavidez
    clase(1, 1, { school: 'Faro Escobar' }),   // copia en otro colegio
    clase(3, 1),                               // misma "clase 1", otro módulo: no se toca
  ];
  const submissions = [entrega(1, 1), entrega(undefined, 1, { studentEmail: 'viejo@faro.edu.ar' }), entrega(3, 1)];
  const r = alcanceDeBorrado(plantilla, { classes, submissions, students: [] });
  assert.equal(r.copias.length, 2);
  assert.deepEqual(r.colegios.sort(), ['Faro Benavidez', 'Faro Escobar']);
  assert.equal(r.entregas.length, 2, 'la del módulo 1 y la vieja sin módulo; la del módulo 3 queda');
});

prueba('borrar la clase 1 del módulo 3 no arrastra una entrega vieja sin módulo', () => {
  const plantilla = clase(3, 1, { school: undefined, isSyllabus: true });
  const r = alcanceDeBorrado(plantilla, { classes: [plantilla], submissions: [entrega(undefined, 1)], students: [] });
  assert.equal(r.entregas.length, 0);
});

prueba('borrar la copia de un colegio no toca las entregas de otro colegio', () => {
  const copia = clase(1, 1);
  const submissions = [
    entrega(1, 1, { school: COLE }),
    entrega(1, 1, { studentEmail: 'b@escobar.edu.ar', school: 'Faro Escobar' }),
    entrega(1, 1, { studentEmail: 'viejo@faro.edu.ar' }), // sin colegio: se resuelve por el alumno
  ];
  const students = [alumno('viejo@faro.edu.ar', COLE)];
  const r = alcanceDeBorrado(copia, { classes: [copia], submissions, students });
  assert.equal(r.copias.length, 0);
  assert.deepEqual(r.entregas.map((e) => e.studentEmail).sort(), [ANA, 'viejo@faro.edu.ar'].sort());
});

// ── Cursos ──────────────────────────────────────────────────────
prueba('Finanzas conserva sus IDs de siempre; los otros cursos llevan el suyo', () => {
  assert.equal(syllabusId(0, 1, 1), 'syllabus_l0_m1_w1');
  assert.equal(syllabusId(0, 1, 1, 'finanzas'), 'syllabus_l0_m1_w1');
  assert.equal(syllabusId(0, 1, 1, 'ia'), 'syllabus_cia_l0_m1_w1');
  assert.equal(assignedId('Faro Escobar', 0, 1, 1, 'vida-adulta'), 'assigned_sFaro_Escobar_cvida-adulta_l0_m1_w1');
  assert.equal(submissionId('a@b.com', 0, 2, 3, 'ia'), 'a_b.com_cia_l0_m2_w3');
  assert.equal(submissionIdExistente('a@b.com', 0, 2, 3, 'ia'), 'a_b.com_cia_l0_m2_w3');
  assert.equal(submissionIdExistente('a@b.com', 0, undefined, 3), 'a_b.com_l0_w3');
});

prueba('una entrega de otro curso no cuenta para la misma clase de Finanzas', () => {
  const clIA = clase(1, 1, { course: 'ia' });
  assert.equal(entregaEsDeLaClase(entrega(1, 1), clase(1, 1)), true);
  assert.equal(entregaEsDeLaClase(entrega(1, 1), clIA), false);
  assert.equal(entregaEsDeLaClase(entrega(1, 1, { classCourse: 'ia' }), clIA), true);
  assert.equal(entregaEsDeLaClase(entrega(1, 1, { classCourse: 'ia' }), clase(1, 1)), false);
});

prueba('el avance se cuenta por curso, con el nivel de cada inscripción', () => {
  const clases = [clase(1, 1), clase(1, 2), clase(1, 1, { course: 'ia', level: 2 })];
  const ana: Student = { ...alumno(ANA, COLE), level: 0, inscripciones: [{ course: 'finanzas', level: 0 }, { course: 'ia', level: 2 }] };
  const entregas = [entrega(1, 1), entrega(1, 1, { classCourse: 'ia', classLevel: 2 })];
  const [fin] = calcularProgresos([ana], clases, entregas, AHORA);
  const [ia] = calcularProgresos([ana], clases, entregas, AHORA, 'ia');
  assert.deepEqual([fin.progress, fin.total], [1, 2]);
  assert.deepEqual([ia.progress, ia.total], [1, 1]);
  const [nada] = calcularProgresos([alumno('b@x.com', COLE)], clases, [], AHORA, 'ia');
  assert.equal(nada.total, 0, 'quien no cursa IA no tiene clases de IA');
});

prueba('inscripciones: sin lista, el alumno está en Finanzas en su nivel', () => {
  assert.deepEqual(inscripcionesDe({ level: 2 }), [{ course: 'finanzas', level: 2 }]);
  assert.equal(nivelEn({ level: 1 }, 'ia'), undefined);
  assert.equal(nivelEn({ inscripciones: [{ course: 'ia', level: 3 }] }, 'ia'), 3);
  assert.equal(idDeCurso('Vida Adulta 6° año'), 'vida-adulta-6-ano');
});

// ── Contenido ───────────────────────────────────────────────────
prueba('títulos, párrafos y saltos de línea', () => {
  assert.equal(
    textoAHtml('### Ahorro\n\nPrimera línea\nsegunda línea\n\nOtro párrafo'),
    '<h3>Ahorro</h3><p>Primera línea<br>segunda línea</p><p>Otro párrafo</p>'
  );
});

prueba('la última viñeta se convierte aunque el texto no termine en salto de línea', () => {
  assert.equal(textoAHtml('* uno\n* dos'), '<ul><li>uno</li><li>dos</li></ul>');
});

prueba('una lista al principio queda dentro de su <ul>', () => {
  assert.equal(textoAHtml('* a\n* b\n\nTexto'), '<ul><li>a</li><li>b</li></ul><p>Texto</p>');
});

prueba('negrita, itálica y separador se convierten', () => {
  assert.equal(
    textoAHtml('Esto es **clave** y *esto* también\n\n---\n\nFin'),
    '<p>Esto es <strong>clave</strong> y <em>esto</em> también</p><hr><p>Fin</p>'
  );
});

prueba('una cuenta con asteriscos no se vuelve itálica', () => {
  assert.equal(textoAHtml('2 * 3 * 4 = 24'), '<p>2 * 3 * 4 = 24</p>');
  assert.equal(textoAHtml('$100*1.5*2'), '<p>$100*1.5*2</p>');
});

prueba('el HTML pegado a mano pasa sin envolver ni romperse', () => {
  assert.equal(
    textoAHtml('<img src="https://x.com/a.png" alt="a">\n\nMirá <a href="https://x.com">esto</a>'),
    '<img src="https://x.com/a.png" alt="a"><p>Mirá <a href="https://x.com">esto</a></p>'
  );
});

prueba('ida y vuelta estable: guardar, abrir y volver a guardar no cambia nada', () => {
  const texto = '## Título\n\nUn párrafo con **negrita**\ny otra línea\n\n* uno\n* dos con *itálica*\n\n---\n\n### Cierre\n\nFin';
  const html = textoAHtml(texto);
  assert.equal(htmlATexto(html), texto);
  assert.equal(textoAHtml(htmlATexto(html)), html);
});

prueba('abre el formato viejo con <li> sueltos y lo deja bien armado', () => {
  const viejo = '<h3>1. Funciones</h3><p>El dinero sirve para:</p><li>Medio de cambio</li><li>Unidad de cuenta</li><p>Fin</p>';
  const texto = htmlATexto(viejo);
  assert.equal(texto, '### 1. Funciones\n\nEl dinero sirve para:\n\n* Medio de cambio\n* Unidad de cuenta\n\nFin');
  assert.equal(
    textoAHtml(texto),
    '<h3>1. Funciones</h3><p>El dinero sirve para:</p><ul><li>Medio de cambio</li><li>Unidad de cuenta</li></ul><p>Fin</p>'
  );
});

prueba('repara la viñeta que la versión anterior dejaba a medio convertir', () => {
  const roto = '<ul><li>50% Necesidades</li>* 30% Deseos</ul>';
  assert.equal(textoAHtml(htmlATexto(roto)), '<ul><li>50% Necesidades</li><li>30% Deseos</li></ul>');
});

prueba('un párrafo que empieza con "1." sigue siendo un párrafo', () => {
  // Convertirlo en lista numerada renumeraría contenido ya publicado.
  assert.equal(textoAHtml('2. Segundo concepto'), '<p>2. Segundo concepto</p>');
});

prueba('las listas numeradas pegadas como HTML sobreviven a la ida y vuelta', () => {
  const html = '<p>Pasos:</p><ol><li>Uno</li><li>Dos</li></ol>';
  assert.equal(textoAHtml(htmlATexto(html)), html);
});

prueba('texto vacío', () => {
  assert.equal(textoAHtml(''), '');
  assert.equal(textoAHtml('   \n\n  '), '');
  assert.equal(htmlATexto(''), '');
  assert.equal(tieneTexto('<p> </p><br>'), false);
  assert.equal(tieneTexto('<p>hola</p>'), true);
  assert.equal(contarPalabras('  uno  dos\ntres '), 3);
  assert.equal(contarPalabras(''), 0);
});

// ── Embeds ──────────────────────────────────────────────────────
prueba('reconoce todas las formas de enlace de YouTube', () => {
  for (const url of [
    'dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?feature=share&v=dQw4w9WgXcQ&t=10s',
    'https://youtu.be/dQw4w9WgXcQ?si=abc',
    'https://www.youtube.com/embed/dQw4w9WgXcQ',
    'https://www.youtube.com/shorts/dQw4w9WgXcQ',
  ]) assert.equal(idDeYoutube(url), 'dQw4w9WgXcQ', url);
  assert.equal(idDeYoutube('https://vimeo.com/123'), '');
  assert.equal(idDeYoutube(''), '');
});

prueba('el reproductor usa el dominio sin cookies', () => {
  assert.equal(urlDeYoutube('dQw4w9WgXcQ'), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0');
  assert.equal(urlDeYoutube(''), '');
  assert.equal(urlDeYoutube(undefined), '');
});

prueba('extrae el src de un iframe pegado, con comillas rectas o tipográficas', () => {
  assert.equal(urlDeEmbed('<iframe src="https://gamma.app/embed/abc" style="x"></iframe>'), 'https://gamma.app/embed/abc');
  assert.equal(urlDeEmbed('<iframe src=“https://gamma.app/embed/abc” allow></iframe>'), 'https://gamma.app/embed/abc');
  assert.equal(urlDeEmbed('  https://docs.google.com/presentation/d/e/x/embed  '), 'https://docs.google.com/presentation/d/e/x/embed');
});

prueba('descarta todo lo que no sea https', () => {
  assert.equal(urlDeEmbed('javascript:alert(document.cookie)'), '');
  assert.equal(urlDeEmbed('<iframe src="javascript:alert(1)"></iframe>'), '');
  assert.equal(urlDeEmbed('http://sitio-sin-cifrar.com'), '');
  assert.equal(urlDeEmbed('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(urlDeEmbed('cualquier cosa'), '');
  assert.equal(urlDeEmbed(''), '');
});

// ── Fechas ──────────────────────────────────────────────────────
prueba('la fecha para el input es hora local, no UTC', () => {
  const d = new Date(2026, 10, 9, 15, 5); // 9 nov 2026, 15:05 hora local
  assert.equal(aInputLocal(d), '2026-11-09T15:05');
  // Ida y vuelta: lo que se guarda vuelve a ser el mismo instante.
  assert.equal(new Date(aInputLocal(d)).getTime(), d.getTime());
});

prueba('"ahora" publicado con la fecha por defecto no queda programado', () => {
  const ahora = new Date(2026, 10, 9, 15, 5, 30);
  assert.equal(todaviaNo(aInputLocal(ahora), ahora), false);
});

prueba('urgencia y vencimientos', () => {
  assert.equal(urgencia('2026-11-09T20:00', AHORA), 'Vence hoy');
  assert.equal(urgencia('2026-11-10T20:00', AHORA), 'Vence mañana');
  assert.equal(urgencia('2026-11-15T20:00', AHORA), null);
  assert.equal(urgencia('2026-11-01T20:00', AHORA), null, 'ya vencida');
  assert.equal(urgencia(undefined, AHORA), null);
  assert.equal(yaPaso('2026-11-01T20:00', AHORA), true);
  assert.equal(yaPaso('', AHORA), false);
  assert.equal(yaPaso('no es una fecha', AHORA), false);
  assert.equal(todaviaNo(undefined, AHORA), false);
});

prueba('borrar un curso cuenta sólo lo suyo, nunca Finanzas', () => {
  const datos = {
    classes: [{ isSyllabus: true }, { course: 'ia', isSyllabus: true }, { course: 'ia', isSyllabus: false }, { course: 'ia', isSyllabus: false }],
    submissions: [{}, { classCourse: 'ia' }],
    usuarios: [{}, { inscripciones: [{ course: 'ia', level: 0 }] }, { inscripciones: [{ course: 'finanzas', level: 1 }] }],
  };
  assert.deepEqual(alcanceDeCurso('ia', datos), { plantillas: 1, publicadas: 2, entregas: 1, alumnos: 1 });
  assert.deepEqual(alcanceDeCurso('otro', datos), { plantillas: 0, publicadas: 0, entregas: 0, alumnos: 0 });
});

prueba('los nombres editados de niveles y módulos se usan, y vacíos vuelven a los de siempre', () => {
  const ia = { id: 'ia', name: 'IA', desc: '', accent: 'x', niveles: [{ name: 'Arranque' }, { name: '  ' }], modulos: { '0_2': 'Prompts', '0_3': ' ' } };
  assert.equal(etiquetaNivel(ia, 0), 'Nivel 0 · Arranque');
  assert.equal(etiquetaNivel(ia, 1), 'Nivel 1');
  assert.equal(nombreModulo(ia, 0, 2), 'Prompts');
  assert.equal(nombreModulo(ia, 0, 3), 'Bloque Pedagógico 3');
  // Finanzas editada: se combina con la de siempre y sigue primera.
  const lista = listaDeCursos([ia, { id: 'finanzas', name: 'Finanzas', desc: '', accent: 'y' }]);
  assert.equal(lista[0].id, 'finanzas');
  assert.equal(lista[0].name, 'Finanzas');
  assert.equal(lista.length, 2);
});

prueba('HTML de claude.ai: se saca el motor de claude.ai y queda sólo lo del autor', () => {
  const motor = '<!doctype html><html><head><!-- frame-runtime --><script>window.__FRAME_PREAMBLE={}</script><script>claude()</script><meta charset=utf8><style>body{margin:0}</style></head><body>';
  const autor = '<!doctype html>\n<html lang="es"><head><meta charset="utf-8"><title>Clase</title></head>\n<body><div id=app></div><script>render()</script>\n</body></html>';
  const limpio = extraerHtmlDeArtifact(motor + autor + '\n\n</body></html>');
  assert.ok(!limpio.includes('frame-runtime'));
  assert.ok(!limpio.includes('claude()'));
  assert.ok(limpio.startsWith('<!doctype html>'));
  assert.ok(limpio.includes('render()'));
  assert.equal((limpio.match(/<\/body>/g) || []).length, 1);
  // Un HTML común no se toca.
  assert.equal(extraerHtmlDeArtifact('  <p>hola</p> '), '<p>hola</p>');
});

prueba('HTML de clase: se rechaza vacío, no-HTML o demasiado pesado', () => {
  assert.ok(problemaDelHtml('   '));
  assert.ok(problemaDelHtml('solo texto plano'));
  assert.equal(problemaDelHtml('<html><body><p>ok</p></body></html>'), null);
  assert.ok(problemaDelHtml('<p>' + 'x'.repeat(LIMITE_HTML_BYTES) + '</p>'));
});

prueba('HTML de clase: se le pone el tema del campus y el puente una sola vez', () => {
  const html = '<!doctype html><html lang="es" data-theme="light"><head><title>x</title></head><body><p>a</p><script>var s="</body>"</script></body></html>';
  const listo = prepararParaMostrar(html, 'dark');
  assert.ok(listo.includes('<html lang="es" data-theme="dark">'));
  assert.ok(listo.includes('<meta name="color-scheme" content="dark">'));
  assert.equal((listo.match(/fintly-html/g) || []).length, 1);
  // El puente queda antes del último </body>, no adentro del script.
  assert.ok(listo.indexOf('fintly-html') > listo.indexOf('var s='));
  // Sin <html> ni <head>, igual funciona.
  assert.ok(prepararParaMostrar('<p>hola</p>', 'light').includes('fintly-html'));
});

prueba('HTML de clase: reconoce un mazo de Claude Slides y le pone su puente', () => {
  const mazo = '<!doctype html><html><head></head><body><main><section class="deck-slide" id="1"><div>a</div></section></main><div class="deck-pager"></div></body></html>';
  assert.equal(esMazo(mazo), true);
  assert.equal(esMazo('<html><body><section class="intro">x</section></body></html>'), false, 'una lectura no es un mazo');
  const listo = prepararMazo(mazo);
  assert.equal((listo.match(/fintly-html/g) || []).length, 1);
  assert.ok(listo.indexOf('fintly-html') > listo.indexOf('deck-pager'), 'el puente va al final del body');
  assert.ok(!listo.includes('overflow-y:hidden'), 'al mazo no se le agrega el puente de alto de las lecturas');
});

// ── Seguimiento del docente ─────────────────────────────────────
prueba('seguimiento: quién entregó, quién falta y qué está por corregir en cada clase', () => {
  const BETO = 'beto@faro.edu.ar';
  const CAMI = 'cami@faro.edu.ar';
  const alumnos = [
    alumno(ANA, COLE), alumno(BETO, COLE), alumno(CAMI, COLE),
    alumno('otro@otro.edu.ar', 'Global School'), // otro colegio: no cuenta
    alumno('nivel1@faro.edu.ar', COLE, 1),       // otro nivel: no cuenta
  ];
  const clases = [
    clase(1, 1, { deadline: '2026-11-01T23:59' }),               // cerrada
    clase(1, 2),                                                 // abierta
    clase(1, 3, { unlockAt: '2026-11-20T08:00' }),               // programada
  ];
  const entregas = [
    entrega(1, 1, { grade: 'Excelente' }),                                       // Ana, corregida
    entrega(1, 1, { studentEmail: BETO, submittedAt: '2026-11-03T10:00' }),      // Beto, tarde y sin corregir
    entrega(1, 2),                                                               // Ana, sin corregir
  ];
  const s = seguimientoDelNivel('finanzas', COLE, 0, alumnos, clases, entregas, AHORA);

  assert.equal(s.alumnos.length, 3, 'sólo los de ese colegio y ese nivel');
  assert.deepEqual(s.clases[0].entregaron.map((e) => e.alumno.email).sort(), [ANA, BETO]);
  assert.deepEqual(s.clases[0].faltan.map((a) => a.email), [CAMI]);
  assert.equal(s.clases[0].cerrada, true);
  assert.equal(s.clases[2].abierta, false);
  assert.equal(s.clases[0].entregaron.find((e) => e.alumno.email === BETO)!.tarde, true);

  const cami = s.alumnos.find((f) => f.alumno.email === CAMI)!;
  assert.deepEqual(cami.celdas.map((c) => c.estado), ['vencida', 'pendiente', 'programada']);
  const ana = s.alumnos.find((f) => f.alumno.email === ANA)!;
  assert.deepEqual(ana.celdas.map((c) => c.estado), ['corregida', 'sinCorregir', 'programada']);
  assert.equal(ana.abiertas, 2);

  assert.equal(s.porCorregir.length, 2);
  assert.equal(s.porCorregir[0].alumno.email, ANA, 'la más vieja primero');
  assert.equal(s.atrasados, 1, 'sólo Cami debe una clase vencida');
  // Ana 2/2, Beto 1/2, Cami 0/2 → 50%
  assert.equal(s.avancePromedio, 50);
});

prueba('seguimiento: niveles con alumnos o clases en el colegio', () => {
  const alumnos = [alumno(ANA, COLE, 0), alumno('x@x', 'Global School', 3)];
  const clases = [clase(1, 1, { level: 2 }), clase(1, 1, { level: 1, school: 'Global School' })];
  assert.deepEqual(nivelesConActividad('finanzas', COLE, alumnos, clases), [0, 2]);
});

// ── Directivo: nota promedio y por nivel ────────────────────────
prueba('nota promedio: escala de 1 a 4, ignora las sin corregir y normaliza las viejas', () => {
  assert.deepEqual(notaPromedio([]), { valor: null, etiqueta: null, correcciones: 0 });
  const n = notaPromedio([
    entrega(1, 1, { grade: 'Excelente' }),
    entrega(1, 2, { grade: 'Muy bueno' as any }), // vieja: cuenta como "Muy bien"
    entrega(1, 3, { grade: 'Bien' }),
    entrega(1, 4),                                 // sin corregir: no cuenta
  ]);
  assert.equal(n.valor, 3);
  assert.equal(n.etiqueta, 'Muy bien');
  assert.equal(n.correcciones, 3);
});

prueba('por nivel: cada nivel con sus alumnos, su avance y su nota', () => {
  const BETO = 'beto@faro.edu.ar';
  const alumnos = [alumno(ANA, COLE, 0), alumno(BETO, COLE, 1)];
  const clases = [clase(1, 1), clase(1, 2), clase(1, 1, { level: 1 })];
  const entregas = [
    entrega(1, 1, { grade: 'Excelente' }),
    entrega(1, 1, { studentEmail: BETO, classLevel: 1, grade: 'Puede mejorar' }),
  ];
  const filas = metricasPorNivel('finanzas', alumnos, clases, entregas, AHORA);
  assert.deepEqual(filas.map((f) => [f.nivel, f.alumnos, f.avance, f.nota.etiqueta]), [
    [0, 1, 50, 'Excelente'],
    [1, 1, 100, 'Puede mejorar'],
  ]);
});

prueba('métricas generales: suman todos los cursos y cuentan a cada alumno una vez', () => {
  const BETO = 'beto@faro.edu.ar';
  const alumnos: Student[] = [
    { ...alumno(ANA, COLE), inscripciones: [{ course: 'finanzas', level: 0 }, { course: 'ia', level: 0 }] },
    { ...alumno(BETO, COLE), inscripciones: [{ course: 'ia', level: 0 }] },
  ];
  const clases = [clase(1, 1), clase(1, 1, { course: 'ia' }), clase(1, 2, { course: 'ia' })];
  const entregas = [
    entrega(1, 1, { grade: 'Excelente' }),                                 // Ana, Finanzas: 100%
    entrega(1, 1, { classCourse: 'ia', grade: 'Bien' }),                   // Ana, IA: 50%
    entrega(1, 1, { classCourse: 'ia', studentEmail: BETO }),              // Beto, IA: 50%, sin corregir
  ];
  const g = metricasGenerales(['finanzas', 'ia', 'vida'], alumnos, clases, entregas, [COLE], AHORA);
  assert.equal(g.alumnos, 2, 'Ana hace dos cursos pero es una sola alumna');
  assert.equal(g.avance, 67, '(100 + 50 + 50) / 3');
  assert.equal(g.nota.valor, 3, '(4 + 2) / 2');
  assert.deepEqual(g.porCurso.map((c) => [c.curso, c.metricas.alumnos, c.sinCorregir]), [['finanzas', 1, 0], ['ia', 2, 1]], 'un curso sin alumnos no aparece');
});

// ── Carga diferida a prueba de publicaciones (lib/perezoso) ─────
// Asincrónicas: se esperan antes de mostrar el resultado.
async function pruebaAsync(nombre: string, fn: () => Promise<void>) {
  try {
    await fn();
    pasaron++;
  } catch (e) {
    fallas.push(`✗ ${nombre}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}
function entornoFalso() {
  const datos = new Map<string, string>();
  const e = {
    recargas: 0,
    almacen: {
      getItem: (k: string) => datos.get(k) ?? null,
      setItem: (k: string, v: string) => void datos.set(k, v),
      removeItem: (k: string) => void datos.delete(k),
    },
    recargar: () => void e.recargas++,
  };
  return e;
}
const tardeONunca = <T,>(p: Promise<T>) =>
  Promise.race([p.then(() => 'resolvio'), new Promise((r) => setTimeout(() => r('colgada'), 20))]);

await pruebaAsync('perezoso: si el pedazo carga, lo devuelve y no recarga', async () => {
  const e = entornoFalso();
  const m = await cargarConRecarga(async () => ({ default: 'X' }), e);
  assert.equal(m.default, 'X');
  assert.equal(e.recargas, 0);
});
await pruebaAsync('perezoso: si falta el pedazo (versión vieja), recarga UNA vez y espera', async () => {
  const e = entornoFalso();
  const r = await tardeONunca(cargarConRecarga(() => Promise.reject(new Error('404')), e));
  assert.equal(r, 'colgada', 'mientras recarga no debe mostrar error');
  assert.equal(e.recargas, 1);
});
await pruebaAsync('perezoso: si después de recargar sigue fallando, muestra el error (sin bucle)', async () => {
  const e = entornoFalso();
  e.almacen.setItem(CLAVE_RECARGA, '1');
  await assert.rejects(cargarConRecarga(() => Promise.reject(new Error('sin internet')), e), /sin internet/);
  assert.equal(e.recargas, 0);
});
await pruebaAsync('perezoso: una carga buena borra la marca, así una publicación futura puede volver a recargar', async () => {
  const e = entornoFalso();
  e.almacen.setItem(CLAVE_RECARGA, '1');
  await cargarConRecarga(async () => ({ default: 'X' }), e);
  assert.equal(e.almacen.getItem(CLAVE_RECARGA), null);
});

// ── Registro de errores sin datos personales (lib/privacidad) ───
prueba('privacidad: saca correos y los IDs armados con un correo', () => {
  const t = sinDatosPersonales(
    'Missing permissions at submissions/ana.perez_gmail.com_l0_m1_w2 for ana.perez@gmail.com and juan_colegio.edu.ar_l1',
  );
  assert.ok(!t.includes('ana'), t);
  assert.ok(!t.includes('juan'), t);
  assert.ok(!t.includes('@'), t);
  assert.ok(t.startsWith('Missing permissions at submissions/'), t);
});
prueba('privacidad: un mensaje sin datos personales queda igual', () => {
  const m = 'TypeError: Cannot read properties of undefined (reading \'level\')';
  assert.equal(sinDatosPersonales(m), m);
});

// ── Texto de las entregas aparte (lib/respuestas) ───────────────
const entregaBase: ActivitySubmission = {
  classLevel: 0, classModule: 1, classWeek: 2, studentEmail: 'ana@x.com', school: 'SouthGreek',
  responseText: 'mi texto', submittedAt: '2026-12-01T10:00:00Z',
};
const liviana = (extra: Partial<EntregaGuardada> = {}): EntregaGuardada => ({ ...sinTexto(entregaBase), ...extra });

prueba('respuestas: partir una entrega deja el texto sólo en la respuesta', () => {
  const { liviana: l, respuesta } = partirEntrega(entregaBase);
  assert.equal('responseText' in l, false);
  assert.deepEqual(respuesta, { studentEmail: 'ana@x.com', classLevel: 0, responseText: 'mi texto', school: 'SouthGreek' });
});
prueba('respuestas: sin colegio, la respuesta tampoco lleva colegio (las reglas lo comparan)', () => {
  const { respuesta } = partirEntrega({ ...entregaBase, school: undefined });
  assert.equal('school' in respuesta, false);
});
prueba('respuestas: la corrección nunca manda el texto', () => {
  const c = sinTexto({ ...entregaBase, grade: 'Bien' as const });
  assert.equal('responseText' in c, false);
  assert.equal(c.grade, 'Bien');
});
prueba('respuestas: el texto de la entrega (versión vieja) manda sobre el de respuestas', () => {
  assert.equal(textoDeEntrega(liviana({ responseText: 'nuevo desde pestaña vieja' }), { responseText: 'viejo' }), 'nuevo desde pestaña vieja');
  assert.equal(textoDeEntrega(liviana(), { responseText: 'de respuestas' }), 'de respuestas');
  assert.equal(textoDeEntrega(liviana(), undefined), '');
  assert.equal(textoDeEntrega(liviana({ responseText: '' }), { responseText: 'x' }), '', 'un texto vacío adentro también manda');
});
prueba('respuestas: unir junta por id y no mezcla entregas', () => {
  const unidas = unirTextos(
    [{ id: 'a', data: liviana() }, { id: 'b', data: liviana({ classWeek: 3 }) }],
    new Map([['b', { responseText: 'texto de b' }], ['c', { responseText: 'huérfano' }]]),
  );
  assert.equal(unidas.length, 2);
  assert.equal(unidas[0].responseText, '');
  assert.equal(unidas[1].responseText, 'texto de b');
  assert.equal(unidas[1].classWeek, 3);
});
prueba('respuestas: la verificación detecta faltantes, diferencias y lo ya copiado', () => {
  const r = (extra: Partial<Respuesta> = {}): Respuesta => ({ studentEmail: 'ana@x.com', classLevel: 0, responseText: 'mi texto', school: 'SouthGreek', ...extra });
  const entregas = new Map<string, EntregaGuardada>([
    ['ok', { ...entregaBase }],
    ['falta', { ...entregaBase }],
    ['otroTexto', { ...entregaBase }],
    ['otroColegio', { ...entregaBase }],
    ['otroNivel', { ...entregaBase }],
    ['yaLimpia', liviana()],
    ['sinNada', liviana()],
  ]);
  const respuestas = new Map<string, Respuesta>([
    ['ok', r()],
    ['otroTexto', r({ responseText: 'mi texto ' })],
    ['otroColegio', r({ school: 'Faro' })],
    ['otroNivel', r({ classLevel: 1 })],
    ['yaLimpia', r()],
  ]);
  const inf = compararTodo(entregas, respuestas);
  assert.equal(inf.entregas, 7);
  assert.equal(inf.conTexto, 5);
  assert.equal(inf.copiadas, 1);
  assert.deepEqual(inf.faltan, ['falta']);
  assert.deepEqual(inf.distintas, ['otroTexto', 'otroColegio', 'otroNivel']);
  assert.deepEqual(inf.sinTextoEnNingunLado, ['sinNada']);
});

prueba('sinTexto tampoco manda la marca "pendiente" del navegador', () => {
  const e = { classLevel: 0, classWeek: 1, studentEmail: 'a@b.c', responseText: 'x', submittedAt: 'y', pendiente: true, grade: 'Bien' as const };
  assert.deepEqual(sinTexto(e), { classLevel: 0, classWeek: 1, studentEmail: 'a@b.c', submittedAt: 'y', grade: 'Bien' });
});

prueba('unirTextos conserva la marca "pendiente" (la pantalla la necesita)', () => {
  const u = unirTextos([{ id: 'a', data: { classLevel: 0, classWeek: 1, studentEmail: 'a@b.c', submittedAt: 'y', pendiente: true } }], new Map([['a', { responseText: 'hola' }]]));
  assert.equal(u[0].pendiente, true);
  assert.equal(u[0].responseText, 'hola');
});

// ── Resguardo de clases ─────────────────────────────────────────
prueba('mismosDatos ignora el orden de los campos y los vacíos', () => {
  assert.equal(mismosDatos({ a: 1, b: 'x' }, { b: 'x', a: 1 }), true);
  assert.equal(mismosDatos({ a: 1, c: undefined }, { a: 1 }), true);
  assert.equal(mismosDatos({ a: 1 }, { a: 2 }), false);
  assert.equal(mismosDatos({ a: 1 }, { a: 1, b: 'nuevo' }), false);
});

prueba('queCambio dice en palabras qué es distinto entre dos versiones', () => {
  const base = { level: 0, week: 1, title: 'Clase', text: 'hola', presentacionId: 'p1' };
  assert.deepEqual(queCambio(base, base), []);
  assert.deepEqual(queCambio(base, { ...base, presentacionId: 'p2', title: 'Otra' }), ['título', 'presentación']);
  assert.deepEqual(queCambio(base, { ...base, deadline: '2026-12-01T10:00' }), ['fecha de entrega']);
});

// ── Errores del campus (panel admin) ───────────────────────────
prueba('navegadorCorto reconoce los navegadores comunes', () => {
  assert.equal(navegadorCorto('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'), 'Chrome · Windows');
  assert.equal(navegadorCorto('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'), 'Safari · iPhone');
  assert.equal(navegadorCorto('Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36'), 'Samsung · Android');
  assert.equal(navegadorCorto('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0'), 'Edge · Windows');
  assert.equal(navegadorCorto('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'), 'Chrome · Chromebook');
  assert.equal(navegadorCorto(''), 'otro · otro');
});

prueba('vieneDeUnaExtension separa los errores de extensiones de los del campus', () => {
  assert.equal(vieneDeUnaExtension('TypeError: x\n    at h (chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js:1:761)'), true);
  assert.equal(vieneDeUnaExtension(undefined, 'moz-extension://abc/content.js'), true);
  assert.equal(vieneDeUnaExtension('safari-web-extension://abc/x.js'), true);
  assert.equal(vieneDeUnaExtension('TypeError: x\n    at https://campus.fintly.pro/assets/index-DovoSwkz.js:1:2'), false);
  assert.equal(vieneDeUnaExtension(undefined, undefined), false);
});

prueba('agruparErrores junta los iguales y ordena por el más reciente', () => {
  const e = (id: string, extra: Partial<ErrorRegistrado> = {}): ErrorRegistrado => ({
    id, mensaje: 'TypeError: x', donde: 'pantalla', rol: 'alumno', version: 'v1',
    navegador: 'Mozilla/5.0 (iPhone) Safari', cuando: 1000, ...extra,
  });
  const g = agruparErrores([
    e('a', { cuando: 1000 }),
    e('b', { cuando: 3000, rol: 'docente', version: 'v2' }),
    e('c', { mensaje: 'Otro', cuando: 5000 }),
    e('d', { donde: 'promesa', cuando: 2000 }), // mismo mensaje, otro lugar: otro grupo
  ]);
  assert.equal(g.length, 3);
  assert.equal(g[0].mensaje, 'Otro');
  assert.equal(g[1].veces, 2);
  assert.deepEqual(g[1].ids, ['a', 'b']);
  assert.equal(g[1].primera, 1000);
  assert.equal(g[1].ultima, 3000);
  assert.deepEqual(g[1].roles, ['alumno', 'docente']);
  assert.deepEqual(g[1].versiones, ['v1', 'v2']);
  assert.deepEqual(g[1].dispositivos, ['Safari · iPhone']);
  assert.equal(g[2].donde, 'promesa');
  assert.deepEqual(agruparErrores([]), []);
});

// ── Resultado ───────────────────────────────────────────────────

// ── Adjuntos de las entregas ──────────────────────────────────
prueba('links: acepta http/https y agrega https:// si falta', () => {
  assert.equal(normalizarLink('docs.google.com/d/abc'), 'https://docs.google.com/d/abc');
  assert.equal(normalizarLink('  https://youtu.be/x  '), 'https://youtu.be/x');
  assert.equal(normalizarLink('http://canva.com/a'), 'http://canva.com/a');
});
prueba('links: rechaza javascript:, data:, texto suelto y vacío', () => {
  assert.equal(normalizarLink('javascript:alert(1)'), null);
  assert.equal(normalizarLink('data:text/html,<b>x</b>'), null);
  assert.equal(normalizarLink('hola que tal'), null);
  assert.equal(normalizarLink('holaquetal'), null);
  assert.equal(normalizarLink(''), null);
  assert.equal(esLinkSeguro('javascript:alert(1)'), false);
  assert.equal(esLinkSeguro('https://x.com'), true);
});
prueba('archivos: acepta PDF, Word, Excel, PowerPoint e imágenes; no videos ni páginas web', () => {
  assert.equal(tipoDeArchivo({ name: 'tp.pdf', type: 'application/pdf' }), 'application/pdf');
  assert.equal(tipoDeArchivo({ name: 'tp.docx', type: '' }), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(tipoDeArchivo({ name: 'FOTO.JPG', type: '' }), 'image/jpeg');
  assert.equal(tipoDeArchivo({ name: 'x.html', type: 'text/html' }), null);
  assert.equal(tipoDeArchivo({ name: 'x.svg', type: 'image/svg+xml' }), null);
  assert.match(problemaDelArchivo({ name: 'v.mp4', size: 10, type: 'video/mp4' }, 0) ?? '', /link/);
  assert.match(problemaDelArchivo({ name: 'g.pdf', size: 11 * 1024 * 1024, type: 'application/pdf' }, 0) ?? '', /10 MB/);
  assert.match(problemaDelArchivo({ name: 'a.pdf', size: 10, type: 'application/pdf' }, 5) ?? '', /hasta 5/);
  assert.equal(problemaDelArchivo({ name: 'a.pdf', size: 10, type: 'application/pdf' }, 4), null);
});
prueba('archivos: sólo cuenta como archivo si viene de nuestro Storage', () => {
  assert.equal(esArchivoNuestro('https://firebasestorage.googleapis.com/v0/b/x/o/a.pdf?alt=media&token=1'), true);
  assert.equal(esArchivoNuestro('https://sitio-trucho.com/tp.pdf'), false);
  assert.equal(esArchivoNuestro('http://firebasestorage.googleapis.com/x'), false);
});
prueba('archivos: el nombre en la ruta no tiene barras ni acentos', () => {
  assert.equal(nombreParaRuta('../Trabajo práctico 1.pdf'), '.._Trabajo_practico_1.pdf');
  assert.ok(!nombreParaRuta('a/b\\c.pdf').includes('/'));
});
prueba('los adjuntos viajan con el texto (respuestas), nunca en la entrega liviana', () => {
  const adj = [{ tipo: 'link' as const, url: 'https://x.com' }];
  const e = { classLevel: 0, classModule: 1, classWeek: 1, studentEmail: 'a@x.com', school: 'SG', responseText: '', submittedAt: 'x', adjuntos: adj } as ActivitySubmission;
  const { liviana, respuesta } = partirEntrega(e);
  assert.equal('adjuntos' in liviana, false);
  assert.deepEqual(respuesta.adjuntos, adj);
  assert.equal('adjuntos' in sinTexto(e), false);
  const [unida] = unirTextos([{ id: '1', data: liviana }], new Map([['1', respuesta]]));
  assert.deepEqual(unida.adjuntos, adj);
  const [sinAdj] = unirTextos([{ id: '1', data: liviana }], new Map([['1', { responseText: 'hola' }]]));
  assert.equal('adjuntos' in sinAdj, false);
});

if (fallas.length > 0) {
  console.error(fallas.join('\n\n'));
  console.error(`\n${fallas.length} fallaron, ${pasaron} pasaron`);
  process.exit(1);
}
console.log(`✓ ${pasaron} pruebas pasaron`);
