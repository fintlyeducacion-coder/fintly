import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft, ArrowRight, BookOpen, Video, Presentation, FilePenLine,
  Clock, CalendarDays, CheckCircle2, History, ChevronRight,
} from 'lucide-react';
import { ClassItem, User, ActivitySubmission, Curso } from '../types';
import { FINANZAS, acentoDeNivel, cursoDe, nivelesDe } from '../lib/cursos';
import { sanitizeHtml } from '../sanitize';
import HtmlInteractivo from './HtmlInteractivo';
import { entregaEsDeLaClase } from '../classKeys';
import { EditorDeAdjuntos, ListaDeAdjuntos } from './Adjuntos';
import { subirAdjunto } from '../lib/adjuntos';
import type { Adjunto } from '../lib/adjuntos';
import { auth, storage } from '../firebase';
import { normalizarNota, PERMITIR_ENTREGA_TARDIA } from '../data';
import { urlDeEmbed, urlDeYoutube } from '../lib/embeds';
import { useEnLinea } from '../lib/conexion';

/* ── Confetti ─────────────────────────────────────────────────── */
const PARTICLES = ['🎉', '🌟', '💸', '🚀', '🔥', '👏', '🧠', '💼'];
function Confetti() {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none z-50">
      {Array.from({ length: 24 }).map((_, i) => {
        const angle  = (i * 360) / 24;
        const radius = 60 + Math.random() * 130;
        const x = Math.cos((angle * Math.PI) / 180) * radius;
        const y = Math.sin((angle * Math.PI) / 180) * radius - 30;
        return (
          <motion.div
            key={i}
            initial={{ scale: 0, opacity: 1, x: 0, y: 0, rotate: 0 }}
            animate={{ scale: [0, 1.2, 0.8, 0], opacity: [1, 1, 0.6, 0], x, y, rotate: [0, Math.random() * 360 + 180] }}
            transition={{ duration: 2.2, delay: (i % 7) * 0.07, ease: 'easeOut' }}
            className="absolute left-1/2 top-1/2 -ml-3 -mt-3 text-lg select-none"
          >
            {PARTICLES[i % PARTICLES.length]}
          </motion.div>
        );
      })}
    </div>
  );
}

/* ── Helpers ──────────────────────────────────────────────────── */
// Presentaciones: sólo direcciones https (un src "javascript:" ejecutaría código).
const getEmbedUrl = urlDeEmbed;

const GRADE_COLORS: Record<string, string> = {
  'Excelente':     'bg-emerald-600/90 border-emerald-500/50 text-white',
  'Muy bien':      'bg-sky-600/90     border-sky-500/50     text-white',
  'Muy bueno':     'bg-sky-600/90     border-sky-500/50     text-white',
  'Bien':          'bg-indigo-600/90  border-indigo-500/50  text-white',
  'Puede mejorar': 'bg-amber-600/90   border-amber-500/50   text-white',
  'A mejorar':     'bg-amber-600/90   border-amber-500/50   text-white',
  'puede mejorar': 'bg-amber-600/90   border-amber-500/50   text-white',
};

/* ── Types ────────────────────────────────────────────────────── */
type Tab = 'content' | 'video' | 'slides' | 'activity';
// Orden de la clase: leer, ver la presentación, mirar el video y hacer la actividad.
const TABS: { id: Tab; label: string; Icon: React.FC<{ className?: string }> }[] = [
  { id: 'content',  label: 'Contenido',    Icon: BookOpen },
  { id: 'slides',   label: 'Diapositivas', Icon: Presentation },
  { id: 'video',    label: 'Video',        Icon: Video },
  { id: 'activity', label: 'Actividad',    Icon: FilePenLine },
];

interface Props {
  user: User;
  /** Curso de la clase. Sin dato, Finanzas. */
  curso?: Curso;
  classItem: ClassItem;
  submissions: ActivitySubmission[];
  onBack: () => void;
  onSubmitActivity: (text: string, adjuntos: Adjunto[]) => void | Promise<void>;
  /** Vista previa del admin: la clase igual que la ve el alumno, pero sin entregar ni guardar borradores. */
  vistaPrevia?: boolean;
  /** Texto del botón de volver (por defecto, "Volver al dashboard"). */
  textoVolver?: string;
}

/* ── ClassView ────────────────────────────────────────────────── */
export default function ClassView({ user, curso, classItem, submissions, onBack, onSubmitActivity, vistaPrevia = false, textoVolver }: Props) {
  const [tab,           setTab]           = useState<Tab>('content');
  const pestanas = useRef<HTMLDivElement>(null);
  const indice   = TABS.findIndex((t) => t.id === tab);
  const anterior = TABS[indice - 1];
  const siguiente = TABS[indice + 1];
  /** Cambiar de sección desde abajo: además, volver al principio de la sección. */
  const irDesdeAbajo = (t: Tab) => {
    setTab(t);
    requestAnimationFrame(() => pestanas.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const [response,      setResponse]      = useState('');
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [enviando,      setEnviando]      = useState(false);
  const enLinea = useEnLinea();
  const MAX_CARACTERES = 20000; // mismo tope que la regla de Firestore
  const [errorEnvio,    setErrorEnvio]    = useState<string | null>(null);
  const [draftBanner,   setDraftBanner]   = useState(false);
  /** Archivos y links que adjunta (como en Classroom). Quedan en el borrador. */
  const [adjuntos,      setAdjuntos]      = useState<Adjunto[]>([]);
  const [subiendo,      setSubiendo]      = useState(0);

  const existing  = submissions.find(
    (s) => entregaEsDeLaClase(s, classItem) && s.studentEmail === user.email
  );
  // El borrador incluye el módulo. Antes no: lo escrito en la clase 1 del
  // módulo 1 aparecía en la clase 1 del módulo 2.
  // Los cursos que no son Finanzas llevan el suyo: su "clase 1" no es la de Finanzas.
  const tramoCurso = cursoDe(classItem) === FINANZAS ? '' : `c${cursoDe(classItem)}_`;
  const draftKey  = `draft_${user.email}_${tramoCurso}l${classItem.level}_m${classItem.module ?? 1}_w${classItem.week}`;
  const draftKeyViejo = `draft_${user.email}_${classItem.level}_${classItem.week}`;
  const draftKeyAdjuntos = `${draftKey}_adjuntos`;
  const now       = new Date();
  const overdue   = !!(classItem.deadline && now > new Date(classItem.deadline));
  // Con entrega tardía permitida, el plazo vencido avisa pero no bloquea.
  const bloqueada = overdue && !PERMITIR_ENTREGA_TARDIA;
  // Nombre y color: el nombre del nivel (el editado o el de siempre). En los
  // cursos que no son Finanzas se antepone el nombre del curso.
  const nivelInfo = nivelesDe(curso)[classItem.level];
  const nombreNivel = nivelInfo?.name || `Nivel ${classItem.level}`;
  const course    = {
    name: cursoDe(classItem) === FINANZAS ? nombreNivel : `${curso?.name ?? 'Curso'} · ${nombreNivel}`,
    accent: nivelInfo?.accent ?? acentoDeNivel(curso, classItem.level),
  };
  const wordCount = response.trim() ? response.trim().split(/\s+/).length : 0;
  // Normalizamos para que el alumno vea exactamente la misma nota que puso el
  // docente: en la base hay correcciones viejas guardadas como "Muy bueno".
  const notaMostrada = normalizarNota(existing?.grade) ?? existing?.grade;
  const gradeCls  = notaMostrada ? (GRADE_COLORS[notaMostrada] ?? 'bg-violet-600/90 border-violet-500/50 text-white') : '';

  useEffect(() => {
    if (existing || vistaPrevia) { setResponse(''); setAdjuntos([]); setDraftBanner(false); return; }
    let guardados: Adjunto[] = [];
    try { guardados = JSON.parse(localStorage.getItem(draftKeyAdjuntos) || '[]'); } catch { /* borrador roto: se ignora */ }
    setAdjuntos(Array.isArray(guardados) ? guardados : []);
    // Un borrador con la clave vieja sólo puede ser del módulo 1.
    const saved =
      localStorage.getItem(draftKey) ??
      ((classItem.module ?? 1) === 1 ? localStorage.getItem(draftKeyViejo) : null);
    if (saved) { setResponse(saved); setDraftBanner(true); }
    else { setResponse(''); setDraftBanner(false); }
  }, [classItem.level, classItem.week, user.email, existing, draftKey]);

  const cambiarAdjuntos = (nuevos: Adjunto[]) => {
    setAdjuntos(nuevos);
    if (vistaPrevia) return;
    if (nuevos.length) localStorage.setItem(draftKeyAdjuntos, JSON.stringify(nuevos));
    else localStorage.removeItem(draftKeyAdjuntos);
  };
  // Carpeta de la clase dentro de la del alumno (entregas/{uid}/…): sin el correo.
  const entregaId = `${classItem.course || 'finanzas'}_l${classItem.level}_m${classItem.module ?? 1}_w${classItem.week}`.replace(/[^\w-]/g, '_');
  const subir = (archivo: File, onProgreso: (p: number) => void) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return Promise.reject(new Error('Sin sesión'));
    return subirAdjunto(storage, uid, entregaId, archivo, onProgreso);
  };

  const onType = (rawText: string) => {
    // Cortamos acá: si dejáramos pasar más, Firestore rechaza la entrega
    // y el alumno se entera recién al final, con el texto ya escrito.
    const text = rawText.slice(0, MAX_CARACTERES);
    setResponse(text);
    if (vistaPrevia) return;
    if (text.trim()) localStorage.setItem(draftKey, text);
    else localStorage.removeItem(draftKey);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!response.trim() && adjuntos.length === 0) || subiendo > 0 || bloqueada || enviando || vistaPrevia) return;

    setEnviando(true);
    setErrorEnvio(null);
    try {
      // Esperamos la confirmación de la base ANTES de festejar.
      // Si esto falla y no lo esperáramos, el alumno vería el confeti,
      // perdería el borrador y su trabajo no existiría en ningún lado.
      await onSubmitActivity(response, adjuntos);

      setJustSubmitted(true);
      localStorage.removeItem(draftKey); // recién ahora es seguro borrarlo
      localStorage.removeItem(draftKeyViejo);
      localStorage.removeItem(draftKeyAdjuntos);
      setDraftBanner(false);
    } catch (err) {
      console.error('La entrega no se pudo guardar:', err);
      // El borrador queda intacto a propósito: es el trabajo del alumno.
      setErrorEnvio('No pudimos guardar tu entrega. Revisá tu conexión y probá de nuevo. Tu texto quedó guardado acá.');
    } finally {
      setEnviando(false);
    }
  };

  const fmt = (d: string) => !d ? '—' : new Date(d).toLocaleDateString('es-AR', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10">

      {/* Back */}
      <motion.button
        type="button"
        onClick={onBack}
        whileHover={{ x: -2 }}
        className="flex items-center gap-1.5 text-slate-500 hover:text-white light:hover:text-slate-800 text-[12px] font-semibold mb-5 sm:mb-7 transition-colors cursor-pointer group"
      >
        <ArrowLeft className="w-3.5 h-3.5 transition-transform group-hover:-translate-x-0.5" />
        <span>{textoVolver ?? 'Volver a mis clases'}</span>
      </motion.button>

      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="mb-6 sm:mb-8 space-y-2"
      >
        <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-[11px] font-mono">
          <span className="text-violet-400 light:text-violet-600 font-bold uppercase tracking-wider bg-violet-500/8 light:bg-violet-50 border border-violet-500/14 light:border-violet-200 px-2.5 py-1 rounded-lg">
            Módulo {classItem.module ?? 1} · Clase {classItem.week}
          </span>
          <ChevronRight className="w-3 h-3 text-slate-600" />
          <span className="text-slate-500 uppercase tracking-wider">
            {course?.name ?? `Nivel ${classItem.level}`}
          </span>
        </div>

        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white light:text-slate-900 tracking-tight leading-tight">
          {classItem.title}
        </h1>

        {course && (
          <div className={`h-[2px] w-10 rounded-full bg-gradient-to-r ${course.accent}`} />
        )}
      </motion.div>

      {/* Tabs */}
      <div ref={pestanas} style={{ scrollMarginTop: 88 }} className="isolate flex bg-white/[0.04] light:bg-slate-100 p-1 rounded-2xl border border-white/[0.06] light:border-slate-200 mb-6 sm:mb-8 overflow-x-auto no-scrollbar gap-0.5 w-full sm:w-fit max-w-full shadow-sm">
        {TABS.map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`relative flex flex-1 sm:flex-none items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2.5 text-[11px] sm:text-[12px] font-semibold rounded-xl whitespace-nowrap transition-all duration-250 cursor-pointer ${
                active ? 'text-white' : 'text-slate-400 light:text-slate-500 hover:text-slate-200 light:hover:text-slate-700'
              }`}
            >
              {active && (
                <motion.div
                  layoutId="classTabPill"
                  className="absolute inset-0 bg-gradient-to-r from-violet-600 to-indigo-600 shadow-lg shadow-violet-900/30 rounded-xl -z-10"
                  transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                />
              )}
              <Icon className={`w-4 h-4 sm:w-3.5 sm:h-3.5 relative z-10 shrink-0 ${active ? 'opacity-100' : 'opacity-55'}`} />
              <span className="relative z-10 hidden min-[420px]:inline">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab content */}
      <div className="min-h-[300px]">
        <AnimatePresence mode="wait">

          {tab === 'content' && (classItem.lecturaId ? (
            <motion.div
              key="content-html"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
            >
              <HtmlInteractivo contenidoId={classItem.lecturaId} titulo="Lectura de la clase" />
            </motion.div>
          ) : (
            <motion.div
              key="content"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
              className="class-body-html"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(classItem.text) }}
            />
          ))}

          {tab === 'video' && (
            <motion.div key="video" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }}>
              {classItem.videoId ? (
                <div className="relative aspect-video rounded-2xl border border-white/[0.07] light:border-slate-200 overflow-hidden bg-black/50 shadow-2xl shadow-black/40">
                  <iframe
                    title="Video de la clase"
                    src={urlDeYoutube(classItem.videoId)}
                    allowFullScreen
                    className="absolute inset-0 w-full h-full border-0"
                  />
                </div>
              ) : (
                <EmptyState icon={<Video className="w-5 h-5" />} title="Video en producción" desc="El tutor publicará la grabación pronto." accent="violet" />
              )}
            </motion.div>
          )}

          {tab === 'slides' && (
            <motion.div key="slides" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }}>
              {classItem.presentacionId ? (
                <HtmlInteractivo contenidoId={classItem.presentacionId} titulo="Presentación de la clase" />
              ) : getEmbedUrl(classItem.slidesUrl) ? (
                <div className="rounded-2xl border border-white/[0.07] light:border-slate-200 overflow-hidden shadow-xl">
                  <iframe
                    title="Presentación de la clase"
                    src={getEmbedUrl(classItem.slidesUrl)}
                    className="w-full h-[320px] sm:h-[480px] border-0"
                    allow="fullscreen"
                    allowFullScreen
                  />
                </div>
              ) : (
                <EmptyState icon={<Presentation className="w-5 h-5" />} title="Diapositivas próximamente" desc="No se ha vinculado una presentación para esta sesión." accent="indigo" />
              )}
            </motion.div>
          )}

          {tab === 'activity' && (
            <motion.div
              key="activity"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
              className="space-y-5"
            >
              {/* Activity header */}
              <div className="surface rounded-2xl p-6 space-y-3">
                <div>
                  <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-violet-400 light:text-violet-600">
                    Entrega semanal
                  </span>
                  <h3 className="font-display text-lg sm:text-xl font-bold text-white light:text-slate-900 mt-1 leading-tight">
                    {classItem.actTitle || 'Actividad práctica'}
                  </h3>
                  <p className="text-[13px] text-slate-400 light:text-slate-500 mt-2 leading-relaxed whitespace-pre-line">
                    {classItem.actDesc || 'Escribí tu respuesta para la consigna de esta clase.'}
                  </p>
                </div>

                {/* Deadline badge */}
                {classItem.deadline && (
                  <div className={`flex items-center gap-2.5 text-[12px] font-semibold px-3.5 py-2.5 rounded-xl border w-fit ${
                    overdue
                      ? 'bg-rose-500/[0.07] border-rose-500/15 text-rose-400 light:text-rose-600'
                      : 'bg-amber-500/[0.07] border-amber-500/15 text-amber-400 light:text-amber-600'
                  }`}>
                    {overdue
                      ? <><Clock className="w-3.5 h-3.5 shrink-0" /><span>{PERMITIR_ENTREGA_TARDIA ? `Plazo vencido el ${fmt(classItem.deadline)} · podés entregar igual, queda fuera de plazo` : `Plazo cerrado · ${fmt(classItem.deadline)}`}</span></>
                      : <><CalendarDays className="w-3.5 h-3.5 shrink-0" /><span>Entrega hasta el {fmt(classItem.deadline)}</span></>
                    }
                  </div>
                )}
              </div>

              {/* Submitted state */}
              {existing || justSubmitted ? (
                <div className="relative surface rounded-2xl p-6 space-y-5 overflow-hidden border-emerald-500/[0.12] light:border-emerald-200/60"
                  style={{ borderColor: 'rgba(16,185,129,0.12)' }}>
                  {justSubmitted && !existing?.pendiente && <Confetti />}

                  {existing?.pendiente ? (
                    /* Guardada en el dispositivo, todavía no llegó a la base */
                    <div role="status" className="flex flex-col items-center text-center gap-3 relative z-10">
                      <div className="w-14 h-14 rounded-full bg-amber-500/12 border border-amber-500/25 flex items-center justify-center">
                        <Clock className="w-7 h-7 text-amber-400" />
                      </div>
                      <div>
                        <h4 className="font-display font-bold text-base text-white light:text-slate-900">
                          {enLinea ? 'Enviando tu entrega…' : 'Guardada en este dispositivo, falta enviarla'}
                        </h4>
                        <p className="text-[12px] text-amber-300 light:text-amber-700 mt-1 leading-relaxed max-w-sm">
                          {enLinea
                            ? 'En un momento queda entregada.'
                            : 'Se manda sola apenas vuelva internet. No cierres esta página hasta que diga "¡Actividad entregada!". Si la cerrás, tu texto queda guardado y la podés entregar de nuevo.'}
                        </p>
                      </div>
                    </div>
                  ) : (
                  /* Success header */
                  <div className="flex flex-col items-center text-center gap-3 relative z-10">
                    <div className="w-14 h-14 rounded-full bg-emerald-500/12 border border-emerald-500/20 flex items-center justify-center animate-bounce-slow">
                      <CheckCircle2 className="w-7 h-7 text-emerald-400" />
                    </div>
                    <div>
                      <h4 className="font-display font-bold text-base text-white light:text-slate-900">¡Actividad entregada!</h4>
                      <p className="text-[12px] text-slate-400 mt-0.5">Tu respuesta fue recibida. El tutor la revisará pronto.</p>
                    </div>
                  </div>
                  )}

                  {/* Response preview */}
                  <div className="bg-white/[0.03] light:bg-slate-50 border border-white/[0.06] light:border-slate-200 rounded-xl p-4 text-[12px] text-slate-300 light:text-slate-700 font-mono leading-relaxed max-h-36 overflow-y-auto whitespace-pre-wrap relative z-10">
                    {existing?.responseText || response || 'Sin texto: entregó archivos o links.'}
                  </div>
                  <div className="relative z-10">
                    <ListaDeAdjuntos adjuntos={existing?.adjuntos ?? adjuntos} />
                  </div>

                  {/* Grade */}
                  {existing?.grade && (
                    <div className="border-t border-white/[0.06] light:border-slate-100 pt-4 space-y-3 relative z-10">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-slate-500">
                          Corrección del docente
                        </span>
                        <span className={`px-3 py-1 text-[11px] font-bold rounded-lg border ${gradeCls}`}>
                          {notaMostrada}
                        </span>
                      </div>
                      {existing.feedback && (
                        <div className="p-4 bg-violet-500/[0.05] border border-violet-500/[0.1] rounded-xl">
                          <p className="text-[13px] text-slate-300 light:text-slate-600 italic leading-relaxed">
                            "{existing.feedback}"
                          </p>
                          {existing.correctedAt && (
                            <span className="text-[10px] text-slate-500 block mt-2 text-right font-mono">
                              {new Date(existing.correctedAt).toLocaleDateString('es-AR')}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                /* Form */
                <form onSubmit={handleSubmit} className="space-y-3">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-bold uppercase tracking-widest text-slate-500 font-mono">
                        Tu respuesta
                      </label>
                      <div className="flex items-center gap-2">
                        {draftBanner && (
                          <motion.span
                            initial={{ opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="text-[10px] text-emerald-400 flex items-center gap-1 bg-emerald-500/8 border border-emerald-500/14 px-2 py-0.5 rounded-lg"
                          >
                            <History className="w-2.5 h-2.5" /> Borrador recuperado
                          </motion.span>
                        )}
                        {response && (
                          <span className="text-[10px] text-slate-600 font-mono">
                            {wordCount} {wordCount === 1 ? 'palabra' : 'palabras'}
                          </span>
                        )}
                      </div>
                    </div>
                    <textarea
                      disabled={bloqueada}
                      value={response}
                      onChange={e => onType(e.target.value)}
                      placeholder="Escribí tu reflexión, análisis o respuesta a la consigna…"
                      maxLength={MAX_CARACTERES}
                      className="w-full min-h-[200px] sm:min-h-[180px] text-base sm:text-[13px] bg-white/[0.03] light:bg-white border border-white/[0.07] light:border-slate-200 rounded-2xl p-4 text-[13px] text-white light:text-slate-800 placeholder-slate-600 light:placeholder-slate-400 font-sans focus:border-violet-500/50 transition-all disabled:opacity-40 disabled:cursor-not-allowed resize-none leading-relaxed"
                    />
                    <EditorDeAdjuntos
                      adjuntos={adjuntos}
                      onCambiar={cambiarAdjuntos}
                      onSubir={subir}
                      deshabilitado={bloqueada || enviando || vistaPrevia}
                      enLinea={enLinea}
                      onSubiendo={setSubiendo}
                    />
                    {errorEnvio && (
                      <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/25">
                        <span className="text-rose-400 text-base leading-none mt-0.5">!</span>
                        <p className="text-[12px] text-rose-300 light:text-rose-700 leading-relaxed">
                          {errorEnvio}
                        </p>
                      </div>
                    )}

                    {enviando && !enLinea && (
                      <p role="status" className="text-[12px] leading-relaxed text-amber-300 light:text-amber-700">
                        Sin internet: tu entrega se manda sola cuando vuelva la conexión. No cierres esta página; tu texto quedó guardado.
                      </p>
                    )}

                    <div className="flex flex-col-reverse sm:flex-row sm:justify-between sm:items-center gap-3">
                      <span className={`text-[10px] font-mono ${
                        response.length > MAX_CARACTERES * 0.9 ? 'text-amber-400 font-bold' : 'text-slate-600'
                      }`}>
                        {response.length === 0
                          ? ''
                          : response.length > MAX_CARACTERES * 0.9
                          ? `${response.length} / ${MAX_CARACTERES} caracteres`
                          : `${response.length} caracteres`}
                      </span>
                      <button
                        type="submit"
                        disabled={bloqueada || (!response.trim() && adjuntos.length === 0) || subiendo > 0 || enviando || vistaPrevia}
                        title={vistaPrevia ? 'En la vista previa no se entrega' : undefined}
                        className="liquid-glass-btn w-full sm:w-auto px-6 py-3 sm:py-2.5 text-[13px]"
                      >
                        {vistaPrevia ? 'Entregar actividad (vista previa)' : enviando ? 'Enviando…' : subiendo > 0 ? 'Subiendo archivos…' : 'Entregar actividad →'}
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Pasar de sección desde abajo, sin tener que volver a subir */}
      <nav aria-label="Secciones de la clase" className="mt-8 sm:mt-10 pt-5 border-t border-white/[0.06] light:border-slate-200 flex items-center justify-between gap-3">
        <div className="flex-1 min-w-0">
          {anterior && (
            <button
              type="button"
              onClick={() => irDesdeAbajo(anterior.id)}
              className="group inline-flex items-center gap-2.5 max-w-full px-3.5 sm:px-4 py-2.5 rounded-xl border border-white/[0.08] light:border-slate-200 text-left hover:bg-white/[0.04] light:hover:bg-slate-50 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0 text-slate-400 group-hover:-translate-x-0.5 transition-transform" />
              <span className="min-w-0">
                <span className="block text-[10px] font-mono uppercase tracking-wider text-slate-500">Anterior</span>
                <span className="block text-[13px] font-semibold text-slate-200 light:text-slate-700 truncate">{anterior.label}</span>
              </span>
            </button>
          )}
        </div>

        <div className="hidden min-[380px]:flex items-center gap-1.5 shrink-0" aria-hidden="true">
          {TABS.map((t, k) => (
            <span key={t.id} className={`h-1.5 rounded-full transition-all ${k === indice ? 'w-5 bg-violet-400' : 'w-1.5 bg-white/15 light:bg-slate-300'}`} />
          ))}
        </div>

        <div className="flex-1 min-w-0 flex justify-end">
          {siguiente ? (
            <button
              type="button"
              onClick={() => irDesdeAbajo(siguiente.id)}
              className="group inline-flex items-center gap-2.5 max-w-full px-3.5 sm:px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-right text-white shadow-lg shadow-violet-900/25 cursor-pointer transition-all"
            >
              <span className="min-w-0">
                <span className="block text-[10px] font-mono uppercase tracking-wider text-white/70">Siguiente</span>
                <span className="block text-[13px] font-semibold truncate">{siguiente.label}</span>
              </span>
              <ArrowRight className="w-4 h-4 shrink-0 group-hover:translate-x-0.5 transition-transform" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 px-4 py-3 rounded-xl border border-white/[0.08] light:border-slate-200 text-[13px] font-semibold text-slate-300 light:text-slate-700 hover:bg-white/[0.04] light:hover:bg-slate-50 cursor-pointer transition-colors"
            >
              Volver al panel
            </button>
          )}
        </div>
      </nav>
    </div>
  );
}

/* ── Empty State ──────────────────────────────────────────────── */
function EmptyState({ icon, title, desc, accent }: { icon: React.ReactNode; title: string; desc: string; accent: string }) {
  const cls = accent === 'indigo'
    ? 'bg-indigo-500/8 text-indigo-400 light:text-indigo-600'
    : 'bg-violet-500/8 text-violet-400 light:text-violet-600';
  return (
    <div className="h-[260px] rounded-2xl border border-white/[0.06] light:border-slate-200 flex flex-col items-center justify-center text-center p-8 surface-subtle">
      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-4 ${cls}`}>
        {icon}
      </div>
      <h3 className="font-semibold text-[13px] text-white light:text-slate-800 mb-1.5">{title}</h3>
      <p className="text-[12px] text-slate-500 max-w-xs leading-relaxed">{desc}</p>
    </div>
  );
}
