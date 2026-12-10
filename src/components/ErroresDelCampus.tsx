/**
 * Errores del campus (panel admin): lo que falló en el navegador de alumnos,
 * docentes y directivos (ver src/lib/registroErrores.ts y src/lib/errores.ts).
 *
 * Se lee recién al abrir la sección y con "Actualizar": entrar al panel no
 * gasta lecturas. Los iguales se agrupan. "Ya lo vi" borra ese grupo.
 */
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { agruparErrores, MAXIMO_A_LEER } from '../lib/errores';
import type { ErrorRegistrado, GrupoDeErrores } from '../lib/errores';

interface Props {
  onLeer: () => Promise<{ errores: ErrorRegistrado[]; hayMas: boolean }>;
  onBorrar: (ids: string[]) => Promise<void>;
}

const cuandoFue = (ms: number) => {
  const d = new Date(ms);
  return `${d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}`;
};

export default function ErroresDelCampus({ onLeer, onBorrar }: Props) {
  const [grupos, setGrupos] = useState<GrupoDeErrores[] | null>(null);
  const [hayMas, setHayMas] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [borrando, setBorrando] = useState<string | null>(null);
  const [problema, setProblema] = useState<string | null>(null);

  const cargar = async () => {
    setCargando(true);
    setProblema(null);
    try {
      const r = await onLeer();
      setGrupos(agruparErrores(r.errores));
      setHayMas(r.hayMas);
    } catch (e: any) {
      console.error('No se pudieron leer los errores:', e);
      setProblema('No se pudieron leer los errores: ' + (e?.message || 'sin detalle'));
    } finally {
      setCargando(false);
    }
  };

  const yaLoVi = async (g: GrupoDeErrores) => {
    setBorrando(g.clave);
    setProblema(null);
    try {
      await onBorrar(g.ids);
      setGrupos((actuales) => actuales?.filter((x) => x.clave !== g.clave) ?? null);
    } catch (e: any) {
      console.error('No se pudo borrar el grupo de errores:', e);
      setProblema('No se pudo borrar: ' + (e?.message || 'sin detalle'));
    } finally {
      setBorrando(null);
    }
  };

  const total = grupos?.reduce((n, g) => n + g.veces, 0) ?? 0;
  const boton = 'px-3 h-8 text-[11px] font-semibold rounded-xl border border-violet-500/25 text-violet-400 light:text-violet-600 hover:bg-violet-500/10 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <details
      className="rounded-2xl border border-white/5 light:border-neutral-200 bg-neutral-900/20 light:bg-neutral-50/60 overflow-hidden group"
      onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open && grupos === null && !cargando) cargar(); }}
    >
      <summary className="px-4 py-3 cursor-pointer text-[11px] font-mono font-bold uppercase tracking-widest text-gray-500 hover:text-gray-300 light:hover:text-neutral-700 transition-colors select-none list-none flex items-center gap-2">
        <ChevronRight className="w-3.5 h-3.5 transition-transform group-open:rotate-90" />
        Errores del campus{grupos !== null && ` (${total})`}
      </summary>

      <div className="px-4 pb-4 pt-3 space-y-3 border-t border-white/5 light:border-neutral-200">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-[11px] text-gray-500 leading-relaxed flex-1 min-w-[220px]">
            Lo que falló en el navegador de alumnos, docentes y directivos, sin correos. Los iguales van juntos.
            "Ya lo vi" los borra.
          </p>
          <button onClick={cargar} disabled={cargando} className={boton}>
            {cargando ? 'Leyendo…' : 'Actualizar'}
          </button>
        </div>

        {problema && (
          <div className="p-3 rounded-xl border text-[12px] bg-rose-500/10 border-rose-500/25 text-rose-300 light:text-rose-700">{problema}</div>
        )}

        {grupos !== null && grupos.length === 0 && !problema && (
          <div className="p-3 rounded-xl border text-[12px] bg-emerald-500/10 border-emerald-500/25 text-emerald-300 light:text-emerald-700">
            No hay errores anotados.
          </div>
        )}

        {hayMas && (
          <p className="text-[11px] text-amber-400 light:text-amber-600">
            Se muestran los {MAXIMO_A_LEER} más nuevos. Cuando borres estos, "Actualizar" trae los siguientes.
          </p>
        )}

        {grupos?.map((g) => (
          <div key={g.clave} className="p-3 rounded-xl border border-white/5 light:border-neutral-200 bg-black/10 light:bg-white space-y-1.5">
            <div className="flex items-start gap-3">
              <p className="flex-1 text-[12px] text-gray-200 light:text-neutral-800 font-mono break-words">{g.mensaje || '(sin mensaje)'}</p>
              <span className="shrink-0 text-[11px] font-bold text-rose-400 light:text-rose-600">{g.veces}×</span>
            </div>
            <p className="text-[11px] text-gray-500 leading-relaxed">
              <b>Dónde:</b> {g.donde || '—'} · <b>Última:</b> {cuandoFue(g.ultima)}
              {g.veces > 1 && <> · <b>Primera:</b> {cuandoFue(g.primera)}</>}
              <br />
              <b>Rol:</b> {g.roles.join(', ')} · <b>Versión:</b> {g.versiones.join(', ')} · <b>Dispositivo:</b> {g.dispositivos.join(', ')}
            </p>
            <button onClick={() => yaLoVi(g)} disabled={borrando !== null} className={boton}>
              {borrando === g.clave ? 'Borrando…' : 'Ya lo vi'}
            </button>
          </div>
        ))}
      </div>
    </details>
  );
}
