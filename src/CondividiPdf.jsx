import { useEffect, useState } from "react";

function inviaAllaApp(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      try {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          tipo: "business-plan-pdf", nome: file.name,
          base64: reader.result.split(",")[1],
        }));
        resolve();
      } catch (error) { reject(error); }
    };
    reader.readAsDataURL(file);
  });
}

function scarica(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function CondividiPdf({ data, scenari, nome, defaults, scenariBase, busy, onPlans, inApp, colors, buttonStyle }) {
  const [pdf, setPdf] = useState(null);
  const [errore, setErrore] = useState("");
  const [invio, setInvio] = useState(false);
  const [tentativo, setTentativo] = useState(0);
  const manca = !data.planimetria && !data.planimetriaProgetto ? "Carica le due planimetrie."
    : !data.planimetria ? "Carica lo stato di fatto." : !data.planimetriaProgetto ? "Carica il progetto." : "";
  // La condivisione web deve iniziare nello stesso gesto del tocco. Prepariamo il
  // file all'apertura della finestra, senza caricare le immagini su un server.
  useEffect(() => {
    let attivo = true;
    setPdf(null);
    setErrore("");
    if (manca || busy) return;
    import("./businessPlan").then(({ businessPlan }) => {
      if (attivo) return businessPlan({ ...defaults, ...data }, { ...scenariBase, ...scenari }, nome);
    }).then(file => {
      if (attivo) setPdf(file);
    }).catch(e => {
      if (attivo) setErrore(e.message?.startsWith("Non riesco a leggere") ? e.message : "PDF non disponibile. Riprova tra poco.");
    });
    return () => { attivo = false; };
  }, [data, scenari, nome, defaults, scenariBase, manca, busy, tentativo]);

  const nativo = inApp && /SpaccaPDF\/1\b/.test(navigator.userAgent) && window.ReactNativeWebView?.postMessage;
  const webShare = pdf && navigator.share && navigator.canShare?.({ files: [pdf] });
  const correggi = manca || (!pdf && errore.startsWith("Non riesco a leggere"));
  const prepara = !manca && !pdf && !errore;
  async function condividi() {
    if (correggi) { onPlans(); return; }
    if (!pdf) { setTentativo(t => t + 1); return; }
    setInvio(true);
    setErrore("");
    try {
      if (nativo) await inviaAllaApp(pdf);
      else if (webShare) await navigator.share({ files: [pdf] });
      else if (!inApp) scarica(pdf);
      else setErrore("Questa versione dell’app non può condividere allegati PDF. Puoi usare il calcolatore dal sito.");
    } catch (error) {
      if (error.name !== "AbortError") setErrore("Condivisione non riuscita. Tocca di nuovo per riprovare.");
    } finally { setInvio(false); }
  }
  const bloccato = invio || busy || prepara;
  const download = pdf && !webShare && !inApp;
  return (
    <div style={{ marginBottom: 12 }}>
      <button type="button" onClick={condividi} disabled={bloccato} style={{ ...buttonStyle,
        background: colors.accent, textAlign: "left", padding: "14px 16px", opacity: bloccato ? .7 : 1 }}>
        <span style={{ display: "block", fontSize: 15 }}>
          {correggi ? "Completa il PDF" : prepara ? "Preparo il PDF…" : invio ? "Condivisione in corso…" :
            !pdf ? "Riprova a creare il PDF" : download ? "Scarica il business plan in PDF" : "Condividi PDF · WhatsApp"}
        </span>
        <span style={{ display: "block", fontSize: 12, fontWeight: 400, marginTop: 4, lineHeight: 1.4 }}>
          {correggi ? (manca || "Verifica le planimetrie.") + " Tocca per aprire la sezione."
            : "Conto economico e due planimetrie, senza NDA." + (pdf && !download ? " Scegli WhatsApp nel menu." : "")}
        </span>
      </button>
      {errore && <p role="alert" style={{ color: colors.red, fontSize: 13 }}>{errore}</p>}
    </div>
  );
}
