import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import type { ActivitySubmission } from '../types';

/**
 * Entregas de UN colegio y UN nivel, en vivo. Es lo único que muestra el panel
 * docente a la vez.
 *
 * Antes el docente bajaba al entrar todas las entregas de todos sus colegios y
 * niveles, con el texto completo de cada respuesta: en la prueba de carga
 * (120 alumnos por colegio, 20 entregas cada uno) eran 2.400 entregas y 3,4 MB
 * en cada ingreso. Así baja sólo el nivel que está mirando.
 *
 * Las reglas de la base exigen que la consulta sea de un colegio propio: el
 * filtro por 'school' lo cumple. Dos igualdades no necesitan índice compuesto.
 */
export function useEntregasDelNivel(colegio: string, nivel: number | null) {
  const [estado, setEstado] = useState<{
    clave: string;
    entregas: ActivitySubmission[];
    error: string | null;
  }>({ clave: '', entregas: [], error: null });

  const clave = colegio && nivel !== null ? `${colegio}|${nivel}` : '';

  useEffect(() => {
    if (!clave) return;
    const q = query(
      collection(db, 'submissions'),
      where('school', '==', colegio),
      where('classLevel', '==', nivel),
    );
    return onSnapshot(
      q,
      (snap) => setEstado({ clave, entregas: snap.docs.map((d) => d.data() as ActivitySubmission), error: null }),
      (error) => {
        console.error('No se pudieron leer las entregas del nivel:', error);
        setEstado((e) => ({ ...e, clave, error: 'No se pudieron cargar las entregas. Revisá la conexión y recargá la página.' }));
      },
    );
  }, [clave]);

  // Mientras llega el nivel nuevo no se muestran las entregas del anterior.
  const listo = estado.clave === clave;
  return {
    entregas: listo ? estado.entregas : [],
    cargando: !!clave && !listo,
    error: listo ? estado.error : null,
  };
}
