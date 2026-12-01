/**
 * seguimiento.ts
 * Lo que necesita el docente para seguir a sus alumnos en un colegio, un
 * curso y un nivel: quién entregó cada clase, quién falta, qué queda por
 * corregir. Lógica pura, sin React ni Firestore.
 *
 * El directivo mira números del colegio (ver metricas.ts). El docente
 * necesita nombres: "en la clase 3 faltan Juan y Sofía", no "80%".
 */
import { ActivitySubmission, ClassItem, GradeType, Student } from '../types';
import { entregaEsDeLaClase } from '../classKeys';
import { normalizarNota } from '../data';
import { todaviaNo, yaPaso } from './fechas';
import { clasesDelCurso } from './recorrido';
import { cursoDe, cursoDeEntrega, nivelesEn } from './cursos';

const minus = (s?: string) => (s ?? '').trim().toLowerCase();

/**
 * Cómo está un alumno en una clase, mirado por el docente:
 * - corregida:   entregó y ya tiene nota.
 * - sinCorregir: entregó y espera corrección.
 * - vencida:     no entregó y el plazo ya pasó.
 * - pendiente:   la clase está abierta, todavía no entregó y está en plazo.
 * - programada:  la clase todavía no abrió.
 */
export type EstadoCelda = 'corregida' | 'sinCorregir' | 'vencida' | 'pendiente' | 'programada';

export interface Celda {
  clase: ClassItem;
  estado: EstadoCelda;
  entrega?: ActivitySubmission;
  nota?: GradeType | null;
  /** Entregó después del plazo. */
  tarde?: boolean;
}

export interface FilaAlumno {
  alumno: Student;
  celdas: Celda[];
  /** Clases ya abiertas (las que se le pueden pedir). */
  abiertas: number;
  entregadas: number;
  vencidas: number;
  sinCorregir: number;
  /** Fecha de la última entrega, o null. */
  ultima: string | null;
}

export interface FilaClase {
  clase: ClassItem;
  abierta: boolean;
  cerrada: boolean;
  entregaron: { alumno: Student; entrega: ActivitySubmission; nota: GradeType | null; tarde: boolean }[];
  faltan: Student[];
}

export interface Seguimiento {
  clases: FilaClase[];
  alumnos: FilaAlumno[];
  /** Entregas que esperan corrección, la más vieja primero. */
  porCorregir: { alumno: Student; clase: ClassItem; entrega: ActivitySubmission; tarde: boolean }[];
  /** Alumnos que deben al menos una clase con el plazo vencido. */
  atrasados: number;
  /** Promedio de entregadas sobre abiertas. null si todavía no abrió ninguna clase. */
  avancePromedio: number | null;
}

const fueTarde = (e: ActivitySubmission, cl: ClassItem) =>
  !!cl.deadline && new Date(e.submittedAt).getTime() > new Date(cl.deadline).getTime();

/**
 * El seguimiento de un nivel en un colegio.
 * `students` puede traer alumnos de todo el campus: acá se filtran.
 */
export function seguimientoDelNivel(
  course: string,
  school: string,
  level: number,
  students: Student[],
  classes: ClassItem[],
  entregas: ActivitySubmission[],
  ahora: Date = new Date()
): Seguimiento {
  const clases = clasesDelCurso(classes.filter((cl) => cursoDe(cl) === course), school, level);
  const alumnos = students
    .filter((s) => minus(s.school) === minus(school) && nivelesEn(s, course).includes(level))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));

  const porCorreo = new Map<string, ActivitySubmission[]>();
  for (const e of entregas) {
    if (cursoDeEntrega(e) !== course || e.classLevel !== level) continue;
    const k = minus(e.studentEmail);
    const lista = porCorreo.get(k);
    if (lista) lista.push(e);
    else porCorreo.set(k, [e]);
  }

  const celdaDe = (alumno: Student, cl: ClassItem): Celda => {
    const entrega = (porCorreo.get(minus(alumno.email)) ?? []).find((e) => entregaEsDeLaClase(e, cl));
    if (entrega) {
      const nota = normalizarNota(entrega.grade);
      return { clase: cl, estado: nota ? 'corregida' : 'sinCorregir', entrega, nota, tarde: fueTarde(entrega, cl) };
    }
    if (todaviaNo(cl.unlockAt, ahora)) return { clase: cl, estado: 'programada' };
    if (yaPaso(cl.deadline, ahora)) return { clase: cl, estado: 'vencida' };
    return { clase: cl, estado: 'pendiente' };
  };

  const filas: FilaAlumno[] = alumnos.map((alumno) => {
    const celdas = clases.map((cl) => celdaDe(alumno, cl));
    const entregadasL = celdas.filter((c) => c.entrega);
    return {
      alumno,
      celdas,
      abiertas: celdas.filter((c) => c.estado !== 'programada').length,
      entregadas: entregadasL.length,
      vencidas: celdas.filter((c) => c.estado === 'vencida').length,
      sinCorregir: celdas.filter((c) => c.estado === 'sinCorregir').length,
      ultima: entregadasL.reduce<string | null>(
        (max, c) => (!max || c.entrega!.submittedAt > max ? c.entrega!.submittedAt : max),
        null
      ),
    };
  });

  const filasClase: FilaClase[] = clases.map((cl, i) => {
    const entregaron: FilaClase['entregaron'] = [];
    const faltan: Student[] = [];
    filas.forEach((f) => {
      const c = f.celdas[i];
      if (c.entrega) entregaron.push({ alumno: f.alumno, entrega: c.entrega, nota: c.nota ?? null, tarde: !!c.tarde });
      else faltan.push(f.alumno);
    });
    return {
      clase: cl,
      abierta: !todaviaNo(cl.unlockAt, ahora),
      cerrada: yaPaso(cl.deadline, ahora),
      entregaron,
      faltan,
    };
  });

  const porCorregir = filas
    .flatMap((f) =>
      f.celdas
        .filter((c) => c.estado === 'sinCorregir')
        .map((c) => ({ alumno: f.alumno, clase: c.clase, entrega: c.entrega!, tarde: !!c.tarde }))
    )
    .sort((a, b) => a.entrega.submittedAt.localeCompare(b.entrega.submittedAt));

  const conClases = filas.filter((f) => f.abiertas > 0);
  return {
    clases: filasClase,
    alumnos: filas,
    porCorregir,
    atrasados: filas.filter((f) => f.vencidas > 0).length,
    avancePromedio:
      conClases.length === 0
        ? null
        : Math.round(conClases.reduce((acc, f) => acc + (Math.min(f.entregadas, f.abiertas) / f.abiertas) * 100, 0) / conClases.length),
  };
}

/** Niveles de un curso que tienen alumnos o clases publicadas en un colegio. */
export function nivelesConActividad(
  course: string,
  school: string,
  students: Student[],
  classes: ClassItem[]
): number[] {
  const niveles = new Set<number>();
  for (const s of students) {
    if (minus(s.school) === minus(school)) nivelesEn(s, course).forEach((n) => niveles.add(n));
  }
  for (const cl of classes) {
    if (!cl.isSyllabus && cursoDe(cl) === course && minus(cl.school) === minus(school)) niveles.add(cl.level);
  }
  return [...niveles].sort((a, b) => a - b);
}
