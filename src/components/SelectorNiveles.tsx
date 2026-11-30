/**
 * SelectorNiveles.tsx
 * Elegir uno o más niveles de un curso para un alumno. Un alumno puede hacer
 * más de un nivel a la vez (cada nivel se guarda como una inscripción aparte).
 */
import { Curso } from '../types';
import { nivelesDe } from '../lib/cursos';
import SelectorMultiple from './SelectorMultiple';

interface Props {
  curso?: Curso;
  value: number[];
  onChange: (niveles: number[]) => void;
  /** Más angosto, para la fila de aprobación. */
  compacto?: boolean;
}

export default function SelectorNiveles({ curso, value, onChange, compacto = false }: Props) {
  return (
    <SelectorMultiple
      opciones={nivelesDe(curso).map((n) => ({ id: n.id, etiqueta: `Nivel ${n.id}`, detalle: n.name || undefined }))}
      value={value}
      onChange={onChange}
      textoVacio="Elegí uno o más niveles"
      nombre={['nivel', 'niveles']}
      ariaLabel="Niveles del alumno"
      compacto={compacto}
    />
  );
}
