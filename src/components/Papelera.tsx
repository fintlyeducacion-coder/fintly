/**
 * Papelera (panel admin, Biblioteca): lo borrado en los últimos 30 días, con
 * "Restaurar" (ver src/lib/resguardo.ts). Se lee recién al abrirla.
 */
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { DIAS_PAPELERA } from '../lib/resguardo';
import type { GrupoDePapelera } from '../lib/resguardo';

interface Props {
  onLeer: () => Promise<GrupoDePapelera[]>;
  onRestaurar: (grupo: string) => Promise<{ restauradas: number; salteadas: number }>;
}

const NOMBRES: Record<string, [string, string]> = {
  classes: ['clase', 'clases'],
  submissions: ['entrega', 'entregas'],
  respuestas: ['texto de entrega', 'textos de entregas'],
  courses: ['curso', 'cursos'],
  users: ['cuenta (inscripción)', 'cuentas (inscripciones)'],
  students: ['alumno (inscripción)', 'alumnos (inscripciones)'],
};
const detalle = (g: GrupoDePapelera) =>
  Object.entries(g.porColeccion)
    .map(([c, n]) => `${n} ${(NOMBRES[c] ?? [c, c])[n === 1 ? 0 : 1]}`)
    .join(' · ');

const DIA = 24 * 60 * 60 * 1000;
const fecha = (ms: number) =>
  new Date(ms).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }) + ', ' +
  new Date(ms).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

export default function Papelera({ onLeer, onRestaurar }: Props) {
  const [grupos, setGrupos] = useState<GrupoDePapelera[] | null>(null);
  const [cargando, setCargando] = useState(false);
  const [restaurando, setRestaurando] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<{ texto: string; error: boolean } | null>(null);

  const cargar = async () => {
    setCargando(true);
    try {
      setGrupos(await onLeer());
    } catch (e: any) {
      console.error('No se pudo leer la papelera:', e);
      setMensaje({ texto: 'No se pudo leer la papelera: ' + (e?.message || 'sin detalle'), error: true });
    } finally {
      setCargando(false);
    }
  };

  const restaurar = async (g: GrupoDePapelera) => {
    if (!window.confirm(`¿Restaurar "${g.descripcion}"?\n\nVuelve todo a su lugar: ${detalle(g)}.`)) return;
    setRestaurando(g.grupo);
    setMensaje(null);
    try {
      const r = await onRestaurar(g.grupo);
      setMensaje({
        texto: `Restaurado: ${r.restauradas} cosa(s).` +
          (r.salteadas ? ` ${r.salteadas} no se restauraron porque en su lugar ya hay algo nuevo (quedan en la papelera).` : ''),
        error: r.salteadas > 0,
      });
      await cargar();
    } catch (e: any) {
      console.error('No se pudo restaurar:', e);
      setMensaje({ texto: 'No se pudo restaurar: ' + (e?.message || 'sin detalle'), error: true });
    } finally {
      setRestaurando(null);
    }
  };

  const boton = 'px-3 h-8 text-[11px] font-semibold rounded-xl border border-violet-500/25 text-violet-400 light:text-violet-600 hover:bg-violet-500/10 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <details
      className="rounded-2xl border border-white/5 light:border-neutral-200 bg-neutral-900/20 light:bg-neutral-50/60 overflow-hidden group"
      onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open && grupos === null && !cargando) cargar(); }}
    >
      <summary className="px-4 py-3 cursor-pointer text-[11px] font-mono font-bold uppercase tracking-widest text-gray-500 hover:text-gray-300 light:hover:text-neutral-700 transition-colors select-none list-none flex items-center gap-2">
        <ChevronRight className="w-3.5 h-3.5 transition-transform group-open:rotate-90" />
        Papelera{grupos !== null && ` (${grupos.length})`}
      </summary>

      <div className="px-4 pb-4 pt-3 space-y-3 border-t border-white/5 light:border-neutral-200">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-[11px] text-gray-500 leading-relaxed flex-1 min-w-[220px]">
            Lo que se borró (clases, sus copias en los colegios y las entregas) queda acá {DIAS_PAPELERA} días.
            "Restaurar" lo devuelve todo junto a su lugar.
          </p>
          <button onClick={cargar} disabled={cargando} className={boton}>{cargando ? 'Leyendo…' : 'Actualizar'}</button>
        </div>

        {mensaje && (
          <div className={`p-3 rounded-xl border text-[12px] ${mensaje.error
            ? 'bg-amber-500/10 border-amber-500/25 text-amber-300 light:text-amber-700'
            : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300 light:text-emerald-700'}`}>
            {mensaje.texto}
          </div>
        )}

        {grupos !== null && grupos.length === 0 && (
          <p className="text-[12px] text-gray-500">La papelera está vacía.</p>
        )}

        {grupos?.map((g) => {
          const quedan = Math.max(0, Math.ceil((g.borradoEn + DIAS_PAPELERA * DIA - Date.now()) / DIA));
          return (
            <div key={g.grupo} className="p-3 rounded-xl border border-white/5 light:border-neutral-200 bg-black/10 light:bg-white flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[220px]">
                <p className="text-[12px] text-gray-200 light:text-neutral-800 font-semibold">{g.descripcion}</p>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Borrado el {fecha(g.borradoEn)} · {detalle(g)} · se va solo en {quedan} día(s)
                </p>
              </div>
              <button onClick={() => restaurar(g)} disabled={restaurando !== null} className={boton}>
                {restaurando === g.grupo ? 'Restaurando…' : 'Restaurar'}
              </button>
            </div>
          );
        })}
      </div>
    </details>
  );
}
