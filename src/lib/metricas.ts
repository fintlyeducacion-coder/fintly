/**
 * metricas.ts
 * Números del panel de administración. Lógica pura.
 *
 * Estaban calculados dentro del componente, en cada render: por cada alumno,
 * por cada clase vencida, una búsqueda lineal en todas las entregas. Con cien
 * alumnos eso son cientos de miles de comparaciones por cada tecla que se
 * escribía en el buscador de la pantalla.
 */
import { ActivitySubmission, ClassItem, GradeType, Student } from '../types';
import { entregaEsDeLaClase } from '../classKeys';
import { normalizarNota } from '../data';
import { yaPaso } from './fechas';
import { calcularProgresos, porcentajeDe } from './recorrido';
import { cursoDe, cursoDeEntrega, nivelEn, nivelesEn } from './cursos';

/** Alumno con todos sus niveles en el curso que se mide (puede hacer más de uno). */
export type AlumnoEnCurso = Student & { niveles?: number[] };

export interface MetricasColegio {
  nombre: string;
  alumnos: number;
  /**
   * Promedio de avance de los alumnos que ya tienen clases publicadas.
   * null si no hay ninguno: no hay promedio que mostrar.
   */
  progresoPromedio: number | null;
  alDia: number;
  demorados: number;
}

export interface Metricas {
  alumnos: number;
  /** Colegios con al menos un alumno. Cero es cero: no se rellena con el total de convenios. */
  colegiosConAlumnos: number;
  /**
   * Avance promedio. Sólo cuenta a quien ya tiene clases publicadas: un alumno
   * cuyo colegio todavía no tiene ninguna no está "en 0%", todavía no empezó.
   */
  progresoPromedio: number | null;
  /** Alumnos cuyo colegio todavía no tiene clases publicadas de este curso. */
  sinClases: number;
  /** Alumnos que deben alguna clase con el plazo vencido. */
  demorados: number;
  /** Entregas que ya deberían existir: clases con plazo vencido × alumnos que las tienen. */
  esperadas: number;
  entregadas: number;
  aTiempo: number;
  /** null cuando todavía no venció ningún plazo: mostrar "100%" ahí sería inventar un dato. */
  pctEntregadas: number | null;
  pctATiempo: number | null;
  porColegio: MetricasColegio[];
}

const minus = (s?: string) => (s ?? '').trim().toLowerCase();

/** `students` tiene que venir con el avance ya calculado (ver calcularProgresos). */
export function calcularMetricas(
  students: AlumnoEnCurso[],
  classes: ClassItem[],
  entregas: ActivitySubmission[],
  colegios: string[],
  ahora: Date = new Date()
): Metricas {
  const vencidasPorCurso = new Map<string, ClassItem[]>();
  for (const cl of classes) {
    if (cl.isSyllabus || !cl.school || !yaPaso(cl.deadline, ahora)) continue;
    const k = `${minus(cl.school)}|${cl.level}`;
    const lista = vencidasPorCurso.get(k);
    if (lista) lista.push(cl);
    else vencidasPorCurso.set(k, [cl]);
  }

  const entregasPorCorreo = new Map<string, ActivitySubmission[]>();
  for (const e of entregas) {
    const correo = minus(e.studentEmail);
    const lista = entregasPorCorreo.get(correo);
    if (lista) lista.push(e);
    else entregasPorCorreo.set(correo, [e]);
  }

  let esperadas = 0;
  let entregadas = 0;
  let aTiempo = 0;

  for (const student of students) {
    const vencidas = (student.niveles ?? [student.level]).flatMap(
      (n) => vencidasPorCurso.get(`${minus(student.school)}|${n}`) ?? []
    );
    const mias = entregasPorCorreo.get(minus(student.email)) ?? [];
    esperadas += vencidas.length;

    for (const cl of vencidas) {
      const entrega = mias.find((e) => entregaEsDeLaClase(e, cl));
      if (!entrega) continue;
      entregadas++;
      if (cl.deadline && new Date(entrega.submittedAt) <= new Date(cl.deadline)) aTiempo++;
    }
  }

  const promedio = (todos: Student[]) => {
    const lista = todos.filter((s) => s.total > 0);
    return lista.length === 0
      ? null
      : Math.round(lista.reduce((acc, s) => acc + porcentajeDe(s), 0) / lista.length);
  };

  const porColegio = colegios.map((nombre) => {
    const suyos = students.filter((s) => minus(s.school) === minus(nombre));
    return {
      nombre,
      alumnos: suyos.length,
      progresoPromedio: promedio(suyos),
      alDia: suyos.filter((s) => s.status === 'ok').length,
      demorados: suyos.filter((s) => s.status === 'warn').length,
    };
  });

  return {
    alumnos: students.length,
    colegiosConAlumnos: new Set(students.map((s) => minus(s.school)).filter(Boolean)).size,
    progresoPromedio: promedio(students),
    sinClases: students.filter((s) => s.total === 0).length,
    demorados: students.filter((s) => s.status === 'warn').length,
    esperadas,
    entregadas,
    aTiempo,
    pctEntregadas: esperadas === 0 ? null : Math.round((entregadas / esperadas) * 100),
    pctATiempo: esperadas === 0 ? null : Math.round((aTiempo / esperadas) * 100),
    porColegio,
  };
}

/**
 * Métricas de un solo curso: sus clases, sus entregas y los alumnos inscriptos
 * en él, cada uno con su nivel en ese curso. Así un alumno de Finanzas nivel 2
 * que hace Vida Adulta nivel 0 cuenta en cada curso con el nivel que corresponde.
 */
export function metricasDeCurso(
  course: string,
  students: Student[],
  classes: ClassItem[],
  entregas: ActivitySubmission[],
  colegios: string[],
  ahora: Date = new Date()
): Metricas {
  const clases = classes.filter((cl) => cursoDe(cl) === course);
  const suyas = entregas.filter((e) => cursoDeEntrega(e) === course);
  const alumnos = calcularProgresos(students, clases, suyas, ahora, course)
    .filter((s) => nivelesEn(s, course).length > 0)
    .map((s) => ({ ...s, level: nivelEn(s, course) as number, niveles: nivelesEn(s, course) }));
  return calcularMetricas(alumnos, clases, suyas, colegios, ahora);
}

// ─── Entregas, vistas desde la administración ─────────────────────────────
//
// El admin no corrige: eso lo hace el docente de cada colegio. Pero sí tiene
// que poder ver si las entregas llegan, si se corrigen y cuánto se tarda.
// Por eso acá no hay texto de respuestas: sólo quién, qué clase, cuándo y
// en qué estado está.

export const NOTAS: GradeType[] = ['Excelente', 'Muy bien', 'Bien', 'Puede mejorar'];

export interface EntregaReciente {
  alumno: string;
  colegio: string;
  clase: string;
  modulo: number;
  semana: number;
  fecha: string;
  /** null si la clase no tiene plazo. */
  aTiempo: boolean | null;
  /** null si todavía no la corrigieron. */
  nota: GradeType | null;
}

export interface ResumenEntregas {
  total: number;
  /** Entregas de los últimos 7 días. */
  ultimaSemana: number;
  sinCorregir: number;
  corregidas: number;
  /** Días que lleva esperando la entrega sin corregir más vieja. null si no hay. */
  esperaMasLarga: number | null;
  /** Días promedio entre la entrega y la corrección (con un decimal). null sin datos. */
  diasDeCorreccion: number | null;
  notas: Record<GradeType, number>;
  /** Sin corregir, por colegio. */
  sinCorregirPorColegio: Record<string, number>;
  /** Las últimas, de la más nueva a la más vieja. */
  recientes: EntregaReciente[];
}

const DIA_MS = 24 * 60 * 60 * 1000;

export function resumenDeEntregas(
  course: string,
  students: Student[],
  classes: ClassItem[],
  entregas: ActivitySubmission[],
  ahora: Date = new Date(),
  cuantasRecientes = 6
): ResumenEntregas {
  const suyas = entregas.filter((e) => cursoDeEntrega(e) === course);
  const clases = classes.filter((cl) => cursoDe(cl) === course);
  const porCorreo = new Map(students.map((s) => [minus(s.email), s]));

  const datosDe = (e: ActivitySubmission) => {
    const alumno = porCorreo.get(minus(e.studentEmail));
    const colegio = e.school || alumno?.school || 'Sin colegio';
    // La copia publicada en su colegio (tiene su plazo). Si no está, cualquiera con ese lugar.
    const delColegio = clases.find((cl) => !cl.isSyllabus && minus(cl.school) === minus(colegio) && entregaEsDeLaClase(e, cl));
    const cl = delColegio ?? clases.find((c) => entregaEsDeLaClase(e, c));
    return { alumno, colegio, cl };
  };

  const notas = Object.fromEntries(NOTAS.map((n) => [n, 0])) as Record<GradeType, number>;
  const sinCorregirPorColegio: Record<string, number> = {};
  let sinCorregir = 0;
  let masVieja: number | null = null;
  const demoras: number[] = [];

  for (const e of suyas) {
    const nota = normalizarNota(e.grade);
    if (nota) {
      notas[nota]++;
      if (e.correctedAt) {
        const d = (new Date(e.correctedAt).getTime() - new Date(e.submittedAt).getTime()) / DIA_MS;
        if (Number.isFinite(d) && d >= 0) demoras.push(d);
      }
    } else {
      sinCorregir++;
      const colegio = datosDe(e).colegio;
      sinCorregirPorColegio[colegio] = (sinCorregirPorColegio[colegio] ?? 0) + 1;
      const t = new Date(e.submittedAt).getTime();
      if (Number.isFinite(t) && (masVieja === null || t < masVieja)) masVieja = t;
    }
  }

  const desde = ahora.getTime() - 7 * DIA_MS;
  const recientes = [...suyas]
    .filter((e) => Number.isFinite(new Date(e.submittedAt).getTime()))
    .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime())
    .slice(0, cuantasRecientes)
    .map((e): EntregaReciente => {
      const { alumno, colegio, cl } = datosDe(e);
      return {
        alumno: alumno?.name || e.studentEmail,
        colegio,
        clase: cl?.title || `Clase ${e.classWeek}`,
        modulo: e.classModule ?? 1,
        semana: e.classWeek,
        fecha: e.submittedAt,
        aTiempo: cl?.deadline ? new Date(e.submittedAt) <= new Date(cl.deadline) : null,
        nota: normalizarNota(e.grade),
      };
    });

  return {
    total: suyas.length,
    ultimaSemana: suyas.filter((e) => new Date(e.submittedAt).getTime() >= desde).length,
    sinCorregir,
    corregidas: suyas.length - sinCorregir,
    esperaMasLarga: masVieja === null ? null : Math.max(0, Math.floor((ahora.getTime() - masVieja) / DIA_MS)),
    diasDeCorreccion: demoras.length === 0 ? null : Math.round((demoras.reduce((a, b) => a + b, 0) / demoras.length) * 10) / 10,
    notas,
    sinCorregirPorColegio,
    recientes,
  };
}

// ─── Tendencia y recorrido ────────────────────────────────────────────────

export interface Semana {
  /** Lunes de la semana, 00:00 hora local. */
  inicio: Date;
  entregas: number;
}

/** Entregas por semana (lunes a domingo), de la más vieja a la actual. */
export function entregasPorSemana(
  course: string,
  entregas: ActivitySubmission[],
  ahora: Date = new Date(),
  semanas = 8
): Semana[] {
  const lunes = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  lunes.setDate(lunes.getDate() - ((lunes.getDay() + 6) % 7));
  const lista: Semana[] = [];
  for (let i = semanas - 1; i >= 0; i--) {
    const inicio = new Date(lunes);
    inicio.setDate(lunes.getDate() - i * 7);
    lista.push({ inicio, entregas: 0 });
  }
  const primera = lista[0].inicio.getTime();
  for (const e of entregas) {
    if (cursoDeEntrega(e) !== course) continue;
    const t = new Date(e.submittedAt).getTime();
    if (!Number.isFinite(t) || t < primera || t > ahora.getTime()) continue;
    // La última semana cuyo lunes ya pasó.
    for (let i = lista.length - 1; i >= 0; i--) {
      if (t >= lista[i].inicio.getTime()) { lista[i].entregas++; break; }
    }
  }
  return lista;
}

export interface PasoDelRecorrido {
  nivel: number;
  modulo: number;
  semana: number;
  titulo: string;
  /** Alumnos que ya tienen esta clase abierta en su colegio. */
  alumnos: number;
  entregaron: number;
  /** 0 a 100. */
  pct: number;
}

/**
 * Para cada clase ya abierta: de los alumnos que la tienen, cuántos la
 * entregaron. Ordenado como el curso. Muestra en qué clase se cae la gente.
 */
export function recorridoPorClase(
  course: string,
  students: Student[],
  classes: ClassItem[],
  entregas: ActivitySubmission[],
  ahora: Date = new Date()
): PasoDelRecorrido[] {
  const suyas = entregas.filter((e) => cursoDeEntrega(e) === course);
  const abiertas = classes.filter(
    (cl) => cursoDe(cl) === course && !cl.isSyllabus && cl.school &&
      (!cl.unlockAt || new Date(cl.unlockAt).getTime() <= ahora.getTime())
  );
  const pasos = new Map<string, PasoDelRecorrido>();
  for (const cl of abiertas) {
    const clave = `${cl.level}|${cl.module ?? 1}|${cl.week}`;
    let paso = pasos.get(clave);
    if (!paso) {
      paso = { nivel: cl.level, modulo: cl.module ?? 1, semana: cl.week, titulo: cl.title, alumnos: 0, entregaron: 0, pct: 0 };
      pasos.set(clave, paso);
    }
    for (const s of students) {
      if (minus(s.school) !== minus(cl.school) || !nivelesEn(s, course).includes(cl.level)) continue;
      paso.alumnos++;
      if (suyas.some((e) => minus(e.studentEmail) === minus(s.email) && entregaEsDeLaClase(e, cl))) paso.entregaron++;
    }
  }
  return [...pasos.values()]
    .filter((p) => p.alumnos > 0)
    .map((p) => ({ ...p, pct: Math.round((p.entregaron / p.alumnos) * 100) }))
    .sort((a, b) => a.nivel - b.nivel || a.modulo - b.modulo || a.semana - b.semana);
}
