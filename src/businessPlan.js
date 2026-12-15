import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import logo from "./logo-spacca.webp";
import { calcola } from "./calcolo";

const euro = n => Math.round(n).toLocaleString("it-IT") + " €";
const pct = n => (n * 100).toFixed(1).replace(".", ",") + "%";
const mesi = n => n + (n === 1 ? " mese" : " mesi");
const pulisci = s => String(s || "").trim().replace(/\s+/g, " ");
const vino = rgb(.15, .08, .11), rosso = rgb(.66, .09, .22), giallo = rgb(1, .83, .23);
const grigio = rgb(.39, .34, .36), carta = rgb(.98, .96, .97), bordo = rgb(.90, .87, .88);
const bianco = rgb(1,1,1);

// Leggi solo immagini locali. Il canvas applica l'orientamento della foto, rimuove
// i metadati e limita le dimensioni in memoria. Mantieni le proporzioni originali.
async function immagine(doc, src, marchio = false) {
  if (!marchio && !/^data:image\/(png|jpe?g|webp|gif|bmp|heic|heif|avif);base64,/i.test(src)) throw new Error("Immagine non valida");
  const img = new Image();
  img.src = src;
  await img.decode();
  const scala = Math.min(1, 2600 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  try {
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scala));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scala));
    const ctx = canvas.getContext("2d");
    if (!marchio) {
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return marchio ? await doc.embedPng(canvas.toDataURL("image/png"))
      : await doc.embedJpg(canvas.toDataURL("image/jpeg", .95));
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export async function businessPlan(d, scenari, nome) {
  const c = calcola(d, scenari);
  if (![c.inv, c.ricTot, c.margine, c.roi, c.pess.roi, c.ott.roi].every(Number.isFinite)) {
    throw new Error("Controlla i dati economici del progetto.");
  }
  const indirizzo = [[d.via, d.civico].map(pulisci).filter(Boolean).join(" "), pulisci(d.citta)].filter(Boolean).join(", ");
  const titolo = indirizzo || pulisci(nome) || "Operazione immobiliare";
  const doc = await PDFDocument.create();
  doc.setTitle("Business plan · " + titolo);
  doc.setAuthor("Spacca il Mattone");
  const normale = await doc.embedFont(StandardFonts.Helvetica);
  const forte = await doc.embedFont(StandardFonts.HelveticaBold);
  const simboli = new Set(normale.getCharacterSet());
  const brand = await immagine(doc, logo, true);
  const margine = 32;
  let page, w, h;
  function scrivi(valore, x, y, size, color = vino, bold = false, larghezza = 530, destra = false) {
    const font = bold ? forte : normale;
    let s = Array.from(pulisci(String(valore)).normalize("NFC")).filter(l => simboli.has(l.codePointAt(0))).join("").slice(0, 256);
    const misura = () => font.widthOfTextAtSize(s, size);
    if (misura() > larghezza) {
      size = Math.max(8, size * larghezza / misura());
      if (misura() > larghezza) {
        while (s && misura() + font.widthOfTextAtSize("…",size) > larghezza) s = s.slice(0,-1);
        s += "…";
      }
    }
    page.drawText(s, { x: destra ? x - misura() : x, y: h - y, size, font, color });
  }
  function box(x, y, width, height, color) {
    page.drawRectangle({ x, y: h-y-height, width, height, color });
  }
  function pagina(orizzontale = false) {
    page = doc.addPage(orizzontale ? [842,595] : [595,842]);
    ({width:w, height:h} = page.getSize());
    box(0,0,w,60,vino);
    const misura = brand.scaleToFit(104,46);
    page.drawImage(brand, {x:margine, y:h-30-misura.height/2, ...misura});
    scrivi("BUSINESS PLAN   /   IMMOBILIARE",w-margine,34,10,giallo,true,270,true);
    box(margine,h-43,w-64,.8,bordo);
    scrivi(titolo,margine,h-24,9,grigio,false,w-185);
    scrivi("Spacca il Mattone",w-margine,h-24,9,rosso,true,100,true);
  }
  pagina();
  scrivi(titolo,32,101,23,vino,true);
  scrivi([pulisci(d.tipologiaOperazione), d.metratura+" m²", c.numUnitaEff+" unità", mesi(d.durataOp)].filter(Boolean).join("   /   "),32,123,12,grigio);
  box(32,143,531,75,vino);
  [["Investimento",euro(c.inv)],["Ricavi di vendita",euro(c.ricTot)],["Margine lordo",euro(c.margine)],["ROI previsto",pct(c.roi)]].forEach(([k,v],i) => {
    const x = 45 + i*133;
    scrivi(k,x,168,10,bianco,false,112);
    scrivi(v,x,195,17,giallo,true,112);
  });
  const costi = [
    ["Acquisto",d.prezzoAcquisto],["Imposte di acquisto",c.tasseAcquisto],["Agenzia in acquisto",c.provvigioniIn],
    ["Notaio",d.notaio],["Lavori · "+euro(d.costoRistMq)+"/m²",c.costoRistTot],["Imprevisti",c.buffer],
    ["Oneri comunali",d.oneriComunali],["Professionisti",d.costiProfessionisti],["Consulenze tecniche",d.consulenzeTecniche],
    ["Rendering",d.rendering],["Allacciamenti",d.allacciamentiUtenze],["Utenze",d.bolletteGasLuce],
    ["IMU",d.imu],["Condominio",d.speseCondominio],["Spese bancarie",c.speseBancarie],["Interessi",c.interessi]
  ].filter(([,n])=>n);
  const unita = d.venditaMode === "alloggi" ? (d.alloggi || []).map((a,i)=>[pulisci(a.nome) || "Alloggio "+(i+1), Number(a.prezzo)||0]) : [];
  function riga(x, y, k, v, tot = false, width = 251) {
    scrivi(k,x,y,10,tot ? rosso : vino,tot,width-96);
    scrivi(v,x+width,y,10,tot ? rosso : vino,true,92,true);
    box(x,y+6,width,.6,bordo);
  }
  scrivi("Investimento",32,251,15,rosso,true);
  const passo = Math.min(23, 292 / (costi.length+1));
  [...costi,["Totale",c.inv]].forEach(([k,v],i)=>riga(32,275+i*passo,k,euro(v),i===costi.length));
  scrivi("Vendite e risultato",312,251,15,rosso,true);
  const vendite = unita.length > 6 ? [["Alloggi · dettaglio a seguire",euro(c.ricTot)]]
    : unita.length ? unita.map(([k,v])=>[k,euro(v)]) : [["Prezzo di vendita al m²",euro(c.prezzoVenditaMqEff)]];
  const risultato = [...vendite,["Ricavi totali",euro(c.ricTot)],["Agenzia in vendita",euro(c.prov)],
    ["Ricavi netti di agenzia",euro(c.ricNet)],["Investimento",euro(c.inv)],["Margine lordo",euro(c.margine)],["ROI annualizzato",pct(c.roiAnn)]];
  risultato.forEach(([k,v],i)=>riga(312,275+i*23,k,v,i>=risultato.length-2));
  scrivi("Scenari di vendita",32,580,15,rosso,true);
  box(32,593,531,24,vino);
  box(32,644,531,27,carta);
  const tabella = [["Scenario","Durata","Investimento","Vendite","Margine","ROI"],
    ...[["Prudente",c.pess,scenari.varPrezzoDown],["Base",c.real,0],["Ottimistico",c.ott,scenari.varPrezzoUp]]
      .map(([k,x,v])=>[k,mesi(x.durata),euro(x.investimento),euro(c.ricTot*(1+v)),euro(x.margine),pct(x.roi)])];
  tabella.forEach((r,i)=>r.forEach((v,j)=>scrivi(v,[40,192,303,395,490,553][j],609+i*27,10,
    i===0 ? bianco : i===2 ? rosso : vino,i===0 || i===2,[82,66,100,86,88,58][j],j>0)));
  box(32,708,531,.8,bordo);
  scrivi("Ipotesi rispetto allo scenario base",32,728,10,vino,true);
  scrivi("Prudente · vendite "+pct(scenari.varPrezzoDown)+"   /   costi "+pct(scenari.varCostiUp)+"        Ottimistico · vendite "+pct(scenari.varPrezzoUp)+"   /   costi "+pct(scenari.varCostiDown),32,744,10,grigio);
  scrivi("Le variazioni dei costi escludono il prezzo di acquisto. Il margine è lordo, prima delle imposte sull’utile.",32,767,9,grigio);
  scrivi("Le cifre sono stime arrotondate. Il rendimento effettivo dipende dall’andamento dell’operazione.",32,781,9,grigio);
  if (unita.length > 6) {
    unita.forEach(([nome, prezzo],i)=>{
      if (i%27 === 0) { pagina(); scrivi("Vendite per alloggio",32,100,20,vino,true); }
      riga(32,135+(i%27)*23,nome,euro(prezzo),false,531);
    });
    riga(32,135+((unita.length-1)%27+1)*23,"Totale vendite",euro(c.ricTot),true,531);
  }
  for (const [label,src] of [["Stato di fatto",d.planimetria],["Progetto",d.planimetriaProgetto]]) {
    let img;
    try { img = await immagine(doc,src); }
    catch { throw new Error("Non riesco a leggere la planimetria «"+label+"». Ricaricala prima di condividere."); }
    pagina(img.width > img.height * 1.08);
    scrivi("Planimetria   /   "+label,32,98,19,vino,true);
    const size = img.scaleToFit(w-64,h-170);
    page.drawImage(img,{x:(w-size.width)/2,y:54+(h-170-size.height)/2,...size});
  }
  const filename = titolo.replace(/[^\p{L}\p{N} ,.'’-]+/gu," ").slice(0,85).trim();
  return new File([await doc.save()], "Business plan - "+(filename || "Immobile")+".pdf", {type:"application/pdf"});
}
