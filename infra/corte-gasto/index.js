// Corte automático de gasto del campus.
//
// Google manda a esta función, varias veces por día, cuánto se gastó en el mes
// (presupuesto "Corte general USD 10", conectado al tema de Pub/Sub
// "corte-gasto"). Si el gasto llega a USD 10, desconecta la facturación del
// proyecto: se corta todo lo pago y el campus deja de andar hasta que alguien
// la vuelva a conectar a mano en la consola de Google Cloud.
//
// Corre como la cuenta corte-gasto@..., que sólo tiene "Project Billing
// Manager" en este proyecto (y "Cloud Run Invoker" sobre esta función, para
// que el disparador de Pub/Sub pueda llamarla). No usa librerías: pide el permiso al servidor de
// metadatos de Google y llama directo a la API de facturación.
//
// Esta copia es el registro; la que corre está en Cloud Run functions
// (función "corte-gasto", us-central1). Si se cambia una, cambiar la otra.

import * as functions from '@google-cloud/functions-framework';

const PROYECTO = 'gen-lang-client-0176481845';
const TOPE_USD = 10;

functions.cloudEvent('cortarFacturacion', async (evento) => {
  const crudo = evento?.data?.message?.data;
  if (!crudo) {
    console.warn('Mensaje sin datos; no se hace nada.');
    return;
  }
  const aviso = JSON.parse(Buffer.from(crudo, 'base64').toString('utf8'));
  const gasto = Number(aviso.costAmount);
  const moneda = aviso.currencyCode;
  console.log(
    `Presupuesto "${aviso.budgetDisplayName}": gastado ${gasto} ${moneda} ` +
      `desde ${aviso.costIntervalStart} (tope ${TOPE_USD} USD).`,
  );

  if (moneda !== 'USD') {
    console.error(`Moneda inesperada (${moneda}); no se corta nada. Revisar.`);
    return;
  }
  if (!Number.isFinite(gasto) || gasto < TOPE_USD) return;

  const respToken = await fetch(
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
    { headers: { 'Metadata-Flavor': 'Google' } },
  );
  if (!respToken.ok) throw new Error(`Sin permiso de Google: ${respToken.status}`);
  const { access_token } = await respToken.json();

  const resp = await fetch(
    `https://cloudbilling.googleapis.com/v1/projects/${PROYECTO}/billingInfo`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ billingAccountName: '' }),
    },
  );
  if (!resp.ok) {
    // Error a propósito: Pub/Sub reintenta y queda registrado.
    throw new Error(`No se pudo cortar la facturación: ${resp.status} ${await resp.text()}`);
  }
  console.error(
    `FACTURACIÓN DESCONECTADA: el gasto del mes (${gasto} USD) llegó al tope de ${TOPE_USD} USD.`,
  );
});
