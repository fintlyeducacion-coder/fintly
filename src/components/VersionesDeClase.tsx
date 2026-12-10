/**
 * Versiones anteriores de una clase de la Biblioteca (ver src/lib/resguardo.ts).
 * Se leen al abrir esta ventana. "Volver a esta versión" la guarda como la
 * actual, y la actual queda a su vez como versión: nunca se pierde nada.
 */
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { ClassItem } from '../types';
import { DIAS_VERSIONES, queCambio } from '../lib/resguardo';
import type { Version } from '../lib/resguardo';

interface Props {
  clase: ClassItem;
  onLeer: () => Promise<Version[]>;
  onVolver: (v: Version) => Promise<void>;
  onCerrar: () => void;
}

const fecha = (ms: number) =>
  !ms ? 'recién' :
  new Date(ms).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' }) + ', ' +
  new Date(ms).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

export default function VersionesDeClase({ clase, onLeer, onVolver, onCerrar }: Props) {
  const [versiones, setVersiones] = useState<Version[] | null>(null);
  const [problema, setProblema] = useState<string | null>(null);
  const [volviendo, setVolviendo] = useState<string | null>(null);

  useEffect(() => {
    onLeer().then(setVersiones).catch((e) => {
      console.error('No se pudieron leer las versiones:', e);
      setProblema('No se pudieron leer las versiones: ' + (e?.message || 'sin detalle'));
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const volver = async (v: Version) => {
    if (!window.confirm(`¿Volver a la versión del ${fecha(v.guardadoEn)}?\n\nLa que está ahora queda guardada como versión, así que se puede deshacer.`)) return;
    setVolviendo(v.id);
    setProblema(null);
    try {
      await onVolver(v);
      onCerrar();
    } catch (e: any) {
      console.error('No se pudo volver a la versión:', e);
      setProblema('No se pudo volver a esa versión: ' + (e?.message || 'sin detalle'));
      setVolviendo(null);
    }
  };

  const boton = 'px-3 h-8 text-[11px] font-semibold rounded-xl border border-violet-500/25 text-violet-400 light:text-violet-600 hover:bg-violet-500/10 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0';

  return (
    <div className="fixed inset-0 z-110 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={onCerrar}>
      <div
        role="dialog"
        aria-label="Versiones anteriores de la clase"
        className="w-full max-w-xl max-h-[85vh] overflow-y-auto rounded-2xl border border-white/10 light:border-neutral-200 bg-[#0f0e1f] light:bg-white p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <h3 className="font-display font-bold text-white light:text-neutral-900">Versiones anteriores</h3>
            <p className="text-[12px] text-gray-400 light:text-neutral-500 mt-0.5">
              {clase.title || 'Clase sin título'} · se guardan {DIAS_VERSIONES / 30} meses
            </p>
          </div>
          <button onClick={onCerrar} className="p-1.5 rounded-lg text-gray-400 hover:bg-white/5 cursor-pointer" aria-label="Cerrar">
            <X className="w-4 h-4" />
          </button>
        </div>

        {problema && (
          <div className="p-3 rounded-xl border text-[12px] bg-rose-500/10 border-rose-500/25 text-rose-300 light:text-rose-700">{problema}</div>
        )}
        {versiones === null && !problema && <p className="text-[12px] text-gray-500">Leyendo…</p>}
        {versiones?.length === 0 && (
          <p className="text-[12px] text-gray-500">Todavía no hay versiones anteriores: aparecen desde la próxima vez que se edite o se vuelva a publicar.</p>
        )}

        {versiones?.map((v) => {
          const cambios = queCambio(v.datos, clase);
          return (
            <div key={v.id} className="p-3 rounded-xl border border-white/5 light:border-neutral-200 bg-black/10 light:bg-neutral-50 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-[12px] text-gray-200 light:text-neutral-800 font-semibold">{fecha(v.guardadoEn)}</p>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  {v.motivo}{v.datos.title && v.datos.title !== clase.title ? ` · "${v.datos.title}"` : ''}
                  <br />
                  {cambios.length ? `Distinto de la actual en: ${cambios.join(', ')}` : 'Igual a la actual'}
                </p>
              </div>
              <button onClick={() => volver(v)} disabled={volviendo !== null || cambios.length === 0} className={boton}>
                {volviendo === v.id ? 'Volviendo…' : 'Volver a esta'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
