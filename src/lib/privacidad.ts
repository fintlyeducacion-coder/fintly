/**
 * Saca correos (y los IDs que el campus arma a partir de un correo, como
 * "ana_gmail.com_l0_m1_w2") de un texto antes de guardarlo en un registro.
 * Los alumnos son menores: el registro de errores no debe identificarlos.
 */
export function sinDatosPersonales(texto: string): string {
  return texto
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[correo]')
    .replace(/[\w.+-]+_[\w-]+\.(com|net|org|edu|gob|gov)(\.[a-z]{2})?[\w.-]*/gi, '[correo]');
}
