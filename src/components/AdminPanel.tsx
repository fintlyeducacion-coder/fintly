import React, { ComponentProps, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Plus, BookOpen, Trash2, Users, School, ChevronRight, CheckCircle2, Clock,
  ChevronDown, Check, TrendingUp, Sparkles, UserCheck, UserX, AlertCircle,
  BarChart3, Award, Calendar, Layers, ShieldAlert, ArrowUpRight,
  AlertTriangle, ArrowLeft, Search, Pencil, Eye
} from 'lucide-react';
import { ClassItem, Student, ActivitySubmission, User, Curso, Inscripcion } from '../types';
import { FINANZAS, CURSO_FINANZAS, cursoDe, inscripcionesDe, nivelesDe, nombreModulo } from '../lib/cursos';
import ResumenAdmin from './ResumenAdmin';
import { CursosProximamente } from './StudentDashboard';
import NuevoCurso from './NuevoCurso';
import EditarCurso from './EditarCurso';
import ClassModal from './ClassModal';
import ClassView from './ClassView';
import SelectorNiveles from './SelectorNiveles';
import SelectorMultiple from './SelectorMultiple';
import { colegiosDe, esEquipoDeColegio } from '../lib/roles';
import PublicarClase from './PublicarClase';
import MudanzaDeRespuestas from './MudanzaDeRespuestas';
import ErroresDelCampus from './ErroresDelCampus';
import Papelera from './Papelera';
import VersionesDeClase from './VersionesDeClase';
import type { GrupoDePapelera, Version } from '../lib/resguardo';
import { COURSES, ASSOCIATED_SCHOOLS, CLASES_POR_MODULO } from '../data';
import { entregaEsDeLaClase, syllabusId } from '../classKeys';
import { aInputLocal, fechaConHora, todaviaNo } from '../lib/fechas';

interface AdminPanelProps {
  classes: ClassItem[];
  students: Student[];
  submissions: ActivitySubmission[];
  allUsers?: User[];
  onSaveClass: (cl: ClassItem, oldKey?: { level: number; module?: number; week: number }) => void | Promise<void>;
  onDeleteClass: (level: number, week: number, school?: string, id?: string, module?: number, course?: string) => void | Promise<void>;
  onAssignClass: (sourceClass: ClassItem, schools: string[], unlockAt: string, deadline: string) => void | Promise<void>;
  /** Aprobar una cuenta o cambiarle el rol. 'pausado' le quita el acceso (vuelve a pendientes). */
  onApproveUser?: (email: string, targetRole: 'alumno' | 'directivo' | 'docente' | 'pausado', level?: number, school?: string, inscripciones?: Inscripcion[], colegios?: string[]) => void | Promise<void>;
  /** Todos los cursos: Finanzas y los creados. */
  cursos?: Curso[];
  /** Crear un curso (sólo admin). Devuelve su id. */
  onCreateCourse?: (datos: { name: string; desc: string; accent: string }) => Promise<string>;
  /** Guardar los datos de un curso, Finanzas incluido (sólo admin). */
  onUpdateCourse?: (curso: Curso) => Promise<void>;
  /** Borrar un curso creado con sus clases y entregas (sólo admin). */
  onDeleteCourse?: (id: string) => Promise<void>;
  /** Cuánto se borra junto con un curso. */
  alcanceDeBorradoDeCurso?: (id: string) => { plantillas: number; publicadas: number; entregas: number; alumnos: number };
  onDeleteUser?: (email: string) => void | Promise<void>;
  /** Migración: renombra un colegio en clases, usuarios y alumnos. */
  onRenameSchool?: (viejo: string, nuevo: string) => Promise<{ clases: number; usuarios: number; alumnos: number; entregas: number; textos: number }>;
  /** Migración: rellena el colegio en las entregas que se guardaron sin él. */
  onBackfillSubmissionSchools?: () => Promise<{ actualizadas: number; yaTenian: number; sinAlumno: number }>;
  /** Migración: mudar los textos de las entregas a 'respuestas' (lib/respuestas.ts). */
  mudanzaDeRespuestas?: ComponentProps<typeof MudanzaDeRespuestas>;
  /** Errores anotados por el navegador de los usuarios (sólo admin). */
  erroresDelCampus?: ComponentProps<typeof ErroresDelCampus>;
  /** Papelera y versiones de clases (sólo admin, ver src/lib/resguardo.ts). */
  resguardo?: {
    onLeerPapelera: () => Promise<GrupoDePapelera[]>;
    onRestaurar: (grupo: string) => Promise<{ restauradas: number; salteadas: number }>;
    onLeerVersiones: (claseId: string) => Promise<Version[]>;
  };
}

export default function AdminPanel({
  classes,
  students,
  submissions,
  allUsers = [],
  onSaveClass,
  onDeleteClass,
  onAssignClass,
  onApproveUser,
  onDeleteUser,
  onRenameSchool,
  onBackfillSubmissionSchools,
  mudanzaDeRespuestas,
  erroresDelCampus,
  resguardo,
  cursos = [CURSO_FINANZAS],
  onCreateCourse,
  onUpdateCourse,
  onDeleteCourse,
  alcanceDeBorradoDeCurso
}: AdminPanelProps) {
  const nombreCurso = (id: string) => cursos.find((c) => c.id === id)?.name ?? (id === FINANZAS ? CURSO_FINANZAS.name : id);
  const [activeTab, setActiveTab] = useState<'negocio' | 'clases' | 'aprobaciones'>('negocio');

  // Biblioteca / Syllabus state
  // Curso de la Biblioteca que se está mirando. Finanzas, salvo que se elija otro.
  const [cursoBiblio, setCursoBiblio] = useState<string>(FINANZAS);
  const [creandoCurso, setCreandoCurso] = useState(false);
  const [editandoCurso, setEditandoCurso] = useState(false);
  const cursoInfo = cursos.find((c) => c.id === cursoBiblio) ?? CURSO_FINANZAS;
  const [selectedSyllabusLevel, setSelectedSyllabusLevel] = useState<number>(0);
  const [selectedModule, setSelectedModule] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassItem | null>(null);
  // Clase que se está publicando o reprogramando desde la Biblioteca
  const [publicando, setPublicando] = useState<ClassItem | null>(null);
  // Clase que se está mirando en vista previa desde la Biblioteca (lo guardado, como lo ve el alumno)
  const [viendo, setViendo] = useState<ClassItem | null>(null);

  // Aprobación de usuarios state
  const [approvalRoles, setApprovalRoles] = useState<Record<string, 'alumno' | 'directivo' | 'docente'>>({});
  // Niveles elegidos para cada cuenta pendiente. Arranca vacío: el admin elige uno o más.
  const [approvalLevels, setApprovalLevels] = useState<Record<string, number[]>>({});
  const [approvalCourses, setApprovalCourses] = useState<Record<string, string>>({});
  const [approvalSchools, setApprovalSchools] = useState<Record<string, string>>({});
  // Colegios de un docente o directivo que se aprueba. Arranca vacío: el admin elige uno o más.
  const [approvalColegios, setApprovalColegios] = useState<Record<string, string[]>>({});

  // Edicion inline de un usuario ya habilitado (colegio y nivel)
  // Vista de usuarios: null = listado de colegios; string = adentro de uno
  const [colegioAbierto, setColegioAbierto] = useState<string | null>(null);

  // Migración de nombre de colegio (herramienta de mantenimiento)
  const [migrarDe, setMigrarDe] = useState('');
  const [migrarA, setMigrarA] = useState('');
  const [migrando, setMigrando] = useState(false);
  const [resultadoMigracion, setResultadoMigracion] = useState<string | null>(null);

  /**
   * Nombres de colegio que realmente aparecen en los datos, vengan de donde vengan.
   * Se ofrecen en un desplegable en vez de un campo libre: la migración compara
   * el texto exacto, así que una letra distinta hacía que no encontrara nada.
   */
  const colegiosEnDatos = Array.from(
    new Set([
      ...classes.filter(cl => !cl.isSyllabus).map(cl => cl.school),
      ...students.map(st => st.school),
      ...allUsers.filter(u => u.role !== 'admin').flatMap(u => [u.school, ...(u.colegios ?? [])]),
    ].filter((x): x is string => typeof x === 'string' && x.trim() !== ''))
  ).sort();

  /** Los que están en los datos pero ya no figuran en la lista oficial. */
  const colegiosHuerfanos = colegiosEnDatos.filter(c => !ASSOCIATED_SCHOOLS.includes(c));

  /**
   * Borrar una clase es irreversible y arrastra cosas que no son obvias:
   * sus copias publicadas en cada colegio y las entregas ya hechas por los
   * alumnos. Sin copias de seguridad en Firestore, eso no se recupera.
   * Por eso mostramos los números reales antes de hacer nada.
   */
  /** Clase de la Biblioteca cuyas versiones anteriores se están viendo. */
  const [versionesDe, setVersionesDe] = useState<ClassItem | null>(null);

  const confirmarBorradoClase = (cl: ClassItem) => {
    const copias = classes.filter(
      (c) =>
        !c.isSyllabus &&
        c.level === cl.level &&
        c.week === cl.week &&
        (c.module ?? 1) === (cl.module ?? 1) &&
        cursoDe(c) === cursoDe(cl)
    );
    const colegios = Array.from(new Set(copias.map((c) => c.school).filter(Boolean)));

    // Mismo criterio que usa el borrado real en App.tsx: si los dos no
    // coinciden, el cartel anuncia una cantidad y se borra otra.
    const entregas = submissions.filter((sub) => entregaEsDeLaClase(sub, cl));

    const lineas = [
      `Vas a eliminar la clase "${cl.title || 'sin título'}".`,
      '',
      'Esto borra:',
      '  · la clase de la Biblioteca',
    ];

    if (colegios.length > 0) {
      lineas.push(`  · sus copias publicadas en ${colegios.length} colegio(s): ${colegios.join(', ')}`);
    }
    if (entregas.length > 0) {
      lineas.push(`  · ${entregas.length} entrega(s) de alumnos, con sus notas y devoluciones`);
    }

    lineas.push('', 'Todo va a la Papelera (abajo de la Biblioteca) y se puede restaurar durante 30 días.');

    if (entregas.length > 0) {
      lineas.push('', 'OJO: hay trabajo de alumnos. Mientras esté en la papelera, los alumnos no lo ven.');
    }

    return window.confirm(lineas.join('\n'));
  };

  const [rellenando, setRellenando] = useState(false);
  const [resultadoRelleno, setResultadoRelleno] = useState<string | null>(null);

  const ejecutarRelleno = async () => {
    if (!onBackfillSubmissionSchools) return;
    setRellenando(true);
    setResultadoRelleno(null);
    try {
      const r = await onBackfillSubmissionSchools();
      const partes = [`${r.actualizadas} entrega(s) actualizada(s)`];
      if (r.yaTenian > 0) partes.push(`${r.yaTenian} ya tenían colegio`);
      if (r.sinAlumno > 0) partes.push(`${r.sinAlumno} sin alumno asociado (quedaron sin tocar)`);
      setResultadoRelleno(partes.join(' · '));
    } catch (e: any) {
      console.error('Falló el relleno de colegios en entregas:', e);
      setResultadoRelleno('Error: ' + (e?.message || 'no se pudo completar'));
    } finally {
      setRellenando(false);
    }
  };

  const ejecutarMigracion = async () => {
    if (!onRenameSchool || !migrarDe.trim() || !migrarA.trim()) return;
    setMigrando(true);
    setResultadoMigracion(null);
    try {
      const r = await onRenameSchool(migrarDe.trim(), migrarA.trim());
      setResultadoMigracion(
        `Listo: ${r.clases} clase(s), ${r.usuarios} usuario(s), ${r.alumnos} alumno(s), ${r.entregas} entrega(s) y ${r.textos} texto(s) actualizados.`
      );
      setMigrarDe('');
      setMigrarA('');
    } catch (e: any) {
      console.error('Falló la migración de colegio:', e);
      setResultadoMigracion('Error: ' + (e?.message || 'no se pudo completar'));
    } finally {
      setMigrando(false);
    }
  };
  const [editingUser, setEditingUser] = useState<string | null>(null);
  const [editSchool, setEditSchool] = useState<string>('');
  // Colegios de un docente o directivo: puede tener varios. Arranca con los suyos.
  const [editColegios, setEditColegios] = useState<string[]>([]);
  const opcionesColegio = ASSOCIATED_SCHOOLS.map((c) => ({ id: c, etiqueta: c }));
  // Cursos que hace el alumno que se está editando, cada uno con su nivel
  // Cursos del alumno que se está editando, cada uno con uno o más niveles.
  const [editCursos, setEditCursos] = useState<{ course: string; niveles: number[] }[]>([]);
  // Rol de la cuenta que se está editando. 'pausado' = sin acceso (vuelve a pendientes).
  const [editRole, setEditRole] = useState<'alumno' | 'directivo' | 'docente' | 'pausado'>('alumno');

  const abrirEdicion = (u: User) => {
    setEditingUser(u.email);
    setEditRole(u.role === 'directivo' || u.role === 'docente' ? u.role : 'alumno');
    setEditSchool(ASSOCIATED_SCHOOLS.includes(u.school || '') ? (u.school as string) : ASSOCIATED_SCHOOLS[0]);
    setEditColegios(colegiosDe(u).filter((c) => ASSOCIATED_SCHOOLS.includes(c)));
    const agrupados: { course: string; niveles: number[] }[] = [];
    for (const i of inscripcionesDe(u)) {
      const ya = agrupados.find((g) => g.course === i.course);
      if (ya) { if (!ya.niveles.includes(i.level)) ya.niveles.push(i.level); }
      else agrupados.push({ course: i.course, niveles: [i.level] });
    }
    agrupados.forEach((g) => g.niveles.sort((a, b) => a - b));
    setEditCursos(agrupados);
  };

  const guardarEdicion = async (u: User) => {
    if (!onApproveUser) return;
    if (editRole === 'alumno') {
      if (editCursos.length === 0) {
        alert('El alumno tiene que estar al menos en un curso.');
        return;
      }
      if (new Set(editCursos.map((c) => c.course)).size !== editCursos.length) {
        alert('Hay un curso repetido. Cada curso va una sola vez; los niveles se marcan adentro.');
        return;
      }
      if (editCursos.some((c) => c.niveles.length === 0)) {
        alert('Cada curso tiene que tener al menos un nivel elegido.');
        return;
      }
    }
    const editInscripciones: Inscripcion[] = editCursos.flatMap((c) => c.niveles.map((level) => ({ course: c.course, level })));
    if (esEquipoDeColegio(editRole) && editColegios.length === 0) {
      alert('Elegí al menos un colegio.');
      return;
    }
    // Lo que se muestra en la confirmación: el colegio del alumno, o los del docente/directivo.
    const lugar = esEquipoDeColegio(editRole) ? editColegios.join(', ') : editSchool;
    // Cambiar el rol cambia lo que la persona ve al entrar: se confirma con lo que pasa.
    if (editRole !== u.role) {
      const nombreRol = { alumno: 'Alumno', directivo: 'Directivo', docente: 'Docente', pausado: 'Sin acceso' }[editRole];
      const efecto = {
        alumno: 'Va a entrar al panel del alumno, con los cursos y el nivel que elegiste.',
        directivo: `Va a supervisar ${lugar}: ve las métricas del colegio, a cada alumno y sus respuestas, y puede corregirlas.`,
        docente: `Va a ver lo que entregan los alumnos de ${lugar} y corregirlo. No ve las métricas del colegio.`,
        pausado: 'No va a poder entrar al campus. La cuenta vuelve a la lista de pendientes y la podés aprobar de nuevo.',
      }[editRole];
      const extra = u.role === 'alumno' ? '\n\nDeja de figurar como alumno. Sus entregas se conservan.' : '';
      if (!window.confirm(`¿Cambiar el rol de ${u.name} a ${nombreRol}?\n\n${efecto}${extra}`)) return;
    }
    const nivelFinanzas = editInscripciones.find((i) => i.course === FINANZAS)?.level;
    // Reutilizamos el flujo de aprobacion: ya escribe rol, nivel y colegio en users y students
    try {
      await onApproveUser(
        u.email,
        editRole,
        nivelFinanzas,
        esEquipoDeColegio(editRole) ? editColegios[0] : editSchool,
        editRole === 'alumno' ? editInscripciones : undefined,
        esEquipoDeColegio(editRole) ? editColegios : undefined
      );
      setEditingUser(null);
    } catch (e) {
      console.error('No se pudo guardar el cambio:', e);
      alert('No se pudieron guardar los cambios. Revisá la conexión y probá de nuevo.');
    }
  };
  const [processingUser, setProcessingUser] = useState<string | null>(null);
  const [userSearchQuery, setUserSearchQuery] = useState('');

  // ─── MÉTRICAS ──────────────────────────────────────────────────────────────
  // Las calcula ResumenAdmin (lib/metricas.ts): todos los cursos juntos y cada
  // uno por separado, cada alumno con su nivel en cada curso.

  // Para las métricas, sólo quienes HOY tienen rol de alumno. Una ficha de
  // alumno vieja (de alguien que pasó a docente o se borró) no tiene que
  // sumar alumnos, entregas sin corregir ni notas.
  const alumnosActuales = useMemo(() => {
    if (allUsers.length === 0) return students;
    const correos = new Set(allUsers.filter((u) => u.role === 'alumno').map((u) => u.email.toLowerCase().trim()));
    return students.filter((s) => correos.has((s.email ?? '').toLowerCase().trim()));
  }, [students, allUsers]);

  // Usuarios pendientes de aprobación (role === 'pausado'). Es de todo el campus, no de un curso.
  const pendingUsers = allUsers.filter(u => u.role === 'pausado');
  const activeUsers = allUsers.filter(u => u.role !== 'pausado');

  // ─── HANDLERS DE BIBLIOTECA ───────────────────────────────────────────────
  const handleEditClass = (cl: ClassItem) => {
    setEditingClass(cl);
    setModalOpen(true);
  };

  /**
   * Abrir el editor para crear la clase `week` del módulo.
   * Recibe el lugar exacto: antes buscaba el primero libre y, con el módulo
   * completo, abría la clase 1 como si fuera nueva y al guardar la pisaba.
   */
  const handleCreateSyllabusClass = (level: number, mod: number, nextWeek: number) => {
    setEditingClass({
      level,
      module: mod,
      week: nextWeek,
      title: '',
      unlockAt: aInputLocal(),
      deadline: aInputLocal(new Date(Date.now() + 7 * 24 * 3600 * 1000)),
      text: '',
      videoId: '',
      slidesUrl: '',
      actTitle: '',
      actDesc: '',
      isSyllabus: true,
      // Finanzas no guarda el curso (es lo que no lo tiene); los demás, sí.
      course: cursoBiblio === FINANZAS ? undefined : cursoBiblio
    });
    setModalOpen(true);
  };

  const handleSaveModal = async (cl: ClassItem, keepOpen?: boolean) => {
    const scopedItem: ClassItem = {
      ...cl,
      isSyllabus: true,
      school: undefined
    };

    if (editingClass && editingClass.title) {
      await onSaveClass(scopedItem, { level: editingClass.level, module: editingClass.module, week: editingClass.week });
    } else {
      await onSaveClass(scopedItem);
    }

    if (!keepOpen) {
      setModalOpen(false);
      setEditingClass(null);
    }
  };

  // ─── ORGANIZACIÓN DE LA BIBLIOTECA ────────────────────────────────────────
  // Las clases guardadas antes de que existieran los módulos no tienen
  // ese dato: cuentan como del módulo 1. Antes no aparecían en ningún lado.
  const plantillasDelModulo = (level: number, mod: number) =>
    classes
      .filter((cl) => cl.isSyllabus && cursoDe(cl) === cursoBiblio && cl.level === level && (cl.module ?? 1) === mod)
      .sort((a, b) => a.week - b.week);

  /** Copias publicadas de una plantilla, una por colegio. */
  const copiasDe = (cl: ClassItem) =>
    classes.filter(
      (c) =>
        !c.isSyllabus &&
        Boolean(c.school) &&
        c.level === cl.level &&
        c.week === cl.week &&
        (c.module ?? 1) === (cl.module ?? 1) &&
        cursoDe(c) === cursoDe(cl)
    );

  /** Resumen de dónde y cuándo está publicada una clase. */
  const estadoDePublicacion = (cl: ClassItem) => {
    const copias = copiasDe(cl);
    if (copias.length === 0) return { tono: 'gris', texto: 'Sin publicar', fechas: '' };
    const aperturas = new Set(copias.map((c) => c.unlockAt || ''));
    const limites = new Set(copias.map((c) => c.deadline || ''));
    const programada = copias.every((c) => todaviaNo(c.unlockAt));
    const enColegios = copias.length === ASSOCIATED_SCHOOLS.length ? 'todos los colegios' : `${copias.length} ${copias.length === 1 ? 'colegio' : 'colegios'}`;
    const ref = copias[0];
    const fechas =
      aperturas.size > 1 || limites.size > 1
        ? 'Fechas distintas según el colegio'
        : `${programada ? 'Se abre' : 'Abrió'} el ${fechaConHora(ref.unlockAt) || '—'} · entrega hasta el ${fechaConHora(ref.deadline) || '—'}`;
    return {
      tono: programada ? 'ambar' : 'verde',
      texto: `${programada ? 'Programada' : 'Publicada'} en ${enColegios}`,
      fechas,
    };
  };

  const COLOR_ESTADO: Record<string, string> = {
    gris: 'bg-white/5 text-gray-400 border-white/10 light:bg-neutral-100 light:text-neutral-600 light:border-neutral-200',
    verde: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 light:text-emerald-700',
    ambar: 'bg-amber-500/10 text-amber-400 border-amber-500/20 light:text-amber-700',
  };

  // ─── HANDLERS DE USUARIOS ─────────────────────────────────────────────────
  const handleApprove = async (email: string) => {
    const role = approvalRoles[email] || 'alumno';
    const levels = approvalLevels[email] ?? [];
    const course = approvalCourses[email] || FINANZAS;
    const school = approvalSchools[email] || ASSOCIATED_SCHOOLS[0];
    const colegios = approvalColegios[email] ?? [];
    if (role === 'alumno' && levels.length === 0) {
      alert('Elegí al menos un nivel para el alumno.');
      return;
    }
    if (esEquipoDeColegio(role) && colegios.length === 0) {
      alert('Elegí al menos un colegio.');
      return;
    }

    setProcessingUser(email);
    try {
      if (onApproveUser) {
        await onApproveUser(
          email,
          role,
          course === FINANZAS ? levels[0] : undefined,
          esEquipoDeColegio(role) ? colegios[0] : school,
          role === 'alumno' ? levels.map((level) => ({ course, level })) : undefined,
          esEquipoDeColegio(role) ? colegios : undefined
        );
      }
    } catch (e) {
      console.error("Error approving user:", e);
      alert('No se pudo habilitar la cuenta. Revisá la conexión y probá de nuevo.');
    } finally {
      setProcessingUser(null);
    }
  };

  const handleDelete = async (email: string) => {
    if (!window.confirm(`¿Estás seguro de rechazar/eliminar el usuario ${email}?`)) return;
    setProcessingUser(email);
    try {
      if (onDeleteUser) {
        await onDeleteUser(email);
      }
    } catch (e) {
      console.error("Error deleting user:", e);
      alert('No se pudo eliminar la cuenta. Revisá la conexión y probá de nuevo.');
    } finally {
      setProcessingUser(null);
    }
  };

  // Filtrado de usuarios en pestaña
  const filteredPending = pendingUsers.filter(u => 
    u.name.toLowerCase().includes(userSearchQuery.toLowerCase()) ||
    u.email.toLowerCase().includes(userSearchQuery.toLowerCase())
  );

  /**
   * Agrupamos a los usuarios habilitados por colegio.
   * Los admin no pertenecen a ninguna institución, así que van aparte,
   * junto con quien todavía no tenga colegio asignado.
   */
  const equipoFintly = activeUsers.filter(u => u.role === 'admin');
  const sinColegio = activeUsers.filter(
    u => u.role !== 'admin' && !colegiosDe(u).some((c) => ASSOCIATED_SCHOOLS.includes(c))
  );

  const porColegio = ASSOCIATED_SCHOOLS.map(colegio => {
    const gente = activeUsers.filter(u => u.role !== 'admin' && colegiosDe(u).includes(colegio));
    return {
      colegio,
      alumnos: gente.filter(u => u.role === 'alumno'),
      directivos: gente.filter(u => u.role === 'directivo'),
      docentes: gente.filter(u => u.role === 'docente'),
      total: gente.length,
    };
  });

  // Dentro de un colegio, la búsqueda filtra solo a su gente
  const genteDelColegioAbierto = colegioAbierto === '__equipo__'
    ? equipoFintly
    : colegioAbierto === '__sin__'
    ? sinColegio
    : activeUsers.filter(u => u.role !== 'admin' && colegiosDe(u).includes(colegioAbierto));

  const genteVisible = genteDelColegioAbierto.filter(u =>
    u.name.toLowerCase().includes(userSearchQuery.toLowerCase()) ||
    u.email.toLowerCase().includes(userSearchQuery.toLowerCase())
  );

  const filteredActive = activeUsers.filter(u =>
    u.name.toLowerCase().includes(userSearchQuery.toLowerCase()) ||
    u.email.toLowerCase().includes(userSearchQuery.toLowerCase()) ||
    u.role.toLowerCase().includes(userSearchQuery.toLowerCase()) ||
    colegiosDe(u).some((c) => c.toLowerCase().includes(userSearchQuery.toLowerCase()))
  );

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-white/5 light:border-neutral-200 pb-6 mb-8 gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-white light:text-neutral-900">
            Panel de administración
          </h1>
          <p className="text-slate-400 light:text-neutral-500 text-[13px] mt-1">
            Cómo va cada curso, las clases que se publican y las cuentas nuevas.
          </p>
        </div>

        {/* Navigation Tabs */}
        <div className="flex w-full sm:w-auto sm:self-start max-w-full bg-[#14132b]/40 light:bg-neutral-100/80 backdrop-blur-xl p-1 rounded-2xl border border-white/5 light:border-neutral-200 gap-1 relative z-10 shadow-lg">
          {([
            { key: 'negocio', label: 'Resumen', corto: 'Resumen', icon: BarChart3, alert: false },
            { key: 'clases', label: 'Biblioteca de clases', corto: 'Biblioteca', icon: BookOpen, alert: false },
            { key: 'aprobaciones', label: `Cuentas (${pendingUsers.length})`, corto: `Cuentas (${pendingUsers.length})`, icon: UserCheck, alert: pendingUsers.length > 0 },
          ] as const).map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`relative flex flex-1 sm:flex-none items-center justify-center gap-1.5 px-2 sm:px-4 py-3 sm:py-2.5 text-[11px] sm:text-xs font-bold rounded-xl whitespace-nowrap transition-all duration-300 cursor-pointer ${
                  isActive ? 'text-white' : 'text-gray-400 light:text-neutral-500 hover:text-gray-200'
                }`}
              >
                {isActive && (
                  <motion.div
                    layoutId="activeAdminPill"
                    className="absolute inset-0 bg-gradient-to-r from-violet-600 to-indigo-600 shadow-lg shadow-violet-950/40 rounded-xl -z-10"
                    transition={{ type: "spring", stiffness: 380, damping: 30 }}
                  />
                )}
                <Icon className="w-3.5 h-3.5 relative z-10 shrink-0" />
                <span className="relative z-10 sm:hidden">{tab.corto}</span>
                <span className="relative z-10 hidden sm:inline">{tab.label}</span>
                {tab.alert && !isActive && (
                  <span className="relative z-10 w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content Sections */}
      <AnimatePresence mode="wait">
        {/* ═══ TAB 1: DASHBOARD DE NEGOCIO ════════════════════════════════════ */}
        {activeTab === 'negocio' && (
          <motion.div
            key="business-tab"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-8"
          >
            <ResumenAdmin
              cursos={cursos}
              students={alumnosActuales}
              classes={classes}
              submissions={submissions}
              colegios={ASSOCIATED_SCHOOLS}
              pendientes={pendingUsers.length}
              onVerCuentas={() => setActiveTab('aprobaciones')}
            />
            {erroresDelCampus && <ErroresDelCampus {...erroresDelCampus} />}
          </motion.div>
        )}

        {/* ═══ TAB 2: BIBLIOTECA DE CONTENIDO / SYLLABUS ═════════════════════ */}
        {activeTab === 'clases' && (
          <motion.div
            key="classes-tab"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/5 light:border-neutral-200">
              <div>
                <h2 className="font-display text-[17px] font-bold text-white light:text-neutral-900">
                  Biblioteca de clases
                </h2>
                <p className="text-[12px] text-slate-400 light:text-neutral-500 mt-0.5">
                  Armá las clases de cada curso y publicalas en los colegios. Abajo están los cursos que los alumnos ven como Próximamente.
                </p>
              </div>
            </div>

            {/* Course Selector */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex bg-[#14132b]/40 light:bg-neutral-100 p-1 rounded-2xl border border-white/5 light:border-neutral-200 gap-1 max-w-full overflow-x-auto no-scrollbar">
                {cursos.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => { setCursoBiblio(c.id); setSelectedSyllabusLevel(0); setSelectedModule(null); }}
                    className={`px-4 py-2.5 text-xs font-bold rounded-xl whitespace-nowrap cursor-pointer transition-all ${
                      cursoBiblio === c.id
                        ? `bg-gradient-to-r ${c.accent} text-white shadow-md`
                        : 'text-gray-400 light:text-neutral-600 hover:text-white'
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
              {onCreateCourse && (
                <button
                  onClick={() => setCreandoCurso(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-violet-500/25 text-violet-400 light:text-violet-600 hover:bg-violet-500/10 text-xs font-semibold cursor-pointer transition-colors shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Nuevo curso</span>
                </button>
              )}
              {onUpdateCourse && (
                <button
                  onClick={() => setEditandoCurso(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-white/10 light:border-neutral-300 text-gray-300 light:text-neutral-600 hover:bg-white/5 light:hover:bg-neutral-100 text-xs font-semibold cursor-pointer transition-colors shrink-0"
                >
                  <Pencil className="w-4 h-4" />
                  <span>Editar curso</span>
                </button>
              )}
            </div>

            {/* Level Selector */}
            <div className="flex bg-[#14132b]/40 light:bg-neutral-100 p-1 rounded-2xl border border-white/5 light:border-neutral-200 gap-1 max-w-full overflow-x-auto no-scrollbar">
              {nivelesDe(cursoInfo).map(course => (
                <button
                  key={course.id}
                  onClick={() => { setSelectedSyllabusLevel(course.id); setSelectedModule(null); }}
                  className={`px-4 py-2.5 text-xs font-bold rounded-xl whitespace-nowrap cursor-pointer transition-all ${
                    selectedSyllabusLevel === course.id
                      ? 'bg-violet-600 text-white shadow-md'
                      : 'text-gray-400 light:text-neutral-600 hover:text-white'
                  }`}
                >
                  {course.name ? `Nivel ${course.id} · ${course.name}` : `Nivel ${course.id}`}
                </button>
              ))}
            </div>

            {/* Modules Grid */}
            {selectedModule === null ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map(mod => {
                  const modClasses = plantillasDelModulo(selectedSyllabusLevel, mod);
                  const publicadas = modClasses.filter((cl) => copiasDe(cl).length > 0).length;
                  return (
                    <div
                      key={mod}
                      onClick={() => setSelectedModule(mod)}
                      className="liquid-glass rounded-2xl p-6 cursor-pointer hover:border-violet-500/40 transition-all flex flex-col justify-between space-y-4"
                    >
                      <div>
                        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-violet-400">
                          Módulo {mod}
                        </span>
                        <h3 className="font-bold text-white light:text-neutral-900 text-base mt-1">
                          {nombreModulo(cursoInfo, selectedSyllabusLevel, mod)}
                        </h3>
                        <p className="text-xs text-gray-400 light:text-neutral-500 mt-1">
                          {modClasses.length} de {CLASES_POR_MODULO} clases cargadas · {publicadas} publicada{publicadas === 1 ? '' : 's'}
                        </p>
                      </div>
                      <div className="flex items-center text-xs text-violet-400 font-semibold gap-1">
                        <span>Ver clases del módulo</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <button
                    onClick={() => setSelectedModule(null)}
                    className="text-xs text-gray-400 hover:text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>← Volver a los módulos</span>
                  </button>
                  <span className="text-[11px] text-gray-500 font-mono">
                    Módulo {selectedModule} · {plantillasDelModulo(selectedSyllabusLevel, selectedModule).length} de {CLASES_POR_MODULO} clases
                  </span>
                </div>

                <div className="space-y-3">
                  {Array.from({ length: CLASES_POR_MODULO }, (_, i) => i + 1).map((numero) => {
                    const cl = plantillasDelModulo(selectedSyllabusLevel, selectedModule).find((c) => c.week === numero);

                    if (!cl) {
                      return (
                        <div
                          key={`vacia-${numero}`}
                          className="rounded-xl p-4 flex items-center justify-between gap-4 border border-dashed border-white/10 light:border-neutral-300"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg bg-white/5 light:bg-neutral-100 text-gray-500 flex items-center justify-center font-mono font-bold text-xs">
                              S{numero}
                            </div>
                            <span className="text-sm text-gray-500 light:text-neutral-500">Clase {numero} todavía sin cargar</span>
                          </div>
                          <button
                            onClick={() => handleCreateSyllabusClass(selectedSyllabusLevel, selectedModule, numero)}
                            className="liquid-glass-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs"
                          >
                            <Plus className="w-4 h-4" />
                            <span>Crear clase {numero}</span>
                          </button>
                        </div>
                      );
                    }

                    const estado = estadoDePublicacion(cl);
                    return (
                      <div
                        key={`clase-${numero}`}
                        className="liquid-glass rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-violet-500/10 text-violet-400 flex items-center justify-center font-mono font-bold text-xs shrink-0">
                            S{cl.week}
                          </div>
                          <div className="min-w-0">
                            <h4 className="font-bold text-white light:text-neutral-900 text-sm truncate">{cl.title || 'Clase sin título'}</h4>
                            <div className="flex flex-wrap items-center gap-2 mt-1">
                              <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold uppercase ${COLOR_ESTADO[estado.tono]}`}>
                                {estado.texto}
                              </span>
                              <span className="text-[11px] text-gray-500 font-mono">
                                {cl.actTitle ? `Actividad: ${cl.actTitle}` : 'Sin actividad práctica'}
                              </span>
                            </div>
                            {estado.fechas && (
                              <p className="text-[11px] text-gray-500 light:text-neutral-500 mt-1">{estado.fechas}</p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => setViendo(cl)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 light:border-neutral-200 hover:bg-white/5 light:hover:bg-neutral-50 text-xs text-gray-300 light:text-neutral-600 hover:text-white light:hover:text-neutral-900 cursor-pointer"
                            title="Ver la clase como la ven los alumnos"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Vista previa
                          </button>
                          <button
                            onClick={() => handleEditClass(cl)}
                            className="px-3 py-1.5 rounded-lg border border-white/10 light:border-neutral-200 hover:bg-white/5 light:hover:bg-neutral-50 text-xs text-gray-300 light:text-neutral-600 hover:text-white light:hover:text-neutral-900 cursor-pointer"
                          >
                            Editar
                          </button>
                          {resguardo && (
                            <button
                              onClick={() => setVersionesDe(cl)}
                              className="px-3 py-1.5 rounded-lg border border-white/10 light:border-neutral-200 hover:bg-white/5 light:hover:bg-neutral-50 text-xs text-gray-300 light:text-neutral-600 hover:text-white light:hover:text-neutral-900 cursor-pointer"
                              title="Versiones anteriores de esta clase"
                            >
                              Versiones
                            </button>
                          )}
                          <button
                            onClick={() => setPublicando(cl)}
                            className="px-3 py-1.5 rounded-lg border border-violet-500/25 text-violet-400 light:text-violet-600 hover:bg-violet-500/10 text-xs font-semibold cursor-pointer"
                          >
                            {copiasDe(cl).length > 0 ? 'Reprogramar' : 'Publicar'}
                          </button>
                          <button
                            onClick={() => {
                              if (!confirmarBorradoClase(cl)) return;
                              Promise.resolve(onDeleteClass(cl.level, cl.week, undefined, cl.id, cl.module, cl.course)).catch(() =>
                                alert('No se pudo eliminar la clase. Revisá la conexión y probá de nuevo.')
                              );
                            }}
                            className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                            title="Eliminar clase"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {resguardo && <Papelera onLeer={resguardo.onLeerPapelera} onRestaurar={resguardo.onRestaurar} />}

            {/* Cursos que los alumnos ven en "Próximamente" (las mismas tarjetas) */}
            <details className="group rounded-2xl border border-white/[0.07] light:border-neutral-200 bg-white/[0.02] light:bg-white">
              <summary className="flex items-center gap-3 p-4 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                <span className="w-10 h-10 rounded-xl flex items-center justify-center bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30 light:bg-amber-100 light:text-amber-700 light:ring-amber-200 shrink-0">
                  <Sparkles className="w-5 h-5" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px] font-semibold text-white light:text-neutral-900">Próximamente</span>
                  <span className="block text-[12px] text-slate-400 light:text-neutral-500">
                    Los cursos que ven los alumnos en el botón Próximamente de su panel. Esta lista se cambia en el código (src/data.ts).
                  </span>
                </span>
                <ChevronDown className="w-4 h-4 text-slate-400 transition-transform group-open:rotate-180 shrink-0" />
              </summary>
              <div className="px-4 pb-4">
                <CursosProximamente />
              </div>
            </details>
          </motion.div>
        )}

        {/* ═══ TAB 3: APROBACIÓN DE USUARIOS (EXCLUSIVO ADMIN) ═══════════════ */}
        {activeTab === 'aprobaciones' && (
          <motion.div
            key="approvals-tab"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-6"
          >
            {/* Header & Search */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/5 light:border-neutral-200">
              <div>
                <h2 className="font-display text-[17px] font-bold text-white light:text-neutral-900">
                  Cuentas
                </h2>
                <p className="text-[12px] text-slate-400 light:text-neutral-500 mt-0.5">
                  Aprobá las cuentas nuevas. En las que ya están habilitadas, tocá <strong className="text-slate-200 light:text-neutral-800">Editar</strong> para cambiar el rol (Alumno, Docente, Directivo o Sin acceso), el colegio o los cursos.
                </p>
              </div>

              <div className="w-full sm:w-64">
                <input
                  type="text"
                  placeholder="Buscar usuario o email..."
                  value={userSearchQuery}
                  onChange={e => setUserSearchQuery(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-white/[0.04] light:bg-white border border-white/10 light:border-neutral-200 text-xs text-white light:text-neutral-900 placeholder:text-gray-500 focus:outline-none focus:border-violet-500"
                />
              </div>
            </div>

            {/* Pendientes de Aprobación */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-bold text-white light:text-neutral-900 uppercase tracking-wide">
                  En espera de aprobación ({filteredPending.length})
                </h3>
              </div>

              {filteredPending.length === 0 ? (
                <div className="rounded-2xl border border-white/5 bg-white/[0.01] p-8 text-center text-gray-500 text-xs">
                  No hay usuarios pendientes de aprobación en este momento.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredPending.map(u => {
                    const selectedRole = approvalRoles[u.email] || 'alumno';
                    const selectedLevels = approvalLevels[u.email] ?? [];
                    const selectedSchool = approvalSchools[u.email] || ASSOCIATED_SCHOOLS[0];
                    const isProcessing = processingUser === u.email;

                    return (
                      <div
                        key={u.email}
                        className="rounded-2xl border border-amber-500/20 bg-amber-500/[0.02] light:bg-white p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-white light:text-neutral-900 text-sm">{u.name}</span>
                            <span className="px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-400 font-mono text-[10px] uppercase font-bold border border-amber-500/20">
                              Pendiente
                            </span>
                          </div>
                          <p className="text-xs text-gray-400 light:text-neutral-500 font-mono mt-0.5">{u.email}</p>
                        </div>

                        {/* Controls: Role, Level, School */}
                        <div className="flex flex-wrap items-center gap-2.5">
                          {/* Rol: alumno, docente o directivo (admin no se asigna desde acá) */}
                          <select
                            value={selectedRole}
                            onChange={e => setApprovalRoles(prev => ({ ...prev, [u.email]: e.target.value as 'alumno' | 'directivo' | 'docente' }))}
                            className="px-3 py-1.5 rounded-xl bg-neutral-900 light:bg-neutral-100 border border-white/10 light:border-neutral-300 text-xs text-white light:text-neutral-900 font-medium"
                          >
                            <option value="alumno">Rol: Alumno</option>
                            <option value="docente">Rol: Docente</option>
                            <option value="directivo">Rol: Directivo</option>
                          </select>

                          {/* Course Selector (solo si es alumno y hay más de un curso) */}
                          {selectedRole === 'alumno' && cursos.length > 1 && (
                            <select
                              value={approvalCourses[u.email] || FINANZAS}
                              onChange={e => setApprovalCourses(prev => ({ ...prev, [u.email]: e.target.value }))}
                              className="px-3 py-1.5 rounded-xl bg-neutral-900 light:bg-neutral-100 border border-white/10 light:border-neutral-300 text-xs text-white light:text-neutral-900 font-medium"
                            >
                              {cursos.map(c => (
                                <option key={c.id} value={c.id}>{c.name}</option>
                              ))}
                            </select>
                          )}

                          {/* Niveles (solo si es alumno): uno o más */}
                          {selectedRole === 'alumno' && (
                            <SelectorNiveles
                              compacto
                              curso={cursos.find((c) => c.id === (approvalCourses[u.email] || FINANZAS))}
                              value={selectedLevels}
                              onChange={(niveles) => setApprovalLevels(prev => ({ ...prev, [u.email]: niveles }))}
                            />
                          )}

                          {/* Colegio: el alumno va a uno; docentes y directivos, a uno o más */}
                          {selectedRole === 'alumno' ? (
                            <select
                              value={selectedSchool}
                              onChange={e => setApprovalSchools(prev => ({ ...prev, [u.email]: e.target.value }))}
                              className="px-3 py-1.5 rounded-xl bg-neutral-900 light:bg-neutral-100 border border-white/10 light:border-neutral-300 text-xs text-white light:text-neutral-900 font-medium"
                            >
                              {ASSOCIATED_SCHOOLS.map(sc => (
                                <option key={sc} value={sc}>{sc}</option>
                              ))}
                            </select>
                          ) : (
                            <SelectorMultiple
                              compacto
                              opciones={opcionesColegio}
                              value={approvalColegios[u.email] ?? []}
                              onChange={(cs) => setApprovalColegios(prev => ({ ...prev, [u.email]: cs }))}
                              textoVacio="Elegí uno o más colegios"
                              nombre={['colegio', 'colegios']}
                              ariaLabel="Colegios de la cuenta"
                            />
                          )}

                          {/* Action Buttons */}
                          <button
                            onClick={() => handleApprove(u.email)}
                            disabled={isProcessing}
                            className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-md cursor-pointer transition-all disabled:opacity-50"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Aprobar</span>
                          </button>

                          <button
                            onClick={() => handleDelete(u.email)}
                            disabled={isProcessing}
                            className="p-2 rounded-xl text-rose-400 hover:bg-rose-500/10 cursor-pointer transition-all disabled:opacity-50"
                            title="Rechazar y eliminar usuario"
                          >
                            <UserX className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Usuarios habilitados, agrupados por colegio */}
            <div className="space-y-4 pt-6 border-t border-white/5">

              {colegioAbierto === null ? (
                /* ── Listado de colegios ── */
                <>
                  <h3 className="text-sm font-bold text-white light:text-neutral-900 uppercase tracking-wide">
                    Usuarios Habilitados ({activeUsers.length})
                  </h3>

                  {/* Filas compactas: con 8 items una lista se lee mejor que tarjetas grandes */}
                  <div className="rounded-2xl border border-white/5 light:border-neutral-200 bg-neutral-900/30 light:bg-white overflow-hidden">
                    <div className="divide-y divide-white/5 light:divide-neutral-100">
                      {porColegio.map(({ colegio, alumnos, directivos, docentes, total }) => (
                        <button
                          key={colegio}
                          onClick={() => { setColegioAbierto(colegio); setUserSearchQuery(''); }}
                          className="group w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-violet-500/[0.05] light:hover:bg-violet-50/50 transition-colors cursor-pointer"
                        >
                          <span className="w-7 h-7 rounded-lg bg-violet-500/10 border border-violet-500/20 flex items-center justify-center shrink-0">
                            <School className="w-3.5 h-3.5 text-violet-400 light:text-violet-600" />
                          </span>

                          <span className="flex-1 min-w-0 font-semibold text-white light:text-neutral-900 text-sm truncate group-hover:text-violet-300 light:group-hover:text-violet-700 transition-colors">
                            {colegio}
                          </span>

                          <span className="text-[11px] text-gray-500 font-mono shrink-0 text-right">
                            {total === 0
                              ? 'vacío'
                              : `${alumnos.length} alumno${alumnos.length === 1 ? '' : 's'}${
                                  directivos.length > 0 ? ` · ${directivos.length} dir.` : ''
                                }${docentes.length > 0 ? ` · ${docentes.length} doc.` : ''}`}
                          </span>

                          <ChevronRight className="w-4 h-4 text-gray-600 group-hover:text-violet-400 group-hover:translate-x-0.5 transition-all shrink-0" />
                        </button>
                      ))}

                      {/* Equipo Fintly: los admin no pertenecen a un colegio */}
                      <button
                        onClick={() => { setColegioAbierto('__equipo__'); setUserSearchQuery(''); }}
                        className="group w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-indigo-500/[0.05] light:hover:bg-indigo-50/50 transition-colors cursor-pointer"
                      >
                        <span className="w-7 h-7 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center shrink-0">
                          <Users className="w-3.5 h-3.5 text-indigo-400 light:text-indigo-600" />
                        </span>
                        <span className="flex-1 min-w-0 font-semibold text-white light:text-neutral-900 text-sm truncate">
                          Equipo Fintly
                        </span>
                        <span className="text-[11px] text-gray-500 font-mono shrink-0">
                          {equipoFintly.length} admin{equipoFintly.length === 1 ? '' : 's'}
                        </span>
                        <ChevronRight className="w-4 h-4 text-gray-600 group-hover:text-indigo-400 group-hover:translate-x-0.5 transition-all shrink-0" />
                      </button>

                      {/* Sin colegio: solo aparece si hay alguien, porque es algo a resolver */}
                      {sinColegio.length > 0 && (
                        <button
                          onClick={() => { setColegioAbierto('__sin__'); setUserSearchQuery(''); }}
                          className="group w-full text-left px-4 py-3 flex items-center gap-3 bg-amber-500/[0.04] hover:bg-amber-500/[0.09] transition-colors cursor-pointer"
                        >
                          <span className="w-7 h-7 rounded-lg bg-amber-500/12 border border-amber-500/25 flex items-center justify-center shrink-0">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 light:text-amber-600" />
                          </span>
                          <span className="flex-1 min-w-0 font-semibold text-white light:text-neutral-900 text-sm truncate">
                            Sin colegio asignado
                          </span>
                          <span className="text-[11px] text-amber-400/80 light:text-amber-700 font-mono shrink-0">
                            {sinColegio.length} · no ven clases
                          </span>
                          <ChevronRight className="w-4 h-4 text-amber-500/60 group-hover:text-amber-400 group-hover:translate-x-0.5 transition-all shrink-0" />
                        </button>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                /* ── Adentro de un colegio ── */
                <>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <button
                        onClick={() => { setColegioAbierto(null); setUserSearchQuery(''); }}
                        className="inline-flex items-center gap-1.5 text-xs text-gray-400 hover:text-white light:text-neutral-500 light:hover:text-neutral-800 transition-colors cursor-pointer mb-1"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Volver a colegios</span>
                      </button>
                      <h3 className="text-sm font-bold text-white light:text-neutral-900 uppercase tracking-wide">
                        {colegioAbierto === '__equipo__'
                          ? 'Equipo Fintly'
                          : colegioAbierto === '__sin__'
                          ? 'Sin colegio asignado'
                          : colegioAbierto}{' '}
                        ({genteDelColegioAbierto.length})
                      </h3>
                    </div>

                    {genteDelColegioAbierto.length > 3 && (
                      <div className="relative sm:w-64">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-500" />
                        <input
                          type="text"
                          value={userSearchQuery}
                          onChange={e => setUserSearchQuery(e.target.value)}
                          placeholder="Buscar en este colegio…"
                          className="w-full h-9 bg-neutral-900/50 light:bg-white border border-white/10 light:border-neutral-200 rounded-xl pl-9 pr-3 text-xs text-white light:text-neutral-800"
                        />
                      </div>
                    )}
                  </div>

                  {genteVisible.length === 0 && (
                    <div className="rounded-2xl border border-dashed border-white/10 light:border-neutral-200 py-10 text-center">
                      <p className="text-sm text-gray-400 light:text-neutral-600">
                        {genteDelColegioAbierto.length === 0
                          ? 'Todavía no hay nadie en este colegio'
                          : 'Ningún resultado para esa búsqueda'}
                      </p>
                    </div>
                  )}

              <div className="rounded-2xl border border-white/5 light:border-neutral-200 bg-neutral-900/30 light:bg-white overflow-hidden">
                <div className="divide-y divide-white/5 light:divide-neutral-100">
                  {genteVisible.map(u => (
                    <div key={u.email}>
                    <div className="p-4 flex items-center gap-4">
                      {/* El rol va en columna fija: pegado al nombre quedaba desalineado,
                          porque cada nombre tiene un largo distinto. */}
                      <span className={`w-[74px] shrink-0 text-center px-2 py-0.5 rounded-md font-mono text-[9px] uppercase font-bold ${
                        u.role === 'admin' ? 'bg-violet-500/10 text-violet-400 border border-violet-500/20' :
                        u.role === 'directivo' ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20' :
                        u.role === 'docente' ? 'bg-sky-500/10 text-sky-400 border border-sky-500/20' :
                        'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                      }`}>
                        {u.role}
                      </span>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-white light:text-neutral-900 text-sm truncate">{u.name}</span>
                        </div>
                        <div className="flex items-center gap-2 text-xs text-gray-500 font-mono mt-0.5">
                          <span>{u.email}</span>
                          {colegiosDe(u).length > 0 && (
                            <>
                              <span>•</span>
                              <span>{colegiosDe(u).join(', ')}</span>
                            </>
                          )}
                          {u.role === 'alumno' && (
                            <>
                              <span>•</span>
                              <span>
                                {inscripcionesDe(u)
                                  .map((i) => (cursos.length > 1 ? `${nombreCurso(i.course)} N${i.level}` : `Nivel ${i.level}`))
                                  .join(', ')}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {u.role !== 'admin' && editingUser !== u.email && (
                          <button
                            onClick={() => abrirEdicion(u)}
                            className="px-3 py-1.5 text-[11px] font-semibold rounded-lg border border-violet-500/25 text-violet-400 light:text-violet-600 hover:bg-violet-500/10 cursor-pointer transition-colors"
                            title="Cambiar colegio o nivel"
                          >
                            Editar
                          </button>
                        )}
                        {u.role !== 'admin' && (
                          <button
                            onClick={() => handleDelete(u.email)}
                            className="p-1.5 text-gray-500 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 cursor-pointer"
                            title="Eliminar usuario"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {editingUser === u.email && (
                      <div className="px-4 pb-4 -mt-1 flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-3 bg-violet-500/[0.03] light:bg-violet-50/40 pt-3 border-t border-white/5 light:border-neutral-100">
                        <div className="w-full space-y-1.5">
                          <span className="block text-[12px] font-semibold text-slate-300 light:text-neutral-700">Rol</span>
                          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Rol de la cuenta">
                            {([
                              { id: 'alumno', label: 'Alumno', ayuda: 'Hace los cursos' },
                              { id: 'docente', label: 'Docente', ayuda: 'Lee y corrige las entregas' },
                              { id: 'directivo', label: 'Directivo', ayuda: 'Supervisa su colegio: métricas y respuestas' },
                              { id: 'pausado', label: 'Sin acceso', ayuda: 'No puede entrar' },
                            ] as const).map((r) => {
                              const activo = editRole === r.id;
                              return (
                                <button
                                  key={r.id}
                                  type="button"
                                  role="radio"
                                  aria-checked={activo}
                                  onClick={() => setEditRole(r.id)}
                                  className={`text-left px-3 py-2 rounded-xl border cursor-pointer transition-colors ${
                                    activo
                                      ? r.id === 'pausado'
                                        ? 'border-rose-500/50 bg-rose-500/10 light:bg-rose-50 light:border-rose-300'
                                        : 'border-violet-500/60 bg-violet-500/15 light:bg-violet-50 light:border-violet-300'
                                      : 'border-white/10 light:border-neutral-200 hover:bg-white/5 light:hover:bg-neutral-50'
                                  }`}
                                >
                                  <span className={`block text-[12px] font-bold ${activo ? (r.id === 'pausado' ? 'text-rose-200 light:text-rose-700' : 'text-white light:text-violet-800') : 'text-slate-300 light:text-neutral-700'}`}>
                                    {r.label}
                                  </span>
                                  <span className="block text-[11px] text-slate-500 light:text-neutral-500">{r.ayuda}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        {editRole === 'alumno' || editRole === 'pausado' ? (
                          <label className="flex-1 min-w-0">
                            <span className="block text-[12px] font-semibold text-slate-300 light:text-neutral-700 mb-1">Colegio</span>
                            <select
                              value={editSchool}
                              onChange={e => setEditSchool(e.target.value)}
                              className="w-full bg-neutral-900/60 light:bg-white border border-white/10 light:border-neutral-200 rounded-lg px-3 py-2 text-xs text-white light:text-neutral-800 cursor-pointer"
                            >
                              {ASSOCIATED_SCHOOLS.map(sc => (
                                <option key={sc} value={sc}>{sc}</option>
                              ))}
                            </select>
                          </label>
                        ) : (
                          <div className="w-full space-y-1">
                            <span className="block text-[12px] font-semibold text-slate-300 light:text-neutral-700">Colegios</span>
                            <SelectorMultiple
                              opciones={opcionesColegio}
                              value={editColegios}
                              onChange={setEditColegios}
                              textoVacio="Elegí uno o más colegios"
                              nombre={['colegio', 'colegios']}
                              ariaLabel="Colegios de la cuenta"
                            />
                          </div>
                        )}

                        {editRole === 'alumno' && (
                          <div className="w-full space-y-2">
                            <span className="block text-[12px] font-semibold text-slate-300 light:text-neutral-700">
                              {cursos.length > 1 ? 'Cursos y niveles' : 'Niveles'}
                            </span>
                            {editCursos.map((c, idx) => (
                              <div key={idx} className="flex flex-col sm:flex-row sm:items-start gap-2">
                                {cursos.length > 1 && (
                                  <select
                                    value={c.course}
                                    onChange={e => setEditCursos(prev => prev.map((x, i) => i === idx ? { ...x, course: e.target.value } : x))}
                                    className="sm:w-48 shrink-0 bg-neutral-900/60 light:bg-white border border-white/10 light:border-neutral-200 rounded-lg px-3 py-2 text-xs text-white light:text-neutral-800 cursor-pointer"
                                  >
                                    {cursos.map(cu => (
                                      <option key={cu.id} value={cu.id}>{cu.name}</option>
                                    ))}
                                  </select>
                                )}
                                <div className="flex-1 min-w-0">
                                  <SelectorNiveles
                                    curso={cursos.find((cu) => cu.id === c.course)}
                                    value={c.niveles}
                                    onChange={(niveles) => setEditCursos(prev => prev.map((x, i) => i === idx ? { ...x, niveles } : x))}
                                  />
                                </div>
                                {editCursos.length > 1 && (
                                  <button
                                    onClick={() => setEditCursos(prev => prev.filter((_, i) => i !== idx))}
                                    className="self-start p-2 text-gray-500 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 cursor-pointer shrink-0"
                                    title="Sacarlo de este curso"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}
                            {cursos.length > 1 && editCursos.length < cursos.length && (
                              <button
                                onClick={() => {
                                  const libre = cursos.find(cu => !editCursos.some(c => c.course === cu.id));
                                  if (libre) setEditCursos(prev => [...prev, { course: libre.id, niveles: [] }]);
                                }}
                                className="text-[11px] font-semibold text-violet-400 light:text-violet-600 hover:underline cursor-pointer"
                              >
                                + Agregar otro curso
                              </button>
                            )}
                          </div>
                        )}

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => guardarEdicion(u)}
                            className="liquid-glass-btn px-4 py-2 text-xs"
                          >
                            Guardar
                          </button>
                          <button
                            onClick={() => setEditingUser(null)}
                            className="px-3 py-2 text-xs font-semibold text-gray-400 hover:text-white rounded-lg hover:bg-white/5 cursor-pointer transition-colors"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                    </div>
                  ))}
                </div>
              </div>
                </>
              )}

              {/* ── Mantenimiento: renombrar un colegio ── */}
              {colegioAbierto === null && onRenameSchool && (
                <details className="mt-4 rounded-2xl border border-white/5 light:border-neutral-200 bg-neutral-900/20 light:bg-neutral-50/60 overflow-hidden group">
                  <summary className="px-4 py-3 cursor-pointer text-[11px] font-mono font-bold uppercase tracking-widest text-gray-500 hover:text-gray-300 light:hover:text-neutral-700 transition-colors select-none list-none flex items-center gap-2">
                    <ChevronRight className="w-3.5 h-3.5 transition-transform group-open:rotate-90" />
                    Mantenimiento · Renombrar colegio
                  </summary>

                  <div className="px-4 pb-4 space-y-3 border-t border-white/5 light:border-neutral-200 pt-3">
                    <p className="text-[11px] text-gray-500 leading-relaxed max-w-2xl">
                      El nombre del colegio vincula las clases con los alumnos. Esta herramienta
                      lo renombra en las clases publicadas, en los usuarios, en los alumnos y en
                      las entregas, todo junto. La lista de la izquierda muestra los nombres tal como figuran hoy en
                      la base.
                    </p>

                    {colegiosHuerfanos.length > 0 && (
                      <div className="p-3 rounded-xl bg-amber-500/[0.07] border border-amber-500/20 text-[11px] text-amber-300 light:text-amber-800 leading-relaxed">
                        Hay datos apuntando a {colegiosHuerfanos.length === 1 ? 'un colegio que ya no está' : 'colegios que ya no están'} en la lista:{' '}
                        <strong>{colegiosHuerfanos.join(', ')}</strong>. Los alumnos en esa situación no ven clases.
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <label className="flex-1 min-w-0">
                        <span className="block text-[10px] font-mono font-bold uppercase tracking-widest text-gray-500 mb-1">
                          Nombre actual
                        </span>
                        <select
                          value={migrarDe}
                          onChange={e => setMigrarDe(e.target.value)}
                          className="w-full h-10 bg-neutral-900/60 light:bg-white border border-white/10 light:border-neutral-200 rounded-xl px-3 text-xs text-white light:text-neutral-800 cursor-pointer"
                        >
                          <option value="">Elegí uno…</option>
                          {colegiosEnDatos.map(c => (
                            <option key={c} value={c}>
                              {c}{ASSOCIATED_SCHOOLS.includes(c) ? '' : '  (fuera de la lista)'}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="flex-1 min-w-0">
                        <span className="block text-[10px] font-mono font-bold uppercase tracking-widest text-gray-500 mb-1">
                          Pasa a llamarse
                        </span>
                        <select
                          value={migrarA}
                          onChange={e => setMigrarA(e.target.value)}
                          className="w-full h-10 bg-neutral-900/60 light:bg-white border border-white/10 light:border-neutral-200 rounded-xl px-3 text-xs text-white light:text-neutral-800 cursor-pointer"
                        >
                          <option value="">Elegí uno…</option>
                          {ASSOCIATED_SCHOOLS.map(c => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </label>

                      <button
                        onClick={ejecutarMigracion}
                        disabled={migrando || !migrarDe || !migrarA || migrarDe === migrarA}
                        className="liquid-glass-btn px-5 h-10 text-xs shrink-0 disabled:opacity-40 self-end"
                      >
                        {migrando ? 'Migrando…' : 'Renombrar'}
                      </button>
                    </div>

                    {resultadoMigracion && (
                      <div className={`p-3 rounded-xl border text-[12px] ${
                        resultadoMigracion.startsWith('Error')
                          ? 'bg-rose-500/10 border-rose-500/25 text-rose-300 light:text-rose-700'
                          : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300 light:text-emerald-700'
                      }`}>
                        {resultadoMigracion}
                      </div>
                    )}

                    {/* ── Relleno de colegio en entregas viejas ── */}
                    {onBackfillSubmissionSchools && (
                      <div className="pt-3 mt-1 border-t border-white/5 light:border-neutral-200 space-y-2.5">
                        <p className="text-[11px] text-gray-500 leading-relaxed max-w-2xl">
                          Las entregas anteriores a octubre de 2026 se guardaron sin el colegio del
                          alumno. Mientras falte ese dato no se pueden aislar por institución, ni en
                          la consulta ni en las reglas de seguridad. Esto lo completa deduciéndolo
                          del registro de cada alumno. Se corre una sola vez.
                        </p>

                        <button
                          onClick={ejecutarRelleno}
                          disabled={rellenando}
                          className="px-4 h-9 text-xs font-semibold rounded-xl border border-violet-500/25 text-violet-400 light:text-violet-600 hover:bg-violet-500/10 cursor-pointer transition-colors disabled:opacity-40"
                        >
                          {rellenando ? 'Completando…' : 'Completar colegio en entregas'}
                        </button>

                        {resultadoRelleno && (
                          <div className={`p-3 rounded-xl border text-[12px] ${
                            resultadoRelleno.startsWith('Error')
                              ? 'bg-rose-500/10 border-rose-500/25 text-rose-300 light:text-rose-700'
                              : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300 light:text-emerald-700'
                          }`}>
                            {resultadoRelleno}
                          </div>
                        )}
                      </div>
                    )}

                    {/* ── Mudanza de los textos de las entregas ── */}
                    {mudanzaDeRespuestas && <MudanzaDeRespuestas {...mudanzaDeRespuestas} />}
                  </div>
                </details>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Crear un curso (sólo admin) */}
      {creandoCurso && onCreateCourse && (
        <NuevoCurso
          existentes={cursos}
          onClose={() => setCreandoCurso(false)}
          onCreate={onCreateCourse}
          onCreado={(id) => { setCursoBiblio(id); setSelectedSyllabusLevel(0); setSelectedModule(null); }}
        />
      )}

      {/* Editar o borrar el curso elegido en la Biblioteca (sólo admin) */}
      {editandoCurso && onUpdateCourse && (
        <EditarCurso
          key={cursoInfo.id}
          curso={cursoInfo}
          existentes={cursos}
          onClose={() => setEditandoCurso(false)}
          onSave={onUpdateCourse}
          onDelete={cursoInfo.id === FINANZAS ? undefined : onDeleteCourse}
          alcance={alcanceDeBorradoDeCurso?.(cursoInfo.id)}
          onBorrado={() => { setCursoBiblio(FINANZAS); setSelectedSyllabusLevel(0); setSelectedModule(null); }}
        />
      )}

      {/* Publicar / reprogramar desde la Biblioteca */}
      {publicando && (
        <PublicarClase
          clase={publicando}
          copias={copiasDe(publicando)}
          onClose={() => setPublicando(null)}
          onPublish={onAssignClass}
        />
      )}

      {/* Class Editor Modal */}
      <AnimatePresence>
        {modalOpen && (
          <ClassModal
            isOpen={modalOpen}
            onClose={() => {
              setModalOpen(false);
              setEditingClass(null);
            }}
            onSave={handleSaveModal}
            initialClass={editingClass}
            associatedSchools={ASSOCIATED_SCHOOLS}
            onAssignClass={onAssignClass}
            curso={cursoInfo}
          />
        )}
      </AnimatePresence>

      {versionesDe && resguardo && (
        <VersionesDeClase
          clase={versionesDe}
          onLeer={() => resguardo.onLeerVersiones(syllabusId(versionesDe.level, versionesDe.module, versionesDe.week, versionesDe.course))}
          onVolver={(v) =>
            Promise.resolve(onSaveClass(
              // Siempre en el mismo lugar que la actual, aunque la versión fuera de antes de moverla.
              { ...v.datos, id: versionesDe.id, isSyllabus: true, school: undefined, level: versionesDe.level, module: versionesDe.module, week: versionesDe.week, course: versionesDe.course },
              { level: versionesDe.level, module: versionesDe.module, week: versionesDe.week },
            ))
          }
          onCerrar={() => setVersionesDe(null)}
        />
      )}

      {/* Vista previa desde la lista: la misma pantalla del alumno, con lo guardado */}
      <AnimatePresence>
        {viendo && (
          <motion.div
            key="vista-previa"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-110 overflow-y-auto bg-[#050508] light:bg-[#f8f8fc]"
          >
            <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 px-3 py-1 bg-violet-500/10 border border-violet-500/30 rounded-full">
                <Eye className="w-3.5 h-3.5 text-violet-400 light:text-violet-600" />
                <span className="text-[10px] font-bold uppercase tracking-wider text-violet-400 light:text-violet-600 font-mono">Vista previa</span>
              </div>
              <span className="text-xs text-gray-400 light:text-neutral-500 italic">Así ven la clase los alumnos. La entrega está desactivada.</span>
            </div>
            <ClassView
              user={{ email: 'vista-previa', name: 'Vista previa', role: 'alumno', initials: 'VP', level: viendo.level }}
              curso={cursos.find((c) => c.id === cursoDe(viendo)) ?? cursoInfo}
              classItem={viendo}
              submissions={[]}
              onBack={() => setViendo(null)}
              onSubmitActivity={() => {}}
              vistaPrevia
              textoVolver="Volver a la lista de clases"
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
