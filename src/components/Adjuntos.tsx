/**
 * Adjuntos de una entrega (ver src/lib/adjuntos.ts).
 *  · EditorDeAdjuntos: el alumno adjunta archivos y pega links antes de entregar.
 *  · ListaDeAdjuntos: lo adjuntado, para abrir (alumno ya entregado y docente).
 */
import { useRef, useState } from 'react';
import { FileText, Image as ImageIcon, Link2, Paperclip, X } from 'lucide-react';
import {
  EXTENSIONES, MAX_ARCHIVOS, MAX_LINKS, esArchivoNuestro, esLinkSeguro, linkCorto, normalizarLink, problemaDelArchivo, tamanoLegible,
} from '../lib/adjuntos';
import type { Adjunto } from '../lib/adjuntos';

const iconoDe = (a: Adjunto) => (a.tipo === 'link' ? Link2 : a.mime.startsWith('image/') ? ImageIcon : FileText);

/** Lo adjuntado, como botones que abren cada cosa en otra pestaña. */
export function ListaDeAdjuntos({ adjuntos }: { adjuntos?: Adjunto[] }) {
  const lista = (adjuntos ?? [])
    .filter((a) => esLinkSeguro(a.url))
    // Un "archivo" que no viene de nuestro Storage se muestra como link.
    .map((a): Adjunto => (a.tipo === 'archivo' && !esArchivoNuestro(a.url) ? { tipo: 'link', url: a.url } : a));
  if (!lista.length) return null;
  return (
    <ul className="flex flex-col gap-1.5">
      {lista.map((a, i) => {
        const Icono = iconoDe(a);
        return (
          <li key={i}>
            <a
              href={a.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl border border-white/[0.08] light:border-slate-200 bg-white/[0.03] light:bg-white hover:bg-white/[0.06] light:hover:bg-slate-50 text-[13px] text-slate-200 light:text-slate-700 transition-colors"
            >
              <Icono className="w-4 h-4 text-violet-400 shrink-0" />
              <span className="truncate flex-1">{a.tipo === 'link' ? linkCorto(a.url) : a.nombre}</span>
              {a.tipo === 'archivo' && <span className="text-[11px] text-slate-500 font-mono shrink-0">{tamanoLegible(a.tamano)}</span>}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

interface EditorProps {
  adjuntos: Adjunto[];
  onCambiar: (nuevos: Adjunto[]) => void;
  /** Sube un archivo y devuelve el adjunto (o tira error). */
  onSubir: (archivo: File, onProgreso: (p: number) => void) => Promise<Adjunto>;
  deshabilitado?: boolean;
  /** Sin internet no se puede subir (los links sí se pueden agregar). */
  enLinea: boolean;
  /** Avisa si hay subidas en curso (para no entregar a medias). */
  onSubiendo: (n: number) => void;
}

export function EditorDeAdjuntos({ adjuntos, onCambiar, onSubir, deshabilitado, enLinea, onSubiendo }: EditorProps) {
  const selector = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState<{ nombre: string; progreso: number }[]>([]);
  const [problema, setProblema] = useState<string | null>(null);
  const [escribiendoLink, setEscribiendoLink] = useState(false);
  const [link, setLink] = useState('');
  // Lo último aplicado, para que dos subidas a la vez no se pisen la lista.
  const actuales = useRef(adjuntos);
  actuales.current = adjuntos;

  const archivos = adjuntos.filter((a) => a.tipo === 'archivo').length;
  const links = adjuntos.filter((a) => a.tipo === 'link').length;

  const elegir = async (lista: FileList | null) => {
    setProblema(null);
    if (!lista?.length) return;
    if (!enLinea) { setProblema('Sin internet no se pueden subir archivos. Probá cuando vuelva la conexión.'); return; }
    let cuantos = archivos + subiendo.length;
    const aceptados: File[] = [];
    for (const f of Array.from(lista)) {
      const p = problemaDelArchivo(f, cuantos);
      if (p) { setProblema(p); continue; }
      aceptados.push(f);
      cuantos++;
    }
    if (!aceptados.length) return;
    setSubiendo((s) => { const n = [...s, ...aceptados.map((f) => ({ nombre: f.name, progreso: 0 }))]; onSubiendo(n.length); return n; });
    await Promise.all(aceptados.map(async (f) => {
      try {
        const adj = await onSubir(f, (p) => setSubiendo((s) => s.map((x) => (x.nombre === f.name ? { ...x, progreso: p } : x))));
        onCambiar([...actuales.current, adj]);
      } catch (e) {
        console.error('No se pudo subir el archivo:', e);
        setProblema(`No se pudo subir "${f.name}". Revisá la conexión y probá de nuevo.`);
      } finally {
        setSubiendo((s) => { const n = s.filter((x) => x.nombre !== f.name); onSubiendo(n.length); return n; });
      }
    }));
  };

  const agregarLink = () => {
    const url = normalizarLink(link);
    if (!url) { setProblema('Ese link no parece válido. Copialo entero desde el navegador.'); return; }
    if (adjuntos.some((a) => a.tipo === 'link' && a.url === url)) { setLink(''); setEscribiendoLink(false); return; }
    setProblema(null);
    onCambiar([...adjuntos, { tipo: 'link', url }]);
    setLink('');
    setEscribiendoLink(false);
  };

  const quitar = (i: number) => {
    // Sólo sale de la lista: el archivo queda en Storage (ver storage.rules).
    onCambiar(adjuntos.filter((_, j) => j !== i));
  };

  const boton = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/[0.08] light:border-slate-200 text-[12px] font-semibold text-slate-300 light:text-slate-600 hover:bg-white/[0.05] light:hover:bg-slate-50 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div className="space-y-2">
      {adjuntos.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {adjuntos.map((a, i) => {
            const Icono = iconoDe(a);
            return (
              <li key={i} className="flex items-center gap-2.5 px-3 py-2 rounded-xl border border-white/[0.08] light:border-slate-200 bg-white/[0.03] light:bg-white text-[13px] text-slate-200 light:text-slate-700">
                <Icono className="w-4 h-4 text-violet-400 shrink-0" />
                <span className="truncate flex-1">{a.tipo === 'link' ? linkCorto(a.url) : a.nombre}</span>
                {a.tipo === 'archivo' && <span className="text-[11px] text-slate-500 font-mono shrink-0">{tamanoLegible(a.tamano)}</span>}
                <button type="button" onClick={() => quitar(i)} disabled={deshabilitado} className="p-1 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer" aria-label="Quitar">
                  <X className="w-3.5 h-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {subiendo.map((s) => (
        <div key={s.nombre} className="px-3 py-2 rounded-xl border border-violet-500/20 bg-violet-500/[0.05] text-[12px] text-slate-300 light:text-slate-600">
          <div className="flex justify-between gap-2"><span className="truncate">Subiendo {s.nombre}…</span><span className="font-mono">{Math.round(s.progreso * 100)}%</span></div>
          <div className="h-1 mt-1.5 rounded-full bg-white/10 light:bg-slate-200 overflow-hidden">
            <div className="h-full bg-violet-500 transition-all" style={{ width: `${Math.round(s.progreso * 100)}%` }} />
          </div>
        </div>
      ))}

      {escribiendoLink && (
        <div className="flex gap-2">
          <input
            autoFocus
            type="url"
            inputMode="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); agregarLink(); } if (e.key === 'Escape') setEscribiendoLink(false); }}
            placeholder="Pegá el link (Drive, YouTube, Canva…)"
            className="flex-1 min-w-0 text-base sm:text-[13px] bg-white/[0.03] light:bg-white border border-white/[0.08] light:border-slate-200 rounded-xl px-3 py-2 text-white light:text-slate-800 placeholder-slate-600"
          />
          <button type="button" onClick={agregarLink} className={boton}>Agregar</button>
        </div>
      )}

      {problema && <p className="text-[12px] text-rose-300 light:text-rose-700">{problema}</p>}

      <div className="flex flex-wrap gap-2">
        <input ref={selector} type="file" multiple accept={EXTENSIONES} className="hidden" onChange={(e) => { elegir(e.target.files); e.target.value = ''; }} />
        <button
          type="button"
          onClick={() => selector.current?.click()}
          disabled={deshabilitado || archivos + subiendo.length >= MAX_ARCHIVOS}
          className={boton}
        >
          <Paperclip className="w-3.5 h-3.5" /> Adjuntar archivo
        </button>
        <button
          type="button"
          onClick={() => setEscribiendoLink(true)}
          disabled={deshabilitado || links >= MAX_LINKS || escribiendoLink}
          className={boton}
        >
          <Link2 className="w-3.5 h-3.5" /> Agregar link
        </button>
        <span className="self-center text-[11px] text-slate-500">PDF, Word, Excel, PowerPoint o imágenes · hasta 10 MB</span>
      </div>
    </div>
  );
}
