/**
 * PanelDocente.tsx
 * Panel del docente: un colegio por vez, con el seguimiento de sus alumnos
 * (quién entregó, quién falta, qué queda por corregir) y acceso al contenido
 * de cada clase tal como lo ve el alumno, para saber qué está corrigiendo.
 *
 * El directivo usa PanelDirectivo (métricas generales del colegio, sin corregir).
 */
import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertCircle, AlertTriangle, BookOpen, Check, ChevronDown, ClipboardCheck, Eye,
  MessageSquare, Search, TrendingUp, Users, X, CheckCircle2, CalendarClock,
} from 'lucide-react';
import { ListaDeAdjuntos } from './Adjuntos';
import type { LucideIcon } from 'lucide-react';
import { ActivitySubmission, ClassItem, Curso, GradeType, Student, User } from '../types';
import { CURSO_FINANZAS, FINANZAS, cursoDe, etiquetaNivel } from '../lib/cursos';
import { colegiosDe } from '../lib/roles';
import { ASSOCIATED_SCHOOLS, normalizarNota } from '../data';
import { fechaConHora, fechaCorta } from '../lib/fechas';
import { Celda, EstadoCelda, FilaClase, nivelesConActividad, seguimientoDelNivel } from '../lib/seguimiento';
import ClassView from './ClassView';
import SelectorColegio from './SelectorColegio';
import { useEntregasDelNivel } from '../lib/entregasDelNivel';

interface Props {
  students: Student[];
  cursos?: Curso[];
  classes: ClassItem[];
  user: User;
  onSaveSubmission?: (sub: ActivitySubmission) => void | Promise<void>;
}

const minus = (s?: string) => (s ?? '').trim().toLowerCase();
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const primerNombre = (s: Student) => s.name.trim().split(/\s+/)[0];

/** "hace 20 min", "hace 3 h", "ayer", "27 nov". */
function cuando(iso: string, ahora: Date): string {
  const ms = ahora.getTime() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '';
  const h = ms / 3_600_000;
  if (h < 1) return `hace ${Math.max(1, Math.round(ms / 60_000))} min`;
  if (h < 24) return `hace ${Math.round(h)} h`;
  if (h < 48) return 'ayer';
  const dias = Math.floor(h / 24);
  return dias < 7 ? `hace ${dias} días` : `el ${fechaCorta(iso)}`;
}

const CHIP_NOTA: Record<GradeType, string> = {
  Excelente: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25 light:bg-emerald-50 light:text-emerald-700 light:border-emerald-200',
  'Muy bien': 'bg-sky-500/12 text-sky-300 border-sky-500/25 light:bg-sky-50 light:text-sky-700 light:border-sky-200',
  Bien: 'bg-indigo-500/12 text-indigo-300 border-indigo-500/25 light:bg-indigo-50 light:text-indigo-700 light:border-indigo-200',
  'Puede mejorar': 'bg-amber-500/12 text-amber-300 border-amber-500/25 light:bg-amber-50 light:text-amber-700 light:border-amber-200',
};

/** Una celda de la planilla: color + símbolo, para que no dependa sólo del color. */
const CELDA: Record<EstadoCelda, { caja: string; texto: string; titulo: string }> = {
  corregida: { caja: 'bg-emerald-500 text-white light:bg-emerald-500', texto: '✓', titulo: 'Corregida' },
  sinCorregir: { caja: 'bg-violet-500 text-white ring-2 ring-violet-400/40', texto: '●', titulo: 'Entregó, falta corregir' },
  vencida: { caja: 'bg-rose-500/15 text-rose-300 border border-rose-500/40 light:bg-rose-50 light:text-rose-600 light:border-rose-300', texto: '✕', titulo: 'No entregó y venció el plazo' },
  pendiente: { caja: 'bg-amber-400/10 text-amber-300 border border-amber-400/40 light:bg-amber-50 light:text-amber-700 light:border-amber-300', texto: '…', titulo: 'Todavía no entregó (en plazo)' },
  programada: { caja: 'border border-dashed border-white/15 text-slate-600 light:border-slate-300 light:text-slate-400', texto: '', titulo: 'La clase todavía no abrió' },
};

const PANEL = 'rounded-2xl border border-white/[0.07] light:border-slate-200 bg-white/[0.02] light:bg-white';

/* ── Selector de pastillas (colegio, curso, nivel) ─────────────── */
function Pastillas<T extends string | number>({ etiqueta, opciones, valor, onCambio }: {
  etiqueta: string; opciones: { id: T; nombre: string }[]; valor: T; onCambio: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 min-w-0">
      <span className="text-[12px] text-slate-400 light:text-slate-600 w-14 shrink-0">{etiqueta}</span>
      <div className="flex bg-white/[0.04] light:bg-slate-100 p-1 rounded-xl border border-white/[0.06] light:border-slate-200 gap-1 max-w-full overflow-x-auto no-scrollbar" role="tablist" aria-label={etiqueta}>
        {opciones.map((o) => (
          <button
            key={String(o.id)}
            type="button"
            role="tab"
            aria-selected={o.id === valor}
            onClick={() => onCambio(o.id)}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              o.id === valor
                ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white'
                : 'text-slate-400 hover:text-white light:text-slate-600 light:hover:text-slate-900'
            }`}
          >
            {o.nombre}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ── Un número del resumen ─────────────────────────────────────── */
function Numero({ Icon, color, titulo, valor, detalle, onClick }: {
  Icon: LucideIcon; color: string; titulo: string; valor: string; detalle: string; onClick?: () => void;
}) {
  const cuerpo = (
    <>
      <div className="flex items-center gap-2">
        <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${color}`}><Icon className="w-4 h-4" /></span>
        <span className="text-[13px] font-semibold text-slate-200 light:text-slate-800">{titulo}</span>
      </div>
      <p className="text-[30px] font-bold leading-none tracking-tight text-white light:text-slate-900 mt-3">{valor}</p>
      <p className="text-[12px] text-slate-400 light:text-slate-600 leading-snug mt-2">{detalle}</p>
    </>
  );
  const clases = 'p-4 sm:p-5 bg-[#0b0a14] light:bg-white text-left';
  return onClick ? (
    <button type="button" onClick={onClick} className={`${clases} cursor-pointer hover:bg-[#100e1c] light:hover:bg-slate-50 transition-colors`}>{cuerpo}</button>
  ) : (
    <div className={clases}>{cuerpo}</div>
  );
}

/* ── Estado de una clase (abierta, cerrada, programada) ────────── */
function EstadoClase({ fila }: { fila: FilaClase }) {
  const cl = fila.clase;
  if (!fila.abierta) {
    return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-sky-500/10 text-sky-300 light:bg-sky-50 light:text-sky-700"><CalendarClock className="w-3 h-3" />Se abre el {fechaCorta(cl.unlockAt)}</span>;
  }
  if (fila.cerrada) {
    return <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-white/[0.06] text-slate-300 light:bg-slate-100 light:text-slate-600">Cerró el {fechaCorta(cl.deadline)}</span>;
  }
  return <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-500/10 text-emerald-300 light:bg-emerald-50 light:text-emerald-700">{cl.deadline ? `Abierta hasta el ${fechaConHora(cl.deadline)}` : 'Abierta'}</span>;
}

/* ── Modal de corrección ───────────────────────────────────────── */
function Correccion({ entrega, alumno, clase, user, onGuardar, onCerrar, onVerClase }: {
  entrega: ActivitySubmission; alumno?: Student; clase?: ClassItem; user: User;
  onGuardar?: (sub: ActivitySubmission) => void | Promise<void>;
  onCerrar: () => void; onVerClase?: (cl: ClassItem) => void;
}) {
  const [nota, setNota] = useState<GradeType | null>(normalizarNota(entrega.grade));
  const [devolucion, setDevolucion] = useState(entrega.feedback ?? '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verConsigna, setVerConsigna] = useState(true);

  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onCerrar(); };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [onCerrar]);

  const guardar = async () => {
    if (!nota) return;
    setGuardando(true);
    setError(null);
    try {
      await onGuardar?.({ ...entrega, grade: nota, feedback: devolucion.trim(), correctedBy: user.email, correctedAt: new Date().toISOString() });
      onCerrar();
    } catch (e) {
      console.error('La corrección no se pudo guardar:', e);
      setError('No pudimos guardar la corrección. Revisá la conexión y probá de nuevo.');
      setGuardando(false);
    }
  };

  const tarde = !!clase?.deadline && new Date(entrega.submittedAt) > new Date(clase.deadline);
  const OPCIONES: { id: GradeType; emoji: string; sel: string }[] = [
    { id: 'Puede mejorar', emoji: '💪', sel: 'bg-amber-500 border-amber-400 text-amber-950' },
    { id: 'Bien', emoji: '👍', sel: 'bg-indigo-600 border-indigo-500 text-white' },
    { id: 'Muy bien', emoji: '👏', sel: 'bg-sky-600 border-sky-500 text-white' },
    { id: 'Excelente', emoji: '🌟', sel: 'bg-emerald-600 border-emerald-500 text-white' },
  ];

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 bg-black/75 light:bg-slate-900/30 backdrop-blur-[3px] flex items-end sm:items-center justify-center sm:p-4"
      onClick={onCerrar}
    >
      <motion.div
        initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label="Corregir entrega"
        className="w-full sm:max-w-2xl max-h-[92vh] flex flex-col bg-[#0f0e1f] light:bg-white border border-white/[0.08] light:border-slate-200 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden"
      >
        <div className="px-5 sm:px-6 py-4 border-b border-white/[0.06] light:border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[12px] text-violet-300 light:text-violet-700 font-semibold">
              Módulo {entrega.classModule ?? 1}, clase {entrega.classWeek}{clase ? ` · ${clase.title}` : ''}
            </p>
            <h3 className="text-[17px] font-bold text-white light:text-slate-900 mt-0.5 truncate">{alumno?.name ?? entrega.studentEmail}</h3>
            <p className="text-[12px] text-slate-400 light:text-slate-500 mt-0.5">
              Entregó el {fechaConHora(entrega.submittedAt)}
              {tarde && <span className="ml-2 px-1.5 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/10 text-amber-300 light:bg-amber-50 light:text-amber-700">Fuera de plazo</span>}
            </p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="shrink-0 w-9 h-9 rounded-xl bg-white/[0.05] light:bg-slate-100 text-slate-400 hover:text-white light:hover:text-slate-900 flex items-center justify-center cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 sm:px-6 py-5 space-y-5 overflow-y-auto">
          {/* La consigna: qué se le pidió al alumno */}
          {clase && (
            <div className="rounded-2xl border border-white/[0.07] light:border-slate-200 bg-white/[0.02] light:bg-slate-50">
              <button type="button" onClick={() => setVerConsigna((v) => !v)} className="w-full flex items-center justify-between gap-3 px-4 py-3 cursor-pointer text-left">
                <span className="flex items-center gap-2 text-[13px] font-semibold text-slate-200 light:text-slate-800">
                  <BookOpen className="w-4 h-4 text-violet-400" />
                  Consigna de la actividad
                </span>
                <ChevronDown className={`w-4 h-4 text-slate-500 transition-transform ${verConsigna ? 'rotate-180' : ''}`} />
              </button>
              {verConsigna && (
                <div className="px-4 pb-4 space-y-2">
                  <p className="text-[14px] font-semibold text-white light:text-slate-900">{clase.actTitle || 'Actividad práctica'}</p>
                  <p className="text-[13px] text-slate-300 light:text-slate-600 leading-relaxed whitespace-pre-line">
                    {clase.actDesc || 'Esta clase no tiene una consigna escrita.'}
                  </p>
                  {onVerClase && (
                    <button type="button" onClick={() => onVerClase(clase)} className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-violet-300 light:text-violet-700 hover:underline cursor-pointer">
                      <Eye className="w-3.5 h-3.5" /> Ver la clase completa, como la ve el alumno
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <p className="text-[13px] font-semibold text-slate-200 light:text-slate-800">Respuesta de {alumno ? primerNombre(alumno) : 'el alumno'}</p>
            <div className="p-4 rounded-2xl bg-black/30 light:bg-slate-50 border border-white/[0.06] light:border-slate-200 text-[14px] leading-relaxed text-slate-200 light:text-slate-800 whitespace-pre-wrap max-h-64 overflow-y-auto">
              {entrega.responseText || <span className="italic text-slate-500">Sin texto.</span>}
            </div>
            <ListaDeAdjuntos adjuntos={entrega.adjuntos} />
          </div>

          <div className="space-y-2">
            <p className="text-[13px] font-semibold text-slate-200 light:text-slate-800">Nota</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {OPCIONES.map((o) => (
                <button
                  key={o.id} type="button" onClick={() => setNota(o.id)} aria-pressed={nota === o.id}
                  className={`py-2.5 px-2 rounded-xl border text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    nota === o.id ? o.sel : 'border-white/[0.08] light:border-slate-200 text-slate-300 light:text-slate-700 hover:bg-white/[0.04] light:hover:bg-slate-50'
                  }`}
                >
                  <span>{o.emoji}</span>{o.id}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="devolucion" className="text-[13px] font-semibold text-slate-200 light:text-slate-800">Devolución para {alumno ? primerNombre(alumno) : 'el alumno'} <span className="font-normal text-slate-500">(opcional)</span></label>
            <textarea
              id="devolucion"
              value={devolucion}
              onChange={(e) => setDevolucion(e.target.value)}
              placeholder="Qué hizo bien, qué le falta, una pregunta para que piense…"
              className="w-full min-h-[96px] p-3.5 rounded-2xl bg-black/20 light:bg-white border border-white/10 light:border-slate-300 text-[14px] text-white light:text-slate-800 placeholder-slate-500 focus:outline-none focus:border-violet-500"
            />
          </div>
        </div>

        <div className="px-5 sm:px-6 py-4 border-t border-white/[0.06] light:border-slate-200 space-y-3">
          {error && <p className="text-[12px] text-rose-300 light:text-rose-700 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCerrar} className="px-4 py-2.5 rounded-xl border border-white/10 light:border-slate-200 text-[13px] text-slate-300 light:text-slate-600 hover:bg-white/[0.04] light:hover:bg-slate-50 cursor-pointer">Cancelar</button>
            <button type="button" onClick={guardar} disabled={!nota || guardando} className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-[13px] font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
              {guardando ? 'Guardando…' : 'Guardar corrección'}
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

/* ── Panel ─────────────────────────────────────────────────────── */
export default function PanelDocente({ students, cursos = [CURSO_FINANZAS], classes, user, onSaveSubmission }: Props) {
  const misColegios = colegiosDe(user).filter((c) => ASSOCIATED_SCHOOLS.includes(c));
  const claveColegios = misColegios.join('|');
  const [colegio, setColegio] = useState<string>(misColegios[0] ?? '');
  useEffect(() => {
    setColegio((actual) => (actual && misColegios.includes(actual) ? actual : misColegios[0] ?? ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveColegios]);

  // Sólo los cursos que este colegio tiene (con alumnos o clases publicadas).
  const cursosDelColegio = useMemo(
    () => (colegio ? cursos.filter((c) => nivelesConActividad(c.id, colegio, students, classes).length > 0) : []),
    [cursos, colegio, students, classes]
  );
  const [cursoElegido, setCurso] = useState<string>(FINANZAS);
  const curso = cursosDelColegio.some((c) => c.id === cursoElegido) ? cursoElegido : cursosDelColegio[0]?.id ?? FINANZAS;
  const infoCurso = cursos.find((c) => c.id === curso) ?? CURSO_FINANZAS;
  const niveles = useMemo(
    () => (colegio ? nivelesConActividad(curso, colegio, students, classes) : []),
    [curso, colegio, students, classes]
  );
  const [nivel, setNivel] = useState<number | null>(null);
  useEffect(() => {
    setNivel((n) => (n !== null && niveles.includes(n) ? n : niveles[0] ?? null));
  }, [niveles.join('|')]);

  // Sólo las entregas del colegio y nivel que se está mirando (ver lib/entregasDelNivel).
  const { entregas: submissions, cargando: cargandoEntregas, error: errorEntregas } = useEntregasDelNivel(colegio, nivel);

  const [pestana, setPestana] = useState<'clases' | 'alumnos' | 'corregir'>('clases');
  const [verCorregidas, setVerCorregidas] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [abiertas, setAbiertas] = useState<Record<string, boolean>>({});
  const [corrigiendo, setCorrigiendo] = useState<ActivitySubmission | null>(null);
  const [claseVista, setClaseVista] = useState<ClassItem | null>(null);
  /** Abrir o cerrar la clase, empezando desde arriba de la página. */
  const verClase = (cl: ClassItem | null) => {
    setClaseVista(cl);
    requestAnimationFrame(() => window.scrollTo({ top: 0 }));
  };

  const ahora = useMemo(() => new Date(), [students, classes, submissions]);
  const seg = useMemo(
    () => (colegio && nivel !== null ? seguimientoDelNivel(curso, colegio, nivel, students, classes, submissions, ahora) : null),
    [curso, colegio, nivel, students, classes, submissions, ahora]
  );

  const claseDe = (e: ActivitySubmission) => seg?.clases.find((f) =>
    (f.clase.module ?? 1) === (e.classModule ?? 1) && f.clase.week === e.classWeek
  )?.clase;
  const alumnoDe = (e: ActivitySubmission) => seg?.alumnos.find((f) => minus(f.alumno.email) === minus(e.studentEmail))?.alumno;
  const idClase = (cl: ClassItem) => `${cl.module ?? 1}-${cl.week}`;

  // La clase "de ahora": la última que abrió. Arranca desplegada.
  const claseActual = seg?.clases.filter((f) => f.abierta).slice(-1)[0]?.clase;
  const estaAbierta = (cl: ClassItem) => abiertas[idClase(cl)] ?? (claseActual ? idClase(claseActual) === idClase(cl) : false);

  /* Sin colegio asignado */
  if (!colegio) {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 py-16">
        <div className="surface rounded-2xl p-8 text-center space-y-4">
          <span className="w-14 h-14 rounded-full bg-amber-500/12 border border-amber-500/25 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6 text-amber-400 light:text-amber-600" />
          </span>
          <h1 className="text-xl font-bold text-white light:text-neutral-900">Todavía no tenés colegio asignado</h1>
          <p className="text-sm text-gray-400 light:text-neutral-600 leading-relaxed">
            Tu cuenta está habilitada como docente, pero falta vincularla a una institución. Escribile al equipo de Fintly para que te la asignen.
          </p>
          <p className="text-[11px] text-gray-500 font-mono pt-1">{user.email}</p>
        </div>
      </div>
    );
  }

  /* Viendo una clase como la ve el alumno */
  if (claseVista) {
    return (
      <div>
        <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-6">
          <div className="flex items-start gap-3 p-3.5 rounded-2xl border border-sky-500/25 bg-sky-500/[0.06] light:bg-sky-50 light:border-sky-200">
            <Eye className="w-4 h-4 mt-0.5 shrink-0 text-sky-300 light:text-sky-700" />
            <p className="text-[13px] text-sky-100 light:text-sky-800 leading-snug">
              Estás viendo la clase como la ve el alumno, con el material y la consigna. Acá no se entrega nada: las respuestas se corrigen desde tu panel.
            </p>
          </div>
        </div>
        <ClassView
          user={user}
          curso={cursos.find((c) => c.id === cursoDe(claseVista))}
          classItem={claseVista}
          submissions={[]}
          onBack={() => verClase(null)}
          onSubmitActivity={() => {}}
          vistaPrevia
          textoVolver="Volver a mi panel"
        />
      </div>
    );
  }

  const filasAlumnos = (seg?.alumnos ?? []).filter((f) =>
    !busqueda.trim() || minus(f.alumno.name).includes(minus(busqueda)) || minus(f.alumno.email).includes(minus(busqueda))
  );
  const corregidas = (seg?.alumnos ?? [])
    .flatMap((f) => f.celdas.filter((c) => c.estado === 'corregida').map((c) => ({ alumno: f.alumno, clase: c.clase, entrega: c.entrega!, nota: c.nota! })))
    .sort((a, b) => (b.entrega.correctedAt ?? '').localeCompare(a.entrega.correctedAt ?? ''));

  const TABS = [
    { id: 'clases' as const, label: 'Clases', n: seg?.clases.length ?? 0 },
    { id: 'alumnos' as const, label: 'Alumnos', n: seg?.alumnos.length ?? 0 },
    { id: 'corregir' as const, label: 'Para corregir', n: seg?.porCorregir.length ?? 0 },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* ── Encabezado ──────────────────────────────────────── */}
      <div className="space-y-5">
        <div>
          <p className="text-[13px] text-slate-400 light:text-slate-600">Panel docente</p>
          <h1 className="font-display text-2xl sm:text-[28px] font-bold text-white light:text-slate-900 tracking-tight leading-tight">{colegio}</h1>
          <p className="text-[13px] text-slate-400 light:text-slate-600 mt-1">Quién entregó, quién falta y qué te queda por corregir. Desde cada clase podés ver el material tal como lo ve el alumno.</p>
        </div>
        <div className="flex flex-col gap-2.5">
          {misColegios.length > 1 && (
            <div><SelectorColegio colegios={misColegios} valor={colegio} onCambio={(c) => { if (c) { setColegio(c); setAbiertas({}); } }} /></div>
          )}
          {cursosDelColegio.length > 1 && (
            <Pastillas etiqueta="Curso" valor={curso} onCambio={(c) => { setCurso(c); setAbiertas({}); }} opciones={cursosDelColegio.map((c) => ({ id: c.id, nombre: c.name }))} />
          )}
          {niveles.length > 1 && nivel !== null && (
            <Pastillas etiqueta="Nivel" valor={nivel} onCambio={(n) => { setNivel(n); setAbiertas({}); }} opciones={niveles.map((n) => ({ id: n, nombre: etiquetaNivel(infoCurso, n) }))} />
          )}
        </div>
      </div>

      {errorEntregas ? (
        <div className={`${PANEL} p-8 text-center`} role="alert">
          <p className="text-[14px] font-semibold text-white light:text-slate-900">{errorEntregas}</p>
        </div>
      ) : cargandoEntregas ? (
        <div className="flex items-center justify-center py-16" role="status" aria-label="Cargando entregas">
          <span className="relative w-8 h-8">
            <span className="absolute inset-0 rounded-full border-2 border-violet-500/15" />
            <span className="absolute inset-0 rounded-full border-2 border-transparent border-t-violet-400 animate-spin-slow" />
          </span>
        </div>
      ) : !seg ? (
        <div className={`${PANEL} p-8 text-center`}>
          <p className="text-[14px] font-semibold text-white light:text-slate-900">{cursosDelColegio.length === 0 ? `Todavía no hay cursos en ${colegio}` : `Todavía no hay nada de ${infoCurso.name} en ${colegio}`}</p>
          <p className="text-[12px] text-slate-400 light:text-slate-600 mt-1">Cuando el equipo de Fintly publique clases o asigne alumnos, los vas a ver acá.</p>
        </div>
      ) : (
        <>
          {/* ── Resumen ──────────────────────────────────────── */}
          <div className="rounded-2xl overflow-hidden border border-white/[0.07] light:border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-px bg-white/[0.07] light:bg-slate-200">
            <Numero Icon={Users} color="bg-violet-500/15 text-violet-300 light:bg-violet-100 light:text-violet-700" titulo="Alumnos" valor={String(seg.alumnos.length)} detalle={`En ${etiquetaNivel(infoCurso, nivel!)}${cursosDelColegio.length > 1 ? `, ${infoCurso.name}` : ''}.`} />
            <Numero Icon={ClipboardCheck} color="bg-rose-500/15 text-rose-300 light:bg-rose-100 light:text-rose-700" titulo="Para corregir" valor={String(seg.porCorregir.length)}
              detalle={seg.porCorregir.length === 0 ? 'No te queda nada pendiente.' : `La más vieja llegó ${cuando(seg.porCorregir[0].entrega.submittedAt, ahora)}.`}
              onClick={seg.porCorregir.length > 0 ? () => { setPestana('corregir'); setVerCorregidas(false); } : undefined} />
            <Numero Icon={AlertTriangle} color="bg-orange-500/15 text-orange-300 light:bg-orange-100 light:text-orange-700" titulo="Atrasados" valor={String(seg.atrasados)}
              detalle={seg.atrasados === 0 ? 'Nadie debe clases vencidas.' : 'Deben al menos una clase con el plazo vencido.'}
              onClick={seg.atrasados > 0 ? () => setPestana('alumnos') : undefined} />
            <Numero Icon={TrendingUp} color="bg-emerald-500/15 text-emerald-300 light:bg-emerald-100 light:text-emerald-700" titulo="Avance promedio" valor={seg.avancePromedio === null ? '—' : `${seg.avancePromedio}%`}
              detalle={seg.avancePromedio === null ? 'Todavía no abrió ninguna clase.' : 'Clases entregadas sobre las que ya abrieron.'} />
          </div>

          {/* ── Pestañas ─────────────────────────────────────── */}
          <div className="space-y-5">
            <div className="isolate flex bg-white/[0.04] light:bg-slate-100 p-1 rounded-xl border border-white/[0.06] light:border-slate-200 gap-0.5 w-full sm:w-fit text-[13px]" role="tablist">
              {TABS.map((t) => {
                const activo = pestana === t.id;
                return (
                  <button key={t.id} type="button" role="tab" aria-selected={activo} onClick={() => setPestana(t.id)}
                    className={`relative flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 font-semibold rounded-lg cursor-pointer whitespace-nowrap ${activo ? 'text-white' : 'text-slate-400 light:text-slate-600 hover:text-slate-200 light:hover:text-slate-800'}`}>
                    {activo && <motion.div layoutId="docenteTab" className="absolute inset-0 bg-gradient-to-r from-violet-600 to-indigo-600 rounded-lg -z-10" transition={{ type: 'spring', stiffness: 400, damping: 30 }} />}
                    <span>{t.label}</span>
                    <span className={`text-[11px] px-1.5 py-0.5 rounded-md font-mono ${activo ? 'bg-white/15' : t.id === 'corregir' && t.n > 0 ? 'bg-rose-500/20 text-rose-300 light:bg-rose-100 light:text-rose-700' : 'bg-white/[0.06] light:bg-slate-200'}`}>{t.n}</span>
                  </button>
                );
              })}
            </div>

            {/* ── Clases ─────────────────────────────────────── */}
            {pestana === 'clases' && (
              seg.clases.length === 0 ? (
                <p className={`${PANEL} p-6 text-[13px] text-slate-400 light:text-slate-600`}>Todavía no hay clases publicadas para este nivel en {colegio}.</p>
              ) : (
                <div className="space-y-6">
                  {[...new Set(seg.clases.map((f) => f.clase.module ?? 1))].map((modulo) => (
                    <section key={modulo} className="space-y-2.5">
                      <h2 className="text-[13px] font-semibold text-slate-400 light:text-slate-600">Módulo {modulo}</h2>
                      {seg.clases.filter((f) => (f.clase.module ?? 1) === modulo).map((f) => {
                        const cl = f.clase;
                        const total = f.entregaron.length + f.faltan.length;
                        const sinCorregir = f.entregaron.filter((e) => !e.nota).length;
                        const pct = total === 0 ? 0 : Math.round((f.entregaron.length / total) * 100);
                        const abierta = estaAbierta(cl);
                        return (
                          <div key={idClase(cl)} className={`${PANEL} overflow-hidden ${!f.abierta ? 'opacity-80' : ''}`}>
                            <div className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center gap-4">
                              <div className="flex items-start gap-3 flex-1 min-w-0">
                                <span className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-[13px] font-bold ${f.abierta ? 'bg-violet-500/15 text-violet-200 light:bg-violet-100 light:text-violet-700' : 'bg-white/[0.04] text-slate-500 light:bg-slate-100'}`}>{cl.week}</span>
                                <div className="min-w-0">
                                  <p className="text-[15px] font-semibold text-white light:text-slate-900 leading-snug">{cl.title}</p>
                                  <div className="flex flex-wrap items-center gap-2 mt-1.5">
                                    <EstadoClase fila={f} />
                                    {sinCorregir > 0 && <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-500/10 text-rose-300 light:bg-rose-50 light:text-rose-700">{sinCorregir} por corregir</span>}
                                  </div>
                                </div>
                              </div>

                              {f.abierta && total > 0 && (
                                <div className="md:w-56 shrink-0">
                                  <div className="flex items-baseline justify-between text-[12px] mb-1.5">
                                    <span className="text-slate-300 light:text-slate-700"><strong className="text-white light:text-slate-900">{f.entregaron.length}</strong> de {total} entregaron</span>
                                    <span className="text-slate-500 tabular-nums">{pct}%</span>
                                  </div>
                                  <div className="h-2 rounded-full bg-white/[0.07] light:bg-slate-200 overflow-hidden">
                                    <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-400" style={{ width: `${pct}%` }} />
                                  </div>
                                </div>
                              )}

                              <div className="flex items-center gap-2 shrink-0">
                                <button type="button" onClick={() => verClase(cl)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-white/[0.1] light:border-slate-200 text-[12px] font-semibold text-slate-200 light:text-slate-700 hover:bg-white/[0.05] light:hover:bg-slate-50 cursor-pointer">
                                  <Eye className="w-3.5 h-3.5" /> Ver clase
                                </button>
                                {f.abierta && total > 0 && (
                                  <button type="button" onClick={() => setAbiertas((a) => ({ ...a, [idClase(cl)]: !abierta }))} aria-expanded={abierta}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12px] font-semibold text-violet-300 light:text-violet-700 hover:bg-violet-500/10 light:hover:bg-violet-50 cursor-pointer">
                                    {abierta ? 'Ocultar' : 'Quién entregó'}
                                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${abierta ? 'rotate-180' : ''}`} />
                                  </button>
                                )}
                              </div>
                            </div>

                            <AnimatePresence initial={false}>
                              {abierta && f.abierta && total > 0 && (
                                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }} className="overflow-hidden">
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-white/[0.06] light:bg-slate-200 border-t border-white/[0.06] light:border-slate-200">
                                    <div className="bg-[#0b0a14] light:bg-white p-4 sm:p-5 space-y-3">
                                      <p className="text-[13px] font-semibold text-emerald-300 light:text-emerald-700 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" />Entregaron ({f.entregaron.length})</p>
                                      {f.entregaron.length === 0 ? (
                                        <p className="text-[12px] text-slate-500">Nadie todavía.</p>
                                      ) : (
                                        <ul className="space-y-1">
                                          {f.entregaron.map((e) => (
                                            <li key={e.alumno.email ?? e.alumno.name}>
                                              <button type="button" onClick={() => setCorrigiendo(e.entrega)} className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.04] light:hover:bg-slate-50 cursor-pointer text-left">
                                                <span className="flex-1 min-w-0 text-[13px] text-slate-200 light:text-slate-800 truncate">{e.alumno.name}</span>
                                                {e.tarde && <span className="px-1.5 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/10 text-amber-300 light:bg-amber-50 light:text-amber-700">Tarde</span>}
                                                {e.nota ? (
                                                  <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${CHIP_NOTA[e.nota]}`}>{e.nota}</span>
                                                ) : (
                                                  <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-violet-600 text-white">Corregir</span>
                                                )}
                                              </button>
                                            </li>
                                          ))}
                                        </ul>
                                      )}
                                    </div>
                                    <div className="bg-[#0b0a14] light:bg-white p-4 sm:p-5 space-y-3">
                                      <p className={`text-[13px] font-semibold flex items-center gap-1.5 ${f.cerrada ? 'text-rose-300 light:text-rose-700' : 'text-amber-300 light:text-amber-700'}`}>
                                        <AlertTriangle className="w-4 h-4" />{f.cerrada ? 'No entregaron' : 'Todavía no entregaron'} ({f.faltan.length})
                                      </p>
                                      {f.faltan.length === 0 ? (
                                        <p className="text-[12px] text-slate-500">Entregaron todos.</p>
                                      ) : (
                                        <ul className="flex flex-wrap gap-1.5">
                                          {f.faltan.map((a) => (
                                            <li key={a.email ?? a.name} className={`px-2.5 py-1 rounded-lg text-[12px] border ${f.cerrada ? 'border-rose-500/30 text-rose-200 bg-rose-500/[0.06] light:border-rose-200 light:text-rose-700 light:bg-rose-50' : 'border-white/[0.1] text-slate-300 light:border-slate-200 light:text-slate-700'}`}>{a.name}</li>
                                          ))}
                                        </ul>
                                      )}
                                      {f.cerrada && f.faltan.length > 0 && <p className="text-[11px] text-slate-500">Todavía la pueden entregar: queda como fuera de plazo.</p>}
                                    </div>
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        );
                      })}
                    </section>
                  ))}
                </div>
              )
            )}

            {/* ── Alumnos: planilla ───────────────────────────── */}
            {pestana === 'alumnos' && (
              seg.alumnos.length === 0 ? (
                <p className={`${PANEL} p-6 text-[13px] text-slate-400 light:text-slate-600`}>Todavía no hay alumnos de {colegio} en este nivel.</p>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="relative w-full md:w-72">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                      <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar alumno" aria-label="Buscar alumno"
                        className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/[0.03] light:bg-white border border-white/[0.08] light:border-slate-200 text-[13px] text-white light:text-slate-800 placeholder-slate-500 focus:outline-none focus:border-violet-500" />
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-slate-400 light:text-slate-600">
                      {(['corregida', 'sinCorregir', 'pendiente', 'vencida', 'programada'] as EstadoCelda[]).map((e) => (
                        <span key={e} className="inline-flex items-center gap-1.5">
                          <span className={`w-4 h-4 rounded-[5px] text-[9px] font-bold flex items-center justify-center ${CELDA[e].caja}`}>{CELDA[e].texto}</span>
                          {e === 'corregida' ? 'Corregida' : e === 'sinCorregir' ? 'Por corregir' : e === 'pendiente' ? 'Falta (en plazo)' : e === 'vencida' ? 'Falta (vencida)' : 'No abrió'}
                        </span>
                      ))}
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-400" />
                        Entregó tarde
                      </span>
                    </div>
                  </div>

                  <div className={`${PANEL} overflow-x-auto`}>
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-white/[0.07] light:border-slate-200">
                          <th scope="col" className="sticky left-0 z-10 bg-[#0d0c17] light:bg-white px-4 py-3 text-[12px] font-semibold text-slate-400 light:text-slate-600 min-w-[180px]">Alumno</th>
                          {seg.clases.map((f) => (
                            <th key={idClase(f.clase)} scope="col" title={f.clase.title} className="px-1 py-3 text-center text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                              {seg.clases.some((x) => (x.clase.module ?? 1) !== 1) ? `M${f.clase.module ?? 1}·` : ''}C{f.clase.week}
                            </th>
                          ))}
                          <th scope="col" className="px-4 py-3 text-[12px] font-semibold text-slate-400 light:text-slate-600 text-right whitespace-nowrap">Entregó</th>
                          <th scope="col" className="px-4 py-3 text-[12px] font-semibold text-slate-400 light:text-slate-600 whitespace-nowrap">Estado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filasAlumnos.map((f) => (
                          <tr key={f.alumno.email ?? f.alumno.name} className="border-b border-white/[0.05] light:border-slate-100 last:border-0 hover:bg-white/[0.02] light:hover:bg-slate-50/70">
                            <th scope="row" className="sticky left-0 z-10 bg-[#0d0c17] light:bg-white px-4 py-2.5 font-normal">
                              <p className="text-[13px] font-semibold text-white light:text-slate-900 truncate max-w-[200px]">{f.alumno.name}</p>
                              <p className="text-[11px] text-slate-500">{f.ultima ? `Última entrega ${cuando(f.ultima, ahora)}` : 'Sin entregas todavía'}</p>
                            </th>
                            {f.celdas.map((c: Celda) => {
                              const e = CELDA[c.estado];
                              const titulo = `${f.alumno.name} · Clase ${c.clase.week}: ${e.titulo}${c.nota ? ` (${c.nota})` : ''}${c.tarde ? ', fuera de plazo' : ''}`;
                              return (
                                <td key={idClase(c.clase)} className="px-1 py-2.5 text-center">
                                  {c.entrega ? (
                                    <button type="button" onClick={() => setCorrigiendo(c.entrega!)} title={titulo} aria-label={titulo}
                                      className={`relative w-7 h-7 rounded-lg text-[11px] font-bold inline-flex items-center justify-center cursor-pointer hover:scale-110 transition-transform ${e.caja}`}>
                                      {e.texto}
                                      {c.tarde && <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-[#0d0c17] light:ring-white" />}
                                    </button>
                                  ) : (
                                    <span title={titulo} aria-label={titulo} className={`w-7 h-7 rounded-lg text-[11px] font-bold inline-flex items-center justify-center ${e.caja}`}>{e.texto}</span>
                                  )}
                                </td>
                              );
                            })}
                            <td className="px-4 py-2.5 text-right text-[13px] tabular-nums whitespace-nowrap">
                              <span className="font-semibold text-white light:text-slate-900">{f.entregadas}</span>
                              <span className="text-slate-500"> / {f.abiertas}</span>
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="flex flex-wrap gap-1">
                                {f.vencidas > 0 ? (
                                  <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap bg-orange-500/10 text-orange-300 light:bg-orange-50 light:text-orange-700">Debe {f.vencidas}</span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap bg-emerald-500/10 text-emerald-300 light:bg-emerald-50 light:text-emerald-700">Al día</span>
                                )}
                                {f.sinCorregir > 0 && <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap bg-violet-500/15 text-violet-200 light:bg-violet-50 light:text-violet-700">{f.sinCorregir} por corregir</span>}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {filasAlumnos.length === 0 && <p className="p-6 text-center text-[13px] text-slate-500">Ningún alumno coincide con la búsqueda.</p>}
                  </div>
                  <p className="text-[12px] text-slate-500">Tocá un casillero entregado para leer la respuesta y corregirla.</p>
                </div>
              )
            )}

            {/* ── Para corregir ───────────────────────────────── */}
            {pestana === 'corregir' && (
              <div className="space-y-3">
                <div className="flex gap-1.5 text-[12px]">
                  {[{ v: false, t: `Por corregir (${seg.porCorregir.length})` }, { v: true, t: `Corregidas (${corregidas.length})` }].map((o) => (
                    <button key={String(o.v)} type="button" onClick={() => setVerCorregidas(o.v)}
                      className={`px-3 py-1.5 rounded-lg font-semibold border cursor-pointer ${verCorregidas === o.v ? 'border-violet-500/50 bg-violet-500/10 text-violet-200 light:bg-violet-50 light:text-violet-700 light:border-violet-300' : 'border-white/[0.08] light:border-slate-200 text-slate-400 light:text-slate-600 hover:text-white light:hover:text-slate-900'}`}>
                      {o.t}
                    </button>
                  ))}
                </div>

                {!verCorregidas ? (
                  seg.porCorregir.length === 0 ? (
                    <div className="flex items-center gap-3 p-4 rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.05] light:bg-emerald-50/70 light:border-emerald-200">
                      <span className="w-10 h-10 rounded-xl flex items-center justify-center bg-emerald-500/15 text-emerald-300 light:bg-emerald-100 light:text-emerald-700"><Check className="w-5 h-5" /></span>
                      <p className="text-[13px] text-emerald-100 light:text-emerald-800">Corregiste todo lo que entregaron en este nivel.</p>
                    </div>
                  ) : (
                    <ul className="space-y-2.5">
                      {seg.porCorregir.map((p) => (
                        <li key={`${p.alumno.email}-${idClase(p.clase)}`} className={`${PANEL} p-4 sm:p-5 flex flex-col sm:flex-row gap-4`}>
                          <div className="flex-1 min-w-0 space-y-2">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <p className="text-[14px] font-semibold text-white light:text-slate-900">{p.alumno.name}</p>
                              <span className="text-[12px] text-slate-500">entregó {cuando(p.entrega.submittedAt, ahora)}</span>
                              {p.tarde && <span className="px-1.5 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/10 text-amber-300 light:bg-amber-50 light:text-amber-700">Fuera de plazo</span>}
                            </div>
                            <p className="text-[12px] text-violet-300 light:text-violet-700">Módulo {p.clase.module ?? 1}, clase {p.clase.week} · {p.clase.title}</p>
                            <p className="text-[13px] text-slate-300 light:text-slate-600 leading-relaxed line-clamp-2">{p.entrega.responseText}</p>
                          </div>
                          <div className="flex sm:flex-col gap-2 shrink-0 sm:justify-center">
                            <button type="button" onClick={() => setCorrigiendo(p.entrega)} className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-[13px] font-bold cursor-pointer">Corregir</button>
                            <button type="button" onClick={() => verClase(p.clase)} className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-white/[0.1] light:border-slate-200 text-[12px] font-semibold text-slate-300 light:text-slate-700 hover:bg-white/[0.05] light:hover:bg-slate-50 cursor-pointer"><Eye className="w-3.5 h-3.5" />Ver clase</button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )
                ) : corregidas.length === 0 ? (
                  <p className={`${PANEL} p-6 text-[13px] text-slate-400 light:text-slate-600`}>Todavía no corregiste entregas en este nivel.</p>
                ) : (
                  <ul className="space-y-2.5">
                    {corregidas.map((p) => (
                      <li key={`${p.alumno.email}-${idClase(p.clase)}`} className={`${PANEL} p-4 flex flex-col sm:flex-row sm:items-center gap-3`}>
                        <div className="flex-1 min-w-0">
                          <p className="text-[14px] font-semibold text-white light:text-slate-900">{p.alumno.name} <span className="font-normal text-[12px] text-slate-500">· Módulo {p.clase.module ?? 1}, clase {p.clase.week}</span></p>
                          {p.entrega.feedback && (
                            <p className="text-[12px] text-slate-400 light:text-slate-600 mt-1 flex gap-1.5"><MessageSquare className="w-3.5 h-3.5 shrink-0 mt-0.5 text-violet-400" /><span className="line-clamp-1 italic">{p.entrega.feedback}</span></p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${CHIP_NOTA[p.nota]}`}>{p.nota}</span>
                          <button type="button" onClick={() => setCorrigiendo(p.entrega)} className="text-[12px] font-semibold text-violet-300 light:text-violet-700 hover:underline cursor-pointer">Cambiar</button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </>
      )}

      <AnimatePresence>
        {corrigiendo && (
          <Correccion
            key={`${corrigiendo.studentEmail}-${corrigiendo.classModule}-${corrigiendo.classWeek}`}
            entrega={corrigiendo}
            alumno={alumnoDe(corrigiendo)}
            clase={claseDe(corrigiendo)}
            user={user}
            onGuardar={onSaveSubmission}
            onCerrar={() => setCorrigiendo(null)}
            onVerClase={(cl) => { setCorrigiendo(null); verClase(cl); }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
