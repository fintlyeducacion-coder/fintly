/**
 * roles.ts
 * Qué puede hacer cada rol del campus.
 *
 *  - admin:     Ian y Francisco. Todo el campus, cuentas y roles.
 *  - directivo: supervisa SU colegio: métricas, alumnos y respuestas (y puede corregir).
 *  - docente:   de SU colegio, sólo ve lo que entregaron los alumnos y lo corrige.
 *  - alumno:    hace los cursos.
 *  - pausado:   registrado, todavía sin acceso.
 */
import type { User } from '../types';

export type Rol = User['role'];

/** Directivo o docente: gente de un colegio que entra al panel de entregas. */
export const esEquipoDeColegio = (rol?: string | null) => rol === 'directivo' || rol === 'docente';

/** Nombre para mostrar. */
export const NOMBRE_ROL: Record<Rol, string> = {
  admin: 'Admin',
  directivo: 'Directivo',
  docente: 'Docente',
  alumno: 'Alumno',
  pausado: 'Sin acceso',
};

/** Colegios de una cuenta: la lista si tiene varios, si no el suyo. Vacío si no tiene. */
export const colegiosDe = (u?: { school?: string; colegios?: string[] } | null): string[] =>
  u?.colegios && u.colegios.length > 0 ? u.colegios : u?.school ? [u.school] : [];
