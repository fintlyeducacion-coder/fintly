/**
 * SelectorMultiple.tsx
 * Una celda que arranca vacía, con todas las opciones adentro para marcar o
 * desmarcar. La usan los niveles de un alumno y los colegios de un docente.
 */
import { Check } from 'lucide-react';

export interface Opcion<T extends string | number> {
  id: T;
  etiqueta: string;
  /** Texto extra al lado (se oculta en modo compacto y en celular). */
  detalle?: string;
}

interface Props<T extends string | number> {
  opciones: Opcion<T>[];
  value: T[];
  onChange: (valor: T[]) => void;
  /** "Elegí uno o más niveles" */
  textoVacio: string;
  /** Singular y plural de lo que se elige: ['nivel', 'niveles']. */
  nombre: [string, string];
  ariaLabel: string;
  compacto?: boolean;
}

export default function SelectorMultiple<T extends string | number>({
  opciones, value, onChange, textoVacio, nombre, ariaLabel, compacto = false,
}: Props<T>) {
  // Se guarda en el orden de las opciones, no en el de los clics.
  const alternar = (id: T) => {
    const nuevo = value.includes(id) ? value.filter((v) => v !== id) : [...value, id];
    onChange(opciones.map((o) => o.id).filter((o) => nuevo.includes(o)));
  };
  const vacio = value.length === 0;

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`rounded-xl border p-1.5 ${
        vacio ? 'border-dashed border-amber-500/40 bg-amber-500/[0.03] light:border-amber-300 light:bg-amber-50/50' : 'border-white/10 bg-black/20 light:border-neutral-200 light:bg-white'
      }`}
    >
      {/* Siempre una línea: si desapareciera al elegir, los botones saltarían de lugar */}
      <p className={`px-1.5 pb-1 text-[11px] ${vacio ? 'text-amber-300 light:text-amber-700' : 'text-slate-400 light:text-neutral-500'}`}>
        {vacio ? textoVacio : `${value.length} ${value.length === 1 ? nombre[0] : nombre[1]} ${value.length === 1 ? 'elegido' : 'elegidos'}`}
      </p>
      <div className="flex flex-wrap gap-1">
        {opciones.map((o) => {
          const activo = value.includes(o.id);
          return (
            <button
              key={String(o.id)}
              type="button"
              role="checkbox"
              aria-checked={activo}
              onClick={() => alternar(o.id)}
              title={o.detalle ? `${o.etiqueta}: ${o.detalle}` : o.etiqueta}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                activo
                  ? 'border-violet-500/60 bg-violet-500/20 text-white light:bg-violet-100 light:border-violet-300 light:text-violet-800'
                  : 'border-white/10 text-slate-400 hover:text-white hover:bg-white/5 light:border-neutral-200 light:text-neutral-600 light:hover:bg-neutral-50 light:hover:text-neutral-900'
              }`}
            >
              <span className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                activo ? 'bg-violet-500 border-violet-500 text-white' : 'border-white/25 light:border-neutral-300'
              }`}>
                {activo && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
              </span>
              {o.etiqueta}
              {!compacto && o.detalle && <span className="font-normal opacity-75 hidden sm:inline">· {o.detalle}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
