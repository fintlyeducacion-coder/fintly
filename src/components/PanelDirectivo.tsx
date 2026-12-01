/**
 * PanelDirectivo.tsx
 * Panel del directivo (director, supervisor de área): cómo avanzan en general
 * los alumnos de su colegio y qué tan bien les va. No corrige y no mira clase
 * por clase ni alumno por alumno: eso es del docente (PanelDocente).
 */
import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, Award, CalendarCheck, ChevronDown, TrendingUp, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ActivitySubmission, ClassItem, Curso, GradeType, Student, User } from '../types';
import { CURSO_FINANZAS, cursoDeEntrega, etiquetaNivel, nivelesEn } from '../lib/cursos';
import { colegiosDe } from '../lib/roles';
import { ASSOCIATED_SCHOOLS } from '../data';
import {
  NOTAS, NotaPromedio, entregasPorSemana, metricasGenerales, metricasPorNivel, resumenDeEntregas,
} from '../lib/metricas';
import SelectorColegio from './SelectorColegio';
import { GraficoSemanas } from './ResumenAdmin';

interface Props {
  students: Student[];
  cursos?: Curso[];
  submissions: ActivitySubmission[];
  classes: ClassItem[];
  user: User;
}

const minus = (s?: string) => (s ?? '').trim().toLowerCase();
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const coma = (n: number) => String(n).replace('.', ',');

const PANEL = 'rounded-2xl border border-white/[0.07] light:border-slate-200 bg-white/[0.02] light:bg-white';
const SECCION = 'font-display text-[17px] font-bold text-white light:text-slate-900';
const BAJADA = 'text-[12px] text-slate-400 light:text-slate-600 mt-0.5';

const CHIP_NOTA: Record<GradeType, string> = {
  Excelente: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25 light:bg-emerald-50 light:text-emerald-700 light:border-emerald-200',
  'Muy bien': 'bg-sky-500/12 text-sky-300 border-sky-500/25 light:bg-sky-50 light:text-sky-700 light:border-sky-200',
  Bien: 'bg-indigo-500/12 text-indigo-300 border-indigo-500/25 light:bg-indigo-50 light:text-indigo-700 light:border-indigo-200',
  'Puede mejorar': 'bg-amber-500/12 text-amber-300 border-amber-500/25 light:bg-amber-50 light:text-amber-700 light:border-amber-200',
};
// Escala ordenada: un solo tono, la nota más alta es la que más resalta.
const BARRA_NOTA: Record<GradeType, string> = {
  Excelente: 'bg-violet-200 light:bg-violet-950',
  'Muy bien': 'bg-violet-400 light:bg-violet-700',
  Bien: 'bg-violet-600 light:bg-violet-500',
  'Puede mejorar': 'bg-violet-800 light:bg-violet-400',
};

/* ── Un número grande, con lo que mide ─────────────────────────── */
function Numero({ Icon, color, titulo, children, explica }: {
  Icon: LucideIcon; color: string; titulo: string; children: React.ReactNode; explica: string;
}) {
  return (
    <div className="p-5 bg-[#0b0a14] light:bg-white flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${color}`}><Icon className="w-4 h-4" /></span>
        <span className="text-[13px] font-semibold text-slate-200 light:text-slate-800">{titulo}</span>
      </div>
      <div className="mt-1">{children}</div>
      <p className="text-[12px] text-slate-400 light:text-slate-600 leading-snug">{explica}</p>
    </div>
  );
}

const Grande = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[32px] font-bold leading-none tracking-tight text-white light:text-slate-900">{children}</p>
);

function Barra({ pct }: { pct: number | null }) {
  return (
    <div className="h-2 rounded-full bg-white/[0.07] light:bg-slate-200 overflow-hidden">
      <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-400" style={{ width: `${pct ?? 0}%` }} />
    </div>
  );
}

function ChipNota({ nota }: { nota: NotaPromedio }) {
  if (!nota.etiqueta) return <span className="text-[12px] text-slate-500">Sin notas</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${CHIP_NOTA[nota.etiqueta]}`}>{nota.etiqueta}</span>
      <span className="text-[12px] text-slate-500 tabular-nums">{coma(nota.valor!)}</span>
    </span>
  );
}

function Avance({ pct }: { pct: number | null }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1"><Barra pct={pct} /></div>
      <span className="w-24 text-[12px] text-slate-300 light:text-slate-700 tabular-nums">{pct === null ? 'Sin clases' : `${pct}% de avance`}</span>
    </div>
  );
}

function Atrasados({ n }: { n: number }) {
  return (
    <div className="text-[12px] sm:text-right">
      {n > 0
        ? <span className="text-orange-300 light:text-orange-700">{plural(n, 'atrasado', 'atrasados')}</span>
        : <span className="text-emerald-300 light:text-emerald-700">Todos al día</span>}
    </div>
  );
}

export default function PanelDirectivo({ students: todosLosAlumnos, cursos = [CURSO_FINANZAS], submissions: todasLasEntregas, classes: todasLasClases, user }: Props) {
  const misColegios = colegiosDe(user).filter((c) => ASSOCIATED_SCHOOLS.includes(c));
  const claveColegios = misColegios.join('|');
  // null = todos sus colegios juntos. Con uno solo, queda fijo en ese.
  const [colegio, setColegio] = useState<string | null>(misColegios.length === 1 ? misColegios[0] : null);
  useEffect(() => {
    setColegio((c) => (misColegios.length === 1 ? misColegios[0] : c && misColegios.includes(c) ? c : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveColegios]);
  // Curso: null = todos los cursos juntos. Cada uno se puede desplegar abajo.
  const [curso, setCurso] = useState<string | null>(null);
  const [cursoAbierto, setCursoAbierto] = useState<string | null>(null);
  const listaCursos = cursos.length > 0 ? cursos : [CURSO_FINANZAS];
  const idsCursos = curso ? [curso] : listaCursos.map((c) => c.id);
  const claveCursos = idsCursos.join('|');
  const infoDe = (id: string) => listaCursos.find((c) => c.id === id) ?? CURSO_FINANZAS;
  const queCurso = curso ? infoDe(curso).name : listaCursos.length > 1 ? 'todos los cursos' : listaCursos[0].name;

  // Sólo lo de sus colegios (o del elegido), y de los cursos que se miran.
  const { students, classes, submissions, alcance } = useMemo(() => {
    const alcance = colegio ? [colegio] : misColegios;
    const enAlcance = new Set(alcance.map(minus));
    const st = todosLosAlumnos.filter((s) => enAlcance.has(minus(s.school)) && idsCursos.some((id) => nivelesEn(s, id).length > 0));
    const correos = new Set(st.map((s) => minus(s.email)));
    return {
      students: st,
      classes: todasLasClases.filter((cl) => enAlcance.has(minus(cl.school))),
      submissions: todasLasEntregas.filter((e) => idsCursos.includes(cursoDeEntrega(e)) && correos.has(minus(e.studentEmail))),
      alcance,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colegio, claveColegios, claveCursos, todosLosAlumnos, todasLasClases, todasLasEntregas]);

  const ahora = useMemo(() => new Date(), [students, classes, submissions]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const g = useMemo(() => metricasGenerales(idsCursos, students, classes, submissions, alcance, ahora), [claveCursos, students, classes, submissions, alcance, ahora]);
  const r = useMemo(() => resumenDeEntregas(curso, students, classes, submissions, ahora), [curso, students, classes, submissions, ahora]);
  const nota = g.nota;
  const porNivel = useMemo(() => (curso ? metricasPorNivel(curso, students, classes, submissions, ahora) : []), [curso, students, classes, submissions, ahora]);
  const semanas = useMemo(() => entregasPorSemana(curso, submissions, ahora, 8), [curso, submissions, ahora]);
  const porColegio = useMemo(
    () => alcance.map((nombre) => {
      const st = students.filter((s) => minus(s.school) === minus(nombre));
      const correos = new Set(st.map((s) => minus(s.email)));
      return {
        nombre,
        g: metricasGenerales(idsCursos, st, classes.filter((cl) => minus(cl.school) === minus(nombre)), submissions.filter((e) => correos.has(minus(e.studentEmail))), [nombre], ahora),
      };
    }).filter((c) => c.g.alumnos > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [alcance, claveCursos, students, classes, submissions, ahora]
  );

  const lugar = colegio ?? (misColegios.length > 1 ? 'tus colegios' : misColegios[0]);
  const tarde = g.entregadas - g.aTiempo;
  const faltan = Math.max(0, g.esperadas - g.entregadas);
  const pctDe = (n: number) => (g.esperadas === 0 ? 0 : Math.round((n / g.esperadas) * 100));
  const maxNota = Math.max(1, ...NOTAS.map((n) => r.notas[n]));
  const pctCorregidas = r.total === 0 ? null : Math.round((r.corregidas / r.total) * 100);
  const sinAlumnos = curso ? [] : listaCursos.filter((c) => !g.porCurso.some((p) => p.curso === c.id)).map((c) => c.name);

  if (misColegios.length === 0) {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 py-16">
        <div className="surface rounded-2xl p-8 text-center space-y-4">
          <span className="w-14 h-14 rounded-full bg-amber-500/12 border border-amber-500/25 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6 text-amber-400 light:text-amber-600" />
          </span>
          <h1 className="text-xl font-bold text-white light:text-neutral-900">Todavía no tenés colegio asignado</h1>
          <p className="text-sm text-gray-400 light:text-neutral-600 leading-relaxed">
            Tu cuenta está habilitada como directivo, pero falta vincularla a una institución. Escribile al equipo de Fintly para que te la asignen.
          </p>
          <p className="text-[11px] text-gray-500 font-mono pt-1">{user.email}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10">
      {/* ── Encabezado ──────────────────────────────────────── */}
      <div className="space-y-5">
        <div>
          <p className="text-[13px] text-slate-400 light:text-slate-600">Panel directivo</p>
          <h1 className="font-display text-2xl sm:text-[28px] font-bold text-white light:text-slate-900 tracking-tight leading-tight">
            {colegio ?? 'Tus colegios'}
          </h1>
          <p className="text-[13px] text-slate-400 light:text-slate-600 mt-1">Cómo avanzan los alumnos en {queCurso} y qué tan bien les va.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {misColegios.length > 1 && (
            <>
              {colegio && (
                <button type="button" onClick={() => setColegio(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-white/[0.08] light:border-slate-200 text-[13px] font-semibold text-slate-300 light:text-slate-700 hover:bg-white/[0.05] light:hover:bg-slate-50 cursor-pointer">
                  <ArrowLeft className="w-4 h-4" /> Todos mis colegios
                </button>
              )}
              <SelectorColegio colegios={misColegios} valor={colegio} onCambio={setColegio} todos="Todos mis colegios"
                sinAlumnos={misColegios.filter((c) => !todosLosAlumnos.some((s) => minus(s.school) === minus(c)))} />
            </>
          )}
          {listaCursos.length > 1 && (
            <div className="flex bg-white/[0.04] light:bg-slate-100 p-1 rounded-xl border border-white/[0.06] light:border-slate-200 gap-1 max-w-full overflow-x-auto no-scrollbar" role="tablist" aria-label="Curso">
              {[null, ...listaCursos.map((c) => c.id)].map((id) => (
                <button key={id ?? '__todos__'} type="button" role="tab" aria-selected={id === curso} onClick={() => { setCurso(id); setCursoAbierto(null); }}
                  className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${id === curso ? `bg-gradient-to-r ${id ? infoDe(id).accent : 'from-violet-600 to-indigo-600'} text-white` : 'text-slate-400 hover:text-white light:text-slate-600 light:hover:text-slate-900'}`}>
                  {id ? infoDe(id).name : 'Todos los cursos'}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {students.length === 0 ? (
        <div className={`${PANEL} p-8 text-center`}>
          <p className="text-[14px] font-semibold text-white light:text-slate-900">Todavía no hay alumnos de {queCurso} en {lugar}</p>
          <p className="text-[12px] text-slate-400 light:text-slate-600 mt-1">Cuando el equipo de Fintly asigne alumnos a este curso, vas a ver sus avances acá.</p>
        </div>
      ) : (
        <>
          {/* ── Lo principal ─────────────────────────────────── */}
          <div className="rounded-2xl overflow-hidden border border-white/[0.07] light:border-slate-200 grid grid-cols-1 min-[520px]:grid-cols-2 lg:grid-cols-4 gap-px bg-white/[0.07] light:bg-slate-200">
            <Numero Icon={TrendingUp} color="bg-emerald-500/15 text-emerald-300 light:bg-emerald-100 light:text-emerald-700" titulo="Avance promedio"
              explica={g.avance === null ? 'Todavía no hay clases publicadas.' : curso ? 'De las clases ya publicadas, cuántas entregó en promedio cada alumno.' : 'De las clases ya publicadas, cuántas entregó en promedio cada alumno en cada curso.'}>
              <Grande>{g.avance === null ? '—' : `${g.avance}%`}</Grande>
              {g.avance !== null && <div className="mt-3"><Barra pct={g.avance} /></div>}
            </Numero>
            <Numero Icon={Award} color="bg-sky-500/15 text-sky-300 light:bg-sky-100 light:text-sky-700" titulo="Nota promedio"
              explica={nota.valor === null ? 'Todavía no hay entregas corregidas.' : `${coma(nota.valor)} sobre 4, de ${plural(nota.correcciones, 'corrección', 'correcciones')} de los docentes.`}>
              <Grande>{nota.etiqueta ?? '—'}</Grande>
              {nota.valor !== null && (
                <div className="mt-3 flex gap-1" aria-hidden>
                  {[1, 2, 3, 4].map((i) => (
                    <span key={i} className="h-2 flex-1 rounded-full bg-white/[0.07] light:bg-slate-200 overflow-hidden">
                      <span className="block h-full bg-gradient-to-r from-sky-500 to-cyan-400" style={{ width: `${Math.max(0, Math.min(1, nota.valor! - (i - 1))) * 100}%` }} />
                    </span>
                  ))}
                </div>
              )}
            </Numero>
            <Numero Icon={Users} color="bg-violet-500/15 text-violet-300 light:bg-violet-100 light:text-violet-700" titulo="Alumnos"
              explica={g.atrasados === 0 ? 'Todos al día con las clases vencidas.' : `${plural(g.atrasados, 'debe', 'deben')} al menos una clase vencida.`}>
              <Grande>{g.alumnos}</Grande>
              <p className="text-[13px] mt-2"><span className="font-semibold text-emerald-300 light:text-emerald-700">{g.alumnos - g.atrasados} al día</span>{g.atrasados > 0 && <span className="text-orange-300 light:text-orange-700"> · {g.atrasados} {g.atrasados === 1 ? 'atrasado' : 'atrasados'}</span>}</p>
            </Numero>
            <Numero Icon={CalendarCheck} color="bg-indigo-500/15 text-indigo-300 light:bg-indigo-100 light:text-indigo-700" titulo="Entregas a tiempo"
              explica={g.esperadas === 0 ? 'Todavía no venció el plazo de ninguna clase.' : `${g.aTiempo} de ${plural(g.esperadas, 'entrega que ya tenía', 'entregas que ya tenían')} que estar.`}>
              <Grande>{g.pctATiempo === null ? '—' : `${g.pctATiempo}%`}</Grande>
            </Numero>
          </div>

          {/* ── Cómo les va y cumplimiento ───────────────────── */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className={`${PANEL} p-5 space-y-4`}>
              <div>
                <h2 className="text-[14px] font-semibold text-white light:text-slate-900">Cómo les va</h2>
                <p className={BAJADA}>{r.corregidas === 0 ? 'Cuando los docentes corrijan, acá vas a ver las notas.' : `Las notas que pusieron los docentes en ${plural(r.corregidas, 'entrega', 'entregas')}.`}</p>
              </div>
              <div className="space-y-2.5">
                {NOTAS.map((n) => (
                  <div key={n} className="grid grid-cols-[100px_1fr_64px] items-center gap-3 text-[12px]">
                    <span className="text-slate-300 light:text-slate-700">{n}</span>
                    <div className="h-2.5 rounded-full bg-white/[0.06] light:bg-slate-100 overflow-hidden">
                      <div className={`h-full rounded-full ${BARRA_NOTA[n]}`} style={{ width: `${(r.notas[n] / maxNota) * 100}%` }} />
                    </div>
                    <span className="text-right tabular-nums">
                      <span className="font-semibold text-white light:text-slate-900">{r.corregidas === 0 ? 0 : Math.round((r.notas[n] / r.corregidas) * 100)}%</span>
                      <span className="text-slate-500"> {r.notas[n]}</span>
                    </span>
                  </div>
                ))}
              </div>
              {pctCorregidas !== null && (
                <p className="text-[12px] text-slate-400 light:text-slate-600 pt-3 border-t border-white/[0.06] light:border-slate-200">
                  Los docentes ya corrigieron el <strong className="text-white light:text-slate-900">{pctCorregidas}%</strong> de las entregas
                  {r.diasDeCorreccion !== null && <>, y tardan en promedio <strong className="text-white light:text-slate-900">{coma(r.diasDeCorreccion)} {r.diasDeCorreccion === 1 ? 'día' : 'días'}</strong></>}.
                </p>
              )}
            </section>

            <section className={`${PANEL} p-5 space-y-4`}>
              <div>
                <h2 className="text-[14px] font-semibold text-white light:text-slate-900">Cumplimiento</h2>
                <p className={BAJADA}>{g.esperadas === 0 ? 'Cuando cierre la primera clase, acá vas a ver cuántos entregaron a tiempo.' : 'De las entregas de clases que ya cerraron, cuántas llegaron y cómo.'}</p>
              </div>
              {g.esperadas > 0 && (
                <>
                  <div className="flex gap-0.5 h-3" role="img" aria-label={`${g.aTiempo} a tiempo, ${tarde} tarde, ${faltan} sin entregar`}>
                    {[{ n: g.aTiempo, c: 'bg-emerald-500' }, { n: tarde, c: 'bg-amber-400' }, { n: faltan, c: 'bg-rose-500/60' }]
                      .filter((x) => x.n > 0)
                      .map((x, i, todos) => (
                        <div key={x.c} className={`${x.c} ${i === 0 ? 'rounded-l-full' : ''} ${i === todos.length - 1 ? 'rounded-r-full' : ''}`} style={{ flexGrow: x.n, flexBasis: 0 }} />
                      ))}
                  </div>
                  <div className="space-y-2 text-[13px]">
                    {[{ c: 'bg-emerald-500', t: 'A tiempo', n: g.aTiempo }, { c: 'bg-amber-400', t: 'Tarde', n: tarde }, { c: 'bg-rose-500/60', t: 'Sin entregar', n: faltan }].map((x) => (
                      <div key={x.t} className="flex items-center gap-2.5 text-slate-300 light:text-slate-700">
                        <span className={`w-2.5 h-2.5 rounded-sm ${x.c}`} />
                        <span className="flex-1">{x.t}</span>
                        <span className="font-semibold text-white light:text-slate-900 tabular-nums">{pctDe(x.n)}%</span>
                        <span className="text-slate-500 tabular-nums w-10 text-right">{x.n}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          </div>

          {/* ── Por nivel ────────────────────────────────────── */}
          {curso && (
          <section className="space-y-4">
            <div>
              <h2 className={SECCION}>Por nivel</h2>
              <p className={BAJADA}>Avance y nota promedio de cada nivel de {queCurso} en {lugar}.</p>
            </div>
            <div className={`${PANEL} divide-y divide-white/[0.06] light:divide-slate-200`}>
              {porNivel.map((f) => (
                <div key={f.nivel} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_160px_120px] items-center gap-2 sm:gap-6 p-4">
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-white light:text-slate-900 truncate">{etiquetaNivel(infoDe(curso), f.nivel)}</p>
                    <p className="text-[12px] text-slate-400 light:text-slate-600">{plural(f.alumnos, 'alumno', 'alumnos')}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="flex-1"><Barra pct={f.avance} /></div>
                    <span className="w-24 text-[12px] text-slate-300 light:text-slate-700 tabular-nums">{f.avance === null ? 'Sin clases' : `${f.avance}% de avance`}</span>
                  </div>
                  <div><ChipNota nota={f.nota} /></div>
                  <div className="text-[12px] sm:text-right">
                    {f.atrasados > 0
                      ? <span className="text-orange-300 light:text-orange-700">{plural(f.atrasados, 'atrasado', 'atrasados')}</span>
                      : <span className="text-emerald-300 light:text-emerald-700">Todos al día</span>}
                  </div>
                </div>
              ))}
            </div>
          </section>
          )}

          {/* ── Por curso (desplegable) ─────────────────────── */}
          {!curso && listaCursos.length > 1 && (
            <section className="space-y-4">
              <div>
                <h2 className={SECCION}>Por curso</h2>
                <p className={BAJADA}>Tocá un curso para ver cómo le va a cada nivel.</p>
              </div>
              <div className={`${PANEL} divide-y divide-white/[0.06] light:divide-slate-200`}>
                {g.porCurso.map((pc) => {
                  const info = infoDe(pc.curso);
                  const abierto = cursoAbierto === pc.curso;
                  return (
                    <div key={pc.curso}>
                      <button type="button" onClick={() => setCursoAbierto(abierto ? null : pc.curso)} aria-expanded={abierto}
                        className="w-full text-left grid grid-cols-1 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_160px_120px] items-center gap-2 sm:gap-6 p-4 hover:bg-white/[0.02] light:hover:bg-slate-50 cursor-pointer">
                        <div className="flex items-center gap-3 min-w-0">
                          <ChevronDown className={`w-4 h-4 shrink-0 text-slate-500 transition-transform ${abierto ? 'rotate-180' : ''}`} />
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 bg-gradient-to-r ${info.accent}`} />
                          <div className="min-w-0">
                            <p className="text-[14px] font-semibold text-white light:text-slate-900 truncate">{info.name}</p>
                            <p className="text-[12px] text-slate-400 light:text-slate-600">{plural(pc.metricas.alumnos, 'alumno', 'alumnos')}</p>
                          </div>
                        </div>
                        <Avance pct={pc.metricas.progresoPromedio} />
                        <div><ChipNota nota={pc.nota} /></div>
                        <Atrasados n={pc.metricas.demorados} />
                      </button>
                      {abierto && (
                        <div className="px-4 pb-4 sm:pl-11">
                          <div className="rounded-xl border border-white/[0.06] light:border-slate-200 divide-y divide-white/[0.05] light:divide-slate-100">
                            {metricasPorNivel(pc.curso, students, classes, submissions, ahora).map((f) => (
                              <div key={f.nivel} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_160px_120px] items-center gap-2 sm:gap-6 px-4 py-3">
                                <div className="min-w-0">
                                  <p className="text-[13px] font-semibold text-slate-200 light:text-slate-800 truncate">{etiquetaNivel(info, f.nivel)}</p>
                                  <p className="text-[11px] text-slate-500">{plural(f.alumnos, 'alumno', 'alumnos')}</p>
                                </div>
                                <Avance pct={f.avance} />
                                <div><ChipNota nota={f.nota} /></div>
                                <Atrasados n={f.atrasados} />
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {sinAlumnos.length > 0 && <p className="text-[12px] text-slate-500">Todavía sin alumnos en {lugar}: {sinAlumnos.join(', ')}.</p>}
            </section>
          )}

          {/* ── Por colegio (sólo con todos sus colegios juntos) ─ */}
          {!colegio && porColegio.length > 1 && (
            <section className="space-y-4">
              <div>
                <h2 className={SECCION}>Por colegio</h2>
                <p className={BAJADA}>Para ver uno solo, elegilo en Colegios, arriba.</p>
              </div>
              <div className={`${PANEL} divide-y divide-white/[0.06] light:divide-slate-200`}>
                {porColegio.map((c) => (
                  <button key={c.nombre} type="button" onClick={() => setColegio(c.nombre)}
                    className="w-full text-left grid grid-cols-1 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_160px_120px] items-center gap-2 sm:gap-6 p-4 hover:bg-white/[0.02] light:hover:bg-slate-50 cursor-pointer">
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-white light:text-slate-900 truncate">{c.nombre}</p>
                      <p className="text-[12px] text-slate-400 light:text-slate-600">{plural(c.g.alumnos, 'alumno', 'alumnos')}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="flex-1"><Barra pct={c.g.avance} /></div>
                      <span className="w-24 text-[12px] text-slate-300 light:text-slate-700 tabular-nums">{c.g.avance === null ? 'Sin clases' : `${c.g.avance}% de avance`}</span>
                    </div>
                    <div><ChipNota nota={c.g.nota} /></div>
                    <div className="text-[12px] sm:text-right">
                      {c.g.atrasados > 0
                        ? <span className="text-orange-300 light:text-orange-700">{plural(c.g.atrasados, 'atrasado', 'atrasados')}</span>
                        : <span className="text-emerald-300 light:text-emerald-700">Todos al día</span>}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* ── Actividad ────────────────────────────────────── */}
          <section className={`${PANEL} p-5 space-y-3`}>
            <div>
              <h2 className="text-[14px] font-semibold text-white light:text-slate-900">Actividad en la plataforma</h2>
              <p className={BAJADA}>Entregas por semana (lunes a domingo), últimas 8 semanas. Esta semana van {plural(semanas[semanas.length - 1]?.entregas ?? 0, 'entrega', 'entregas')}.</p>
            </div>
            <GraficoSemanas semanas={semanas} />
          </section>
        </>
      )}
    </div>
  );
}
