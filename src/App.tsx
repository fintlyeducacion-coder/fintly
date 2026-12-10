/**
 * App.tsx
 * Orquestador principal de la plataforma educativa interactiva Fintly Campus
 * Totalmente integrado con Firebase Auth y Firestore Database para persistencia y seguridad
 */

import { useState, useEffect, useRef, useMemo, Suspense } from 'react';
import { flushSync } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { ASSOCIATED_SCHOOLS, SIN_ASIGNAR, COLEGIO_INTERNO } from './data';
import { ClassItem, User, Student, ActivitySubmission, Curso, Inscripcion } from './types';
import { FINANZAS, alcanceDeCurso, cursoDe, idDeCurso, inscripcionesDe, listaDeCursos } from './lib/cursos';
import { colegiosDe, esEquipoDeColegio } from './lib/roles';

// Componentes modulares
import Background from './components/Background';
import Login from './components/Login';
import Navbar from './components/Navbar';
import StudentDashboard from './components/StudentDashboard';
import PantallaDeError from './components/PantallaDeError';
import { perezoso } from './lib/perezoso';
import { useEnLinea } from './lib/conexion';
import { fijarRolParaErrores, registrarError } from './lib/registroErrores';

// Pantallas que se bajan recién cuando hacen falta: el alumno no descarga
// los paneles del equipo ni del admin (ver lib/perezoso.ts).
const ClassView = perezoso(() => import('./components/ClassView'));
const PanelDirectivo = perezoso(() => import('./components/PanelDirectivo'));
const PanelDocente = perezoso(() => import('./components/PanelDocente'));
const AdminPanel = perezoso(() => import('./components/AdminPanel'));

const CARGANDO_PANTALLA = (
  <div className="flex items-center justify-center min-h-[60vh]">
    <span className="relative w-8 h-8" role="status" aria-label="Cargando">
      <span className="absolute inset-0 rounded-full border-2 border-violet-500/15" />
      <span className="absolute inset-0 rounded-full border-2 border-transparent border-t-violet-400 animate-spin-slow" />
    </span>
  </div>
);

// Integración de Firebase
import { db, auth, googleProvider, signInWithPopup, signInWithRedirect, getRedirectResult } from './firebase';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  query,
  where,
  type Query
} from 'firebase/firestore';
import { handleFirestoreError, OperationType } from './firestore-errors';
import { RESPUESTAS, partirEntrega, sinTexto, unirTextos, copiarRespuestas, verificarRespuestas, limpiarTextosViejos, renombrarColegioEnEntregas } from './lib/respuestas';
import type { EntregaGuardada, Respuesta } from './lib/respuestas';
import { borrarErrores, leerErrores } from './lib/errores';
import type { Adjunto } from './lib/adjuntos';
import { borrarSiExisten, guardarClaseConVersion, leerPapelera, leerVersiones, nuevoBorrado, restaurarDePapelera } from './lib/resguardo';
import { syllabusId, assignedId, submissionId, submissionIdExistente, idsHistoricos, entregaEsDeLaClase } from './classKeys';
import { Clock } from 'lucide-react';
import { calcularProgresos, construirRecorrido, sePuedeAbrir } from './lib/recorrido';

// ─── DEV BYPASS ──────────────────────────────────────────────────────────────
// Poner en null para restaurar el login normal
// Con un objeto aca se saltea el login (util para maquetar), PERO Firestore
// rechaza toda lectura/escritura: las reglas exigen sesion real de Firebase Auth.
// Para probar contra la base de verdad, dejarlo en null.
const DEV_BYPASS_USER: User | null = null;
// ─────────────────────────────────────────────────────────────────────────────

// Nota: se eliminó la lista DEMO_EMAILS_TO_DELETE.
// Ocultaba ciertos correos de las listas del panel, lo que hacía que un usuario
// pudiera existir en la base y no aparecer en la interfaz. En un panel de
// administración eso es peor que ver un registro de prueba de más: si sobra
// algún dato viejo, se borra a propósito desde la consola de Firebase.


export default function App() {
  // NUNCA hidratamos el usuario desde localStorage: ese dato lo puede escribir
  // cualquiera desde la consola del navegador. La unica fuente de verdad del rol
  // es Firebase Auth + el documento en Firestore, que resuelve onAuthStateChanged.
  const [currentUser, setCurrentUser] = useState<User | null>(
    DEV_BYPASS_USER ? DEV_BYPASS_USER : null
  );

  const [authInitialized, setAuthInitialized] = useState<boolean>(
    DEV_BYPASS_USER ? true : false
  );
  
  // Ref para tener acceso al valor más actualizado de currentUser en closures asíncronos y listeners
  const currentUserRef = useRef<User | null>(null);
  useEffect(() => {
    currentUserRef.current = currentUser;
    fijarRolParaErrores(currentUser?.role);
  }, [currentUser]);

  const [currentView, setCurrentView] = useState<'login' | 'dashboard' | 'classview' | 'progress' | 'admin' | 'pausado'>(() => {
    if (DEV_BYPASS_USER) {
      if (DEV_BYPASS_USER.role === 'admin') return 'admin';
      if (esEquipoDeColegio(DEV_BYPASS_USER.role)) return 'progress';
      return 'dashboard';
    }
    // Sin bypass arrancamos siempre en login: onAuthStateChanged decide a donde va
    return 'login';
  });

  const [authError, setAuthError] = useState<string>('');
  
  // Estado del tema: modo claro u oscuro (por defecto siempre 'dark' en el primer ingreso)
  const enLinea = useEnLinea();
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const initialized = localStorage.getItem('fc_theme_init_dark_v3');
    if (!initialized) {
      localStorage.setItem('fc_theme_init_dark_v3', 'true');
      localStorage.setItem('fc_theme', 'dark');
      return 'dark';
    }
    return (localStorage.getItem('fc_theme') as 'light' | 'dark') || 'dark';
  });

  // Clases administradas reactivas persistidas en Firestore
  const [classes, setClasses] = useState<ClassItem[]>([]);
  // Alumnos del campus (con su progreso interactivo)
  const [studentsByState, setStudentsByState] = useState<Student[]>([]);
  
  // Entregas de actividades persistidas en Firestore
  const [submissions, setSubmissions] = useState<ActivitySubmission[]>([]);

  // Todos los usuarios registrados (para monitoreo y control de aprobaciones de staff)
  const [allUsers, setAllUsers] = useState<User[]>([]);

  // Cursos creados por el admin. Finanzas no está acá: es el de siempre (lib/cursos.ts).
  const [cursosCreados, setCursosCreados] = useState<Curso[]>([]);
  // Sube cada vez que hay que volver a escuchar los cursos (ver el efecto 3B).
  const [reintentoCursos, setReintentoCursos] = useState(0);
  
  // Clase activa que visualiza el estudiante en detalle
  const [activeClassItem, setActiveClassItem] = useState<ClassItem | null>(null);

  // Clave de reinicio para limpiar estados locales de subpaneles al hacer clic en Fintly logo
  const [homeResetKey, setHomeResetKey] = useState<number>(0);

  // Se elimino la prueba de conexion a Firestore del arranque.
  //
  // Leia 'test/connection' al montar, antes de que hubiera sesion. Las reglas
  // exigen estar autenticado para leer esa coleccion, asi que fallaba siempre
  // y el error se tragaba: ruido permanente en la consola que no diagnosticaba
  // nada. Los errores reales de Firestore ya se reportan donde ocurren.

  // --- 1.b COMPLETAR LOGIN QUE VOLVIÓ POR REDIRECCIÓN ---
  // Si el navegador no soportó el popup, el usuario fue a Google y volvió acá.
  // getRedirectResult recoge esa sesión; onAuthStateChanged hace el resto.
  useEffect(() => {
    if (DEV_BYPASS_USER) return;
    getRedirectResult(auth)
      .then((result) => {
        if (result?.user) {
          console.log('Sesión recuperada por redirección:', result.user.email);
        }
      })
      .catch((e) => {
        console.error('Error al volver de la redirección de Google:', e);
        setAuthError('No se pudo completar el inicio de sesión. Intentá nuevamente.');
      });
  }, []);

  // --- 2. ESCUCHAR CAMBIOS DE AUTHENTICATION ---
  useEffect(() => {
    if (DEV_BYPASS_USER) return; // bypass: skip Firebase auth entirely
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      try {
        if (firebaseUser) {
          const cleanEmail = firebaseUser.email?.toLowerCase() || '';
          
          // Si hay una sesión activa previa con otro correo, limpiar el estado local inmediatamente
          // para desconectar listeners obsoletos antes de realizar consultas de validación async
          if (currentUserRef.current && currentUserRef.current.email.toLowerCase() !== cleanEmail) {
            setCurrentUser(null);
          }
          
          let userProfile: User | null = null;
          try {
            const userSnap = await getDoc(doc(db, 'users', cleanEmail));
            if (userSnap.exists()) {
              userProfile = userSnap.data() as User;
            }
          } catch (e) {
            console.error("Error reading profile from database", e);
            handleFirestoreError(e, OperationType.GET, `users/${cleanEmail}`);
          }

          // Si es el administrador de Fintly Educación o el propietario, se asegura de que tenga rol de admin y se guarda/actualiza de inmediato
          if ((cleanEmail === 'fintlyeducacion@gmail.com' || cleanEmail === 'fargenti01@gmail.com') && (!userProfile || userProfile.role !== 'admin')) {
            userProfile = {
              email: cleanEmail,
              name: firebaseUser.displayName || 'Admin Fintly',
              role: 'admin',
              initials: 'AD',
              school: 'Fintly Campus Virtual'
            };
            try {
              await setDoc(doc(db, 'users', cleanEmail), userProfile);
              console.log(`Auto-created or healed admin profile for ${cleanEmail} directly in Firestore.`);
            } catch (e) {
              console.error("Could not write initial admin profile to Firestore:", e);
              handleFirestoreError(e, OperationType.WRITE, `users/${cleanEmail}`);
            }
          }

          // Si el usuario tiene rol de admin/directivo en Firestore (sea demo o no),
          // eliminamos cualquier registro existente en la colección 'students' para limpiarlo de la lista de alumnos.
          if (userProfile && (userProfile.role === 'admin' || esEquipoDeColegio(userProfile.role))) {
            try {
              const studentDocId = cleanEmail.replace(/[^a-zA-Z0-9_.-]/g, '_');
              const studentDocRef = doc(db, 'students', studentDocId);
              const studentDocSnap = await getDoc(studentDocRef);
              if (studentDocSnap.exists()) {
                await deleteDoc(studentDocRef);
                console.log(`Successfully deleted student record for db admin/directivo user: ${cleanEmail}`);
              }
            } catch (e) {
              console.warn("Could not check/delete student record for admin:", e);
            }
          }

          // Si el usuario no existe en la colección 'users' y no es el administrador de Fintly, verificar si está en 'students' (invitado)
          if (!userProfile) {
            try {
              const studentDocId = cleanEmail.replace(/[^a-zA-Z0-9_.-]/g, '_');
              const studentSnap = await getDoc(doc(db, 'students', studentDocId));
              if (studentSnap.exists()) {
                const stData = studentSnap.data() as Student;
                // Nace 'pausado', no 'alumno'.
                //
                // Esta rama se usa cuando existe el registro en 'students' pero
                // falta el de 'users'. Antes se auto-asignaba 'alumno', y las
                // reglas lo aceptaban: eso era el agujero por el que cualquiera
                // con una cuenta de Google se aprobaba solo, eligiendo colegio.
                // Ahora las reglas sólo dejan nacer 'pausado'; si el alumno ya
                // estaba aprobado, el admin lo vuelve a habilitar con un clic.
                userProfile = {
                  email: cleanEmail,
                  name: stData.name,
                  role: 'pausado',
                  initials: stData.initials || stData.name[0].toUpperCase(),
                  level: stData.level,
                  school: stData.school || SIN_ASIGNAR
                };
                await setDoc(doc(db, 'users', cleanEmail), userProfile);
              }
            } catch (e) {
              // No lanzar error limitante aquí para que el flujo de login no se cuelgue ante restricciones de permisos
              console.warn("Ignored student status read error during initial signup (user may not be a student):", e);
            }
          }

          // Si el usuario no existe en la base de datos (ni users ni students), creamos un perfil 'pausado' (pendiente) para aprobación
          if (!userProfile) {
            userProfile = {
              email: cleanEmail,
              name: firebaseUser.displayName || 'Usuario Nuevo',
              role: 'pausado',
              initials: firebaseUser.displayName 
                ? firebaseUser.displayName.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase() 
                : cleanEmail.slice(0, 2).toUpperCase(),
              school: SIN_ASIGNAR
            };
            try {
              await setDoc(doc(db, 'users', cleanEmail), userProfile);
              console.log(`Auto-created user record for unregistered Google login: ${cleanEmail} with role: 'pausado'`);
            } catch (e) {
              console.error("Could not write 'pausado' profile to Firestore:", e);
              handleFirestoreError(e, OperationType.WRITE, `users/${cleanEmail}`);
            }
          }

          // Buscar si tiene datos actualizados en la colección de alumnos (students) - SOLO para alumnos
          if (userProfile.role === 'alumno') {
            try {
              const studentDocId = cleanEmail.replace(/[^a-zA-Z0-9_.-]/g, '_');
              const studentSnap = await getDoc(doc(db, 'students', studentDocId));
              if (studentSnap.exists()) {
                const stData = studentSnap.data() as Student;
                userProfile.level = stData.level;
                userProfile.school = stData.school;
                userProfile.name = stData.name;
                userProfile.initials = stData.initials || stData.name[0].toUpperCase();
                
                // Marcar como registrado si no lo estaba
                if (!stData.registered) {
                  await setDoc(doc(db, 'students', studentDocId), { registered: true }, { merge: true });
                }
              }
            } catch (e) {
              console.error("Error matching student records:", e);
              handleFirestoreError(e, OperationType.GET, `students/${cleanEmail.replace(/[^a-zA-Z0-9_.-]/g, '_')}`);
            }
          }

          // No guardamos el perfil en localStorage: nada lo lee desde que la
          // sesion se resuelve solo con Firebase Auth. Dejarlo ahi era guardar
          // rol, colegio y nivel en un lugar que cualquiera puede editar.
          setCurrentUser(userProfile);

          // Enrutar al panel correspondiente de forma automática
          if (userProfile.role === 'admin') {
            setCurrentView('admin');
          } else if (esEquipoDeColegio(userProfile.role)) {
            setCurrentView('progress');
          } else if (userProfile.role === 'pausado') {
            setCurrentView('pausado');
          } else {
            setCurrentView('dashboard');
          }
        } else {
          // Sin sesión de Firebase Auth no hay sesión válida: limpiamos cualquier rastro local
          localStorage.removeItem('fintly_logged_user');
          localStorage.removeItem('fintly_login_provider');
          setCurrentUser(null);
          setCurrentView('login');
        }
      } catch (err) {
        console.error("General error in onAuthStateChanged wrapper:", err);
      } finally {
        setAuthInitialized(true);
      }
    });

    return () => unsubscribe();
  }, []);

  // --- 3. ESCUCHAR CLASES REAL-TIME COMPLETAS ---
  useEffect(() => {
    if (!currentUser || !authInitialized) {
      // Sin sesión no queda nada en memoria: la cuenta que entre después en
      // este navegador no ve, ni por un instante, los datos de la anterior.
      setClasses([]);
      return;
    }

    // Una cuenta pendiente de aprobación no accede al contenido.
    if (currentUser.role === 'pausado') {
      setClasses([]);
      return;
    }

    /**
     * Cada rol pide SOLO lo que necesita. Antes se leía la colección entera:
     * con el curso completo publicado a 6 colegios son cientos de documentos que bajaba
     * hasta un alumno que solo usa 32 de ellos.
     *
     * Las clases del syllabus no tienen campo 'school', así que filtrar por
     * colegio ya las excluye sin necesidad de otra condición.
     */
    let classesQuery;

    if (currentUser.role === 'admin') {
      // El admin administra la biblioteca completa y todas las publicaciones.
      classesQuery = collection(db, 'classes');
    } else if (esEquipoDeColegio(currentUser.role)) {
      // Docentes y directivos pueden estar en varios colegios: las clases de todos.
      const suyos = colegiosDe(currentUser);
      if (suyos.length === 0) { setClasses([]); return; }
      classesQuery = query(
        collection(db, 'classes'),
        suyos.length === 1 ? where('school', '==', suyos[0]) : where('school', 'in', suyos.slice(0, 30))
      );
    } else {
      // Alumno: sólo las clases de su colegio Y de los niveles que cursa.
      // Antes bajaba todas las de su colegio (los cuatro niveles de todos los
      // cursos) aunque usara una sola. El curso se separa después en pantalla:
      // las clases viejas de Finanzas no tienen campo 'course' para filtrarlo acá.
      if (!currentUser.school) { setClasses([]); return; }
      const niveles = Array.from(new Set(inscripcionesDe(currentUser).map((i) => i.level))).slice(0, 30);
      classesQuery = query(
        collection(db, 'classes'),
        where('school', '==', currentUser.school),
        niveles.length === 1 ? where('level', '==', niveles[0]) : where('level', 'in', niveles)
      );
    }

    const unsubscribe = onSnapshot(classesQuery, (snapshot) => {
      let loadedClasses: ClassItem[] = [];
      snapshot.forEach((doc) => {
        loadedClasses.push({ id: doc.id, ...doc.data() } as ClassItem);
      });

      // NO sembramos contenido automáticamente.
      //
      // Antes, si esta lectura venía vacía y había un admin conectado, la app
      // publicaba las clases de ejemplo de DEFAULT_CLASSES a los seis colegios
      // reales. Alcanzaba con un hipo de Firestore, un problema de permisos o
      // un instante sin conexión para que apareciera contenido de muestra
      // encima del contenido real de los alumnos.
      //
      // Una colección vacía ahora simplemente muestra el estado vacío, que ya
      // está resuelto en la interfaz e invita a crear la primera clase.
      setClasses(loadedClasses);

    }, (error) => {
      if (auth.currentUser?.email?.toLowerCase() !== currentUserRef.current?.email?.toLowerCase()) {
        console.warn("Ignored Firestore permission error during user transition phase:", error);
        return;
      }
      handleFirestoreError(error, OperationType.GET, 'classes');
    });

    return () => unsubscribe();
  }, [currentUser, authInitialized]);

  // --- 4. ESCUCHAR SUBMISSIONS REAL-TIME (SEGÚN ROL) ---
  useEffect(() => {
    if (!currentUser || !authInitialized) {
      setSubmissions([]);
      return;
    }

    // El docente no baja todo: su panel pide sólo las entregas del colegio y
    // nivel que está mirando (lib/entregasDelNivel.ts).
    if (currentUser.role === 'docente') {
      setSubmissions([]);
      return;
    }

    let submissionsQuery: Query;
    // Sólo el alumno necesita los textos acá (para ver lo que entregó). Admin y
    // directivo cuentan entregas: no bajan textos (ver lib/respuestas.ts).
    let respuestasQuery = null;
    if (currentUser.role === 'admin') {
      submissionsQuery = collection(db, 'submissions');
    } else if (esEquipoDeColegio(currentUser.role)) {
      // Directivos y docentes: sólo las entregas de SUS colegios. La base lo
      // exige (firestore.rules); antes se bajaban las de los seis colegios.
      const suyos = colegiosDe(currentUser).slice(0, 30); // tope de 'in' en Firestore
      if (suyos.length === 0) {
        setSubmissions([]);
        return;
      }
      submissionsQuery = query(collection(db, 'submissions'), where('school', 'in', suyos));
    } else {
      submissionsQuery = query(
        collection(db, 'submissions'),
        where('studentEmail', '==', currentUser.email.toLowerCase())
      );
      respuestasQuery = query(
        collection(db, RESPUESTAS),
        where('studentEmail', '==', currentUser.email.toLowerCase())
      );
    }

    // Entregas y textos llegan por separado; se juntan por id.
    let entregas: { id: string; data: EntregaGuardada }[] = [];
    let textos = new Map<string, Respuesta>();
    const publicar = () => setSubmissions(unirTextos(entregas, textos));

    // Alumno: Firebase muestra la entrega apenas se toca "Entregar", aunque no
    // haya internet. 'pendiente' marca las que todavía no llegaron a la base,
    // y escuchar los cambios de estado avisa cuando llegan.
    const esAlumno = !!respuestasQuery;
    const unsubscribe = onSnapshot(submissionsQuery, { includeMetadataChanges: esAlumno }, (snapshot) => {
      entregas = snapshot.docs.map((d) => {
        const data = d.data() as EntregaGuardada;
        return { id: d.id, data: esAlumno && d.metadata.hasPendingWrites ? { ...data, pendiente: true } : data };
      });
      publicar();
    }, (error) => {
      if (currentUserRef.current?.role !== 'admin' && !esEquipoDeColegio(currentUserRef.current?.role)) {
        console.warn("Ignored collection-level submissions error for non-staff:", error);
        return;
      }
      if (auth.currentUser?.email?.toLowerCase() !== currentUserRef.current?.email?.toLowerCase()) {
        console.warn("Ignored Firestore permission error during user transition phase:", error);
        return;
      }
      handleFirestoreError(error, OperationType.GET, 'submissions');
    });

    const dejarRespuestas = respuestasQuery
      ? onSnapshot(respuestasQuery, (snapshot) => {
          textos = new Map(snapshot.docs.map((d) => [d.id, d.data() as Respuesta]));
          publicar();
        }, (error) => {
          // Sin textos el alumno igual ve qué entregó; se anota y se sigue.
          console.warn('No se pudieron leer las respuestas del alumno:', error);
          registrarError(error, 'firestore list respuestas (alumno)');
        })
      : () => {};

    return () => { unsubscribe(); dejarRespuestas(); };
  }, [currentUser, authInitialized]);

  // --- 3B. ESCUCHAR LOS CURSOS ---
  // Si las reglas todavía no habilitan la colección (o falla la lectura), el
  // campus sigue funcionando con Finanzas solo.
  useEffect(() => {
    if (!currentUser || !authInitialized || currentUser.role === 'pausado') {
      setCursosCreados([]);
      return;
    }
    let reintento: number | undefined;
    const unsubscribe = onSnapshot(
      collection(db, 'courses'),
      (snapshot) => {
        const lista: Curso[] = [];
        snapshot.forEach((d) => lista.push({ ...(d.data() as Curso), id: d.id }));
        setCursosCreados(lista);
      },
      (error) => {
        // Si Firebase rechaza la lectura, deja de escuchar para siempre. Pasa,
        // por ejemplo, si la sesión ya estaba abierta cuando se publicaron las
        // reglas: la lista quedaba vacía hasta recargar la página. Se vuelve a
        // intentar cada 10 segundos (sin borrar lo que ya se tenía).
        console.warn('No se pudieron leer los cursos; se reintenta en 10 s:', error);
        reintento = window.setTimeout(() => setReintentoCursos((n) => n + 1), 10000);
      }
    );
    return () => {
      unsubscribe();
      if (reintento !== undefined) window.clearTimeout(reintento);
    };
  }, [currentUser?.email, currentUser?.role, authInitialized, reintentoCursos]);

  const cursos = useMemo(() => listaDeCursos(cursosCreados), [cursosCreados]);

  // --- 4A. ESCUCHAR EL PROPIO PERFIL EN VIVO ---
  //
  // El rol vive en 'users', y esa colección solo la escuchaban admin y directivos.
  // El alumno leía su rol una única vez, al iniciar sesión. Consecuencia: alguien
  // esperando en la pantalla de "Cuenta en revisión" se quedaba ahí para siempre
  // aunque el admin lo aprobara, hasta que recargara la página por su cuenta.
  //
  // Con este listener, aprobar a un alumno lo hace entrar al instante. Y si le
  // cambian el colegio o el nivel mientras usa la app, se actualiza solo.
  useEffect(() => {
    if (DEV_BYPASS_USER) return;
    if (!currentUser?.email || !authInitialized) return;

    const miEmail = currentUser.email.toLowerCase();
    const miPerfilRef = doc(db, 'users', miEmail);

    const unsubscribe = onSnapshot(
      miPerfilRef,
      (snap) => {
        if (!snap.exists()) return;
        const perfil = snap.data() as User;

        const anterior = currentUserRef.current;
        if (!anterior) return;

        // Solo reaccionamos si cambió algo que importa
        const cambio =
          perfil.role !== anterior.role ||
          perfil.school !== anterior.school ||
          perfil.level !== anterior.level ||
          perfil.name !== anterior.name ||
          // Colegios de docentes/directivos y cursos de alumnos: si el admin los
          // cambia, el panel se actualiza sin recargar.
          JSON.stringify(perfil.colegios ?? []) !== JSON.stringify(anterior.colegios ?? []) ||
          JSON.stringify(perfil.inscripciones ?? []) !== JSON.stringify(anterior.inscripciones ?? []);

        if (!cambio) return;

        setCurrentUser(perfil);

        // Si cambió el rol, hay que llevarlo a la pantalla que le corresponde
        if (perfil.role !== anterior.role) {
          if (perfil.role === 'admin') setCurrentView('admin');
          else if (esEquipoDeColegio(perfil.role)) setCurrentView('progress');
          else if (perfil.role === 'pausado') setCurrentView('pausado');
          else setCurrentView('dashboard');
        }
      },
      (error) => {
        console.warn('No se pudo escuchar el perfil propio:', error);
      }
    );

    return () => unsubscribe();
  }, [currentUser?.email, authInitialized]);

  // --- 4B. ESCUCHAR LA COLECCIÓN DE USUARIOS (SOLO ADMIN) ---
  //
  // Antes esto corría también para los directivos, que se descargaban nombre,
  // correo, rol, nivel y colegio de TODOS los usuarios de TODOS los colegios.
  // Y ni siquiera lo usaban: las aprobaciones viven en el panel de admin, y
  // los paneles de colegio no reciben allUsers. Era exposición pura sin beneficio.
  useEffect(() => {
    if (!currentUser || !authInitialized || currentUser.role !== 'admin') {
      setAllUsers([]);
      return;
    }

    const usersRef = collection(db, 'users');
    const unsubscribe = onSnapshot(usersRef, (snapshot) => {
      const loaded: User[] = [];
      snapshot.forEach((docSnap) => {
        const u = docSnap.data() as User;
        const cleanEmail = u.email?.toLowerCase().trim();
        if (!cleanEmail) return;

        
        // Corrección de visualización inmediata en memoria para consistencia
        if (u.role === 'admin') {
          u.school = COLEGIO_INTERNO;
        } else if (!u.school) {
          // Solo completamos si viene vacío: nunca pisamos un colegio ya asignado
          u.school = SIN_ASIGNAR;
        }

        loaded.push(u);
      });
      setAllUsers(loaded);
    }, (error) => {
      console.warn("Ignored read error on users collection (possible permission or transitional shift):", error);
    });

    return () => unsubscribe();
  }, [currentUser, authInitialized]);

  // --- 5. ESCUCHAR ESTUDIANTES REAL-TIME ---
  useEffect(() => {
    if (!currentUser || !authInitialized) {
      setStudentsByState([]);
      return;
    }

    // SI NO ES STAFF, SOLO ESCUCHAR SU PROPIO REGISTRO DE ALUMNO (EVITA ERROR DE PERMISOS DE COLECCIÓN COMPLETA)
    if (currentUser.role !== 'admin' && !esEquipoDeColegio(currentUser.role)) {
      const studentDocId = currentUser.email.toLowerCase().replace(/[^a-zA-Z0-9_.-]/g, '_');
      const studentDocRef = doc(db, 'students', studentDocId);
      const unsubscribeSelf = onSnapshot(studentDocRef, (snap) => {
        if (snap.exists()) {
          setStudentsByState([snap.data() as Student]);
        } else {
          const userLevel = currentUser.level || 0;
          const userSchool = currentUser.school || SIN_ASIGNAR;
          // Solo las clases publicadas A SU COLEGIO. Antes el filtro incluía
          // "|| !cl.school", que mete las plantillas del syllabus (no tienen
          // colegio) y le inflaba el total con clases que nunca va a ver.
          const availableCount = classes.filter(
            (cl) =>
              cl.level === userLevel &&
              !cl.isSyllabus &&
              cl.school?.toLowerCase() === userSchool.toLowerCase()
          ).length;

          setStudentsByState([{
            name: currentUser.name,
            email: currentUser.email,
            initials: currentUser.initials,
            level: userLevel,
            progress: 0,
            total: availableCount,
            status: 'ok',
            school: userSchool
          }]);
        }
      }, (error) => {
        console.warn("Ignored self student profile read error during transition:", error);
      });
      return () => unsubscribeSelf();
    }

    // El admin ve todos los alumnos; directivos y docentes, sólo los de sus
    // colegios (la base lo exige: ver firestore.rules).
    const colegiosEquipo = colegiosDe(currentUser).slice(0, 30); // tope de 'in' en Firestore
    if (currentUser.role !== 'admin' && colegiosEquipo.length === 0) {
      setStudentsByState([]);
      return;
    }
    const studentsRef = currentUser.role === 'admin'
      ? collection(db, 'students')
      : query(collection(db, 'students'), where('school', 'in', colegiosEquipo));
    const unsubscribe = onSnapshot(studentsRef, (snapshot) => {
      let loaded: Student[] = [];
      snapshot.forEach((sn) => {
        const st = sn.data() as Student;
        const cleanEmail = st.email?.toLowerCase().trim();
        if (!cleanEmail) return;


        // Respetar el colegio asignado o marcarlo como pendiente si no tiene
        if (!st.school) {
          st.school = SIN_ASIGNAR;
        }

        loaded.push(st);
      });
      setStudentsByState(loaded);
    }, (error) => {
      if (currentUserRef.current?.role !== 'admin' && !esEquipoDeColegio(currentUserRef.current?.role)) {
         console.warn("Ignored collection-level students error for non-staff:", error);
         return;
      }
      if (auth.currentUser?.email?.toLowerCase() !== currentUserRef.current?.email?.toLowerCase()) {
        console.warn("Ignored Firestore permission error during user transition phase:", error);
        return;
      }
      handleFirestoreError(error, OperationType.GET, 'students');
    });

    return () => unsubscribe();
  }, [currentUser, authInitialized]);

  // La rutina de "healing" automático fue eliminada.
  //
  // Se ejecutaba en cada login de admin o directivo y borraba, sin confirmación
  // y sin vuelta atrás, cualquier usuario o alumno cuyo nombre fuera "asd" o
  // cuyo correo estuviera en una lista fija dentro del código.
  //
  // Servía para limpiar datos de prueba durante el desarrollo. En una app usada
  // por colegios, borrar registros de alumnos de forma automática y silenciosa
  // es un riesgo que no compensa: cualquier limpieza de datos debe hacerse a
  // propósito desde la consola de Firebase, no como efecto secundario de entrar.

  // Sincronizar el tema activo con la clase del body (con transición suave)
  useEffect(() => {
    localStorage.setItem('fc_theme', theme);
    document.body.classList.add('theme-switching');
    if (theme === 'light') {
      document.body.classList.add('light');
    } else {
      document.body.classList.remove('light');
    }
    const t = setTimeout(() => document.body.classList.remove('theme-switching'), 500);
    return () => clearTimeout(t);
  }, [theme]);

  /**
   * Cambiar claro/oscuro con un fundido de toda la pantalla, no de golpe.
   *
   * Con View Transitions el navegador saca una foto de la pantalla, aplica el
   * tema nuevo y funde una en otra: así también se suavizan los degradés, las
   * partículas del fondo y el contenido de las clases (que CSS solo no anima).
   * Si el navegador no lo tiene, se activa 'theme-switching' ANTES de cambiar
   * el tema, para que las transiciones de colores de index.css lleguen a correr.
   */
  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    const aplicar = () => {
      document.body.classList.toggle('light', next === 'light');
      setTheme(next);
    };
    const reducir = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (!reducir && typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(() => flushSync(aplicar));
      return;
    }
    document.body.classList.add('theme-switching');
    void document.body.offsetWidth; // que el navegador registre la clase antes del cambio de colores
    aplicar();
  };

  /**
   * Avance de cada alumno, calculado en memoria a partir de clases y entregas.
   *
   * Antes cada navegador lo recalculaba y lo escribía en Firestore. El de un
   * directivo sólo tiene las clases de su colegio, así que a los alumnos de
   * los otros colegios les guardaba "0 de 0" encima del valor correcto; el
   * navegador del admin lo volvía a corregir, y así sin fin. Calculado acá no
   * escribe nada y no se puede desincronizar.
   */
  const studentsConProgreso = useMemo(
    () => calcularProgresos(studentsByState, classes, submissions),
    [studentsByState, classes, submissions]
  );

  /**
   * El recorrido del alumno con la misma regla de desbloqueo que su panel.
   * Lo usan la campanita y la apertura de clases: antes la campanita dejaba
   * entrar a clases que el panel mostraba con candado.
   */
  const pasosAlumno = useMemo(() => {
    if (currentUser?.role !== 'alumno') return [];
    // Un recorrido por cada curso que hace, con su nivel en ese curso.
    return inscripcionesDe(currentUser).flatMap(({ course, level }) =>
      construirRecorrido(
        classes.filter((cl) => cursoDe(cl) === course),
        submissions,
        { ...currentUser, level }
      )
    );
  }, [currentUser, classes, submissions]);
  const clasesQuePuedeAbrir = useMemo(
    () => pasosAlumno.filter(sePuedeAbrir).map((p) => p.clase),
    [pasosAlumno]
  );

  // --- MANDAR AL INGRESO DE GOOGLE (REAL) ---
  const handleGoogleLogin = async (): Promise<boolean> => {
    setAuthError('');
    setCurrentUser(null);

    // Errores que significan "este navegador no puede con el popup".
    // Pasan seguido en Safari iOS y en equipos administrados por el colegio.
    const POPUP_NO_DISPONIBLE = [
      'auth/popup-blocked',
      'auth/operation-not-supported-in-this-environment',
      'auth/cancelled-popup-request',
      'auth/web-storage-unsupported',
    ];

    try {
      await signInWithPopup(auth, googleProvider);
      return true;
    } catch (e: any) {
      // El usuario cerró el popup a propósito: no es un error que haya que mostrar.
      if (e?.code === 'auth/popup-closed-by-user') return false;

      if (POPUP_NO_DISPONIBLE.includes(e?.code)) {
        // Segundo intento por redirección: se va a Google y vuelve.
        // getRedirectResult (más abajo) completa el login al volver.
        try {
          await signInWithRedirect(auth, googleProvider);
          return true;
        } catch (redirErr) {
          console.error('Google Sign-In por redirección también falló:', redirErr);
        }
      }

      console.error('Google Sign-In failed:', e);

      // Al alumno se le dice algo que pueda accionar. El detalle tecnico va a
      // la consola, que es donde sirve. Antes se le mostraba en pantalla cosas
      // como "agrega localhost en Firebase Console", que no es para el y ademas
      // expone como esta armado el sistema por dentro.
      const codigo = e?.code || 'sin-codigo';

      const PROBLEMA_DE_RED = codigo === 'auth/network-request-failed';
      const MENSAJE = PROBLEMA_DE_RED
        ? 'No pudimos conectarnos. Revisá tu conexión y probá de nuevo.'
        : 'No pudimos iniciar sesión. Probá de nuevo en un momento; si sigue fallando, avisale a tu profe.';

      console.error('Detalle para el equipo — codigo de Firebase Auth:', codigo, e);
      setAuthError(MENSAJE);
      return false;
    }
  };

  // Logout real de Firebase Auth
  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch (e) {
      console.error("SignOut auth error:", e);
    }
    // Limpiamos las claves historicas por si quedaron de una version anterior
    localStorage.removeItem('fintly_logged_user');
    localStorage.removeItem('fintly_login_provider');
    setCurrentUser(null);
    setCurrentView('login');
    setActiveClassItem(null);
  };

  // Navegar a la pantalla principal según el rol actual
  const handleNavigateHome = () => {
    setActiveClassItem(null);
    setHomeResetKey((prev) => prev + 1);
    if (!currentUser) return;
    if (currentUser.role === 'admin') {
      setCurrentView('admin');
    } else if (esEquipoDeColegio(currentUser.role)) {
      setCurrentView('progress');
    } else {
      setCurrentView('dashboard');
    }
  };

  /**
   * Abrir la vista detallada de una clase.
   *
   * El módulo es OBLIGATORIO. Sin él, buscar por nivel y semana encuentra
   * cuatro clases distintas (la "clase 1" existe en los módulos 1, 2, 3 y 4)
   * y devuelve la primera. El alumno tocaba una clase y se le abría otra,
   * y después entregaba ahí, porque la entrega usa activeClassItem.
   */
  const handleOpenClass = (level: number, module: number | undefined, week: number, course?: string) => {
    // Misma clase = mismo curso y mismo módulo: la "clase 1" existe en todos.
    const mismoModulo = (cl: ClassItem) =>
      (cl.module ?? 1) === (module ?? 1) && cursoDe(cl) === (course || FINANZAS);

    if (currentUser?.role === 'alumno') {
      const paso = pasosAlumno.find(
        (p) => p.clase.level === level && p.clase.week === week && mismoModulo(p.clase)
      );
      if (!paso || !sePuedeAbrir(paso)) {
        console.warn('Clase todavía bloqueada para este alumno', { level, module, week });
        return;
      }
    }

    let targetClass: ClassItem | undefined;

    if (currentUser && currentUser.role === 'alumno') {
      // Priorizar la clase publicada al colegio del alumno (no la plantilla)
      targetClass = classes.find(
        (cl) =>
          cl.level === level &&
          cl.week === week &&
          mismoModulo(cl) &&
          cl.school?.toLowerCase() === currentUser.school?.toLowerCase() &&
          !cl.isSyllabus
      );
    }

    if (!targetClass) {
      targetClass = classes.find(
        (cl) => cl.level === level && cl.week === week && mismoModulo(cl) && !cl.isSyllabus
      );
    }
    if (!targetClass) {
      targetClass = classes.find(
        (cl) => cl.level === level && cl.week === week && mismoModulo(cl)
      );
    }

    if (targetClass) {
      setActiveClassItem(targetClass);
      setCurrentView('classview');
    } else {
      // Que no quede en silencio: si no está, algo se desincronizó
      console.warn('No se encontró la clase', { level, module, week });
    }
  };

  // Mandar una actividad de desafío semanal a Firestore
  const handleSubmitActivity = async (responseText: string, adjuntos: Adjunto[] = []) => {
    if (!currentUser || !activeClassItem) return;

    const newSubmission: ActivitySubmission = {
      classLevel: activeClassItem.level,
      classModule: activeClassItem.module ?? 1,
      classWeek: activeClassItem.week,
      classCourse: activeClassItem.course,
      studentEmail: currentUser.email.toLowerCase(),
      // El colegio queda grabado en la entrega para poder aislarla por
      // institución, tanto al consultarla como en las reglas de seguridad.
      school: activeClassItem.school || currentUser.school,
      responseText: responseText.trim(),
      submittedAt: new Date().toISOString(),
      // Archivos y links: van con el texto, en 'respuestas' (partirEntrega).
      ...(adjuntos.length ? { adjuntos } : {}),
    };

    try {
      const docId = submissionId(currentUser.email, activeClassItem.level, activeClassItem.module, activeClassItem.week, activeClassItem.course);
      // La entrega (liviana) y su texto (en 'respuestas') van en el MISMO lote:
      // o se guardan las dos o ninguna. La entrega se guarda entera (sin merge):
      // si era vieja y tenía el texto adentro, deja de tenerlo.
      const { liviana, respuesta } = partirEntrega(newSubmission);
      const lote = writeBatch(db);
      lote.set(doc(db, 'submissions', docId), liviana);
      lote.set(doc(db, RESPUESTAS, docId), respuesta);
      await lote.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'submissions');
      // Propagamos: quien llama TIENE que saber que la entrega no llegó,
      // para no festejar ni borrar el borrador del alumno.
      throw error;
    }
  };

  // Crear o guardar cambios de una clase en Firestore (Admin)
  const handleSaveClass = async (classItem: ClassItem, oldKey?: { level: number; module?: number; week: number }) => {
    try {
      const docId = classItem.isSyllabus 
        ? syllabusId(classItem.level, classItem.module, classItem.week, classItem.course)
        : assignedId(classItem.school || '', classItem.level, classItem.module, classItem.week, classItem.course);

      const idsViejos: string[] = [];
      if (oldKey && (oldKey.level !== classItem.level || oldKey.module !== classItem.module || oldKey.week !== classItem.week)) {
        idsViejos.push(classItem.isSyllabus
          ? syllabusId(oldKey.level, oldKey.module, oldKey.week, classItem.course)
          : assignedId(classItem.school || '', oldKey.level, oldKey.module, oldKey.week, classItem.course));
      }

      // Si estaba guardada con un ID de la versión vieja (sin módulo), se borra
      // esa copia: si no, editar una clase vieja la dejaba duplicada.
      const { id: idAnterior, ...datos } = classItem;
      if (idAnterior) idsViejos.push(idAnterior);

      // Lo que había antes queda en 'versiones' (se puede volver atrás).
      await guardarClaseConVersion(db, docId, datos, 'editada', idsViejos);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'classes');
      throw error; // que lo vea quien llamó, para poder avisarle al usuario
    }
  };

  // Subir / publicar una clase a múltiples colegios con fechas dinámicas en Firestore (Admin)
  const handleAssignClass = async (sourceClass: ClassItem, schools: string[], unlockAt: string, deadline: string) => {
    try {
      for (const schoolName of schools) {
        const docId = assignedId(schoolName, sourceClass.level, sourceClass.module, sourceClass.week, sourceClass.course);
        const assignedItem: ClassItem = {
          ...sourceClass,
          isSyllabus: false,
          school: schoolName,
          unlockAt,
          deadline
        };
        delete assignedItem.id;
        // Volver a publicar pisa la copia del colegio: la anterior queda en 'versiones'.
        await guardarClaseConVersion(db, docId, assignedItem, `publicada de nuevo en ${schoolName}`);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'classes');
      throw error; // que lo vea quien llamó, para poder avisarle al usuario
    }
  };

  // Borrar una clase en Firestore (Admin)
  const handleDeleteClass = async (
    level: number,
    week: number,
    school?: string,
    id?: string,
    module?: number,
    course?: string
  ) => {
    const curso = course || FINANZAS;
    try {
      // Nada se borra de verdad: todo va a la papelera (30 días) y se puede
      // restaurar junto desde el panel admin.
      const plantilla = classes.find((c) => c.isSyllabus && c.level === level && c.week === week && (c.module ?? 1) === (module ?? 1) && cursoDe(c) === curso);
      const nombre = plantilla?.title || classes.find((c) => c.id === id)?.title || 'sin título';
      const donde = `Nivel ${level} · Módulo ${module ?? 1} · Clase ${week}${curso !== FINANZAS ? ` · ${curso}` : ''}`;
      const borrado = nuevoBorrado(
        db,
        school ? `Clase "${nombre}" (${donde}) en ${school}` : `Clase "${nombre}" (${donde}) de la Biblioteca, con sus copias en los colegios`,
      );
      const idsDeClases: string[] = [];

      // 1. Por ID exacto si lo tenemos
      if (id) idsDeClases.push(id);

      // 2. El ID actual (con módulo)
      idsDeClases.push(school
        ? assignedId(school, level, module, week, course)
        : syllabusId(level, module, week, course));

      // 3. Variantes históricas sin módulo, para limpiar lo que quedó de antes
      // Sólo al borrar una clase del módulo 1: para otro módulo, se llevaría
      // puesta la clase vieja del mismo número, que es del módulo 1.
      // Los IDs viejos son todos de Finanzas.
      if ((module ?? 1) === 1 && curso === FINANZAS) {
        idsDeClases.push(...idsHistoricos(school, level, week));
      }

      // 3b. Si borramos la plantilla de la Biblioteca, se van también sus copias
      // publicadas en cada colegio. Antes quedaban huérfanas: la clase desaparecía
      // del panel pero los alumnos la seguían viendo.
      if (!school) {
        const copias = classes.filter(
          (c) =>
            !c.isSyllabus &&
            c.level === level &&
            c.week === week &&
            (c.module ?? 1) === (module ?? 1) &&
            cursoDe(c) === curso
        );
        for (const copia of copias) {
          idsDeClases.push(copia.id || assignedId(copia.school || '', copia.level, copia.module, copia.week, copia.course));
        }
      }
      await borrarSiExisten(db, borrado, 'classes', idsDeClases);

      // 4. Las entregas de esa clase
      const entregasDeLaClase = submissions.filter((sub) => {
        // Mismo criterio que el cartel de confirmación del panel: si no
        // coinciden, se anuncia una cantidad de entregas y se borra otra. Y una
        // entrega sin módulo cuenta como del 1, así que borrar la clase 1 del
        // módulo 3 ya no se lleva puesta una entrega histórica del módulo 1.
        if (!entregaEsDeLaClase(sub, { level, module, week, course })) return false;

        if (school) {
          const alumno = studentsByState.find(
            st => st.email?.toLowerCase() === sub.studentEmail.toLowerCase()
          );
          return alumno?.school?.toLowerCase() === school.toLowerCase();
        }
        return true;
      });
      const idsDeEntregas = entregasDeLaClase.map((sub) =>
        submissionIdExistente(sub.studentEmail, sub.classLevel, sub.classModule, sub.classWeek, sub.classCourse));
      await borrarSiExisten(db, borrado, 'submissions', idsDeEntregas);
      // Su texto, mismo id. Si no existe (entrega vieja), no pasa nada.
      await borrarSiExisten(db, borrado, RESPUESTAS, idsDeEntregas);

      await borrado.confirmar();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'classes');
      throw error; // que el panel avise: antes fallaba en silencio
    }
  };

  // Se eliminaron handleSaveStudent y handleDeleteStudent.
  //
  // Eran codigo inalcanzable: las props onSaveStudent/onDeleteStudent se
  // sacaron del panel cuando las altas pasaron a resolverse por aprobacion.
  // Adentro quedaba el mail de invitacion, que mandaba al alumno a /?register
  // a "configurar su clave" — una pantalla y un sistema de contrasenas que
  // ya no existen. Reactivarlo sin leerlo le habria mandado a los chicos un
  // enlace muerto. Si se retoma la invitacion por mail, se escribe de nuevo
  // contra el flujo actual.

  /**
   * Rellenar el campo 'school' en las entregas que no lo tienen.
   *
   * Las entregas anteriores a octubre de 2026 se guardaron sin colegio, porque
   * el campo no existía. Mientras falte, no se pueden aislar por institución:
   * ni la consulta ni las reglas de seguridad tienen por dónde agarrarlas.
   *
   * El colegio se deduce del registro del alumno que la entregó. Si el alumno
   * ya no existe, la entrega se deja como está y se informa aparte, para que
   * se decida a mano qué hacer con ella.
   */
  const handleBackfillSubmissionSchools = async () => {
    const resumen = { actualizadas: 0, yaTenian: 0, sinAlumno: 0 };

    // Mapa correo -> colegio, armado desde la colección de alumnos
    const alumnosSnap = await getDocs(collection(db, 'students'));
    const colegioPorCorreo = new Map<string, string>();
    alumnosSnap.forEach((d) => {
      const st = d.data() as Student;
      const correo = st.email?.toLowerCase().trim();
      if (correo && st.school) colegioPorCorreo.set(correo, st.school);
    });

    const entregasSnap = await getDocs(collection(db, 'submissions'));
    for (const d of entregasSnap.docs) {
      const sub = d.data() as ActivitySubmission;

      if (sub.school) {
        resumen.yaTenian++;
        continue;
      }

      const colegio = colegioPorCorreo.get(sub.studentEmail?.toLowerCase().trim() || '');
      if (!colegio) {
        resumen.sinAlumno++;
        continue;
      }

      await setDoc(doc(db, 'submissions', d.id), { school: colegio }, { merge: true });
      resumen.actualizadas++;
    }

    console.log('Relleno de colegio en entregas:', resumen);
    return resumen;
  };

  /**
   * Renombrar un colegio en toda la base.
   *
   * El nombre del colegio no es solo una etiqueta: es la clave que vincula
   * clases con alumnos, y además forma parte del ID de los documentos de
   * clase publicados. Cambiarlo solo en la lista del código dejaría a los
   * alumnos apuntando a un colegio inexistente.
   *
   * Esta función hace la migración completa:
   *   1. Crea cada clase publicada con el ID nuevo y borra la vieja
   *   2. Actualiza el campo school en users y en students
   *   3. Y en las entregas y sus textos (submissions y respuestas)
   *
   * Devuelve un resumen de lo que tocó, para poder mostrarlo.
   */
  const handleRenameSchool = async (nombreViejo: string, nombreNuevo: string) => {
    const resumen = { clases: 0, usuarios: 0, alumnos: 0, entregas: 0, textos: 0 };

    // 1. Clases publicadas a ese colegio
    const clasesSnap = await getDocs(collection(db, 'classes'));
    for (const d of clasesSnap.docs) {
      const cl = d.data() as ClassItem;
      if (cl.school !== nombreViejo) continue;

      const nuevoId = assignedId(nombreNuevo, cl.level, cl.module, cl.week, cl.course);
      await setDoc(doc(db, 'classes', nuevoId), { ...cl, school: nombreNuevo });
      if (d.id !== nuevoId) {
        await deleteDoc(doc(db, 'classes', d.id));
      }
      resumen.clases++;
    }

    // 2. Usuarios
    const usersSnap = await getDocs(collection(db, 'users'));
    for (const d of usersSnap.docs) {
      const u = d.data() as User;
      // Docentes y directivos pueden tener el colegio en su lista de varios.
      const enLista = u.colegios?.includes(nombreViejo) ?? false;
      if (u.school !== nombreViejo && !enLista) continue;
      await setDoc(
        doc(db, 'users', d.id),
        {
          ...(u.school === nombreViejo ? { school: nombreNuevo } : {}),
          ...(enLista ? { colegios: Array.from(new Set(u.colegios!.map((c) => (c === nombreViejo ? nombreNuevo : c)))) } : {}),
        },
        { merge: true }
      );
      resumen.usuarios++;
    }

    // 3. Alumnos
    const studentsSnap = await getDocs(collection(db, 'students'));
    for (const d of studentsSnap.docs) {
      const st = d.data() as Student;
      if (st.school !== nombreViejo) continue;
      await setDoc(doc(db, 'students', d.id), { school: nombreNuevo }, { merge: true });
      resumen.alumnos++;
    }

    // 4. Entregas y sus textos (si no, el docente deja de verlas).
    Object.assign(resumen, await renombrarColegioEnEntregas(db, nombreViejo, nombreNuevo));

    console.log('Colegio renombrado:', nombreViejo, '->', nombreNuevo, resumen);
    return resumen;
  };

  // Aprobar un usuario con rol 'pausado' y asignarle un rol y curso formal.
  // También cambia el rol de una cuenta ya habilitada ('pausado' = quitarle el acceso).
  const handleApproveUser = async (
    email: string,
    targetRole: 'alumno' | 'directivo' | 'docente' | 'admin' | 'pausado',
    level?: number,
    school?: string,
    /** Cursos que hace el alumno, cada uno con su nivel. */
    inscripciones?: Inscripcion[],
    /** Colegios de un docente o directivo (uno o más). */
    colegios?: string[]
  ) => {
    try {
      const cleanEmail = email.toLowerCase().trim();
      const userRef = doc(db, 'users', cleanEmail);
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists()) {
        console.warn(`User by email ${cleanEmail} not found`);
        return;
      }
      const existingData = userSnap.data() as User;
      let finalSchool = school || existingData.school || SIN_ASIGNAR;
      if (targetRole === 'admin') {
        finalSchool = 'Fintly Campus Virtual';
      } else if (esEquipoDeColegio(targetRole)) {
        finalSchool = colegios?.[0] || school || existingData.school || SIN_ASIGNAR;
      } else if (targetRole === 'alumno') {
        finalSchool = school || existingData.school || SIN_ASIGNAR;
      }

      // `level` sigue siendo el nivel en Finanzas (lo usan las cuentas de
      // antes de los cursos); la lista completa va en `inscripciones`.
      const nivelFinanzas = inscripciones?.find((i) => i.course === FINANZAS)?.level;
      // La lista de colegios es sólo para docentes y directivos.
      const { colegios: _colegiosViejos, ...sinColegios } = existingData;
      const updatedUser: User = {
        ...sinColegios,
        ...(esEquipoDeColegio(targetRole) && colegios && colegios.length > 0 ? { colegios } : {}),
        role: targetRole,
        level: nivelFinanzas ?? (level !== undefined ? level : (existingData.level || 0)),
        school: finalSchool,
        ...(targetRole === 'alumno' && inscripciones ? { inscripciones } : {}),
      };

      await setDoc(userRef, updatedUser);
      console.log(`Successfully approved user ${cleanEmail} to role ${targetRole} for school ${finalSchool}`);

      // Si deja de ser alumno, se borra su ficha de alumno: si no, seguiría
      // contando en las métricas y en el panel del docente. Sus entregas
      // quedan, y si vuelve a ser alumno la ficha se arma de nuevo.
      if (targetRole !== 'alumno' && existingData.role === 'alumno') {
        const studentDocId = cleanEmail.replace(/[^a-zA-Z0-9_.-]/g, '_');
        await deleteDoc(doc(db, 'students', studentDocId)).catch((err) =>
          console.warn('No se pudo borrar la ficha de alumno al cambiar el rol:', err)
        );
      }

      // Si es aprobado como alumno, asegurarse de que exista su registro en la colección 'students'
      if (targetRole === 'alumno') {
        const studentDocId = cleanEmail.replace(/[^a-zA-Z0-9_.-]/g, '_');
        const studentDocRef = doc(db, 'students', studentDocId);
        const studentSnap = await getDoc(studentDocRef);

        const assignedLevel = updatedUser.level || 0;
        // Solo las clases publicadas a SU colegio. Incluir las plantillas del
        // syllabus (que no tienen colegio) le daba un total inflado de arranque.
        const availableClassesCount = classes.filter(
          (cl) =>
            cl.level === assignedLevel &&
            !cl.isSyllabus &&
            cl.school?.toLowerCase() === finalSchool.toLowerCase()
        ).length;

        const studentRecord: Student = {
          name: updatedUser.name,
          email: cleanEmail,
          initials: updatedUser.initials || updatedUser.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase(),
          level: assignedLevel,
          school: finalSchool,
          progress: studentSnap.exists() ? (studentSnap.data() as Student).progress : 0,
          total: studentSnap.exists() ? (studentSnap.data() as Student).total : (availableClassesCount || 32),
          status: studentSnap.exists() ? (studentSnap.data() as Student).status : 'ok',
          registered: true,
          ...(updatedUser.inscripciones ? { inscripciones: updatedUser.inscripciones } : {}),
        };
        await setDoc(studentDocRef, studentRecord);
        console.log(`Created/updated student record for approved user:`, studentRecord);
      }
    } catch (e) {
      console.error("Error approving user role:", e);
      handleFirestoreError(e, OperationType.WRITE, `users/${email}`);
      throw e;
    }
  };

  /** Crear un curso nuevo. Devuelve su identificador. */
  const handleCreateCourse = async (datos: { name: string; desc: string; accent: string }) => {
    const id = idDeCurso(datos.name);
    if (!id) throw new Error('El nombre del curso no puede quedar vacío.');
    if (cursos.some((c) => c.id === id)) throw new Error('Ya existe un curso con ese nombre.');
    const curso: Curso = {
      id,
      name: datos.name.trim(),
      desc: datos.desc.trim(),
      accent: datos.accent,
      createdAt: new Date().toISOString(),
    };
    try {
      await setDoc(doc(db, 'courses', id), curso);
      // Se muestra ya, sin esperar a que la lista en vivo lo traiga.
      setCursosCreados((actuales) => [...actuales.filter((c) => c.id !== id), curso]);
      setReintentoCursos((n) => n + 1);
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `courses/${id}`);
      throw e;
    }
    return id;
  };

  /**
   * Guardar los datos de un curso: nombre, descripción, color, y los nombres
   * de sus niveles y módulos. Vale también para Finanzas: lo que se le cambie
   * queda en un documento 'courses/finanzas' que se combina con sus valores
   * de siempre. El identificador del curso no cambia nunca.
   */
  const handleUpdateCourse = async (curso: Curso) => {
    try {
      // Se guarda entero (sin merge): así un nombre de módulo borrado se borra
      // de verdad. JSON quita los campos vacíos (undefined), que Firestore rechaza.
      const datos = JSON.parse(JSON.stringify({ ...curso, updatedAt: new Date().toISOString() }));
      await setDoc(doc(db, 'courses', curso.id), datos);
      setCursosCreados((actuales) => [...actuales.filter((c) => c.id !== curso.id), curso]);
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `courses/${curso.id}`);
      throw e;
    }
  };

  /**
   * Borrar un curso con todo lo suyo: sus clases (plantillas y copias
   * publicadas), las entregas de los alumnos, y la inscripción de cada alumno
   * en ese curso. Finanzas no se puede borrar.
   *
   * Va en lotes: si algo falla a mitad de camino, lo que no se llegó a borrar
   * queda como estaba y se puede volver a intentar.
   */
  const handleDeleteCourse = async (id: string) => {
    if (id === FINANZAS) throw new Error('Finanzas no se puede borrar.');

    // Nada se borra de verdad: todo va a la papelera (30 días) y se restaura junto.
    const nombreCurso = cursos.find((c) => c.id === id)?.name || id;
    const borrado = nuevoBorrado(db, `Curso "${nombreCurso}", con sus clases y entregas`);

    try {
      // Se busca en la base y no en lo cargado en pantalla, para no dejar nada suelto.
      const [clasesSnap, entregasSnap, usuariosSnap, alumnosSnap, cursoSnap] = await Promise.all([
        getDocs(query(collection(db, 'classes'), where('course', '==', id))),
        getDocs(query(collection(db, 'submissions'), where('classCourse', '==', id))),
        getDocs(collection(db, 'users')),
        getDocs(collection(db, 'students')),
        getDoc(doc(db, 'courses', id)),
      ]);
      clasesSnap.forEach((d) => borrado.borrar('classes', d.id, d.data()));
      entregasSnap.forEach((d) => borrado.borrar('submissions', d.id, d.data()));
      // Su texto, mismo id.
      await borrarSiExisten(db, borrado, RESPUESTAS, entregasSnap.docs.map((d) => d.id));
      // Sacar el curso de cada alumno que lo cursaba (en 'users' y en 'students').
      for (const [coleccion, snap] of [['users', usuariosSnap], ['students', alumnosSnap]] as const) {
        snap.forEach((d) => {
          const insc = (d.data() as { inscripciones?: Inscripcion[] }).inscripciones;
          if (!insc?.some((i) => i.course === id)) return;
          const restantes = insc.filter((i) => i.course !== id);
          borrado.cambiar(coleccion, d.id, { inscripciones: insc }, { inscripciones: restantes });
        });
      }
      // El curso en sí, al final: si algo falló antes, todavía se ve y se puede reintentar.
      if (cursoSnap.exists()) borrado.borrar('courses', id, cursoSnap.data());
    } catch (e) {
      handleFirestoreError(e, OperationType.LIST, `courses/${id}`);
      throw e;
    }

    try {
      await borrado.confirmar();
      setCursosCreados((actuales) => actuales.filter((c) => c.id !== id));
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, `courses/${id}`);
      throw e;
    }
  };

  /** Lo que se pierde al borrar un curso, para mostrarlo antes de confirmar. */
  const alcanceDeBorradoDeCurso = (id: string) =>
    alcanceDeCurso(id, { classes, submissions, usuarios: allUsers });

  // Declinar / Eliminar un registro de usuario en 'users'
  const handleDeleteUser = async (email: string) => {
    try {
      const cleanEmail = email.toLowerCase().trim();
      await deleteDoc(doc(db, 'users', cleanEmail));
      // También su registro de alumno: si no, seguía figurando en las listas
      // del colegio y en los números del panel. Sus entregas se conservan.
      await deleteDoc(doc(db, 'students', cleanEmail.replace(/[^a-zA-Z0-9_.-]/g, '_')));
      console.log(`Successfully deleted user record for ${cleanEmail}`);
    } catch (e) {
      console.error("Error deleting user:", e);
      handleFirestoreError(e, OperationType.DELETE, `users/${email}`);
      throw e;
    }
  };

  // Guardar corrección cualitativa y comentario técnico en Firestore (Docentes)
  const handleSaveSubmission = async (submission: ActivitySubmission) => {
    try {
      const docId = submissionIdExistente(submission.studentEmail, submission.classLevel, submission.classModule, submission.classWeek, submission.classCourse);
      // Sin el texto: el docente sólo cambia nota y devolución (ver sinTexto).
      await setDoc(doc(db, 'submissions', docId), sinTexto(submission), { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'submissions');
      throw error; // el profe tiene que enterarse si la corrección no se guardó
    }
  };

  return (
    <div className={`min-h-screen text-gray-200 font-sans relative flex flex-col antialiased selection:bg-violet-600/35 selection:text-white transition-colors duration-200 ${theme === 'light' ? 'light text-neutral-800' : 'text-gray-200'}`}>
      {/* Fondo Canvas Fluido Interactivo de Fintly */}
      <Background theme={theme} />

      {/* Orbes Líquidos Orgánicos Flotantes de Fondo Decorativos */}
      <div className="absolute inset-0 h-full w-full overflow-hidden pointer-events-none z-0">
        <div className="absolute top-[20%] left-[-10%] w-[45vw] h-[45vw] rounded-full bg-gradient-to-tr from-violet-600/15 via-indigo-500/10 to-transparent blur-3xl liquid-blob" style={{ animationDelay: '0s' }} />
        <div className="absolute top-[60%] right-[-15%] w-[50vw] h-[50vw] rounded-full bg-gradient-to-br from-violet-600/12 via-indigo-600/8 to-transparent blur-3xl liquid-blob" style={{ animationDelay: '-4s' }} />
        <div className="absolute bottom-[10%] left-[25%] w-[35vw] h-[35vw] rounded-full bg-gradient-to-r from-violet-600/10 via-sky-500/8 to-transparent blur-3xl liquid-blob" style={{ animationDelay: '-8s' }} />
      </div>

      {/* Contenedor Principal Reactivo */}
      <div className="flex-1 flex flex-col relative z-10">
        
        {/* Renderizado de NavBar solo si el usuario inició sesión */}
        {currentUser && (
          <Navbar
            user={currentUser}
            onLogout={handleLogout}
            onNavigateHome={handleNavigateHome}
            theme={theme}
            onToggleTheme={toggleTheme}
            classes={currentUser.role === 'alumno' ? clasesQuePuedeAbrir : classes}
            onOpenClass={handleOpenClass}
          />
        )}

        {!enLinea && (
          <div
            role="status"
            className="sticky top-0 z-40 mx-auto mt-2 w-fit max-w-[92vw] rounded-full border border-amber-500/30 bg-amber-500/15 light:bg-amber-50 px-4 py-1.5 text-center text-xs font-medium text-amber-200 light:text-amber-800 backdrop-blur"
          >
            Sin conexión a internet. Lo que escribas queda guardado en este dispositivo.
          </div>
        )}

        {/* Pantallas del Campus Virtual con transiciones finas de animador */}
        <main className="flex-1 w-full">
          {/*
            Hasta que Firebase confirme quien sos no mostramos NINGUNA vista con
            rol: el panel se pintaba a partir de localStorage, que es editable.

            Esta espera va FUERA del AnimatePresence a proposito. Adentro, con
            mode="wait", quedaba trabada: la pantalla de carga terminaba su
            animacion de salida, se quedaba en el DOM con opacidad 0, y la vista
            siguiente no llegaba a montarse nunca. Ese modo maneja un hijo por
            vez y aca convivia con las cinco vistas condicionales.
          */}
          {!authInitialized ? (
            <div className="flex flex-col items-center justify-center min-h-[70vh] gap-4">
              <span className="relative w-10 h-10">
                <span className="absolute inset-0 rounded-full border-2 border-violet-500/15" />
                <span className="absolute inset-0 rounded-full border-2 border-transparent border-t-violet-400 animate-spin-slow" />
              </span>
              <span className="text-xs text-slate-400 light:text-slate-600 font-mono tracking-wide">
                Verificando sesión…
              </span>
            </div>
          ) : (
          <PantallaDeError>
          <AnimatePresence mode="wait">
            {currentView === 'login' && (
              <motion.div
                key="login-screen"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
              >
                <Login onGoogleLogin={handleGoogleLogin} externalError={authError} />
              </motion.div>
            )}

            {currentView === 'dashboard' && currentUser && (
              <motion.div
                key="dashboard-screen"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.4, ease: 'easeOut' }}
              >
                <StudentDashboard
                  user={currentUser}
                  cursos={cursos}
                  classes={classes}
                  submissions={submissions}
                  onOpenClass={handleOpenClass}
                />
              </motion.div>
            )}

            {currentView === 'classview' && currentUser && activeClassItem && (
              <motion.div
                key="classview-screen"
                initial={{ opacity: 0, scale: 0.99 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.99 }}
                transition={{ duration: 0.35 }}
              >
                <Suspense fallback={CARGANDO_PANTALLA}>
                <ClassView
                  user={currentUser}
                  curso={cursos.find((c) => c.id === cursoDe(activeClassItem))}
                  classItem={activeClassItem}
                  submissions={submissions}
                  // Docentes y directivos llegan acá desde la campanita: vuelven a su
                  // panel y ven la clase sin poder entregar (no son alumnos).
                  onBack={currentUser.role === 'alumno' ? () => setCurrentView('dashboard') : handleNavigateHome}
                  onSubmitActivity={handleSubmitActivity}
                  vistaPrevia={currentUser.role !== 'alumno'}
                  textoVolver={currentUser.role === 'alumno' ? undefined : 'Volver a mi panel'}
                />
                </Suspense>
              </motion.div>
            )}

            {currentView === 'pausado' && currentUser && (
              <motion.div
                key="paused-screen"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                className="flex items-center justify-center min-h-[80vh] px-4"
              >
                <div className="relative max-w-sm w-full">
                  {/* Outer glow */}
                  <div className="absolute -inset-px rounded-[24px] bg-gradient-to-br from-amber-500/15 via-transparent to-orange-500/10 blur-[2px] pointer-events-none" />
                  <div className="relative bg-[#0a0a1a]/90 light:bg-white border border-white/10 light:border-neutral-200 rounded-[22px] p-8 shadow-2xl space-y-6 text-center backdrop-blur-xl">
                    {/* Icon */}
                    <div className="relative mx-auto w-16 h-16">
                      <div className="absolute inset-0 rounded-full bg-amber-500/15 animate-ping-slow" />
                      <div className="relative w-16 h-16 rounded-full bg-amber-500/12 border border-amber-500/20 flex items-center justify-center">
                        <Clock className="w-7 h-7 text-amber-400" />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h2 className="font-display text-xl font-bold text-white light:text-neutral-900 tracking-tight">
                        Cuenta en revisión
                      </h2>
                      <p className="text-gray-400 light:text-neutral-500 text-sm leading-relaxed">
                        Tu cuenta está registrada, pero todavía no fue habilitada.
                      </p>
                    </div>

                    <div className="p-4 bg-amber-500/6 light:bg-amber-50 rounded-xl border border-amber-500/12 light:border-amber-200/60 text-xs text-amber-300 light:text-amber-800 leading-relaxed text-left flex items-start gap-2.5">
                      <span className="mt-0.5 text-amber-400">💬</span>
                      <span>Avisale a tu docente o al equipo de Fintly: cuando habiliten tu cuenta y te asignen tu colegio, vas a poder entrar.</span>
                    </div>

                    <div className="py-2.5 px-3 bg-white/3 light:bg-neutral-50 rounded-lg border border-white/5 light:border-neutral-200">
                      <span className="text-[10px] text-gray-500 font-mono block">Cuenta registrada como</span>
                      <span className="text-xs text-gray-300 light:text-neutral-700 font-mono font-semibold">{currentUser.email}</span>
                    </div>

                    <button
                      onClick={handleLogout}
                      className="w-full py-2.5 bg-white/[0.04] hover:bg-white/[0.08] light:bg-neutral-100 light:hover:bg-neutral-200 border border-white/8 light:border-neutral-200 text-gray-400 hover:text-white light:text-neutral-600 rounded-xl text-xs font-semibold cursor-pointer transition-all"
                    >
                      Cerrar sesión
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {currentView === 'progress' && currentUser && (
              <motion.div
                key={`progress-screen-${homeResetKey}`}
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.4 }}
              >
                {/* Docente: seguimiento y corrección. Directivo: métricas generales, sin corregir. */}
                <Suspense fallback={CARGANDO_PANTALLA}>
                {currentUser.role === 'docente' ? (
                  <PanelDocente
                    students={studentsByState}
                    cursos={cursos}
                    classes={classes}
                    user={currentUser}
                    onSaveSubmission={handleSaveSubmission}
                  />
                ) : (
                  <PanelDirectivo
                    students={studentsByState}
                    cursos={cursos}
                    submissions={submissions}
                    classes={classes}
                    user={currentUser}
                  />
                )}
                </Suspense>
              </motion.div>
            )}

            {currentView === 'admin' && currentUser && (
              <motion.div
                key={`admin-screen-${homeResetKey}`}
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.4 }}
              >
                <Suspense fallback={CARGANDO_PANTALLA}>
                <AdminPanel
                  classes={classes}
                  students={studentsConProgreso}
                  submissions={submissions}
                  allUsers={allUsers}
                  cursos={cursos}
                  onCreateCourse={handleCreateCourse}
                  onUpdateCourse={handleUpdateCourse}
                  onDeleteCourse={handleDeleteCourse}
                  alcanceDeBorradoDeCurso={alcanceDeBorradoDeCurso}
                  onSaveClass={handleSaveClass}
                  onDeleteClass={handleDeleteClass}
                  onAssignClass={handleAssignClass}
                  onApproveUser={handleApproveUser}
                  onRenameSchool={handleRenameSchool}
                  onBackfillSubmissionSchools={handleBackfillSubmissionSchools}
                  resguardo={{
                    onLeerPapelera: () => leerPapelera(db),
                    onRestaurar: (grupo) => restaurarDePapelera(db, grupo),
                    onLeerVersiones: (claseId) => leerVersiones(db, claseId),
                  }}
                  erroresDelCampus={{ onLeer: () => leerErrores(db), onBorrar: (ids) => borrarErrores(db, ids) }}
                  mudanzaDeRespuestas={{
                    onCopiar: () => copiarRespuestas(db),
                    onVerificar: () => verificarRespuestas(db),
                    onLimpiar: () => limpiarTextosViejos(db),
                  }}
                  onDeleteUser={handleDeleteUser}
                />
                </Suspense>
              </motion.div>
            )}
          </AnimatePresence>
          </PantallaDeError>
          )}
        </main>
      </div>
    </div>
  );
}

