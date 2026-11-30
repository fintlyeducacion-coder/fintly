/**
 * ResumenAdmin.tsx
 * Primera pestaña del panel de administración: cómo va cada curso y qué
 * necesita atención.
 *
 * Orden de lectura: primero lo que hay que hacer (cuentas, correcciones,
 * alumnos atrasados), después los números del curso, después el detalle.
 * Cada número dice en una línea qué mide, para que nadie tenga que adivinar.
 *
 * Las respuestas de los alumnos no se muestran: las lee y corrige el docente.
 * Acá sólo se ve si llegan, cuándo y si ya se corrigieron.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  UserCheck, ClipboardCheck, AlertTriangle, CheckCircle2, Users, TrendingUp,
  Clock, Inbox, School, ChevronRight,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ActivitySubmission, ClassItem, Curso, GradeType, Student } from '../types';
import {
  NOTAS, entregasPorSemana, metricasDeCurso, recorridoPorClase, resumenDeEntregas,
  PasoDelRecorrido, Semana,
} from '../lib/metricas';
import { CURSO_FINANZAS, cursoDeEntrega, nivelesEn } from '../lib/cursos';
import { calcularProgresos, porcentajeDe } from '../lib/recorrido';
import { normalizarNota } from '../data';

interface Props {
  cursos: Curso[];
  curso: string;
  onCurso: (id: string) => void;
  students: Student[];
  classes: ClassItem[];
  submissions: ActivitySubmission[];
  colegios: string[];
  /** Cuentas esperando aprobación (de todo el campus). Sólo para el admin. */
  pendientes?: number;
  onVerCuentas?: () => void;
  /**
   * Quién mira. 'admin': métricas generales de todos los colegios, con filtro.
   * 'directivo': sólo sus colegios (los de `colegios`), sin cuentas, y los textos
   * le indican que corrige entrando a cada nivel.
   */
  modo?: 'admin' | 'directivo';
}

// Barras de notas: las notas son una escala ordenada, así que van en un solo
// tono de más a menos (validado con el script de dataviz en oscuro y en claro).
// En los dos modos, la nota más alta es la que más resalta contra el fondo.
const COLOR_NOTA: Record<GradeType, { barra: string; chip: string }> = {
  Excelente:       { barra: 'bg-violet-200 light:bg-violet-950', chip: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25 light:bg-emerald-50 light:text-emerald-700 light:border-emerald-200' },
  'Muy bien':      { barra: 'bg-violet-400 light:bg-violet-700', chip: 'bg-sky-500/12 text-sky-300 border-sky-500/25 light:bg-sky-50 light:text-sky-700 light:border-sky-200' },
  Bien:            { barra: 'bg-violet-600 light:bg-violet-500', chip: 'bg-indigo-500/12 text-indigo-300 border-indigo-500/25 light:bg-indigo-50 light:text-indigo-700 light:border-indigo-200' },
  'Puede mejorar': { barra: 'bg-violet-800 light:bg-violet-400', chip: 'bg-amber-500/12 text-amber-300 border-amber-500/25 light:bg-amber-50 light:text-amber-700 light:border-amber-200' },
};

/** "hace 20 min", "hace 3 h", "ayer", "27 nov". */
function cuando(iso: string, ahora: Date): string {
  const f = new Date(iso);
  const ms = ahora.getTime() - f.getTime();
  if (!Number.isFinite(ms)) return '';
  const h = ms / 3_600_000;
  if (h < 1) return `hace ${Math.max(1, Math.round(ms / 60_000))} min`;
  if (h < 24) return `hace ${Math.round(h)} h`;
  if (h < 48) return 'ayer';
  return f.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/* ── Pieza de "Para atender" ─────────────────────────────────── */
const TONO_ATENDER = {
  ambar: {
    caja: 'border-amber-500/25 bg-amber-500/[0.05] light:bg-amber-50/70 light:border-amber-200',
    icono: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30 light:bg-amber-100 light:text-amber-700 light:ring-amber-200',
    numero: 'text-amber-200 light:text-amber-800',
  },
  rojo: {
    caja: 'border-rose-500/25 bg-rose-500/[0.05] light:bg-rose-50/70 light:border-rose-200',
    icono: 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30 light:bg-rose-100 light:text-rose-700 light:ring-rose-200',
    numero: 'text-rose-200 light:text-rose-800',
  },
  naranja: {
    caja: 'border-orange-500/25 bg-orange-500/[0.05] light:bg-orange-50/70 light:border-orange-200',
    icono: 'bg-orange-500/15 text-orange-300 ring-1 ring-orange-500/30 light:bg-orange-100 light:text-orange-700 light:ring-orange-200',
    numero: 'text-orange-200 light:text-orange-800',
  },
} as const;

function Atender({ Icon, tono, numero, titulo, detalle, accion, onClick }: {
  Icon: LucideIcon; tono: keyof typeof TONO_ATENDER; numero: number; titulo: string; detalle: string;
  accion?: string; onClick?: () => void;
}) {
  const t = TONO_ATENDER[tono];
  const cuerpo = (
    <>
      <div className={`shrink-0 w-12 h-12 rounded-2xl flex items-center justify-center ${t.icono}`}>
        <Icon className="w-6 h-6" strokeWidth={2} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="flex items-baseline gap-2 flex-wrap">
          <span className={`text-3xl font-bold leading-none tracking-tight ${t.numero}`}>{numero}</span>
          <span className="text-[14px] font-semibold text-white light:text-slate-900">{titulo}</span>
        </p>
        <p className="text-[12px] text-slate-400 light:text-slate-600 mt-1.5 leading-snug">{detalle}</p>
        {accion && (
          <span className="inline-flex items-center gap-1 mt-2.5 text-[12px] font-semibold text-white light:text-slate-900 group-hover:gap-1.5 transition-all">
            {accion} <ChevronRight className="w-3.5 h-3.5" />
          </span>
        )}
      </div>
    </>
  );
  const clases = `group flex items-start gap-4 p-4 rounded-2xl border text-left ${t.caja}`;
  return onClick ? (
    <button type="button" onClick={onClick} className={`${clases} cursor-pointer hover:brightness-110 transition`}>{cuerpo}</button>
  ) : (
    <div className={clases}>{cuerpo}</div>
  );
}

/* ── Un número del curso, con lo que mide ────────────────────── */
function Numero({ Icon, color, titulo, valor, explica, barra }: {
  Icon: LucideIcon; color: string; titulo: string; valor: string; explica: string; barra?: number | null;
}) {
  return (
    <div className="p-5 space-y-2 bg-[#0b0a14] light:bg-white">
      <div className="flex items-center gap-2">
        <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${color}`}>
          <Icon className="w-4 h-4" />
        </span>
        <span className="text-[13px] font-semibold text-slate-200 light:text-slate-800">{titulo}</span>
      </div>
      <p className="text-[32px] font-bold leading-none tracking-tight text-white light:text-slate-900">{valor}</p>
      {barra !== undefined && barra !== null && (
        <div className="h-1.5 rounded-full bg-white/[0.07] light:bg-slate-200 overflow-hidden">
          <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400" style={{ width: `${Math.min(100, Math.max(0, barra))}%` }} />
        </div>
      )}
      <p className="text-[12px] text-slate-400 light:text-slate-600 leading-snug">{explica}</p>
    </div>
  );
}

const diaMes = (d: Date) => d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }).replace('.', '');

/* ── Entregas por semana: columnas, una sola serie ──────────────
   Barras finas (máx. 24px) con punta redondeada y base recta, línea de base
   fina, el valor sólo sobre la semana actual y el resto en el globo al pasar
   el mouse o con el teclado. Debajo, la tabla para lectores de pantalla. */
function GraficoSemanas({ semanas }: { semanas: Semana[] }) {
  const max = Math.max(1, ...semanas.map((s) => s.entregas));
  const ALTO = 110;
  return (
    <div>
      <div className="relative flex items-end gap-1.5 sm:gap-2 h-[140px] border-b border-white/[0.1] light:border-slate-200" aria-hidden>
        {semanas.map((s, i) => {
          const actual = i === semanas.length - 1;
          const h = s.entregas === 0 ? 0 : Math.max(4, (s.entregas / max) * ALTO);
          return (
            <div key={s.inicio.toISOString()} tabIndex={0} className="group relative flex-1 h-full flex flex-col justify-end items-center outline-none focus-visible:bg-white/[0.04] rounded-md">
              <span className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 z-10 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-medium shadow-lg opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity bg-slate-800 text-white light:bg-slate-900">
                Semana del {diaMes(s.inicio)}: {plural(s.entregas, 'entrega', 'entregas')}
              </span>
              {actual && s.entregas > 0 && (
                <span className="text-[11px] font-semibold text-white light:text-slate-900 mb-1">{s.entregas}</span>
              )}
              <div
                className={`w-full max-w-[24px] rounded-t-[4px] transition-colors ${
                  actual ? 'bg-violet-400 light:bg-violet-600' : 'bg-violet-500/70 light:bg-violet-400 group-hover:bg-violet-400 light:group-hover:bg-violet-600'
                }`}
                style={{ height: h }}
              />
            </div>
          );
        })}
      </div>
      <div className="flex gap-1.5 sm:gap-2 mt-1.5" aria-hidden>
        {semanas.map((s, i) => (
          <span key={i} className={`flex-1 text-center text-[10px] tabular-nums ${i === semanas.length - 1 ? 'text-slate-300 light:text-slate-700 font-semibold' : 'text-slate-500'} ${i % 2 === 1 && i !== semanas.length - 1 ? 'max-sm:invisible' : ''}`}>
            {i === semanas.length - 1 ? 'Esta' : diaMes(s.inicio)}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>Entregas por semana</caption>
        <thead><tr><th>Semana del</th><th>Entregas</th></tr></thead>
        <tbody>{semanas.map((s) => <tr key={s.inicio.toISOString()}><td>{diaMes(s.inicio)}</td><td>{s.entregas}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

/* ── Recorrido por clase: barras horizontales en el orden del curso ── */
function GraficoRecorrido({ pasos }: { pasos: PasoDelRecorrido[] }) {
  const variosNiveles = new Set(pasos.map((p) => p.nivel)).size > 1;
  const variosModulos = new Set(pasos.map((p) => p.modulo)).size > 1;
  return (
    <ul className="space-y-2.5">
      {pasos.map((p) => (
        <li key={`${p.nivel}-${p.modulo}-${p.semana}`} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_76px] items-center gap-3">
          <span className="text-[12px] text-slate-300 light:text-slate-700 truncate" title={p.titulo}>
            {variosNiveles && `N${p.nivel} `}{variosModulos && `M${p.modulo} `}Clase {p.semana}: {p.titulo}
          </span>
          <div className="h-3 bg-white/[0.05] light:bg-slate-100 rounded-r-[4px]" role="img" aria-label={`${p.pct}%: ${p.entregaron} de ${p.alumnos}`}>
            <div className="h-full rounded-r-[4px] bg-violet-500 light:bg-violet-600" style={{ width: `${p.pct}%` }} />
          </div>
          <span className="text-[12px] text-right tabular-nums">
            <span className="font-semibold text-white light:text-slate-900">{p.pct}%</span>{' '}
            <span className="text-slate-500">{p.entregaron}/{p.alumnos}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const SECCION = 'font-display text-[17px] font-bold text-white light:text-slate-900';
const BAJADA = 'text-[12px] text-slate-400 light:text-slate-600 mt-0.5';
const PANEL = 'rounded-2xl border border-white/[0.07] light:border-slate-200 bg-white/[0.02] light:bg-white';

const minus = (x?: string) => (x ?? '').trim().toLowerCase();

export default function ResumenAdmin({
  cursos, curso, onCurso, students: todosLosAlumnos, classes: todasLasClases, submissions: todasLasEntregas,
  colegios: listaDeColegios, pendientes = 0, onVerCuentas, modo = 'admin',
}: Props) {
  const esDirectivo = modo === 'directivo';
  // Filtro por colegio: null = todos los que puede ver. Con uno solo, queda fijo en ese.
  const [filtro, setFiltro] = useState<string | null>(listaDeColegios.length === 1 ? listaDeColegios[0] : null);
  const claveColegios = listaDeColegios.join('|');
  useEffect(() => {
    setFiltro((f) => (listaDeColegios.length === 1 ? listaDeColegios[0] : f && listaDeColegios.includes(f) ? f : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveColegios]);
  /** El colegio que se está mirando, si es uno solo. */
  const colegio = filtro ?? undefined;
  const lugar = colegio ?? (esDirectivo ? 'tus colegios' : 'todos los colegios');

  // Los datos del alcance elegido. El admin sin filtro ve todo el campus tal cual.
  const { students, classes, submissions, colegios } = useMemo(() => {
    const alcance = colegio ? [colegio] : listaDeColegios;
    if (!esDirectivo && !colegio) {
      return { students: todosLosAlumnos, classes: todasLasClases, submissions: todasLasEntregas, colegios: alcance };
    }
    const enAlcance = new Set(alcance.map(minus));
    const st = todosLosAlumnos.filter((s) => enAlcance.has(minus(s.school)));
    const correos = new Set(st.map((s) => minus(s.email)));
    return {
      students: st,
      classes: todasLasClases.filter((cl) => enAlcance.has(minus(cl.school))),
      submissions: todasLasEntregas.filter((e) => enAlcance.has(minus(e.school)) || correos.has(minus(e.studentEmail))),
      colegios: alcance,
    };
  }, [colegio, esDirectivo, todosLosAlumnos, todasLasClases, todasLasEntregas, listaDeColegios]);
  const ahora = useMemo(() => new Date(), [students, classes, submissions]);
  const m = useMemo(
    () => metricasDeCurso(curso, students, classes, submissions, colegios, ahora),
    [curso, students, classes, submissions, colegios, ahora]
  );
  const r = useMemo(
    () => resumenDeEntregas(curso, students, classes, submissions, ahora),
    [curso, students, classes, submissions, ahora]
  );
  const semanas = useMemo(() => entregasPorSemana(curso, submissions, ahora, 8), [curso, submissions, ahora]);
  const recorrido = useMemo(
    () => recorridoPorClase(curso, students, classes, submissions, ahora),
    [curso, students, classes, submissions, ahora]
  );
  const nombreCurso = cursos.find((c) => c.id === curso)?.name ?? CURSO_FINANZAS.name;

  // Por alumno, para el directivo: los atrasados primero, después los de menos avance.
  const porAlumno = useMemo(() => {
    if (!colegio) return [];
    return calcularProgresos(students, classes, submissions, ahora, curso)
      .filter((s) => nivelesEn(s, curso).length > 0)
      .map((s) => {
        const suyas = submissions.filter((e) => cursoDeEntrega(e) === curso && minus(e.studentEmail) === minus(s.email));
        const ultima = suyas.reduce<string | null>((max, e) => (!max || e.submittedAt > max ? e.submittedAt : max), null);
        return {
          nombre: s.name,
          niveles: nivelesEn(s, curso),
          progress: s.progress,
          total: s.total,
          pct: s.total > 0 ? porcentajeDe(s) : null,
          atrasado: s.status === 'warn',
          sinCorregir: suyas.filter((e) => !normalizarNota(e.grade)).length,
          ultima,
        };
      })
      .sort((a, b) => Number(b.atrasado) - Number(a.atrasado) || (a.pct ?? -1) - (b.pct ?? -1) || a.nombre.localeCompare(b.nombre));
  }, [colegio, students, classes, submissions, ahora, curso]);

  // Lo que hay que leer de cada gráfico, en una frase.
  const anteriores = semanas.slice(0, -1);
  const promedioAnterior = anteriores.length ? anteriores.reduce((a, s) => a + s.entregas, 0) / anteriores.length : 0;
  const estaSemana = semanas[semanas.length - 1]?.entregas ?? 0;
  const caida = recorrido.reduce<{ de: PasoDelRecorrido; a: PasoDelRecorrido; puntos: number } | null>((peor, p, i) => {
    const prev = recorrido[i - 1];
    if (!prev || prev.nivel !== p.nivel) return peor;
    const puntos = prev.pct - p.pct;
    return puntos > (peor?.puntos ?? 0) ? { de: prev, a: p, puntos } : peor;
  }, null);

  const tarde = m.entregadas - m.aTiempo;
  const faltan = Math.max(0, m.esperadas - m.entregadas);
  const pct = (n: number) => (m.esperadas === 0 ? 0 : Math.round((n / m.esperadas) * 100));
  const conAlumnos = m.porColegio.filter((c) => c.alumnos > 0);
  const vacios = m.porColegio.filter((c) => c.alumnos === 0).map((c) => c.nombre);
  const maxNota = Math.max(1, ...NOTAS.map((n) => r.notas[n]));
  const hayPendientes = pendientes > 0 || r.sinCorregir > 0 || m.demorados > 0;

  return (
    <div className="space-y-10">
      {/* Curso que se mide */}
      {/* Filtro por colegio: sólo si puede ver más de uno */}
      {listaDeColegios.length > 1 && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[13px] text-slate-400 light:text-slate-600">Colegio</span>
          <div className="flex flex-wrap bg-white/[0.04] light:bg-slate-100 p-1 rounded-2xl border border-white/[0.06] light:border-slate-200 gap-1 max-w-full" role="tablist" aria-label="Filtrar por colegio">
            {[null, ...listaDeColegios].map((c) => {
              const activo = filtro === c;
              return (
                <button
                  key={c ?? '__todos__'}
                  type="button"
                  role="tab"
                  aria-selected={activo}
                  onClick={() => setFiltro(c)}
                  className={`px-3.5 py-2 text-[12px] font-bold rounded-xl whitespace-nowrap cursor-pointer transition-all ${
                    activo ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-md' : 'text-slate-400 light:text-slate-600 hover:text-white light:hover:text-slate-900'
                  }`}
                >
                  {c ?? (esDirectivo ? 'Todos mis colegios' : 'Todos')}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {cursos.length > 1 && !esDirectivo && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[13px] text-slate-400 light:text-slate-600">Curso</span>
          <div className="flex bg-white/[0.04] light:bg-slate-100 p-1 rounded-2xl border border-white/[0.06] light:border-slate-200 gap-1 max-w-full overflow-x-auto no-scrollbar">
            {cursos.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onCurso(c.id)}
                className={`px-4 py-2 text-[12px] font-bold rounded-xl whitespace-nowrap cursor-pointer transition-all ${
                  curso === c.id ? `bg-gradient-to-r ${c.accent} text-white shadow-md` : 'text-slate-400 light:text-slate-600 hover:text-white light:hover:text-slate-900'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── Para atender ─────────────────────────────────────── */}
      <section className="space-y-4">
        <div>
          <h2 className={SECCION}>Para atender</h2>
          <p className={BAJADA}>{esDirectivo ? `Lo que está esperando en ${lugar}, en ${nombreCurso}.` : `Lo que está esperando a alguien. Las cuentas son de todo el campus; lo demás, de ${nombreCurso} en ${lugar}.`}</p>
        </div>
        {hayPendientes ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {pendientes > 0 && onVerCuentas && (
              <Atender
                Icon={UserCheck} tono="ambar" numero={pendientes}
                titulo={pendientes === 1 ? 'cuenta espera tu aprobación' : 'cuentas esperan tu aprobación'}
                detalle="Se registraron y todavía no pueden entrar al campus."
                accion="Revisar cuentas" onClick={onVerCuentas}
              />
            )}
            {r.sinCorregir > 0 && (
              <Atender
                Icon={ClipboardCheck} tono="rojo" numero={r.sinCorregir}
                titulo={r.sinCorregir === 1 ? 'entrega sin corregir' : 'entregas sin corregir'}
                detalle={`${r.esperaMasLarga === 0 ? 'La más vieja llegó hoy' : `La más vieja espera hace ${plural(r.esperaMasLarga ?? 0, 'día', 'días')}`}. ${esDirectivo ? 'Se corrigen entrando a su nivel, más abajo.' : 'Las corrige el docente de cada colegio.'}`}
              />
            )}
            {m.demorados > 0 && (
              <Atender
                Icon={AlertTriangle} tono="naranja" numero={m.demorados}
                titulo={m.demorados === 1 ? 'alumno atrasado' : 'alumnos atrasados'}
                detalle="Deben al menos una clase con el plazo vencido."
              />
            )}
          </div>
        ) : (
          <div className="flex items-center gap-3 p-4 rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.05] light:bg-emerald-50/70 light:border-emerald-200">
            <span className="w-10 h-10 rounded-xl flex items-center justify-center bg-emerald-500/15 text-emerald-300 light:bg-emerald-100 light:text-emerald-700">
              <CheckCircle2 className="w-5 h-5" />
            </span>
            <p className="text-[13px] text-emerald-100 light:text-emerald-800">
              {esDirectivo ? 'Nada pendiente: no hay entregas sin corregir ni alumnos atrasados.' : 'Nada pendiente: no hay cuentas por aprobar, entregas sin corregir ni alumnos atrasados.'}
            </p>
          </div>
        )}
      </section>

      {/* ── Cómo va el curso ─────────────────────────────────── */}
      <section className="space-y-4">
        <div>
          <h2 className={SECCION}>Cómo va {nombreCurso}</h2>
          <p className={BAJADA}>{`Números de este curso en ${lugar}.`}</p>
        </div>
        {/* Líneas finas entre celdas: el fondo del contenedor asoma por el gap de 1px */}
        <div className="rounded-2xl overflow-hidden border border-white/[0.07] light:border-slate-200 grid grid-cols-1 min-[520px]:grid-cols-2 lg:grid-cols-4 gap-px bg-white/[0.07] light:bg-slate-200">
          <Numero
            Icon={Users} color="bg-violet-500/15 text-violet-300 light:bg-violet-100 light:text-violet-700"
            titulo="Alumnos inscriptos" valor={String(m.alumnos)}
            explica={`En ${plural(m.colegiosConAlumnos, 'colegio', 'colegios')}${m.sinClases > 0 ? `. ${plural(m.sinClases, 'todavía no tiene', 'todavía no tienen')} clases publicadas` : ''}.`}
          />
          <Numero
            Icon={TrendingUp} color="bg-emerald-500/15 text-emerald-300 light:bg-emerald-100 light:text-emerald-700"
            titulo="Avance promedio" valor={m.progresoPromedio === null ? '—' : `${m.progresoPromedio}%`}
            barra={m.progresoPromedio}
            explica={m.progresoPromedio === null ? 'Todavía no hay clases publicadas para estos alumnos.' : 'Clases entregadas sobre las publicadas para cada alumno.'}
          />
          <Numero
            Icon={Clock} color="bg-sky-500/15 text-sky-300 light:bg-sky-100 light:text-sky-700"
            titulo="Entregadas a tiempo" valor={m.pctATiempo === null ? '—' : `${m.pctATiempo}%`}
            explica={m.esperadas === 0 ? 'Todavía no cerró ninguna clase.' : `${m.aTiempo} de ${plural(m.esperadas, 'entrega que ya tenía', 'entregas que ya tenían')} que estar.`}
          />
          <Numero
            Icon={Inbox} color="bg-indigo-500/15 text-indigo-300 light:bg-indigo-100 light:text-indigo-700"
            titulo="Últimos 7 días" valor={String(r.ultimaSemana)}
            explica={`Entregas que llegaron. ${plural(r.total, 'entrega', 'entregas')} en total en este curso.`}
          />
        </div>

        {/* Tendencia y recorrido */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className={`${PANEL} p-5 space-y-3`}>
            <div>
              <h3 className="text-[14px] font-semibold text-white light:text-slate-900">Entregas por semana</h3>
              <p className="text-[12px] text-slate-400 light:text-slate-600 mt-0.5">
                {r.total === 0
                  ? 'Las últimas 8 semanas. Todavía no hay entregas en este curso.'
                  : `Semanas de lunes a domingo. Esta semana van ${plural(estaSemana, 'entrega', 'entregas')}; las 7 anteriores promediaron ${String(Math.round(promedioAnterior * 10) / 10).replace('.', ',')} por semana.`}
              </p>
            </div>
            <GraficoSemanas semanas={semanas} />
          </div>
          <div className={`${PANEL} p-5 space-y-3`}>
            <div>
              <h3 className="text-[14px] font-semibold text-white light:text-slate-900">Recorrido por clase</h3>
              <p className="text-[12px] text-slate-400 light:text-slate-600 mt-0.5">
                {recorrido.length === 0
                  ? 'Cuando se abra la primera clase, acá vas a ver qué parte de los alumnos entrega cada una.'
                  : caida && caida.puntos >= 10
                  ? `De los alumnos que ya tienen cada clase, cuántos la entregaron. La mayor caída es de la clase ${caida.de.semana} a la ${caida.a.semana}: de ${caida.de.pct}% a ${caida.a.pct}%.`
                  : 'De los alumnos que ya tienen cada clase abierta, cuántos la entregaron.'}
              </p>
            </div>
            {recorrido.length > 0 && <GraficoRecorrido pasos={recorrido} />}
          </div>
        </div>

        {/* Cumplimiento de lo que ya cerró */}
        <div className={`${PANEL} p-5 space-y-3`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-[14px] font-semibold text-white light:text-slate-900">Clases que ya cerraron</h3>
            {m.esperadas > 0 && (
              <span className="text-[12px] text-slate-400 light:text-slate-600">{plural(m.esperadas, 'entrega esperada', 'entregas esperadas')}</span>
            )}
          </div>
          {m.esperadas === 0 ? (
            <p className="text-[12px] text-slate-400 light:text-slate-600">
              Todavía no venció el plazo de ninguna clase. Cuando cierre la primera, acá vas a ver cuántos alumnos entregaron y cuántos llegaron tarde.
            </p>
          ) : (
            <>
              <p className="text-[12px] text-slate-400 light:text-slate-600">De todas las entregas que ya tenían que estar hechas, cuántas llegaron y cómo.</p>
              {/* Tramos proporcionales con 2px de aire entre ellos */}
              <div className="flex gap-0.5 h-3" role="img"
                aria-label={`${m.aTiempo} a tiempo, ${tarde} tarde, ${faltan} sin entregar`}>
                {[
                  { n: m.aTiempo, c: 'bg-emerald-500' },
                  { n: tarde, c: 'bg-amber-400' },
                  { n: faltan, c: 'bg-rose-500/60' },
                ].filter((x) => x.n > 0).map((x, i, todos) => (
                  <div
                    key={x.c}
                    className={`${x.c} ${i === 0 ? 'rounded-l-full' : ''} ${i === todos.length - 1 ? 'rounded-r-full' : ''}`}
                    style={{ flexGrow: x.n, flexBasis: 0 }}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-1.5 text-[12px]">
                {[
                  { c: 'bg-emerald-500', t: 'A tiempo', n: m.aTiempo },
                  { c: 'bg-amber-400', t: 'Tarde', n: tarde },
                  { c: 'bg-rose-500/60', t: 'Sin entregar', n: faltan },
                ].map((x) => (
                  <span key={x.t} className="inline-flex items-center gap-2 text-slate-300 light:text-slate-700">
                    <span className={`w-2.5 h-2.5 rounded-sm ${x.c}`} />
                    {x.t}
                    <span className="font-semibold text-white light:text-slate-900 tabular-nums">{x.n}</span>
                    <span className="text-slate-500">({pct(x.n)}%)</span>
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
      </section>

      {/* ── Entregas ─────────────────────────────────────────── */}
      <section className="space-y-4">
        <div>
          <h2 className={SECCION}>Entregas de los alumnos</h2>
          <p className={BAJADA}>{esDirectivo ? 'Si llegan, cuándo y si ya se corrigieron. Para leer y corregir una respuesta, entrá a su nivel más abajo.' : 'Las respuestas las lee y corrige el docente de cada colegio. Acá ves si llegan, cuándo y si ya se corrigieron.'}</p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          <div className={`${PANEL} lg:col-span-3 p-2`}>
            <h3 className="text-[14px] font-semibold text-white light:text-slate-900 px-3 pt-3 pb-2">Últimas que llegaron</h3>
            {r.recientes.length === 0 ? (
              <p className="px-3 pb-4 text-[12px] text-slate-400 light:text-slate-600">Todavía no hay entregas en este curso.</p>
            ) : (
              <ul>
                {r.recientes.map((e, i) => (
                  <li key={`${e.alumno}-${e.fecha}-${i}`} className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.03] light:hover:bg-slate-50">
                    <span className="shrink-0 w-8 h-8 rounded-full bg-violet-500/15 text-violet-300 light:bg-violet-100 light:text-violet-700 flex items-center justify-center text-[12px] font-bold">
                      {e.alumno.trim().charAt(0).toUpperCase()}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-semibold text-white light:text-slate-900 truncate">{e.alumno}</p>
                      <p className="text-[12px] text-slate-400 light:text-slate-600 truncate">Clase {e.semana}: {e.clase}</p>
                      <p className="text-[11px] text-slate-500 truncate">{e.colegio}, {cuando(e.fecha, ahora)}</p>
                    </div>
                    <div className="shrink-0 flex items-center gap-1.5">
                      {e.aTiempo === false && (
                        <span className="px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-amber-500/10 text-amber-300 border-amber-500/25 light:bg-amber-50 light:text-amber-700 light:border-amber-200">Tarde</span>
                      )}
                      {e.nota ? (
                        <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${COLOR_NOTA[e.nota].chip}`}>{e.nota}</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md border border-dashed text-[11px] font-semibold text-rose-300 border-rose-500/35 light:text-rose-700 light:border-rose-300">Sin corregir</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={`${PANEL} lg:col-span-2 p-5 space-y-5`}>
            <div>
              <h3 className="text-[14px] font-semibold text-white light:text-slate-900">Correcciones</h3>
              <p className="text-[12px] text-slate-400 light:text-slate-600 mt-1">
                {r.total === 0
                  ? 'Cuando lleguen entregas, acá vas a ver cuántas se corrigieron.'
                  : `${r.corregidas} de ${plural(r.total, 'entrega corregida', 'entregas corregidas')}.`}
                {r.diasDeCorreccion !== null && ` Tardan en promedio ${String(r.diasDeCorreccion).replace('.', ',')} ${r.diasDeCorreccion === 1 ? 'día' : 'días'} en corregirse.`}
              </p>
            </div>
            <div className="space-y-2.5">
              <p className="text-[12px] font-semibold text-slate-300 light:text-slate-700">Notas que pusieron los docentes</p>
              {NOTAS.map((n) => (
                <div key={n} className="grid grid-cols-[96px_1fr_28px] items-center gap-3 text-[12px]">
                  <span className="text-slate-300 light:text-slate-700">{n}</span>
                  <div className="h-2 rounded-full bg-white/[0.06] light:bg-slate-100 overflow-hidden">
                    <div className={`h-full rounded-full ${COLOR_NOTA[n].barra}`} style={{ width: `${(r.notas[n] / maxNota) * 100}%` }} />
                  </div>
                  <span className="text-right font-semibold text-white light:text-slate-900 tabular-nums">{r.notas[n]}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── Por alumno (directivo) ───────────────────────────── */}
      {colegio && (
        <section className="space-y-4">
          <div>
            <h2 className={SECCION}>Por alumno</h2>
            <p className={BAJADA}>{esDirectivo ? 'Primero los atrasados, después los de menos avance. Para ver sus respuestas, entrá a su nivel más abajo.' : `Alumnos de ${colegio}: primero los atrasados, después los de menos avance.`}</p>
          </div>
          {porAlumno.length === 0 ? (
            <p className={`${PANEL} p-5 text-[12px] text-slate-400 light:text-slate-600`}>Todavía no hay alumnos de {colegio} en este curso.</p>
          ) : (
            <div className={`${PANEL} divide-y divide-white/[0.06] light:divide-slate-200`}>
              {porAlumno.map((a) => (
                <div key={a.nombre} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_200px] items-center gap-2 sm:gap-6 px-4 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="shrink-0 w-8 h-8 rounded-full bg-violet-500/15 text-violet-300 light:bg-violet-100 light:text-violet-700 flex items-center justify-center text-[12px] font-bold">
                      {a.nombre.trim().charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-white light:text-slate-900 truncate">{a.nombre}</p>
                      <p className="text-[11px] text-slate-500">
                        {a.niveles.length === 1 ? `Nivel ${a.niveles[0]}` : `Niveles ${a.niveles.join(', ')}`}
                        {a.ultima ? `, última entrega ${cuando(a.ultima, ahora)}` : ', todavía sin entregas'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="flex-1 h-2 rounded-full bg-white/[0.07] light:bg-slate-200 overflow-hidden">
                      <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-400" style={{ width: `${a.pct ?? 0}%` }} />
                    </div>
                    <span className="w-24 text-[12px] text-slate-300 light:text-slate-700 tabular-nums">
                      {a.pct === null ? 'Sin clases' : `${a.progress} de ${a.total}`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 sm:justify-end">
                    {a.atrasado ? (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-orange-500/10 text-orange-300 light:bg-orange-50 light:text-orange-700">Atrasado</span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-500/10 text-emerald-300 light:bg-emerald-50 light:text-emerald-700">Al día</span>
                    )}
                    {a.sinCorregir > 0 && (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-500/10 text-rose-300 light:bg-rose-50 light:text-rose-700">{a.sinCorregir} sin corregir</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {!colegio && (
        <>
      {/* ── Por colegio ──────────────────────────────────────── */}
        <section className="space-y-4">
          <div>
            <h2 className={SECCION}>Por colegio</h2>
            <p className={BAJADA}>Avance de los alumnos de {nombreCurso} en cada colegio. Tocá un colegio arriba para ver a sus alumnos.</p>
          </div>
          {conAlumnos.length === 0 ? (
            <p className={`${PANEL} p-5 text-[12px] text-slate-400 light:text-slate-600`}>Ningún colegio tiene alumnos en este curso todavía.</p>
          ) : (
            <div className={`${PANEL} divide-y divide-white/[0.06] light:divide-slate-200`}>
              {conAlumnos.map((c) => {
                const sinCorregir = r.sinCorregirPorColegio[c.nombre] ?? 0;
                return (
                  <div key={c.nombre} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_240px] items-center gap-3 sm:gap-6 p-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="shrink-0 w-10 h-10 rounded-xl bg-sky-500/12 text-sky-300 light:bg-sky-100 light:text-sky-700 flex items-center justify-center">
                        <School className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-white light:text-slate-900 truncate">{c.nombre}</p>
                        <p className="text-[12px] text-slate-400 light:text-slate-600">{plural(c.alumnos, 'alumno', 'alumnos')}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="flex-1 h-2 rounded-full bg-white/[0.07] light:bg-slate-200 overflow-hidden">
                        <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-400" style={{ width: `${c.progresoPromedio ?? 0}%` }} />
                      </div>
                      <span className="w-24 text-[12px] text-slate-300 light:text-slate-700 tabular-nums">
                        {c.progresoPromedio === null ? 'Sin clases' : `${c.progresoPromedio}% de avance`}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 sm:justify-end">
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-500/10 text-emerald-300 light:bg-emerald-50 light:text-emerald-700">{c.alDia} al día</span>
                      {c.demorados > 0 && (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-orange-500/10 text-orange-300 light:bg-orange-50 light:text-orange-700">{plural(c.demorados, 'atrasado', 'atrasados')}</span>
                      )}
                      {sinCorregir > 0 && (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-500/10 text-rose-300 light:bg-rose-50 light:text-rose-700">{sinCorregir} sin corregir</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {vacios.length > 0 && (
            <p className="text-[12px] text-slate-500 light:text-slate-500">Sin alumnos en este curso: {vacios.join(', ')}.</p>
          )}
        </section>
        </>
      )}
    </div>
  );
}
