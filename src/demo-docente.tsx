// DEMO TEMPORAL: muestra el panel docente con datos inventados, sin Firebase. No commitear.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import Background from './components/Background';
import Navbar from './components/Navbar';
import PanelDocente from './components/PanelDocente';
import PanelDirectivo from './components/PanelDirectivo';
import StudentDashboard from './components/StudentDashboard';
import ResumenAdmin from './components/ResumenAdmin';
import { ASSOCIATED_SCHOOLS } from './data';
import { ActivitySubmission, ClassItem, Curso, Student, User } from './types';
import { CURSO_FINANZAS } from './lib/cursos';

const DIA = 86_400_000;
const hoy = new Date();
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const enDias = (n: number, h = 23, m = 59) => { const d = new Date(hoy.getTime() + n * DIA); d.setHours(h, m, 0, 0); return local(d); };
const iso = (n: number, h = 10) => { const d = new Date(hoy.getTime() + n * DIA); d.setHours(h, 15, 0, 0); return new Date(Math.min(d.getTime(), hoy.getTime() - 5 * 3_600_000 - n * 600_000)).toISOString(); };

const ROL = new URLSearchParams(location.search).get('rol') ?? 'docente';
const COLES = ['Northfield Puertos', 'Northfield Nordelta', 'SouthGreek'];
const user: User = { email: 'profe.lucia@demo.com', name: ROL === 'directivo' ? 'Marcelo Ibáñez' : ROL === 'admin' ? 'Ian' : 'Lucía Fernández', role: ROL as User['role'], initials: ROL === 'directivo' ? 'MI' : ROL === 'admin' ? 'IA' : 'LF', school: COLES[0], colegios: COLES };

const TEXTO = `<h2>¿Qué es un presupuesto?</h2><p>Un presupuesto es un plan para tu plata: anotás lo que entra, lo que sale y decidís de antemano en qué la vas a usar. No es para prohibirte cosas, es para que <strong>elijas vos</strong> en vez de llegar a fin de mes preguntándote dónde quedó.</p><h3>Los tres pasos</h3><ol><li>Anotá todo lo que te entra en el mes.</li><li>Separá los gastos fijos de los variables.</li><li>Definí cuánto querés ahorrar antes de gastar.</li></ol><p>En la actividad vas a armar el presupuesto de una semana con tus gastos reales.</p>`;
const TITULOS: [number, number, string, string][] = [
  [1, 1, 'Qué es la plata y para qué sirve', 'Contá con tus palabras tres cosas para las que usaste plata esta semana y explicá si fueron necesidades o deseos.'],
  [1, 2, 'Necesidades y deseos', 'Hacé una lista de 5 cosas que querés comprar y clasificalas en necesidad o deseo. Justificá cada una.'],
  [1, 3, 'Armar tu primer presupuesto', 'Armá el presupuesto de una semana: lo que te entra, lo que gastás y cuánto podés ahorrar. Explicá qué te sorprendió.'],
  [1, 4, 'El ahorro como hábito', '¿Para qué ahorrarías? Elegí una meta, ponele un monto y una fecha, y calculá cuánto tenés que separar por semana.'],
  [2, 1, 'Inflación: por qué todo sube', 'Preguntale a un adulto cuánto costaban tres productos hace 5 años y compará con hoy. ¿Qué conclusión sacás?'],
  [2, 2, 'Cuidar el valor de tu plata', 'Explicá con un ejemplo qué le pasa a tu ahorro si lo guardás en un cajón durante un año con inflación.'],
];
// Fechas: las primeras ya cerraron, una está abierta y la última se abre más adelante.
const fechas: [number, number][] = [[-35, -28], [-28, -21], [-21, -14], [-14, -7], [-6, 2], [6, 13]];

const classes: ClassItem[] = COLES.flatMap((school) => [0, 1].flatMap((level) =>
  TITULOS.map(([module, week, title, actDesc], i) => ({
    id: `${school}-${level}-${module}-${week}`, level, module, week, title, text: TEXTO, school,
    actTitle: `Actividad: ${title.toLowerCase()}`, actDesc,
    unlockAt: enDias(fechas[i][0], 8, 0), deadline: enDias(fechas[i][1]),
    videoId: '',
  })))
);

const NOMBRES = ['Valentina Gómez', 'Mateo Rodríguez', 'Sofía Martínez', 'Benjamín López', 'Catalina Díaz', 'Joaquín Pérez',
  'Martina Sánchez', 'Lautaro Romero', 'Emma Torres', 'Thiago Álvarez', 'Delfina Ruiz', 'Felipe Castro', 'Julieta Morales', 'Bautista Herrera',
  'Lola Giménez', 'Santino Acosta', 'Isabella Medina', 'Tomás Suárez', 'Mía Benítez', 'Lorenzo Flores', 'Renata Rojas', 'Bruno Molina',
  'Olivia Ortiz', 'Ignacio Silva', 'Clara Núñez', 'Francisco Luna', 'Abril Cabrera', 'Valentín Ríos', 'Pilar Vega', 'Agustín Sosa',
  'Camila Paz', 'León Ferrari', 'Zoe Navarro', 'Simón Godoy', 'Ana Quiroga', 'Dante Ramos'];
const students: Student[] = NOMBRES.map((name, i) => ({
  name, email: `${name.split(' ')[0].toLowerCase()}${i}@demo.com`, initials: name.split(' ').map((p) => p[0]).join(''),
  level: i % 3 === 2 ? 1 : 0, progress: 0, total: 0, status: 'ok', school: i < 12 ? COLES[0] : i < 26 ? COLES[1] : COLES[2],
}));

const RESPUESTAS = [
  'Esta semana usé plata para el colectivo, para un alfajor en el recreo y para cargar el celular. El colectivo es una necesidad porque si no, no llego al colegio. El alfajor fue un deseo, la verdad tenía hambre pero podía esperar. La carga del celu es medio y medio.',
  'Me di cuenta de que gasto mucho más en salidas de lo que pensaba. Si separo $2000 por semana antes de gastar, en dos meses llego a las zapatillas.',
  'Mi meta es comprarme una bici de $180.000 para marzo. Faltan 14 semanas así que tengo que separar unos $13.000 por semana, que es mucho, así que voy a vender ropa que no uso.',
];
// Cuántas clases entregó cada alumno (en orden), cuántas están corregidas y si alguna llegó tarde.
const PERFIL0: [number, number, boolean][] = [[5, 4, false], [4, 4, false], [5, 2, false], [3, 3, true], [5, 5, false], [2, 2, false],
  [4, 2, true], [1, 1, false], [5, 3, false], [3, 1, false], [4, 4, false], [0, 0, false], [3, 2, false], [2, 1, true]];
const PERFIL = NOMBRES.map((_, i) => PERFIL0[(i * 5) % PERFIL0.length]);
const NOTAS = ['Excelente', 'Muy bien', 'Bien', 'Puede mejorar'] as const;
const submissions: ActivitySubmission[] = students.flatMap((s, i) => {
  const [cuantas, corregidas, tarde] = PERFIL[i];
  return TITULOS.slice(0, cuantas).map(([module, week], k) => ({
    classLevel: s.level, classModule: module, classWeek: week, studentEmail: s.email!, school: s.school,
    responseText: RESPUESTAS[(i + k) % RESPUESTAS.length],
    submittedAt: iso(fechas[k][1] - (tarde && k === cuantas - 1 && k < 4 ? -2 : 2) + (i % 3) * 0.3, 9 + (i % 8)),
    ...(k < corregidas ? { grade: NOTAS[[0, 1, 1, 2, 0, 1, 3, 2, 1][(i * 2 + k) % 9]], feedback: k % 2 === 0 ? 'Muy buena reflexión, se nota que lo pensaste con tus gastos reales.' : '', correctedBy: user.email, correctedAt: iso(fechas[k][1] + 1) } : {}),
  }));
});

// Otros cursos: IA en dos colegios (la mitad de esos alumnos), Vida adulta todavía sin alumnos.
const CURSOS: Curso[] = [
  CURSO_FINANZAS,
  { id: 'ia', name: 'Inteligencia artificial', desc: 'Usar la IA con criterio.', accent: 'from-blue-600 to-cyan-500' },
  { id: 'vida-adulta', name: 'Vida adulta', desc: 'Trámites, trabajo y vivienda.', accent: 'from-emerald-600 to-teal-500' },
];
const TITULOS_IA = ['Qué es la inteligencia artificial', 'Cómo pedirle bien las cosas', 'Chequear lo que responde', 'La IA y tus datos'];
COLES.slice(0, 2).forEach((school) => TITULOS_IA.forEach((title, k) => classes.push({
  id: `${school}-ia-${k}`, level: 0, module: 1, week: k + 1, title, text: TEXTO, school, course: 'ia',
  actTitle: `Actividad: ${title.toLowerCase()}`, actDesc: 'Probá lo visto en clase con una IA y contá qué te respondió y qué harías distinto.',
  unlockAt: enDias(fechas[k + 2][0], 8, 0), deadline: enDias(fechas[k + 2][1]),
})));
students.forEach((s, i) => {
  if (s.school === COLES[2] || i % 2 === 1) return;
  s.inscripciones = [{ course: 'finanzas', level: s.level }, { course: 'ia', level: 0 }];
  const hechas = [3, 2, 4, 1, 3, 0, 2][i % 7];
  TITULOS_IA.slice(0, hechas).forEach((_, k) => submissions.push({
    classLevel: 0, classModule: 1, classWeek: k + 1, classCourse: 'ia', studentEmail: s.email!, school: s.school,
    responseText: 'Le pedí que me explicara la inflación como si tuviera 10 años y me dio un ejemplo con alfajores. Le tuve que pedir que lo corrigiera porque los precios no eran reales.',
    submittedAt: iso(fechas[k + 2][1] - 1, 11),
    ...(k < hechas - 1 ? { grade: NOTAS[[1, 0, 2, 1, 3][(i + k) % 5]], correctedBy: user.email, correctedAt: iso(fechas[k + 2][1] + 1) } : {}),
  }));
});

function Demo() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => (new URLSearchParams(location.search).get('tema') === 'claro' ? 'light' : 'dark'));
  const [subs, setSubs] = useState(submissions);
  useEffect(() => { document.body.classList.toggle('light', theme === 'light'); }, [theme]);
  return (
    <div className={`min-h-screen font-sans relative flex flex-col antialiased ${theme === 'light' ? 'light text-neutral-800' : 'text-gray-200'}`}>
      <Background theme={theme} />
      <div className="flex-1 flex flex-col relative z-10">
        <Navbar user={user} onLogout={() => {}} onNavigateHome={() => {}} theme={theme} onToggleTheme={() => setTheme(theme === 'light' ? 'dark' : 'light')} classes={classes} onOpenClass={() => {}} />
        <main className="flex-1 w-full">
          {ROL === 'alumno' ? (
            <StudentDashboard user={{ ...students[0], role: 'alumno', email: students[0].email! }} cursos={CURSOS} classes={classes} submissions={subs} onOpenClass={() => {}} />
          ) : ROL === 'directivo' ? (
            <PanelDirectivo cursos={CURSOS} students={students} submissions={subs} classes={classes} user={user} />
          ) : ROL === 'admin' ? (
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
              <ResumenAdmin cursos={CURSOS} students={students} classes={classes} submissions={subs} colegios={ASSOCIATED_SCHOOLS} />
            </div>
          ) : (
            <PanelDocente cursos={CURSOS} students={students} submissions={subs} classes={classes} user={user}
              onSaveSubmission={async (s) => setSubs((a) => a.map((x) => (x.studentEmail === s.studentEmail && x.classModule === s.classModule && x.classWeek === s.classWeek ? s : x)))} />
          )}
        </main>
      </div>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Demo />);
