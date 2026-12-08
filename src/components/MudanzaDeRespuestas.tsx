/**
 * Mudanza de los textos de las entregas a la colección 'respuestas'
 * (ver src/lib/respuestas.ts). Tres pasos separados, en orden:
 * copiar (no borra nada), verificar (no escribe nada) y limpiar.
 *
 * "Limpiar" sólo se habilita después de una verificación sin faltantes ni
 * diferencias en esta misma visita, y pide confirmación.
 */
import { useState } from 'react';
import type { InformeDeVerificacion } from '../lib/respuestas';

interface Props {
  onCopiar: () => Promise<{ copiadas: number; yaEstaban: number }>;
  onVerificar: () => Promise<InformeDeVerificacion>;
  onLimpiar: () => Promise<{ limpiadas: number; salteadas: string[] }>;
}

type Paso = 'copiar' | 'verificar' | 'limpiar';

const muestra = (ids: string[]) => (ids.length ? ` (${ids.slice(0, 5).join(', ')}${ids.length > 5 ? '…' : ''})` : '');

export default function MudanzaDeRespuestas({ onCopiar, onVerificar, onLimpiar }: Props) {
  const [enCurso, setEnCurso] = useState<Paso | null>(null);
  const [mensaje, setMensaje] = useState<{ texto: string; error: boolean } | null>(null);
  const [verificadoOk, setVerificadoOk] = useState(false);

  const correr = async (paso: Paso, fn: () => Promise<string>) => {
    setEnCurso(paso);
    setMensaje(null);
    try {
      setMensaje({ texto: await fn(), error: false });
    } catch (e: any) {
      console.error(`Falló "${paso}" en la mudanza de respuestas:`, e);
      setMensaje({ texto: 'Error: ' + (e?.message || 'no se pudo completar'), error: true });
    } finally {
      setEnCurso(null);
    }
  };

  const copiar = () => correr('copiar', async () => {
    setVerificadoOk(false);
    const r = await onCopiar();
    return `Copiadas ${r.copiadas} · ya estaban copiadas ${r.yaEstaban}. No se borró nada. Ahora: Verificar.`;
  });

  const verificar = () => correr('verificar', async () => {
    const r = await onVerificar();
    const ok = r.faltan.length === 0 && r.distintas.length === 0;
    setVerificadoOk(ok && r.conTexto > 0);
    const partes = [
      `${r.entregas} entregas`,
      `${r.conTexto} con el texto adentro`,
      `${r.copiadas} copiadas idénticas`,
      `${r.faltan.length} sin copiar${muestra(r.faltan)}`,
      `${r.distintas.length} distintas${muestra(r.distintas)}`,
    ];
    if (r.sinTextoEnNingunLado.length) partes.push(`${r.sinTextoEnNingunLado.length} sin texto en ningún lado${muestra(r.sinTextoEnNingunLado)}`);
    const cierre = ok
      ? (r.conTexto > 0 ? ' — Todo coincide: se puede limpiar.' : ' — No queda nada por mudar.')
      : ' — NO limpiar: corré "Copiar" de nuevo y volvé a verificar.';
    if (!ok) throw new Error(partes.join(' · ') + cierre);
    return partes.join(' · ') + cierre;
  });

  const limpiar = () => {
    const seguro = window.confirm(
      'Se va a sacar el texto de adentro de cada entrega que ya tiene su copia idéntica en "respuestas".\n\n' +
      'Cada entrega se vuelve a comparar justo antes de tocarla. Si se arrepienten, se recupera desde el backup.\n\n¿Seguimos?',
    );
    if (!seguro) return;
    return correr('limpiar', async () => {
      setVerificadoOk(false);
      const r = await onLimpiar();
      return `Limpiadas ${r.limpiadas}` +
        (r.salteadas.length ? ` · salteadas ${r.salteadas.length}${muestra(r.salteadas)} (cambiaron en el medio: copiar y verificar de nuevo)` : '') +
        '. Verificá otra vez para confirmar.';
    });
  };

  const boton = 'px-4 h-9 text-xs font-semibold rounded-xl border border-violet-500/25 text-violet-400 light:text-violet-600 hover:bg-violet-500/10 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div className="pt-3 mt-1 border-t border-white/5 light:border-neutral-200 space-y-2.5">
      <p className="text-[11px] text-gray-500 leading-relaxed max-w-2xl">
        Mudanza de los textos de las entregas a su propia colección, para que los paneles que sólo
        cuentan entregas no los bajen. Tres pasos, en orden: <b>Copiar</b> (no borra nada, se puede
        repetir), <b>Verificar</b> (compara una por una, no escribe nada) y <b>Limpiar</b> (saca el
        texto de las entregas ya copiadas; se habilita sólo después de una verificación perfecta).
      </p>

      <div className="flex flex-wrap gap-2">
        <button onClick={copiar} disabled={!!enCurso} className={boton}>
          {enCurso === 'copiar' ? 'Copiando…' : '1. Copiar'}
        </button>
        <button onClick={verificar} disabled={!!enCurso} className={boton}>
          {enCurso === 'verificar' ? 'Verificando…' : '2. Verificar'}
        </button>
        <button onClick={limpiar} disabled={!!enCurso || !verificadoOk} className={boton}>
          {enCurso === 'limpiar' ? 'Limpiando…' : '3. Limpiar'}
        </button>
      </div>

      {mensaje && (
        <div className={`p-3 rounded-xl border text-[12px] ${
          mensaje.error
            ? 'bg-rose-500/10 border-rose-500/25 text-rose-300 light:text-rose-700'
            : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300 light:text-emerald-700'
        }`}>
          {mensaje.texto}
        </div>
      )}
    </div>
  );
}
