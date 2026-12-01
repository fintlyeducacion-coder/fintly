/**
 * SelectorColegio.tsx
 * Botón "Colegios" que al tocarlo despliega los colegios de la cuenta (o todos,
 * para el admin). Lo usan los paneles de admin, directivo y docente cuando hay
 * más de un colegio para elegir. Con uno solo no hace falta mostrarlo.
 */
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, School } from 'lucide-react';

interface Props {
  colegios: string[];
  /** Colegio elegido. null = todos (sólo si hay opción "todos"). */
  valor: string | null;
  onCambio: (colegio: string | null) => void;
  /** Texto de la opción que muestra todos juntos ("Todos mis colegios"). Sin texto, no hay esa opción. */
  todos?: string;
  /** Colegios que todavía no tienen alumnos: se marcan en la lista. */
  sinAlumnos?: string[];
}

export default function SelectorColegio({ colegios, valor, onCambio, todos, sinAlumnos = [] }: Props) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla); };
  }, [abierto]);

  const opciones: (string | null)[] = todos ? [null, ...colegios] : colegios;
  const elegir = (c: string | null) => { onCambio(c); setAbierto(false); };

  return (
    <div ref={caja} className="relative inline-block max-w-full">
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-haspopup="listbox"
        aria-expanded={abierto}
        className={`inline-flex items-center gap-2.5 max-w-full pl-3 pr-2.5 py-2 rounded-xl border text-left cursor-pointer transition-colors ${
          abierto
            ? 'border-violet-500/50 bg-violet-500/10 light:bg-violet-50 light:border-violet-300'
            : 'border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.07] light:bg-white light:border-slate-200 light:hover:bg-slate-50'
        }`}
      >
        <School className="w-4 h-4 shrink-0 text-violet-300 light:text-violet-600" />
        <span className="min-w-0">
          <span className="block text-[11px] leading-tight text-slate-400 light:text-slate-500">Colegios · {colegios.length}</span>
          <span className="block text-[13px] font-semibold leading-tight text-white light:text-slate-900 truncate">{valor ?? todos}</span>
        </span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${abierto ? 'rotate-180' : ''}`} />
      </button>

      <AnimatePresence>
        {abierto && (
          <motion.ul
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            role="listbox"
            aria-label="Colegios"
            className="absolute left-0 top-full mt-2 z-40 min-w-[240px] max-w-[calc(100vw-32px)] max-h-[60vh] overflow-y-auto p-1.5 rounded-2xl border border-white/[0.08] light:border-slate-200 bg-[#121027] light:bg-white shadow-2xl shadow-black/40 light:shadow-slate-300/50"
          >
            {opciones.map((c, i) => {
              const activo = c === valor;
              return (
                <li key={c ?? '__todos__'}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={activo}
                    onClick={() => elegir(c)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13px] text-left cursor-pointer transition-colors ${
                      activo
                        ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-semibold'
                        : 'text-slate-300 light:text-slate-700 hover:bg-white/[0.05] light:hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex-1 truncate">{c ?? todos}</span>
                    {c !== null && sinAlumnos.includes(c) && (
                      <span className={`shrink-0 text-[11px] ${activo ? 'text-white/75' : 'text-slate-500'}`}>Sin alumnos</span>
                    )}
                    {activo && <Check className="w-4 h-4 shrink-0" />}
                  </button>
                  {c === null && i === 0 && <div className="my-1 h-px bg-white/[0.06] light:bg-slate-200" />}
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
