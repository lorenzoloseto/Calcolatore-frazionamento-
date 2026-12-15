// Un solo calcolo per la dashboard e il PDF, anche quando si parte dall’archivio.
export function calcola(data, scenari) {
  const d = data;
  const costoRistTot = d.metratura * d.costoRistMq;
  const buffer = costoRistTot * d.bufferPct;
  const tasseAcquisto = d.prezzoAcquisto * d.tasseAcquistoPct;
  const speseBancarie = d.speseBancarieSomma * d.speseBancariePct;
  const interessi = d.interessiSomma * d.interessiPct;
  const provvigioniIn = d.prezzoAcquisto * (d.provvigioniInPct || 0);
  const altriCosti = d.allacciamentiUtenze + d.bolletteGasLuce + d.consulenzeTecniche + d.rendering + (d.imu || 0) + (d.speseCondominio || 0) + (d.notaio || 0) + provvigioniIn + speseBancarie + interessi;
  const costiFraz = costoRistTot + d.oneriComunali + d.costiProfessionisti + buffer + tasseAcquisto + altriCosti;
  const inv = d.prezzoAcquisto + costiFraz;
  // Ricavo di vendita: due modalità — "al mq" (metratura × prezzo/mq) oppure
  // "per alloggio" (somma dei prezzi decisi alloggio per alloggio).
  const alloggiMode = d.venditaMode === "alloggi";
  const alloggiTot = (d.alloggi || []).reduce((s, a) => s + (Number(a.prezzo) || 0), 0);
  const numUnitaEff = alloggiMode ? Math.max(1, (d.alloggi || []).length) : d.numUnita;
  const mqU = numUnitaEff > 0 ? d.metratura / numUnitaEff : 0;
  const pMqAcq = d.metratura > 0 ? d.prezzoAcquisto / d.metratura : 0;
  const ricTot = alloggiMode ? alloggiTot : d.metratura * d.prezzoVenditaMq;
  const prezzoVenditaMqEff = d.metratura > 0 ? ricTot / d.metratura : 0;
  const ricU = numUnitaEff > 0 ? ricTot / numUnitaEff : ricTot;
  const prov = ricTot * d.provvigioniPct;
  const ricNet = ricTot - prov;
  const margine = ricNet - inv;
  const roi = inv > 0 ? margine / inv : 0;
  const roiAnn = inv > 0 && d.durataOp > 0 ? roi * (12 / d.durataOp) : 0;
  const incMq = pMqAcq > 0 ? (prezzoVenditaMqEff - pMqAcq) / pMqAcq : 0;
  function sc(vP, vC, mD) {
    const cF = costiFraz * (1 + vC), i = d.prezzoAcquisto + cF;
    const r = ricTot * (1 + vP), pr = r * d.provvigioniPct, m = r - pr - i;
    const ms = Math.max(1, d.durataOp + mD), ro = i > 0 ? m / i : 0;
    return { margine: m, roi: ro, roiAnn: i > 0 && ms > 0 ? ro * (12 / ms) : 0, durata: ms, investimento: i };
  }
  return { costoRistTot, buffer, tasseAcquisto, provvigioniIn, speseBancarie, interessi, altriCosti, costiFraz, inv, mqU, pMqAcq, ricU, ricTot, prezzoVenditaMqEff, numUnitaEff, alloggiTot, prov, ricNet, margine, roi, roiAnn, incMq, pess: sc(scenari.varPrezzoDown, scenari.varCostiUp, scenari.mesiExtra), real: sc(0, 0, 0), ott: sc(scenari.varPrezzoUp, scenari.varCostiDown, -scenari.mesiMeno) };
}
