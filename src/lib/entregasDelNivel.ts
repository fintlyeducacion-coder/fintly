import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import type { ActivitySubmission } from '../types';
import { RESPUESTAS, unirTextos } from './respuestas';
import type { EntregaGuardada, Respuesta } from './respuestas';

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
 *
 * El texto de cada entrega llega aparte (colección 'respuestas', mismo id,
 * mismos filtros) y se junta acá: el docente es quien lo lee para corregir.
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
    const filtrar = (coleccion: string) =>
      query(collection(db, coleccion), where('school', '==', colegio), where('classLevel', '==', nivel));

    // Se publica recién cuando llegaron las dos partes, para no mostrar
    // entregas sin su texto por un instante.
    let entregas: { id: string; data: EntregaGuardada }[] | null = null;
    let textos: Map<string, Respuesta> | null = null;
    const publicar = () => {
      if (entregas && textos) setEstado({ clave, entregas: unirTextos(entregas, textos), error: null });
    };
    const fallo = (error: unknown) => {
      console.error('No se pudieron leer las entregas del nivel:', error);
      setEstado((e) => ({ ...e, clave, error: 'No se pudieron cargar las entregas. Revisá la conexión y recargá la página.' }));
    };

    const dejarEntregas = onSnapshot(filtrar('submissions'), (snap) => {
      entregas = snap.docs.map((d) => ({ id: d.id, data: d.data() as EntregaGuardada }));
      publicar();
    }, fallo);
    const dejarTextos = onSnapshot(filtrar(RESPUESTAS), (snap) => {
      textos = new Map(snap.docs.map((d) => [d.id, d.data() as Respuesta]));
      publicar();
    }, fallo);
    return () => { dejarEntregas(); dejarTextos(); };
  }, [clave]);

  // Mientras llega el nivel nuevo no se muestran las entregas del anterior.
  const listo = estado.clave === clave;
  return {
    entregas: listo ? estado.entregas : [],
    cargando: !!clave && !listo,
    error: listo ? estado.error : null,
  };
}
