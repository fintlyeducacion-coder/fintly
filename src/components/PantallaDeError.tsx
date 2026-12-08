import { Component, type ErrorInfo, type ReactNode } from 'react';
import { registrarError } from '../lib/registroErrores';

/**
 * Red de seguridad: si algo falla al dibujar una pantalla, en vez de quedar
 * la página en blanco, el alumno ve un mensaje claro y un botón para recargar.
 * Sus datos están en la base: recargar no pierde nada ya guardado.
 */
type Props = { children: ReactNode };
type Estado = { error: Error | null };

export default class PantallaDeError extends Component<Props, Estado> {
  state: Estado = { error: null };

  static getDerivedStateFromError(error: Error): Estado {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Error en pantalla:', error, info.componentStack);
    registrarError(error, 'pantalla');
  }

  render() {
    if (!this.state.error) return this.props.children;
    const sinInternet = typeof navigator !== 'undefined' && navigator.onLine === false;
    return (
      <div className="flex items-center justify-center min-h-[70vh] px-4">
        <div className="max-w-sm w-full rounded-2xl border border-white/10 light:border-neutral-200 bg-[#0a0a1a]/90 light:bg-white p-8 text-center space-y-4 shadow-2xl">
          <h2 className="font-display text-lg font-bold text-white light:text-neutral-900">
            {sinInternet ? 'Parece que no hay internet' : 'Algo no cargó bien'}
          </h2>
          <p className="text-sm text-gray-400 light:text-neutral-600 leading-relaxed">
            {sinInternet
              ? 'Revisá la conexión y tocá Recargar. Lo que ya entregaste está guardado.'
              : 'Tocá Recargar para volver a intentarlo. Lo que ya entregaste está guardado.'}
          </p>
          <button
            onClick={() => window.location.reload()}
            className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold cursor-pointer transition-colors"
          >
            Recargar
          </button>
        </div>
      </div>
    );
  }
}
