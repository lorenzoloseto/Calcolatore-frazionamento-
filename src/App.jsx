import { useState, useMemo, useCallback, useEffect, useRef, Fragment } from "react";
import { createClient } from "@supabase/supabase-js";
import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { StatusBar, Style } from "@capacitor/status-bar";
import { App as CapApp } from "@capacitor/app";
// ============================================================
// FRAZIO — Condivisione protetta di analisi immobiliari con NDA
// Aesthetic: Legal-tech / Fintech — professional secure sharing
// Gruppo Loseto srl
// ============================================================

// ============================================================
// SUPABASE CLIENT — Libreria ufficial
// ============================================================
const SB_URL = "https://hyfktrxffwdnawbvfajr.supabase.co";
const SB_KEY = "sb_publishable_uJdFDJ4lGsrGdrqmu-NmdQ_7Dy2WVfb";
const isNative = Capacitor.isNativePlatform();
// Dentro l'app Spacca il Mattone (21 nov 2026): l'app apre il conto economico in una sua pagina interna per chi non ha un account
// e si presenta con "SpaccaApp" nello user agent (per le prove: ?spaccaapp=1). Lì niente pixel pubblicitari, niente avviso cookie
// e niente contatori d'uso: ad Apple l'app dichiara di non tracciare e di non registrare come viene usata.
const IN_SPACCA_APP = typeof window !== "undefined" && (/SpaccaApp/.test(window.navigator.userAgent || "") || /[?&]spaccaapp=1/.test(window.location.search));
// Il calcolatore integrato legge la stessa sessione della Community. Solo l'app la rinnova.
const COMMUNITY_APP = IN_SPACCA_APP && window.location.hostname === "spaccailmattone.lorenzoloseto.com";
const supabase = createClient(SB_URL, SB_KEY, COMMUNITY_APP
  ? { auth: { autoRefreshToken: false, detectSessionInUrl: false } }
  : undefined);
const COLLABORAZIONE = (() => {
  const params = new URLSearchParams(window.location.search);
  const id = params.get("collaborazione");
  return !params.has("s") && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id || "") ? id : null;
})();
const ACCESSO_APP = IN_SPACCA_APP && (COMMUNITY_APP || !!COLLABORAZIONE) && !new URLSearchParams(location.search).has("s");
const ritornoOAuth = () => {
  const url = new URL(window.location.pathname, window.location.origin);
  if (COLLABORAZIONE) {
    url.searchParams.set("app", "1");
    url.searchParams.set("utm_source", "community");
    url.searchParams.set("collaborazione", COLLABORAZIONE);
  }
  return url.href;
};
const URL_CHAT_COLLAB = COLLABORAZIONE ? `https://spaccailmattone.lorenzoloseto.com/collaborazioni?id=${COLLABORAZIONE}` : null;
const WEB_ORIGIN ="https://lorenzoloseto.com/calcolatore-economicoprofessional";
const SESSION_ID = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);
const ADMIN_EMAIL = "lorenzoloseto@hotmail.it"; // parametro legacy richiesto dalle RPC admin_*, l'autorizzazione vera è lato server su auth.email()
const ADMIN_EMAILS = ["lorenzoloseto@hotmail.it", "lorenzoloseto@gmail.com"];
const TRUSTPILOT_URL = "https://www.trustpilot.com/evaluate/lorenzoloseto.com";

// ============================================================
// DUE MODI, UN SOLO INDIRIZZO (Lorenzo, 16 nov 2026)
// lorenzoloseto.com/calcolatore-economicoprofessional apre di default l'APP COMPLETA
// (accesso, progetti, condivisioni NDA, admin): è quella che stava su
// calcolatore-frazionamento.vercel.app, che ora rimanda al dominio (vedi main.jsx).
//
// Il wizard pubblico e il contatto facoltativo si attivano con ?lead nell’indirizzo.
// I vecchi link di ads, mail e community (/calcolatore-frazionamento...) ci arrivano
// da soli: il redirect del sito aggiunge ?lead=1.
//
// La scelta resta memorizzata (localStorage ll_app_mode: "1" app, "0" lead) così
// sopravvive al ritorno dal login Google/Apple. ?app, /admin e /accedi riportano all'app.
// Chi ha già fatto l'accesso vede sempre l'app completa.
// ============================================================
const APP_MODE = (() => {
  if (isNative || typeof window === "undefined") return false;
  if (ACCESSO_APP) return true;
  try {
    const q = new URLSearchParams(window.location.search);
    // Chi ha già fatto l'accesso vede sempre l'app completa, anche se arriva da un vecchio
    // link con ?lead (Lorenzo, 16 nov 2026: da loggato vedeva la versione raccolta contatti).
    const loggato = (() => { try { return !!JSON.parse(localStorage.getItem(`sb-${SB_URL.split("//")[1].split(".")[0]}-auth-token`) || "null")?.user; } catch { return false; } })();
    if (loggato || COLLABORAZIONE) return true;
    if (q.has("lead")) { localStorage.setItem("ll_app_mode", "0"); return false; }
    const daPercorso = /\/(admin|accedi)\/?$/.test(window.location.pathname);
    if (q.has("app") || daPercorso) {
      localStorage.setItem("ll_app_mode", "1");
      if (daPercorso) window.history.replaceState({}, "", window.location.pathname.replace(/(admin|accedi)\/?$/, "") + window.location.search + window.location.hash);
      return true;
    }
    return localStorage.getItem("ll_app_mode") !== "0";
  } catch { return true; }
})();
const LEAD_MODE = !isNative && !APP_MODE && typeof window !== "undefined";
if (!isNative && !IN_SPACCA_APP && typeof document !== "undefined") {
  try { localStorage.removeItem("ll_calc_utm"); } catch {}
  for (const name of ["_fbp", "_fbc", "_ttp", "_tt_enable_cookie", "_clck", "_clsk"]) {
    for (const domain of ["", `; Domain=${location.hostname}`, ...(location.hostname.endsWith(".lorenzoloseto.com") ? ["; Domain=lorenzoloseto.com"] : [])]) {
      for (const path of ["/", "/calcolatore-economicoprofessional/"]) {
        document.cookie = `${name}=; Path=${path}; Max-Age=0${domain}`;
      }
    }
  }
}

// Le due planimetrie in data possono pesare diversi MB per conto.
const PROJECT_INDEX = "id,name,owner_name,updated_at,prezzoAcquisto:data->>prezzoAcquisto,metratura:data->>metratura,numUnita:data->>numUnita";
const ARCHIVIO = APP_MODE && !COLLABORAZIONE && !new URLSearchParams(location.search).has("s")
  && new URLSearchParams(location.search).get("archivio") === "1";

const DB = {
  _user: null,
  async _getUser() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { this._user = null; return null; }
    this._user = { id: user.id, name: user.user_metadata?.name || user.user_metadata?.full_name || user.email?.split("@")[0] || "Utente", email: user.email };
    return this._user;
  },
  getUser() {
    const session = JSON.parse(localStorage.getItem(`sb-${SB_URL.split("//")[1].split(".")[0]}-auth-token`) || "null");
    if (!session?.user) { this._user = null; return null; }
    const u = session.user;
    this._user = { id: u.id, name: u.user_metadata?.name || u.user_metadata?.full_name || u.email?.split("@")[0] || "Utente", email: u.email };
    return this._user;
  },
  async register(name, email, password) {
    const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { name } } });
    if (error) return { ok: false, error: error.message };
    if (data.user && !data.session) return { ok: true, user: null, confirmEmail: true };
    if (data.user && data.session) {
      this._user = { id: data.user.id, name, email };
      return { ok: true, user: this._user };
    }
    return { ok: false, error: "Errore sconosciuto" };
  },
  async login(email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { ok: false, error: error.message };
    this._user = { id: data.user.id, name: data.user.user_metadata?.name || email.split("@")[0], email };
    return { ok: true, user: this._user };
  },
  async loginWithGoogle() {
    if (isNative) {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: "com.lorenzoloseto.frazio://auth/callback",
          skipBrowserRedirect: true,
        }
      });
      if (error) return { ok: false, error: error.message };
      if (data?.url) await Browser.open({ url: data.url });
      return { ok: true };
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: ritornoOAuth(), queryParams: { prompt: "select_account" } }
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  },
  async loginWithApple() {
    if (isNative) {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "apple",
        options: { redirectTo: "com.lorenzoloseto.frazio://auth/callback", skipBrowserRedirect: true }
      });
      if (error) return { ok: false, error: error.message };
      if (data?.url) await Browser.open({ url: data.url });
      return { ok: true };
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "apple",
      options: { redirectTo: ritornoOAuth() }
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  },
  async resetPasswordForEmail(email) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: isNative ? "com.lorenzoloseto.frazio://auth/callback" : window.location.origin + window.location.pathname,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  },
  async updatePassword(newPassword) {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  },
  async logout() {
    await supabase.auth.signOut();
    this._user = null;
  },
  async ensureProfile(user) {
    if (!user) return;
    const { error } = await supabase.from("profiles").upsert(
      { id: user.id, name: user.name, email: user.email },
      { onConflict: "id" }
    );
    if (error) console.warn("ensureProfile:", error.message);
  },
  // Livello di membro della community Spacca il Mattone (9 nov 2026): tabella community_piani (stesso progetto Supabase),
  // il membro legge solo la propria riga. 'professional' = percorso a pagamento: le 4 sezioni professionali sono sbloccate.
  async getPiano(userId) {
    if (!userId) return "normale";
    const { data } = await supabase.from("community_piani").select("piano").eq("user_id", userId).maybeSingle();
    return data?.piano === "professional" ? "professional" : "normale";
  },
  async saveProject(pd) {
    if (!this._user) return { ok: false, error: "Non autenticato" };
    const body = { name: pd.name, data: pd.data, scenari: pd.scenari, comparabili: pd.comparabili, rist_items: pd.ristItems };
    if (pd.id) {
      const { data, error } = await supabase.from("projects").update(body).eq("id", pd.id).select().single();
      if (error) return { ok: false, error: error.message };
      return { ok: true, project: data };
    } else {
      body.owner_id = this._user.id;
      body.owner_name = this._user.name;
      const { data, error } = await supabase.from("projects").insert(body).select().single();
      if (error) return { ok: false, error: error.message };
      return { ok: true, project: data };
    }
  },
  async getOwnProjects(user) {
    const { data, error } = await supabase.from("projects").select(PROJECT_INDEX)
      .eq("owner_id", user.id).order("updated_at", { ascending: false });
    if (error) throw error;
    return data;
  },
  async getSharedProjects(user) {
    if (!user.email) return [];
    const { data: shares, error } = await supabase.from("project_shares")
      .select("project_id, permission").eq("shared_with_email", user.email);
    if (error) throw error;
    if (!shares.length) return [];
    const permissions = new Map(shares.map(s => [s.project_id, s.permission]));
    const { data, error: detailError } = await supabase.from("projects").select(PROJECT_INDEX)
      .in("id", [...permissions.keys()]).order("updated_at", { ascending: false });
    if (detailError) throw detailError;
    return data.map(p => ({ ...p, _shared: true, _permission: permissions.get(p.id) || "view" }));
  },
  async getProject(summary) {
    const { data, error } = await supabase.from("projects").select("*").eq("id", summary.id).single();
    if (error || !data?.data) throw error || new Error("Conto non disponibile");
    return { ...data, _shared: summary._shared, _permission: summary._permission };
  },
  async deleteProject(pid) {
    const { error } = await supabase.from("projects").delete().eq("id", pid);
    return { ok: !error };
  },
  async renameProject(pid, newName) {
    const { error } = await supabase.from("projects").update({ name: newName }).eq("id", pid);
    return { ok: !error };
  },
  async shareProject(pid, email, permission) {
    if (!this._user) return { ok: false, error: "Non autenticato" };
    if (email === this._user.email) return { ok: false, error: "Non puoi condividere con te stesso" };
    const { error } = await supabase.from("project_shares").insert({ project_id: pid, shared_with_email: email, permission, shared_by: this._user.id });
    if (error) return { ok: false, error: error.message.includes("duplicate") ? "Già condiviso con questa email" : error.message };
    return { ok: true };
  },
  async removeShare(pid, email) {
    const { error } = await supabase.from("project_shares").delete().eq("project_id", pid).eq("shared_with_email", email);
    return { ok: !error };
  },
  async getShares(pid) {
    const { data } = await supabase.from("project_shares").select("*").eq("project_id", pid);
    return data || [];
  },
  trackEvent(eventType, metadata = {}) {
    if (IN_SPACCA_APP || !["login", "register", "logout", "project_share", "link_share", "snapshot_view"].includes(eventType)) return;
    const userId = this._user?.id || null;
    supabase.from("analytics_events").insert({ user_id: userId, event_type: eventType, metadata: { ...(typeof metadata.method === "string" && { method: metadata.method }), ...(typeof metadata.nda === "boolean" && { nda: metadata.nda }) }, session_id: SESSION_ID }).then(() => {}).catch(() => {});
  },
};

// ============================================================
// FORMAT HELPERS & COLORS
// ============================================================
// ============================================================
// PRIVACY POLICY MODAL — Informativa Privacy GDPR Art. 13
// ============================================================
function PrivacyPolicyModal({ onClose }) {
  const sectionTitle = { color: C.dark, fontWeight: 700, fontSize: 15, margin: "22px 0 8px", fontFamily: "-apple-system, sans-serif" };
  const paragraph = { color: C.textMid, fontSize: 13, lineHeight: 1.7, margin: "0 0 10px", fontFamily: "-apple-system, sans-serif" };
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#FFF", borderRadius: 10, maxWidth: 600, width: "100%", maxHeight: "85vh", overflow: "auto", padding: "32px 28px", boxShadow: "0 8px 40px rgba(0,0,0,0.2)" }}>
        <div style={{ width: 48, height: 4, background: C.accent, margin: "0 auto 20px", borderRadius: 2 }} />
        <h2 style={{ color: C.dark, fontSize: 20, fontWeight: 700, textAlign: "center", margin: "0 0 6px" }}>Informativa sulla Privacy</h2>
        <p style={{ color: C.textLight, fontSize: 12, textAlign: "center", margin: "0 0 24px", fontFamily: "-apple-system, sans-serif" }}>Ai sensi dell'art. 13 del Regolamento UE 2016/679 (GDPR)</p>

        <h3 style={sectionTitle}>1. Titolare del trattamento</h3>
        <p style={paragraph}>Il Titolare del trattamento dei dati personali è <strong>Gruppo Loseto srl</strong>, contattabile all'indirizzo email: <strong>lorenzoloseto@hotmail.it</strong>.</p>

        <h3 style={sectionTitle}>2. Dati personali raccolti</h3>
        <p style={paragraph}>Il Titolare raccoglie le seguenti categorie di dati personali:</p>
        <ul style={{ ...paragraph, paddingLeft: 20 }}>
          <li><strong>Utenti registrati:</strong> nome, indirizzo email, password (criptata).</li>
          <li><strong>Visitatori link condivisi:</strong> nome, cognome, indirizzo email, codice fiscale, data di nascita, sesso, luogo di nascita. Il codice fiscale è raccolto per l'identificazione univoca del soggetto che accede a informazioni economiche riservate, a tutela del titolare del progetto e per eventuale utilizzo in sede legale in caso di violazione dell'impegno di riservatezza. Il CF è trattato con misure di sicurezza rafforzate.</li>
          <li><strong>Dati tecnici:</strong> token di sessione memorizzati nel browser (localStorage) per il mantenimento dell'accesso.</li>
        </ul>

        <h3 style={sectionTitle}>3. Finalità del trattamento</h3>
        <p style={paragraph}>I dati personali sono trattati per le seguenti finalità:</p>
        <ul style={{ ...paragraph, paddingLeft: 20 }}>
          <li>Creazione e gestione dell'account utente;</li>
          <li>Esecuzione delle analisi economiche immobiliari e salvataggio dei progetti;</li>
          <li>Condivisione dei progetti con soggetti terzi tramite link;</li>
          <li>Tracciamento degli accessi ai progetti condivisi, a tutela del titolare del progetto;</li>
          <li>Gestione delle richieste di ricontatto o di esame del conto che ci invii.</li>
          <li>Adempimento di obblighi di legge.</li>
        </ul>

        <h3 style={sectionTitle}>4. Base giuridica del trattamento</h3>
        <p style={paragraph}>Il trattamento dei dati è fondato sulle seguenti basi giuridiche ai sensi dell'art. 6 del GDPR:</p>
        <ul style={{ ...paragraph, paddingLeft: 20 }}>
          <li><strong>Consenso esplicito</strong> (Art. 6.1.a): per la raccolta dei dati identificativi dei visitatori dei link condivisi;</li>
          <li><strong>Consenso esplicito per dati particolari</strong> (Art. 9.2.a): per il trattamento del codice fiscale, dato che consente l'identificazione univoca della persona fisica;</li>
          <li><strong>Esecuzione di un contratto</strong> (Art. 6.1.b): per la gestione dell'account e l'erogazione del servizio;</li>
          <li><strong>Legittimo interesse</strong> (Art. 6.1.f): per la sicurezza e il tracciamento degli accessi ai progetti riservati.</li>
        </ul>

        <h3 style={sectionTitle}>5. Conservazione dei dati</h3>
        <p style={paragraph}>I dati personali saranno conservati per il tempo strettamente necessario al perseguimento delle finalità per le quali sono stati raccolti e comunque per la durata del rapporto contrattuale. I dati dei visitatori dei link condivisi saranno conservati per un periodo massimo di 2 anni dall'accesso.</p>

        <h3 style={sectionTitle}>6. Comunicazione e diffusione dei dati</h3>
        <p style={paragraph}>I dati personali non saranno diffusi. Potranno essere comunicati a:</p>
        <ul style={{ ...paragraph, paddingLeft: 20 }}>
          <li>Supabase Inc. (fornitore del servizio di database e autenticazione), i cui server sono situati nell'Unione Europea;</li>
          <li>Web3Forms per inoltrare le richieste di ricontatto o di invio del conto che scegli di trasmettere al team.</li>
          <li>Soggetti autorizzati al trattamento in qualità di responsabili o incaricati.</li>
        </ul>

        <h3 style={sectionTitle}>7. Diritti dell'interessato</h3>
        <p style={paragraph}>Ai sensi degli artt. 15-22 del GDPR, l'interessato ha il diritto di:</p>
        <ul style={{ ...paragraph, paddingLeft: 20 }}>
          <li>Accedere ai propri dati personali;</li>
          <li>Ottenere la rettifica o la cancellazione degli stessi;</li>
          <li>Ottenere la limitazione del trattamento;</li>
          <li>Opporsi al trattamento;</li>
          <li>Richiedere la portabilità dei dati;</li>
          <li>Revocare il consenso in qualsiasi momento, senza pregiudicare la liceità del trattamento basato sul consenso prestato prima della revoca;</li>
          <li>Proporre reclamo all'Autorità Garante per la Protezione dei Dati Personali.</li>
        </ul>
        <p style={paragraph}>Per esercitare i propri diritti, l'interessato può contattare il Titolare all'indirizzo email: <strong>lorenzoloseto@hotmail.it</strong>.</p>

        <h3 style={sectionTitle}>8. Cookie e tecnologie di tracciamento</h3>
        <p style={paragraph}>Questo sito utilizza esclusivamente cookie tecnici e di sessione (token di autenticazione memorizzati in localStorage) necessari al funzionamento del servizio. Non vengono utilizzati cookie di profilazione o di terze parti a fini pubblicitari.</p>
        <p style={paragraph}>In caso di autenticazione tramite Google OAuth, Google potrà impostare cookie propri necessari al processo di autenticazione. Per maggiori informazioni sulla gestione dei dati da parte di Google, si rimanda alla <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" style={{ color: C.accent }}>Privacy Policy di Google</a>.</p>

        <h3 style={sectionTitle}>9. Notifica di violazione dei dati (Data Breach)</h3>
        <p style={paragraph}>In caso di violazione dei dati personali che possa comportare un rischio per i diritti e le libertà degli interessati, il Titolare si impegna a:</p>
        <ul style={{ ...paragraph, paddingLeft: 20 }}>
          <li>Notificare la violazione al Garante per la Protezione dei Dati Personali entro 72 ore dalla scoperta, ai sensi dell'art. 33 del GDPR;</li>
          <li>Comunicare la violazione agli interessati senza ingiustificato ritardo, qualora la violazione sia suscettibile di presentare un rischio elevato per i loro diritti e libertà, ai sensi dell'art. 34 del GDPR;</li>
          <li>Adottare tutte le misure tecniche e organizzative necessarie per contenere la violazione e prevenire ulteriori danni.</li>
        </ul>

        <div style={{ marginTop: 28, textAlign: "center" }}>
          <button onClick={onClose} style={{ background: C.navy, color: "#FFF", border: "none", borderRadius: 6, padding: "12px 36px", fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Chiudi</button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// COOKIE BANNER
// ============================================================
function CookieBanner({ onClose, onShowPrivacy }) {
  return (
    <div className={isNative ? "cap-safe-bottom" : ""} style={{ position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 9998, background: C.dark, padding: "14px 20px", display: "flex", alignItems: "center", justifyContent: "center", gap: 12, flexWrap: "wrap", boxShadow: "0 -2px 12px rgba(0,0,0,0.15)" }}>
      <p style={{ color: "rgba(255,255,255,0.85)", fontSize: 12, margin: 0, fontFamily: "-apple-system, sans-serif", lineHeight: 1.5, flex: 1, minWidth: 200 }}>
        Questo calcolatore usa strumenti tecnici per ricordare le preferenze e mantenere l’accesso.{" "}
        <span onClick={onShowPrivacy} style={{ color: C.accent, cursor: "pointer", textDecoration: "underline" }}>Informativa Privacy</span>
      </p>
      <button onClick={onClose} style={{ background: C.accent, color: "#FFF", border: "none", borderRadius: 4, padding: "8px 20px", fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif", whiteSpace: "nowrap" }}>Chiudi</button>
    </div>
  );
}

// ============================================================
// PRIVACY LINK — Reusable inline link
// ============================================================
function PrivacyLink({ onClick }) {
  return (
    <span onClick={onClick} style={{ color: C.accent, cursor: "pointer", textDecoration: "underline", fontSize: 12, fontFamily: "-apple-system, sans-serif" }}>
      Informativa Privacy
    </span>
  );
}

// ============================================================
// TERMINI DI SERVIZIO MODAL
// ============================================================
function TosModal({ onClose }) {
  const sectionTitle = { color: C.dark, fontWeight: 700, fontSize: 15, margin: "22px 0 8px", fontFamily: "-apple-system, sans-serif" };
  const paragraph = { color: C.textMid, fontSize: 13, lineHeight: 1.7, margin: "0 0 10px", fontFamily: "-apple-system, sans-serif" };
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#FFF", borderRadius: 10, maxWidth: 600, width: "100%", maxHeight: "85vh", overflow: "auto", padding: "32px 28px", boxShadow: "0 8px 40px rgba(0,0,0,0.2)" }}>
        <div style={{ width: 48, height: 4, background: C.accent, margin: "0 auto 20px", borderRadius: 2 }} />
        <h2 style={{ color: C.dark, fontSize: 20, fontWeight: 700, textAlign: "center", margin: "0 0 6px" }}>Termini di Servizio</h2>
        <p style={{ color: C.textLight, fontSize: 12, textAlign: "center", margin: "0 0 24px", fontFamily: "-apple-system, sans-serif" }}>Condizioni generali di utilizzo del servizio</p>

        <h3 style={sectionTitle}>1. Oggetto del servizio</h3>
        <p style={paragraph}>Il presente servizio, fornito da <strong>Gruppo Loseto srl</strong>, consiste in uno strumento web per la creazione, condivisione e gestione di conti economici relativi a operazioni immobiliari. Il servizio permette agli utenti registrati di creare, salvare, modificare e condividere analisi economiche con protezione NDA integrata.</p>

        <h3 style={sectionTitle}>2. Obblighi dell'utente</h3>
        <p style={paragraph}>L'utente si impegna a:</p>
        <ul style={{ ...paragraph, paddingLeft: 20 }}>
          <li>Fornire dati veritieri e aggiornati in fase di registrazione;</li>
          <li>Mantenere riservate le proprie credenziali di accesso;</li>
          <li>Utilizzare il servizio esclusivamente per finalità lecite e conformi alla normativa vigente;</li>
          <li>Non tentare di accedere a dati di altri utenti in modo non autorizzato;</li>
          <li>Non utilizzare il servizio per attività fraudolente o illecite.</li>
        </ul>

        <h3 style={sectionTitle}>3. Proprietà intellettuale</h3>
        <p style={paragraph}>Il software, il design, i loghi e tutti i contenuti del servizio sono di proprietà esclusiva di Gruppo Loseto srl e sono protetti dalle leggi sulla proprietà intellettuale. L'utente non acquisisce alcun diritto di proprietà intellettuale sui contenuti del servizio. I dati e i progetti inseriti dall'utente restano di proprietà dell'utente stesso.</p>

        <h3 style={sectionTitle}>4. Limitazione di responsabilità</h3>
        <p style={paragraph}>Il servizio è fornito "così com'è" senza garanzie di alcun tipo. Gruppo Loseto srl non garantisce che il servizio sia privo di errori o interruzioni. Le analisi e i calcoli prodotti dal servizio hanno finalità puramente indicative e non costituiscono consulenza finanziaria, immobiliare o legale. L'utente è l'unico responsabile delle decisioni prese sulla base dei risultati ottenuti.</p>

        <h3 style={sectionTitle}>5. Sospensione e cancellazione</h3>
        <p style={paragraph}>Gruppo Loseto srl si riserva il diritto di sospendere o cancellare l'account dell'utente in caso di violazione dei presenti Termini di Servizio, senza preavviso. L'utente può cancellare il proprio account in qualsiasi momento dalla sezione "I miei conti economici".</p>

        <h3 style={sectionTitle}>6. Modifiche ai termini</h3>
        <p style={paragraph}>Gruppo Loseto srl si riserva il diritto di modificare i presenti Termini di Servizio in qualsiasi momento. Le modifiche saranno comunicate agli utenti tramite il sito. L'uso continuato del servizio dopo la pubblicazione delle modifiche costituisce accettazione dei nuovi termini.</p>

        <h3 style={sectionTitle}>7. Legge applicabile e foro competente</h3>
        <p style={paragraph}>I presenti Termini di Servizio sono regolati dalla legge italiana. Per qualsiasi controversia derivante dall'utilizzo del servizio sarà competente in via esclusiva il Foro di Bari.</p>

        <div style={{ marginTop: 28, textAlign: "center" }}>
          <button onClick={onClose} style={{ background: C.navy, color: "#FFF", border: "none", borderRadius: 6, padding: "12px 36px", fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Chiudi</button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// LANDING PAGE — Hooks, Icons & Components
// ============================================================
function useScrollReveal(threshold = 0.15) {
  const ref = useRef(null);
  const [isVisible, setIsVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setIsVisible(true); observer.disconnect(); } },
      { threshold, rootMargin: "0px 0px -60px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold]);
  return [ref, isVisible];
}
function useAnimatedCounter(target, duration = 2000, startAnimation = false) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!startAnimation) return;
    let start = null;
    const step = (ts) => {
      if (!start) start = ts;
      const p = Math.min((ts - start) / duration, 1);
      setCount(Math.floor((1 - Math.pow(1 - p, 3)) * target));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, [target, duration, startAnimation]);
  return count;
}

const LpIconLightning = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={C.accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>;
const LpIconChart = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={C.accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>;
const LpIconGrid = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={C.accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>;
const LpIconShield = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={C.accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>;
const LpIconCloud = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={C.accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 10h-1.26A8 8 0 109 20h9a5 5 0 000-10z"/></svg>;
const LpIconDownload = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={C.accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>;
const LpIconLock = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={C.accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>;
const LpIconServer = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={C.accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="20" height="8" rx="2" ry="2"/><rect x="2" y="14" width="20" height="8" rx="2" ry="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/></svg>;

function LpBrandLogo({ size = 32, animated = false }) {
  const s = size;
  const sw = 1.5;
  if (SPACCA) return <img src={SPACCA_LOGO} alt="Spacca il Mattone" style={{ height: Math.max(34, s * 1.8), width: "auto", display: "block" }} />;
  if (!animated) {
    // Versione statica — nessuna animazione CSS necessaria
    return (
      <svg width={s} height={s * 0.875} viewBox="0 0 32 28" fill="none" xmlns="http://www.w3.org/2000/svg">
        <g style={{ transform: "translateX(-3px)" }}>
          <path d="M2 26V6l13-4v24" stroke={C.accent} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
          <rect x="5" y="10" width="3" height="3" rx="0.5" stroke={C.accent} strokeWidth={sw} />
          <rect x="5" y="17" width="3" height="3" rx="0.5" stroke={C.accent} strokeWidth={sw} />
          <rect x="11" y="10" width="3" height="3" rx="0.5" stroke={C.accent} strokeWidth={sw} />
        </g>
        <g style={{ transform: "translateX(3px)" }}>
          <path d="M17 2v24l13 0V8z" stroke={C.accent} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
          <rect x="20" y="12" width="3" height="3" rx="0.5" stroke={C.accent} strokeWidth={sw} />
          <rect x="20" y="19" width="3" height="3" rx="0.5" stroke={C.accent} strokeWidth={sw} />
          <rect x="26" y="12" width="3" height="3" rx="0.5" stroke={C.accent} strokeWidth={sw} />
        </g>
        <line x1="16" y1="4" x2="16" y2="26" stroke={C.accent} strokeWidth={1} strokeDasharray="3 2" />
      </svg>
    );
  }
  const dl = "lp-strokeDraw 1.5s ease-out forwards";
  const splitDelay = "1.8s";
  return (
    <svg width={s} height={s * 0.875} viewBox="0 0 32 28" fill="none" xmlns="http://www.w3.org/2000/svg">
      {/* Metà sinistra edificio */}
      <g style={{ animation: `lp-splitLeft 0.8s ease-out ${splitDelay} forwards` }}>
        <path d="M2 26V6l13-4v24" stroke={C.accent} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"
          style={{ strokeDasharray: 80, strokeDashoffset: 80, animation: dl }} />
        {/* Finestre sinistra */}
        <rect x="5" y="10" width="3" height="3" rx="0.5" stroke={C.accent} strokeWidth={sw}
          style={{ strokeDasharray: 20, strokeDashoffset: 20, animation: `lp-strokeDraw 1s ease-out 0.6s forwards` }} />
        <rect x="5" y="17" width="3" height="3" rx="0.5" stroke={C.accent} strokeWidth={sw}
          style={{ strokeDasharray: 20, strokeDashoffset: 20, animation: `lp-strokeDraw 1s ease-out 0.8s forwards` }} />
        <rect x="11" y="10" width="3" height="3" rx="0.5" stroke={C.accent} strokeWidth={sw}
          style={{ strokeDasharray: 20, strokeDashoffset: 20, animation: `lp-strokeDraw 1s ease-out 0.7s forwards` }} />
      </g>
      {/* Metà destra edificio */}
      <g style={{ animation: `lp-split 0.8s ease-out ${splitDelay} forwards` }}>
        <path d="M17 2v24l13 0V8z" stroke={C.accent} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"
          style={{ strokeDasharray: 90, strokeDashoffset: 90, animation: dl }} />
        {/* Finestre destra */}
        <rect x="20" y="12" width="3" height="3" rx="0.5" stroke={C.accent} strokeWidth={sw}
          style={{ strokeDasharray: 20, strokeDashoffset: 20, animation: `lp-strokeDraw 1s ease-out 0.7s forwards` }} />
        <rect x="20" y="19" width="3" height="3" rx="0.5" stroke={C.accent} strokeWidth={sw}
          style={{ strokeDasharray: 20, strokeDashoffset: 20, animation: `lp-strokeDraw 1s ease-out 0.9s forwards` }} />
        <rect x="26" y="12" width="3" height="3" rx="0.5" stroke={C.accent} strokeWidth={sw}
          style={{ strokeDasharray: 20, strokeDashoffset: 20, animation: `lp-strokeDraw 1s ease-out 0.8s forwards` }} />
      </g>
      {/* Linea di frazionamento centrale */}
      <line x1="16" y1="4" x2="16" y2="26" stroke={C.accent} strokeWidth={1} strokeDasharray="3 2"
        style={{ opacity: 0, animation: `lp-strokeDraw 0.6s ease-out ${splitDelay} forwards` }} />
    </svg>
  );
}

function LpDashboardMockup({ compact = false }) {
  return (
    <div style={{ background: C.card, borderRadius: 12, overflow: "hidden`, border: `1px solid ${C.border}`, boxShadow: `0 20px 60px rgba(${NAVY_RGB},0.15)" }}>
      <div style={{ background: C.navy, padding: "10px 16px", display: "flex", gap: 6, alignItems: "center" }}>
        <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#ff5f56" }} />
        <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#ffbd2e" }} />
        <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#27c93f" }} />
        <span style={{ color: "rgba(255,255,255,0.5)", fontSize: 11, marginLeft: 8, fontFamily: "-apple-system, sans-serif" }}>{SPACCA ? "SPACCA IL MATTONE — Conto Economico" : "LORENZO LOSETO — Conto Economico"}</span>
      </div>
      <div style={{ background: C.greenBg, borderLeft: `3px solid ${C.green}`, margin: "12px 12px 8px", borderRadius: 4, padding: "8px 12px" }}>
        <span style={{ color: C.green, fontWeight: 700, fontSize: compact ? 10 : 12, fontFamily: "-apple-system, sans-serif" }}>✓ Operazione sostenibile — Margine positivo in tutti gli scenari</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, padding: "4px 12px 12px" }}>
        {[
          { label: "MARGINE NETTO", value: "+87.400 €", color: C.green },
          { label: "ROI", value: "34,2%", color: C.accent },
          { label: "ROI ANNUO", value: "51,3%", color: C.accent },
          { label: "INVESTIMENTO", value: "255.600 €", color: C.dark },
        ].map((kpi, i) => (
          <div key={i} style={{ background: C.bg, borderRadius: 6, padding: compact ? "6px 8px" : "10px 12px" }}>
            <div style={{ color: C.textLight, fontSize: compact ? 7 : 9, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase" }}>{kpi.label}</div>
            <div style={{ color: kpi.color, fontSize: compact ? 14 : 18, fontWeight: 700, fontFamily: "'Georgia', serif" }}>{kpi.value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

const fmt = (n) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0 }).format(n);
const fmtEur = (n) => fmt(Math.round(n)) + " €";
const fmtPct = (n) => (n * 100).toFixed(1) + "%";
const fmtMq = (n) => fmt(Math.round(n)) + " mq";
const fmtMesi = (n) => Math.round(n) + (Math.round(n) === 1 ? " mese" : " mesi");
// Tema "Spacca il Mattone" (Lorenzo, 10 nov 2026: "armonizza la pagina del calcolatore dentro la community con la grafica di Spacca il Mattone").
// Si attiva quando il calcolatore si apre dalla community (utm_source=community) o con ?tema=spacca, resta memorizzato (localStorage ll_tema)
// finché non si apre con ?tema=base. La WebView di Spacca usa sempre il tema, senza salvarlo.
const SPACCA = (() => {
  if (isNative || typeof window === "undefined") return false;
  if (IN_SPACCA_APP) return true;
  try {
    const q = new URLSearchParams(window.location.search);
    if (q.get("tema") === "base") { localStorage.removeItem("ll_tema"); return false; }
    if (q.get("tema") === "spacca" || q.get("utm_source") === "community") { localStorage.setItem("ll_tema", "spacca"); return true; }
    return localStorage.getItem("ll_tema") === "spacca";
  } catch { return false; }
})();
const SPACCA_LOGO = "https://www.lorenzoloseto.com/images/spacca/logo-spacca-mattone.webp";
const SPACCA_COMMUNITY = "https://spaccailmattone.lorenzoloseto.com/dashboard";
const NAVY_RGB = SPACCA ? "37,21,27" : "13,34,64";      // C.navy in rgb, per le trasparenze
const ACCENT_RGB = SPACCA ? "168,23,56" : "196,132,29"; // C.accent in rgb
const C = SPACCA ? {
  bg: "#faf7f8", card: "#FFFFFF", dark: "#2b151c", navy: "#25151b",
  accent: "#a81738", accentLight: "#fde8ec", green: "#1c7c3c", greenBg: "#e5f6ea",
  red: "#db3150", redBg: "#fde8ec", border: "#e6dde1", borderDark: "#d9d0d5",
  text: "#2b151c", textMid: "#71636b", textLight: "#9a8d93", goldBar: "#ffd23b",
  inputBg: "#faf7f8", inputBorder: "#d9d0d5", inputFocus: "#a81738", highlight: "#fff7e0",
  navy2: "#321820", navy3: "#3b2029", goldLight: "#ffe27a",
} : {
  bg: "#F8F7F4", card: "#FFFFFF", dark: "#1B2A4A", navy: "#0D2240",
  accent: "#C4841D", accentLight: "#F5E6CC", green: "#1A7F37", greenBg: "#E6F4EA",
  red: "#C82333", redBg: "#FDE8E8", border: "#E5E1D8", borderDark: "#D0CCC3",
  text: "#1B2A4A", textMid: "#5A6578", textLight: "#8E95A2", goldBar: "#C4841D",
  inputBg: "#FAFAF8", inputBorder: "#D0CCC3", inputFocus: "#C4841D", highlight: "#FFF8ED",
  navy2: "#162D50", navy3: "#1A3558", goldLight: "#E8B85D",
};
/** Font e sfondo del tema Spacca il Mattone: da mettere nella radice delle pagine (App e ContoEconomicoPage). */
export function SpaccaTema() {
  if (!SPACCA) return null;
  return <style>{`
    body { background: #25151b !important; }
    body, body * { font-family: 'DM Sans', -apple-system, Arial, sans-serif !important; }
    h1, h2, h3, h4 { font-family: Manrope, 'DM Sans', Arial, sans-serif !important; letter-spacing: -0.3px; }
    code, pre, .mono { font-family: ui-monospace, Menlo, monospace !important; }
  `}</style>;
}

const DEFAULT_DATA = {
  via: "", civico: "", citta: "", prezzoAcquisto: 200000, metratura: 120, numUnita: 3,
  prezzoVenditaMq: 3200, venditaMode: "mq", alloggi: [], costoRistMq: 500, costoRistCorpo: 0, durataOp: 8,
  oneriComunali: 5000, costiProfessionisti: 15000, provvigioniInPct: 0, provvigioniPct: 0.03, notaio: 0, bufferPct: 0.15, tasseAcquistoPct: 0.09,
  allacciamentiUtenze: 0, bolletteGasLuce: 0, consulenzeTecniche: 0, rendering: 0, imu: 0, speseCondominio: 0,
  speseBancarieSomma: 0, speseBancariePct: 0, interessiSomma: 0, interessiPct: 0,
  renditaCatastale: 0, acquistoDaImpresa: false, tipoAcquisto: "societa",
  // MESSA A REDDITO — seconda "uscita" dell'operazione: invece di rivendere, si affitta.
  // Riusa l'investimento iniziale calcolato sopra e ci costruisce sopra rendita e cash flow.
  reddito: {
    tipo: "lungo",                 // lungo (4+4) | transitorio/studenti | breve (turistico)
    canoneMensile: 900,            // lungo e transitorio
    mesiSfitto: 1,                 // mesi vuoti stimati in un anno
    prezzoNotte: 90,               // solo affitto breve
    occupazionePct: 0.6,           // solo affitto breve
    pulizieANotte: 12,             // solo affitto breve
    commissionePiattaformaPct: 0.15, // solo affitto breve (Airbnb/Booking)
    imuAnnua: 0, condominioAnnuo: 0, manutenzioneAnnua: 0, assicurazioneAnnua: 0,
    gestionePct: 0,                // agenzia/property manager, % sul canone lordo
    regimeFiscale: "cedolare21",   // cedolare21 | cedolare10 | irpef | societa
    aliquotaIrpef: 0.35,           // usata solo con regime irpef
    mutuoImporto: 0, mutuoTassoPct: 0.035, mutuoAnni: 20,
  },
  appalto: {
    committentiList: [{ nome: "", sede: "", cf: "", rea: "", pec: "" }],
    appaltatoreNome: "", appaltatoreSede: "",
    appaltatoreCf: "", appaltatoreRea: "", appaltatorePec: "",
    appaltatoreRappresentante: "",
    foglio: "", particella: "", subalterni: "", categoria: "A3/A5",
    costoAppalto: 0, durataLavoriMesi: 0, dataContratto: "", linkDocumento: "",
    direttoreLavori: "",
    sal1Pct: 25, sal2Pct: 50, sal3Pct: 75, sal4Pct: 100,
    penaleGiornaliera: 100,
    computoMetrico: [],
  },
  planimetria: null, planimetriaProgetto: null,
  linkImmobile: "", linkComparabile: "",
};
// ============================================================
// IMPOSTE DI ACQUISTO — motore condiviso (calcolatore completo + conto economico)
// Società vs persona fisica (prima/seconda casa), da privato (registro,
// con prezzo-valore se c'è la rendita) o da impresa (IVA).
// ============================================================
function calcImposteAcquisto(prezzoIn, renditaIn, daImpresaIn) {
  const prezzo = prezzoIn || 0;
  const rendita = renditaIn || 0;
  const daImpresa = !!daImpresaIn;
  const stimaSuPrezzo = !daImpresa && rendita <= 0;
  const vcPrima = rendita * 1.05 * 110; // valore catastale prima casa
  const vcAltri = rendita * 1.05 * 120; // valore catastale altri immobili
  let opzioni;
  if (daImpresa) {
    opzioni = [
      { key: "societa", nome: "Società", imposte: prezzo * 0.10 + 600, dettaglio: "IVA 10% sul prezzo + 600 € fisse", note: "Per la società l'IVA è in genere detraibile o compensabile. Nessun vincolo di rivendita, costi deducibili, utile tassato IRES 24% (+ IRAP)." },
      { key: "privato_seconda", nome: "Persona fisica — 2ª casa", imposte: prezzo * 0.10 + 600, dettaglio: "IVA 10% sul prezzo + 600 € fisse", note: "L'IVA resta un costo pieno. Se rivendi entro 5 anni la plusvalenza è tassata (IRPEF o sostitutiva 26%). Operazioni ripetute rischiano la riqualifica come attività d'impresa." },
      { key: "privato_prima", nome: "Persona fisica — 1ª casa", imposte: prezzo * 0.04 + 600, dettaglio: "IVA 4% sul prezzo + 600 € fisse", note: "Vincoli: residenza nel Comune entro 18 mesi e niente rivendita entro 5 anni, pena decadenza (differenza d'imposta + sanzione 30%), salvo riacquisto entro 1 anno. Poco adatta a un'operazione di rivendita." },
    ];
  } else {
    const basePrima = vcPrima > 0 ? vcPrima : prezzo;
    const baseAltri = vcAltri > 0 ? vcAltri : prezzo;
    opzioni = [
      { key: "societa", nome: "Società", imposte: Math.max(1000, prezzo * 0.09) + 100, dettaglio: "Registro 9% sul prezzo + 100 € ipo-catastali", note: "Niente prezzo-valore: il 9% si paga sul prezzo pieno. In compenso nessun vincolo di rivendita, costi deducibili e utile tassato in società (IRES 24% + IRAP)." },
      { key: "privato_seconda", nome: "Persona fisica — 2ª casa", imposte: Math.max(1000, baseAltri * 0.09) + 100, dettaglio: rendita > 0 ? "Registro 9% sul valore catastale + 100 €" : "Registro 9% (stima sul prezzo) + 100 €", note: "Con il prezzo-valore il 9% si paga sul valore catastale, spesso molto più basso del prezzo. Se rivendi entro 5 anni la plusvalenza è tassata (IRPEF o sostitutiva 26%); operazioni ripetute rischiano la riqualifica come attività d'impresa." },
      { key: "privato_prima", nome: "Persona fisica — 1ª casa", imposte: Math.max(1000, basePrima * 0.02) + 100, dettaglio: rendita > 0 ? "Registro 2% sul valore catastale + 100 €" : "Registro 2% (stima sul prezzo) + 100 €", note: "Vincoli: residenza nel Comune entro 18 mesi, nessun'altra prima casa e niente rivendita entro 5 anni, pena decadenza (differenza d'imposta + sanzione 30%). Poco adatta a un'operazione di rivendita." },
    ];
  }
  const minImposte = Math.min(...opzioni.map((o) => o.imposte));
  return { daImpresa, stimaSuPrezzo, opzioni: opzioni.map((o) => ({ ...o, pctEff: prezzo > 0 ? o.imposte / prezzo : 0, best: o.imposte === minImposte })) };
}

const DEFAULT_SCENARI = { varPrezzoDown: -0.10, varCostiUp: 0.20, mesiExtra: 4, varPrezzoUp: 0.10, varCostiDown: -0.10, mesiMeno: 2 };
const RIST_INIT = [
  // --- COSTI TECNICI ---
  { nome: "SCIA", gruppo: "costiTecnici", qty: 0, unita: "Corpo", prezzo: 2000, prezzoIA: 900, desc: "Segnalazione Certificata di Inizio Attività: pratica per interventi che modificano la distribuzione interna (es. spostamento tramezzi o bagni). Onorario del tecnico per predisposizione e deposito in Comune." },
  { nome: "CILA", gruppo: "costiTecnici", qty: 0, unita: "Corpo", prezzo: 800, prezzoIA: 800, desc: "Comunicazione Inizio Lavori Asseverata: pratica più semplice della SCIA, per interventi di manutenzione straordinaria senza modifiche strutturali o distributive rilevanti." },
  { nome: "Permesso di costruire", gruppo: "costiTecnici", qty: 0, unita: "Corpo", prezzo: 3000, prezzoIA: 3000, desc: "Titolo edilizio per interventi più incisivi (cambio di destinazione d'uso, frazionamento, aumento di volumetria). Solo onorario tecnico: gli oneri di urbanizzazione sono una voce separata." },
  { nome: "Progetto termico", gruppo: "costiTecnici", qty: 0, unita: "Corpo", prezzo: 1000, prezzoIA: 500, desc: "Relazione tecnica di legge (L.10/91, D.Lgs 192/2005) e attestato di prestazione energetica (APE) per il nuovo impianto termico." },
  { nome: "Agibilità parziale", gruppo: "costiTecnici", qty: 0, unita: "Corpo", prezzo: 2000, prezzoIA: 800, desc: "Attestazione che certifica l'idoneità all'uso di una o più unità già pronte, mentre altre sono ancora in corso di realizzazione: tipica dopo un frazionamento." },
  // --- MURATURE ---
  { nome: "Assistenza muraria", gruppo: "murature", qty: 0, unita: "Corpo", prezzo: 5000, prezzoIA: 2500, desc: "Piccoli lavori edili di supporto agli impiantisti (tracce a muro, ripristini) durante la posa degli impianti elettrico, idraulico e termico." },
  { nome: "Demolizione murature", gruppo: "murature", qty: 0, unita: "Mq", prezzo: 15, prezzoIA: 35, desc: "Abbattimento di tramezzi e pareti divisorie esistenti per ridefinire la distribuzione degli ambienti." },
  { nome: "Smontaggio e smaltimento infissi", gruppo: "murature", qty: 0, unita: "Corpo", prezzo: 50, prezzoIA: 70, desc: "Rimozione dei vecchi infissi (porte e finestre) e smaltimento in discarica autorizzata." },
  { nome: "Ricostruzione murature", gruppo: "murature", qty: 0, unita: "Mq", prezzo: 70, prezzoIA: 55, desc: "Realizzazione di nuove pareti divisorie in laterizio per la nuova distribuzione interna." },
  { nome: "Intonaco", gruppo: "murature", qty: 0, unita: "Mq", prezzo: 10, prezzoIA: 15, desc: "Rasatura e intonacatura delle pareti dopo demolizioni/ricostruzioni, prima delle finiture." },
  { nome: "Massetto alleggerito", gruppo: "murature", qty: 0, unita: "Mq", prezzo: 30, prezzoIA: 20, desc: "Sottofondo leggero steso sui solai per il passaggio degli impianti e la posa del pavimento, senza sovraccaricare la struttura." },
  { nome: "Cappotto", gruppo: "murature", qty: 0, unita: "Mq", prezzo: 50, prezzoIA: 70, desc: "Isolamento termico a cappotto sulle superfici esterne: riduce le dispersioni di calore e migliora la classe energetica." },
  { nome: "Guaina terrazzo", gruppo: "murature", qty: 0, unita: "Mq", prezzo: 35, prezzoIA: 35, desc: "Membrana impermeabilizzante posata su terrazzi e balconi per proteggere dalle infiltrazioni d'acqua." },
  { nome: "Sistemazione balconi", gruppo: "murature", qty: 0, unita: "Corpo", prezzo: 400, prezzoIA: 450, desc: "Ripristino e messa a norma della struttura dei balconi (ringhiere, intonaci, cordoli) prima delle finiture." },
  // --- IMPIANTI ---
  { nome: "Idrico/fognante", gruppo: "impianti", qty: 0, unita: "Corpo", prezzo: 250, prezzoIA: 180, desc: "Realizzazione o rifacimento delle tubazioni di adduzione acqua e scarico fognario dell'unità." },
  { nome: "Impianto elettrico", gruppo: "impianti", qty: 0, unita: "Corpo", prezzo: 5000, prezzoIA: 6500, desc: "Rifacimento completo dell'impianto elettrico (quadro, cablaggi, prese, punti luce) a norma." },
  { nome: "Impianto termico", gruppo: "impianti", qty: 0, unita: "Corpo", prezzo: 2500, prezzoIA: 5000, desc: "Realizzazione dell'impianto di riscaldamento (caldaia, tubazioni, radiatori) per l'unità." },
  { nome: "Elementi radianti", gruppo: "impianti", qty: 0, unita: "Corpo", prezzo: 250, prezzoIA: 350, desc: "Radiatori o pannelli radianti collegati all'impianto termico, uno per ogni ambiente da riscaldare." },
  { nome: "Pompa di calore", gruppo: "impianti", qty: 0, unita: "Corpo", prezzo: 800, prezzoIA: 900, desc: "Unità per riscaldamento/raffrescamento e produzione di acqua calda ad alta efficienza energetica." },
  { nome: "Split", gruppo: "impianti", qty: 0, unita: "Corpo", prezzo: 400, prezzoIA: 1200, desc: "Climatizzatore split (unità interna + esterna) per il raffrescamento/riscaldamento di un ambiente." },
  { nome: "Canalizzato", gruppo: "impianti", qty: 0, unita: "Corpo", prezzo: 7000, prezzoIA: 5500, desc: "Impianto di climatizzazione con canalizzazioni a soffitto, senza unità interne a vista." },
  { nome: "Scaldabagno elettrico", gruppo: "impianti", qty: 0, unita: "Corpo", prezzo: 450, prezzoIA: 400, desc: "Boiler elettrico per la produzione di acqua calda sanitaria, alternativo alla caldaia." },
  { nome: "Termo arredo", gruppo: "impianti", qty: 0, unita: "Corpo", prezzo: 150, prezzoIA: 200, desc: "Scaldasalviette tradizionale collegato all'impianto termico, tipico dei bagni." },
  { nome: "Termoarredo elettrico", gruppo: "impianti", qty: 0, unita: "Corpo", prezzo: 180, prezzoIA: 300, desc: "Scaldasalviette con resistenza elettrica propria, indipendente dall'impianto di riscaldamento." },
  // --- RIFINITURE ---
  { nome: "Battiscopa", gruppo: "rifiniture", qty: 0, unita: "Ml", prezzo: 20, prezzoIA: 20, desc: "Profilo di finitura alla base delle pareti, fornitura e posa al metro lineare." },
  { nome: "Battiscopa balconi", gruppo: "rifiniture", qty: 0, unita: "Ml", prezzo: 20, prezzoIA: 10, desc: "Battiscopa per esterni/balconi, in materiale resistente alle intemperie." },
  { nome: "Controsoffitto", gruppo: "rifiniture", qty: 0, unita: "Mq", prezzo: 50, prezzoIA: 40, desc: "Controsoffitto in cartongesso per nascondere impianti a vista o uniformare l'altezza dei soffitti." },
  { nome: "Controsoffitto umidi (zone bagno)", gruppo: "rifiniture", qty: 0, unita: "Mq", prezzo: 70, prezzoIA: 60, desc: "Controsoffitto in cartongesso idrorepellente per bagni e zone umide." },
  { nome: "Infissi completi con tapparella e motore", gruppo: "rifiniture", qty: 0, unita: "Mq", prezzo: 750, prezzoIA: 600, desc: "Finestre/porte-finestre complete di tapparella motorizzata, fornitura e posa al mq." },
  { nome: "Lavabo", gruppo: "rifiniture", qty: 0, unita: "Corpo", prezzo: 100, prezzoIA: 150, desc: "Fornitura e posa del lavabo da bagno." },
  { nome: "Mobile bagno", gruppo: "rifiniture", qty: 0, unita: "Corpo", prezzo: 250, prezzoIA: 400, desc: "Mobile con lavabo integrato o vano sottolavabo per il bagno." },
  { nome: "Pavimento balconi e posa", gruppo: "rifiniture", qty: 0, unita: "Mq", prezzo: 35, prezzoIA: 40, desc: "Pavimentazione per esterni (balconi/terrazzi), fornitura e posa." },
  { nome: "Pavimento gres e posa", gruppo: "rifiniture", qty: 0, unita: "Mq", prezzo: 35, prezzoIA: 45, desc: "Pavimento in gres porcellanato per interni, fornitura e posa." },
  { nome: "Pavimento parquet", gruppo: "rifiniture", qty: 0, unita: "Mq", prezzo: 90, prezzoIA: 80, desc: "Pavimento in legno (parquet), fornitura e posa." },
  { nome: "Piatto doccia", gruppo: "rifiniture", qty: 0, unita: "Corpo", prezzo: 230, prezzoIA: 350, desc: "Fornitura e posa del piatto doccia." },
  { nome: "Pitturazioni esterne", gruppo: "rifiniture", qty: 0, unita: "Mq", prezzo: 15, prezzoIA: 20, desc: "Tinteggiatura delle facciate esterne dell'edificio." },
  { nome: "Porta blindata", gruppo: "rifiniture", qty: 0, unita: "Corpo", prezzo: 1000, prezzoIA: 1100, desc: "Porta d'ingresso blindata, sola fornitura (la posa è una voce separata)." },
  { nome: "Porta filo muro", gruppo: "rifiniture", qty: 0, unita: "Corpo", prezzo: 350, prezzoIA: 500, desc: "Porta interna a scomparsa a filo con la parete, senza cornici a vista." },
  { nome: "Porta scrigno", gruppo: "rifiniture", qty: 0, unita: "Corpo", prezzo: 380, prezzoIA: 450, desc: "Porta scorrevole a scomparsa dentro la parete (a scrigno)." },
  { nome: "Porte battente", gruppo: "rifiniture", qty: 0, unita: "Corpo", prezzo: 350, prezzoIA: 350, desc: "Porte interne classiche a battente, sola fornitura." },
  { nome: "Posa in opera sanitari", gruppo: "rifiniture", qty: 0, unita: "Corpo", prezzo: 30, prezzoIA: 50, desc: "Manodopera per l'installazione dei sanitari (wc, bidet, lavabo, piatto doccia)." },
  { nome: "Posa porta", gruppo: "rifiniture", qty: 0, unita: "Corpo", prezzo: 60, prezzoIA: 90, desc: "Manodopera per l'installazione di una porta interna già fornita." },
  { nome: "Posa porta blindata", gruppo: "rifiniture", qty: 0, unita: "Corpo", prezzo: 100, prezzoIA: 300, desc: "Manodopera per l'installazione della porta blindata." },
  { nome: "Rivestimenti bagno e posa", gruppo: "rifiniture", qty: 0, unita: "Corpo", prezzo: 60, prezzoIA: 50, desc: "Piastrelle a parete per il bagno, fornitura e posa." },
  { nome: "Rubinetteria completa per sanitari e doccia", gruppo: "rifiniture", qty: 0, unita: "Corpo", prezzo: 450, prezzoIA: 350, desc: "Set di rubinetteria per lavabo, doccia e bidet/wc, fornitura e posa." },
  { nome: "Soglie balconi", gruppo: "rifiniture", qty: 0, unita: "Mq", prezzo: 10, prezzoIA: 40, desc: "Soglie in pietra o gres per il passaggio verso i balconi." },
  { nome: "Tinteggiatura interna", gruppo: "rifiniture", qty: 0, unita: "Mq", prezzo: 20, prezzoIA: 10, desc: "Pittura delle pareti interne." },
  { nome: "Wc/Bidet", gruppo: "rifiniture", qty: 0, unita: "Corpo", prezzo: 150, prezzoIA: 200, desc: "Fornitura e posa di wc e bidet." },
];
const RIST_GRUPPI = { costiTecnici: "Costi tecnici", murature: "Murature", impianti: "Impianti", rifiniture: "Rifiniture" };
function mergeRistItems(saved) {
  const bySaved = new Map((saved || []).map((it) => [it.nome, it]));
  return RIST_INIT.map((master) => {
    const s = bySaved.get(master.nome);
    return { ...master, qty: s?.qty ?? 0, prezzo: s?.prezzo ?? master.prezzo, selApp: s?.selApp ?? false };
  });
}

// ============================================================
// SHARE LINK — Supabase snapshots (link corti)
// ============================================================
// senzaNda (Lorenzo, 16 nov 2026): il link si apre subito, senza identificazione né firma.
// La scelta sta dentro lo snapshot (nda: false), non nell'indirizzo: chi riceve un link con NDA
// non può toglierla cambiando il link.
async function saveProjectSnapshot(projectId, name, data, scenari, comparabili, ristItems, senzaNda) {
  const payload = {
    ...(senzaNda ? { nda: false } : {}),
    n: name, d: data, s: scenari, c: comparabili,
    r: (ristItems || []).filter(it => it.qty > 0).map(it => ({ n: it.nome, q: it.qty, p: it.prezzo })),
  };
  const { data: row, error } = await supabase.from("shared_snapshots").insert({ project_data: payload, project_id: projectId }).select("id").single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, id: row.id };
}
async function loadProjectSnapshot(id) {
  const { data: row, error } = await supabase.from("shared_snapshots").select("project_data").eq("id", id).single();
  if (error || !row) return null;
  const compact = row.project_data;
  const ristItems = mergeRistItems((compact.r || []).map(({ n, q, p }) => ({ nome: n, qty: q, prezzo: p })));
  return {
    name: compact.n || "Progetto condiviso",
    senzaNda: compact.nda === false,
    data: { ...DEFAULT_DATA, ...compact.d },
    scenari: { ...DEFAULT_SCENARI, ...compact.s },
    comparabili: compact.c || [{ indirizzo: "", mq: 0, prezzo: 0, prezzoMq: 0, note: "" }],
    ristItems,
  };
}

// ============================================================
// CODICE FISCALE VALIDATION
// ============================================================
const CF_MONTHS = 'ABCDEHLMPRST';
const CF_ODD = {'0':1,'1':0,'2':5,'3':7,'4':9,'5':13,'6':15,'7':17,'8':19,'9':21,'A':1,'B':0,'C':5,'D':7,'E':9,'F':13,'G':15,'H':17,'I':19,'J':21,'K':2,'L':4,'M':18,'N':20,'O':11,'P':3,'Q':6,'R':8,'S':12,'T':14,'U':16,'V':10,'W':22,'X':25,'Y':24,'Z':23};
const CF_EVEN = {'0':0,'1':1,'2':2,'3':3,'4':4,'5':5,'6':6,'7':7,'8':8,'9':9,'A':0,'B':1,'C':2,'D':3,'E':4,'F':5,'G':6,'H':7,'I':8,'J':9,'K':10,'L':11,'M':12,'N':13,'O':14,'P':15,'Q':16,'R':17,'S':18,'T':19,'U':20,'V':21,'W':22,'X':23,'Y':24,'Z':25};
function cfExtract(s) {
  const clean = s.toUpperCase().replace(/[^A-Z]/g, '');
  return { cons: clean.split('').filter(c => !'AEIOU'.includes(c)), vow: clean.split('').filter(c => 'AEIOU'.includes(c)) };
}
function cfSurname(cognome) {
  const { cons, vow } = cfExtract(cognome);
  return [...cons, ...vow, 'X', 'X', 'X'].slice(0, 3).join('');
}
function cfName(nome) {
  const { cons, vow } = cfExtract(nome);
  if (cons.length >= 4) return [cons[0], cons[2], cons[3]].join('');
  return [...cons, ...vow, 'X', 'X', 'X'].slice(0, 3).join('');
}
function cfCheckChar(first15) {
  let sum = 0;
  for (let i = 0; i < 15; i++) { sum += (i % 2 === 0) ? (CF_ODD[first15[i]] || 0) : (CF_EVEN[first15[i]] || 0); }
  return 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[sum % 26];
}
function validateCF(cf, nome, cognome, giorno, mese, anno, sesso) {
  if (!cf || cf.length !== 16) return "Il codice fiscale deve essere di 16 caratteri";
  const u = cf.toUpperCase();
  if (!/^[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]$/.test(u)) return "Formato codice fiscale non valido";
  if (u.slice(0, 3) !== cfSurname(cognome)) return "Il cognome non corrisponde al codice fiscale";
  if (u.slice(3, 6) !== cfName(nome)) return "Il nome non corrisponde al codice fiscale";
  if (u.slice(6, 8) !== String(anno).slice(-2)) return "L'anno di nascita non corrisponde al codice fiscale";
  if (u[8] !== CF_MONTHS[mese - 1]) return "Il mese di nascita non corrisponde al codice fiscale";
  const expectedDay = sesso === 'F' ? giorno + 40 : giorno;
  if (u.slice(9, 11) !== String(expectedDay).padStart(2, '0')) return "Il giorno o il sesso non corrisponde al codice fiscale";
  if (!/^[A-Z]\d{3}$/.test(u.slice(11, 15))) return "Codice comune non valido nel codice fiscale";
  if (u[15] !== cfCheckChar(u.slice(0, 15))) return "Il carattere di controllo del codice fiscale non è corretto";
  return null;
}

// Parse share link ID on page load (data loaded async in useEffect)
const __sharedId = new URLSearchParams(window.location.search).get("s");
if (__sharedId) window.history.replaceState({}, "", window.location.pathname);

// ============================================================
// REUSABLE COMPONENTS
// ============================================================
function WizardNumberInput({ value, onChange, suffix, step = 1, min = 0, max, autoFocus = true }) {
  const ref = useRef(null);
  useEffect(() => { if (autoFocus && ref.current) ref.current.focus(); }, [autoFocus]);
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", background: C.card, borderRadius: 8, border: `2px solid ${C.accent}`, maxWidth: 320, margin: "0 auto", boxShadow: "0 2px 12px rgba(0,0,0,0.06)" }}>
      <input ref={ref} type="number" value={value} onChange={(e) => onChange(Number(e.target.value) || 0)} step={step} min={min} max={max}
        style={{ flex: 1, background: "transparent", border: "none", outline: "none", color: C.dark, fontSize: 34, fontWeight: 700, textAlign: "center", padding: "14px 16px", fontFamily: "'Georgia', 'Times New Roman', serif", width: "100%", minWidth: 0 }} />
      {suffix && <span style={{ padding: "0 16px 0 0", color: C.textMid, fontSize: 16, fontWeight: 600 }}>{suffix}</span>}
    </div>
  );
}
function WizardSlider({ value, onChange, min, max, step = 1, labels, unit }) {
  return (
    <div style={{ maxWidth: 360, margin: "0 auto" }}>
      <div style={{ textAlign: "center", marginBottom: 14 }}>
        <span style={{ color: C.dark, fontSize: 52, fontWeight: 700, fontFamily: "'Georgia', serif" }}>{value}</span>
        {unit && <span style={{ color: C.textMid, fontSize: 20, marginLeft: 6 }}>{unit}</span>}
      </div>
      <input type="range" value={value} onChange={(e) => onChange(Number(e.target.value))} min={min} max={max} step={step}
        style={{ width: "100%", accentColor: C.accent, height: 6, cursor: "pointer" }} />
      {labels && (
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
          {labels.map((l, i) => <span key={i} style={{ color: C.textLight, fontSize: 12 }}>{l}</span>)}
        </div>
      )}
    </div>
  );
}
function TrustpilotGate({ locked, canUnlock, onGoReview, onUnlock, onLogin, children }) {
  if (!locked) return children;
  return (
    <div style={{ position: "relative" }}>
      <div style={{ filter: "blur(6px)", pointerEvents: "none", userSelect: "none" }} aria-hidden="true">{children}</div>
      <div style={{ position: "fixed", inset: 0, zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, pointerEvents: "none" }}>
        <div style={{ pointerEvents: "auto", background: "#FFF", border: `1px solid ${C.border}`, borderRadius: 8, padding: "28px 24px", maxWidth: 380, textAlign: "center", boxShadow: "0 8px 30px rgba(0,0,0,0.18)" }}>
          <div style={{ fontWeight: 700, fontSize: 16, color: C.dark, marginBottom: 8, fontFamily: "-apple-system, sans-serif" }}>Sblocca questa sezione</div>
          <div style={{ fontSize: 13, color: C.textMid, marginBottom: 18, fontFamily: "-apple-system, sans-serif", lineHeight: 1.5 }}>Lasciaci una recensione su Trustpilot — bastano 30 secondi — e sblocchi subito questa e le altre sezioni avanzate del calcolatore.</div>
          <button onClick={onGoReview} style={{ background: C.navy, color: "#FFF", border: "none", borderRadius: 6, padding: "11px 20px", fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: "-apple-system, sans-serif", width: "100%", marginBottom: 10 }}>Lascia una recensione su Trustpilot →</button>
          {onLogin && <div style={{ fontSize: 12, color: C.textMid, margin: "0 0 12px", fontFamily: "-apple-system, sans-serif", lineHeight: 1.5 }}>Sei membro <b>Spacca il Mattone Professional</b>? <button onClick={onLogin} style={{ background: "none", border: "none", padding: 0, color: C.accent, fontWeight: 700, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif", textDecoration: "underline" }}>Accedi con il tuo account</button> e hai tutto sbloccato.</div>}
          <button onClick={onUnlock} disabled={!canUnlock} style={{ background: "none", border: "none", color: canUnlock ? C.accent : C.textLight, fontSize: 12, fontWeight: 600, cursor: canUnlock ? "pointer" : "not-allowed", textDecoration: canUnlock ? "underline" : "none", fontFamily: "-apple-system, sans-serif" }}>{canUnlock ? "Ho lasciato la recensione, sblocca" : "Ho lasciato la recensione, sblocca (attendi qualche secondo…)"}</button>
        </div>
      </div>
    </div>
  );
}
function InfoTip({ text }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <span style={{ position: "relative", display: "inline-flex", marginLeft: 5, verticalAlign: "middle" }} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-label="Spiegazione" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o); }}
        style={{ width: 14, height: 14, borderRadius: "50%", border: `1px solid ${C.inputBorder}`, background: "transparent", color: C.textLight, fontSize: 9, fontWeight: 700, lineHeight: 1, padding: 0, cursor: "help", fontFamily: "Georgia, serif", fontStyle: "italic", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>i</button>
      {open && (
        <span style={{ position: "absolute", bottom: "calc(100% + 7px)", left: "50%", transform: "translateX(-50%)", width: 210, maxWidth: "70vw", background: C.navy, color: "#FDFDFB", fontSize: 11, fontWeight: 400, lineHeight: 1.5, padding: "8px 10px", borderRadius: 6, zIndex: 200, boxShadow: "0 4px 14px rgba(0,0,0,0.25)", textTransform: "none", letterSpacing: 0, whiteSpace: "normal", textAlign: "left", pointerEvents: "none" }}>
          {text}
          <span style={{ position: "absolute", top: "100%", left: "50%", transform: "translateX(-50%)", border: "5px solid transparent", borderTopColor: C.navy }} />
        </span>
      )}
    </span>
  );
}
function DashInput({ label, value, onChange, suffix, step = 1, min = 0, max, note, disabled, info }) {
  const [focused, setFocused] = useState(false);
  const [localVal, setLocalVal] = useState(String(value));
  const valRef = useRef(value);
  if (!focused && value !== valRef.current) { setLocalVal(String(value)); valRef.current = value; }
  return (
    <div style={{ marginBottom: 10 }}>
      <label style={{ color: C.textMid, fontSize: 11, fontWeight: 600, letterSpacing: 0.3, display: "block", marginBottom: 3, textTransform: "uppercase" }}>{label}<InfoTip text={info} /></label>
      <div style={{ display: "flex", alignItems: "center", background: disabled ? "#f0f0f0" : C.inputBg, borderRadius: 4, border: `1px solid ${focused ? C.inputFocus : C.inputBorder}`, transition: "border-color 0.15s" }}>
        <input type="number" value={focused ? localVal : value} onChange={(e) => { if (disabled) return; setLocalVal(e.target.value); onChange(Number(e.target.value) || 0); }}
          onFocus={(e) => { setFocused(true); setLocalVal(String(value)); e.target.select(); }} onBlur={() => { setFocused(false); if (localVal === "" || isNaN(Number(localVal))) { setLocalVal(String(value)); } }} step={step} min={min} max={max} disabled={disabled}
          style={{ flex: 1, background: "transparent", border: "none", outline: "none", color: disabled ? C.textLight : C.dark, fontSize: 14, fontWeight: 600, padding: "7px 8px", fontFamily: "inherit", width: "100%", minWidth: 0 }} />
        {suffix && <span style={{ padding: "0 8px 0 0", color: C.textLight, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}>{suffix}</span>}
      </div>
      {note && <p style={{ color: C.textLight, fontSize: 10, margin: "2px 0 0" }}>{note}</p>}
    </div>
  );
}
function DashTextInput({ label, value, onChange, placeholder, disabled, info }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <label style={{ color: C.textMid, fontSize: 11, fontWeight: 600, letterSpacing: 0.3, display: "block", marginBottom: 3, textTransform: "uppercase" }}>{label}<InfoTip text={info} /></label>
      <input type="text" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} disabled={disabled}
        style={{ width: "100%", boxSizing: "border-box", background: disabled ? "#f0f0f0" : C.inputBg, border: `1px solid ${C.inputBorder}`, borderRadius: 4, color: disabled ? C.textLight : C.dark, fontSize: 14, fontWeight: 600, padding: "7px 8px", outline: "none", fontFamily: "inherit" }} />
    </div>
  );
}
function DashTextArea({ label, value, onChange, placeholder, disabled, info, rows = 3 }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <label style={{ color: C.textMid, fontSize: 11, fontWeight: 600, letterSpacing: 0.3, display: "block", marginBottom: 3, textTransform: "uppercase" }}>{label}<InfoTip text={info} /></label>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} disabled={disabled} rows={rows}
        style={{ width: "100%", boxSizing: "border-box", background: disabled ? "#f0f0f0" : C.inputBg, border: `1px solid ${C.inputBorder}`, borderRadius: 4, color: disabled ? C.textLight : C.dark, fontSize: 14, fontWeight: 600, padding: "7px 8px", outline: "none", fontFamily: "inherit", resize: "vertical" }} />
    </div>
  );
}
function DashPctInput({ label, value, onChange, note, disabled, info }) {
  return <DashInput label={label} value={Math.round((value || 0) * 1000) / 10} onChange={(v) => onChange(v / 100)} suffix="%" step={0.5} min={-100} max={100} note={note} disabled={disabled} info={info} />;
}
function DataRow({ label, value, highlight, bold, border = true }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0", borderBottom: border ? `1px solid ${C.border}` : "none", background: highlight ? C.highlight : "transparent", marginLeft: highlight ? -8 : 0, marginRight: highlight ? -8 : 0, paddingLeft: highlight ? 8 : 0, paddingRight: highlight ? 8 : 0 }}>
      <span style={{ color: bold ? C.dark : C.textMid, fontSize: 13, fontWeight: bold ? 700 : 400 }}>{label}</span>
      <span style={{ color: C.dark, fontSize: 13, fontWeight: bold ? 700 : 600, fontFamily: "'Georgia', serif" }}>{value}</span>
    </div>
  );
}
function KpiCard({ label, value, subvalue, positive, negative, accent, colorOverride }) {
  const color = colorOverride || (positive ? C.green : negative ? C.red : accent ? C.accent : C.dark);
  return (
    <div style={{ background: C.card, borderRadius: 6, padding: "12px 14px", border: `1px solid ${C.border}`, boxShadow: "0 1px 4px rgba(0,0,0,0.04)", overflow: "hidden" }}>
      <div style={{ color: C.textMid, fontSize: 10, fontWeight: 700, letterSpacing: 0.8, textTransform: "uppercase", marginBottom: 4 }}>{label}</div>
      <div style={{ color, fontSize: 20, fontWeight: 700, fontFamily: "'Georgia', serif", lineHeight: 1.1, wordBreak: "break-word" }}>{value}</div>
      {subvalue && <div style={{ color: C.textLight, fontSize: 11, marginTop: 2 }}>{subvalue}</div>}
    </div>
  );
}
function ScenarioBlock({ title, subtitle, margine, roi, roiAnn, durata, investimento, color, borderColor }) {
  const isPos = margine >= 0;
  return (
    <div style={{ flex: 1, background: C.card, borderRadius: 6, border: `1px solid ${borderColor || C.border}`, borderTop: `3px solid ${color}`, padding: 16, minWidth: 180, boxShadow: "0 1px 4px rgba(0,0,0,0.04)" }}>
      <div style={{ marginBottom: 12 }}>
        <div style={{ color, fontWeight: 700, fontSize: 12, letterSpacing: 0.8, textTransform: "uppercase" }}>{title}</div>
        {subtitle && <div style={{ color: C.textLight, fontSize: 11 }}>{subtitle}</div>}
      </div>
      <div style={{ background: isPos ? C.greenBg : C.redBg, borderRadius: 4, padding: "10px 12px", textAlign: "center", marginBottom: 10 }}>
        <div style={{ color: C.textLight, fontSize: 9, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase" }}>Margine netto</div>
        <div style={{ color: isPos ? C.green : C.red, fontSize: 22, fontWeight: 700, fontFamily: "'Georgia', serif" }}>{fmtEur(margine)}</div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
        {[["ROI", fmtPct(roi)], ["ROI annuo", fmtPct(roiAnn)], ["Investim.", fmtEur(investimento)], ["Durata", fmtMesi(durata)]].map(([l, v]) => (
          <div key={l} style={{ background: "#F5F3EE", borderRadius: 4, padding: "6px 8px", textAlign: "center" }}>
            <div style={{ color: C.textLight, fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.3 }}>{l}</div>
            <div style={{ color: C.dark, fontSize: 13, fontWeight: 600, fontFamily: "'Georgia', serif" }}>{v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================
// AUTH INPUT COMPONENT
// ============================================================
function GoogleButton({ disabled = false, beforeLogin, compact = false }) {
  const [error, setError] = useState(false);
  const startLogin = async () => {
    if (beforeLogin && !beforeLogin()) return;
    setError(false);
    try {
      const result = await DB.loginWithGoogle();
      if (!result.ok) setError(true);
    } catch {
      setError(true);
    }
  };
  return (
    <div style={{ width: compact ? "auto" : "100%" }}>
      <button type="button" disabled={disabled} onClick={startLogin}
        style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, width: "100%",
          minHeight: 46, padding: "11px 16px", background: "#fff", color: "#202124", border: "1px solid #aeb3ba",
          borderRadius: 8, cursor: disabled ? "wait" : "pointer", font: "600 15px -apple-system, sans-serif" }}>
        <svg width="18" height="18" viewBox="0 0 24 24"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
        Accedi con Google
      </button>
      {error && <div role="alert" style={{ background: C.redBg, color: C.red, padding: 8, marginTop: 6, fontSize: 14 }}>
        Non riesco ad aprire Google. Controlla la connessione e riprova.
      </div>}
    </div>
  );
}

function AuthInput({ label, type = "text", value, onChange, placeholder, autoFocus }) {
  const ref = useRef(null);
  const [showPw, setShowPw] = useState(false);
  useEffect(() => { if (autoFocus && ref.current) ref.current.focus(); }, [autoFocus]);
  const isPassword = type === "password";
  return (
    <div style={{ marginBottom: 16 }}>
      <label style={{ display: "block", color: C.textMid, fontSize: 12, fontWeight: 600, marginBottom: 4, fontFamily: "-apple-system, sans-serif" }}>{label}</label>
      <div style={{ position: "relative" }}>
        <input ref={ref} type={isPassword && showPw ? "text" : type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
          style={{ width: "100%", boxSizing: "border-box", padding: isPassword ? "10px 42px 10px 14px" : "10px 14px", border: `1px solid ${C.borderDark}`, borderRadius: 6, fontSize: 15, color: C.dark, outline: "none", fontFamily: "-apple-system, sans-serif", background: C.card }} />
        {isPassword && (
          <button type="button" onClick={() => setShowPw(p => !p)} style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", padding: 4, color: C.textLight, lineHeight: 1, display: "flex", alignItems: "center" }} title={showPw ? "Nascondi password" : "Mostra password"}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              {showPw ? (<><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></>) : (<><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></>)}
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}

// ============================================================
// RISULTATI DEL CALCOLO E RICHIESTA FACOLTATIVA DI RICONTATTO
// ============================================================
function LeadGateModal({ form, setForm, error, submitting, privacy, setPrivacy, onSubmit, onSkip, onClose, onShowPrivacy }) {
  return (
    <div onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} style={{ position: "fixed", inset: 0, background: `rgba(${NAVY_RGB},0.85)`, backdropFilter: "blur(4px)", zIndex: 5000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, overflowY: "auto" }}>
      <div onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" && e.target.tagName === "INPUT" && !submitting) onSubmit(); }} style={{ background: "#FFF", borderRadius: 12, maxWidth: 440, width: "100%", boxSizing: "border-box", padding: "28px 24px", position: "relative", boxShadow: "0 20px 60px rgba(0,0,0,0.4)" }}>
        <button onClick={onClose} aria-label="Chiudi" style={{ position: "absolute", top: 12, right: 12, background: "none", border: "none", color: "#9AA7B8", fontSize: 22, cursor: "pointer", lineHeight: 1, padding: 4 }}>×</button>
        <div style={{ height: 6, background: "#EEE", borderRadius: 3, marginBottom: 6 }}>
          <div style={{ height: 6, width: "90%", background: C.accent, borderRadius: 3 }} />
        </div>
        <div style={{ color: C.accent, fontSize: 11, fontWeight: 700, letterSpacing: 1.5, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif", marginBottom: 16 }}>Analisi completata al 90%</div>
        <h2 style={{ color: C.dark, fontSize: 22, fontWeight: 700, lineHeight: 1.3, margin: "0 0 8px", fontFamily: "'Georgia', serif" }}>I tuoi risultati sono pronti</h2>
        <p style={{ color: C.textMid, fontSize: 14, lineHeight: 1.5, margin: "0 0 20px", fontFamily: "-apple-system, sans-serif" }}>Puoi vedere subito margine, ROI e scenari. Se vuoi parlarne con il team, lascia nome ed email per ricevere una risposta sulla tua operazione.</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <input type="text" value={form.nome} onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))} placeholder="Nome e cognome" autoComplete="name" autoFocus
            style={{ width: "100%", boxSizing: "border-box", background: "#F7F9FB", border: "2px solid #D8E0E8", borderRadius: 8, color: C.dark, fontSize: 16, fontWeight: 600, padding: "13px 14px", outline: "none", fontFamily: "-apple-system, sans-serif" }} />
          <input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} placeholder="La tua email" inputMode="email" autoCapitalize="none" autoComplete="email"
            style={{ width: "100%", boxSizing: "border-box", background: "#F7F9FB", border: "2px solid #D8E0E8", borderRadius: 8, color: C.dark, fontSize: 16, fontWeight: 600, padding: "13px 14px", outline: "none", fontFamily: "-apple-system, sans-serif" }} />
          <label style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>
            <input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} style={{ marginTop: 3, flexShrink: 0 }} />
            <span style={{ color: C.textMid, fontSize: 12, lineHeight: 1.4 }}>Ho preso visione dell’<button type="button" onClick={onShowPrivacy} style={{ textDecoration: "underline", background: "none", border: 0, color: "inherit", font: "inherit", cursor: "pointer" }}>informativa privacy</button>.</span>
          </label>
          {error && <div style={{ background: "#FDECEC", border: "1px solid #F5C6C6", borderRadius: 6, color: "#B3261E", fontSize: 13, padding: "10px 12px", fontFamily: "-apple-system, sans-serif" }}>{error}</div>}
          <button onClick={onSubmit} disabled={submitting} style={{ background: C.accent, color: "#FFF", border: "none", borderRadius: 8, padding: "15px 20px", fontWeight: 700, fontSize: 16, cursor: submitting ? "wait" : "pointer", fontFamily: "-apple-system, sans-serif", opacity: submitting ? 0.7 : 1, boxShadow: `0 4px 16px rgba(${ACCENT_RGB},0.35)` }}>
            {submitting ? "Invio in corso…" : "Chiedi un ricontatto"}
          </button>
          <button type="button" onClick={onSkip} disabled={submitting} style={{ minHeight: 44, background: "#FFF", borderRadius: 8, border: `1px solid ${C.accent}`, color: C.dark, fontWeight: 700, cursor: "pointer" }}>Mostrami i risultati</button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// WIZARD STEPS
// ============================================================
const STEPS = [
  { id: "welcome", title: "Nuovo\nconto economico", subtitle: "Costruisci l'analisi della tua operazione immobiliare. Potrai condividerla con protezione NDA al termine.", isWelcome: true },
  { id: "tipoAcquisto", title: "Come acquisti l'immobile?", subtitle: "Cambia le imposte di acquisto (registro o IVA) e quindi il margine dell'operazione.", type: "buyerType" },
  { id: "indirizzo", title: "Indirizzo dell'immobile", subtitle: "Inserisci l'indirizzo per identificare questa operazione.", type: "address" },
  { id: "acquisto", title: "Superficie e prezzo di acquisto", subtitle: "Due dati per partire: quanto è grande l'immobile e quanto lo paghi.", type: "number-group", fields: [
    { field: "metratura", label: "Superficie calpestabile", suffix: "mq", step: 5 },
    { field: "prezzoAcquisto", label: "Prezzo di acquisto", suffix: "€", step: 5000 },
  ] },
  { id: "vendita", title: "Vendita e ristrutturazione", subtitle: "A quanto rivendi al mq e quanto costa ristrutturare al mq.", type: "number-group", fields: [
    { field: "prezzoVenditaMq", label: "Prezzo di vendita al mq", suffix: "€/mq", step: 100 },
    { field: "costoRistMq", label: "Costo ristrutturazione al mq", suffix: "€/mq", step: 50 },
  ] },
  { id: "durata", title: "Durata dell'operazione", subtitle: "Tempistica prevista dalla firma all'ultima vendita.", field: "durataOp", type: "slider", min: 3, max: 24, labels: ["3 mesi", "12", "24 mesi"], unit: "mesi" },
];

// ============================================================
// ADMIN DASHBOARD
// ============================================================
const EVENT_LABELS = {
  login: "Accesso", logout: "Uscita", register: "Registrazione",
  project_create: "Nuovo progetto", project_open: "Apertura", project_save: "Salvataggio",
  project_delete: "Eliminazione", project_share: "Condivisione", link_share: "Link condiviso",
  snapshot_view: "Visualizzazione", wizard_step_change: "Step wizard", excel_export: "Export Excel",
  scenario_toggle: "Analisi scenari",
};
const EVENT_COLORS = {
  login: C.green, logout: C.textLight, register: C.accent,
  project_create: C.navy, project_open: "#3B82F6", project_save: "#6B7B94",
  project_delete: C.red, project_share: C.accent, link_share: "#8B5CF6",
  snapshot_view: "#0EA5E9", wizard_step_change: "#6B7B94", excel_export: C.green,
  scenario_toggle: "#D97706",
};

function AdminDashboard({ user, onClose }) {
  // --- EXISTING STATES ---
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("overview");
  const [stats, setStats] = useState(null);
  const [userList, setUserList] = useState([]);
  const [recentEvents, setRecentEvents] = useState([]);
  const [funnelData, setFunnelData] = useState(null);
  const [dailyActive, setDailyActive] = useState([]);
  const [visitors, setVisitors] = useState([]);
  const [leadsList, setLeadsList] = useState([]);
  const [anonBehavior, setAnonBehavior] = useState(null);

  // --- NEW STATES for management ---
  const [allProjects, setAllProjects] = useState([]);
  const [allShares, setAllShares] = useState([]);

  // UI control states
  const [searchTerm, setSearchTerm] = useState("");
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [actionStatus, setActionStatus] = useState(null);
  const [selectedUser, setSelectedUser] = useState(null);
  const [userDetails, setUserDetails] = useState(null);
  const [selectedProject, setSelectedProject] = useState(null);
  const [activityFilter, setActivityFilter] = useState("");

  // --- DATA LOADING ---
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [statsRes, usersRes, eventsRes, funnelRes, dauRes, projectsRes, sharesRes, visitorsRes, leadsRes, anonRes] = await Promise.all([
        supabase.rpc("admin_get_stats", { admin_email: ADMIN_EMAIL }),
        supabase.rpc("admin_get_users", { admin_email: ADMIN_EMAIL }),
        supabase.rpc("admin_get_recent_events", { admin_email: ADMIN_EMAIL }),
        supabase.rpc("admin_get_funnel", { admin_email: ADMIN_EMAIL }),
        supabase.rpc("admin_get_dau", { admin_email: ADMIN_EMAIL }),
        supabase.rpc("admin_get_all_projects", { admin_email: ADMIN_EMAIL }),
        supabase.rpc("admin_get_all_shares", { admin_email: ADMIN_EMAIL }),
        supabase.rpc("admin_get_all_visitors", { admin_email: ADMIN_EMAIL }),
        supabase.rpc("admin_get_leads", { admin_email: ADMIN_EMAIL }),
        supabase.rpc("admin_get_anonymous_behavior", { admin_email: ADMIN_EMAIL, days_back: 60 }),
      ]);
      if (statsRes.data) setStats(statsRes.data);
      if (usersRes.data) setUserList(usersRes.data);
      if (eventsRes.data) setRecentEvents(eventsRes.data);
      if (funnelRes.data) setFunnelData(funnelRes.data);
      if (dauRes.data) setDailyActive(dauRes.data);
      if (projectsRes.data) setAllProjects(projectsRes.data);
      if (sharesRes.data) setAllShares(sharesRes.data);
      if (visitorsRes.data) setVisitors(visitorsRes.data);
      if (leadsRes.data) setLeadsList(leadsRes.data);
      if (anonRes.data) setAnonBehavior(anonRes.data);
    } catch (e) { console.error("Admin load error:", e); }
    setLoading(false);
  }, []);

  const reloadData = useCallback(async () => {
    try {
      const [statsRes, usersRes, projectsRes, sharesRes, visitorsRes] = await Promise.all([
        supabase.rpc("admin_get_stats", { admin_email: ADMIN_EMAIL }),
        supabase.rpc("admin_get_users", { admin_email: ADMIN_EMAIL }),
        supabase.rpc("admin_get_all_projects", { admin_email: ADMIN_EMAIL }),
        supabase.rpc("admin_get_all_shares", { admin_email: ADMIN_EMAIL }),
        supabase.rpc("admin_get_all_visitors", { admin_email: ADMIN_EMAIL }),
      ]);
      if (statsRes.data) setStats(statsRes.data);
      if (usersRes.data) setUserList(usersRes.data);
      if (projectsRes.data) setAllProjects(projectsRes.data);
      if (sharesRes.data) setAllShares(sharesRes.data);
      if (visitorsRes.data) setVisitors(visitorsRes.data);
    } catch (e) { console.error("Admin reload error:", e); }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  // --- TOAST ---
  const showStatus = useCallback((type, message) => {
    setActionStatus({ type, message });
    setTimeout(() => setActionStatus(null), 3500);
  }, []);

  // --- ACTION HANDLERS ---
  const handleResetPassword = (email) => {
    setConfirmDialog({
      title: "Reset password",
      message: `Verra inviata un'email di reset password a ${email}. L'utente dovra cliccare il link per impostare una nuova password.`,
      confirmLabel: "Invia email di reset",
      danger: false, loading: false,
      onConfirm: async () => {
        setConfirmDialog(prev => prev ? { ...prev, loading: true } : null);
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: WEB_ORIGIN });
        setConfirmDialog(null);
        if (error) showStatus("error", `Errore: ${error.message}`);
        else showStatus("success", `Email di reset inviata a ${email}`);
      },
    });
  };

  const handleAdminDeleteProject = (project) => {
    setConfirmDialog({
      title: "Elimina progetto",
      message: `Stai per eliminare "${project.name}" di ${project.owner_name || "utente sconosciuto"}. Verranno eliminati anche condivisioni, snapshot e visitatori. Azione irreversibile.`,
      confirmLabel: "Elimina progetto",
      danger: true, loading: false,
      onConfirm: async () => {
        setConfirmDialog(prev => prev ? { ...prev, loading: true } : null);
        const { error } = await supabase.rpc("admin_delete_project", { admin_email: ADMIN_EMAIL, target_project_id: project.id });
        setConfirmDialog(null);
        if (error) showStatus("error", `Errore: ${error.message}`);
        else { showStatus("success", "Progetto eliminato"); await reloadData(); }
      },
    });
  };

  const handleAdminRemoveShare = (share) => {
    setConfirmDialog({
      title: "Rimuovi condivisione",
      message: `Rimuovere l'accesso di ${share.shared_with_email} al progetto "${share.project_name}"?`,
      confirmLabel: "Rimuovi",
      danger: true, loading: false,
      onConfirm: async () => {
        setConfirmDialog(prev => prev ? { ...prev, loading: true } : null);
        const { error } = await supabase.rpc("admin_remove_share", { admin_email: ADMIN_EMAIL, target_project_id: share.project_id, target_email: share.shared_with_email });
        setConfirmDialog(null);
        if (error) showStatus("error", `Errore: ${error.message}`);
        else { showStatus("success", "Condivisione rimossa"); await reloadData(); }
      },
    });
  };

  const handleAdminDeleteUser = (userItem) => {
    if (ADMIN_EMAILS.includes(userItem.email)) { showStatus("error", "Non puoi eliminare l'account admin"); return; }
    setConfirmDialog({
      title: "Elimina utente",
      message: `ATTENZIONE: Stai per eliminare DEFINITIVAMENTE ${userItem.name || ""} (${userItem.email}) e TUTTI i suoi dati: profilo, progetti, condivisioni, snapshot, visitatori ed eventi. IRREVERSIBILE.`,
      confirmLabel: "Elimina utente e tutti i dati",
      danger: true, loading: false,
      onConfirm: async () => {
        setConfirmDialog(prev => prev ? { ...prev, loading: true } : null);
        try {
          // Try Edge Function first for complete auth deletion
          const { data: { session } } = await supabase.auth.getSession();
          let edgeFunctionWorked = false;
          if (session?.access_token) {
            try {
              const resp = await fetch(`${SB_URL}/functions/v1/admin-delete-user`, {
                method: "POST",
                headers: { "Content-Type": "application/json", "Authorization": `Bearer ${session.access_token}` },
                body: JSON.stringify({ admin_email: ADMIN_EMAIL, target_user_id: userItem.user_id }),
              });
              if (resp.ok) {
                const result = await resp.json();
                if (result.ok) edgeFunctionWorked = true;
              }
            } catch (e) { /* Edge Function not deployed, fallback to RPC */ }
          }
          if (!edgeFunctionWorked) {
            // Fallback: delete user data only (profile + data, auth.users entry remains)
            const { error } = await supabase.rpc("admin_delete_user_data", { admin_email: ADMIN_EMAIL, target_user_id: userItem.user_id });
            if (error) { setConfirmDialog(null); showStatus("error", `Errore: ${error.message}`); return; }
          }
          setConfirmDialog(null);
          showStatus("success", "Utente eliminato");
          await reloadData();
        } catch (err) { setConfirmDialog(null); showStatus("error", `Errore: ${err.message}`); }
      },
    });
  };

  const handleViewUserDetails = async (userId) => {
    try {
      const { data, error } = await supabase.rpc("admin_get_user_details", { admin_email: ADMIN_EMAIL, target_user_id: userId });
      if (error) { showStatus("error", `Errore: ${error.message}`); return; }
      setUserDetails(typeof data === "string" ? JSON.parse(data) : data);
      setSelectedUser(userId);
    } catch (e) { showStatus("error", `Errore: ${e.message}`); }
  };

  // --- TABS ---
  const tabs = [
    { id: "overview", label: "Panoramica" },
    { id: "users", label: "Utenti" },
    { id: "projects", label: "Progetti" },
    { id: "shares", label: "Condivisioni" },
    { id: "visitors", label: "Visitatori" },
    { id: "leads", label: "Lead" },
    { id: "activity", label: "Attivita" },
    { id: "analytics", label: "Comportamento" },
  ];

  // --- STYLES ---
  const cardStyle = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: "18px 20px", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" };
  const kpiVal = { color: C.dark, fontSize: 28, fontWeight: 700, margin: "4px 0 2px" };
  const kpiLabel = { color: C.textMid, fontSize: 12, fontWeight: 600, fontFamily: "-apple-system, sans-serif", textTransform: "uppercase", letterSpacing: 0.5 };
  const thStyle = { textAlign: "left", padding: "8px 10px", color: C.textMid, fontWeight: 700, fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5 };
  const tdStyle = { padding: "10px 10px", color: C.textMid, fontSize: 13, fontFamily: "-apple-system, sans-serif" };
  const searchStyle = { width: "100%", boxSizing: "border-box", padding: "10px 14px", border: `1px solid ${C.borderDark}`, borderRadius: 6, fontSize: 14, color: C.dark, outline: "none", fontFamily: "-apple-system, sans-serif", background: C.card, marginBottom: 16 };
  const actionBtn = (color, bg) => ({ background: bg || "transparent", color: color, border: `1px solid ${color}`, borderRadius: 4, padding: "4px 10px", fontWeight: 600, fontSize: 11, cursor: "pointer", fontFamily: "-apple-system, sans-serif", whiteSpace: "nowrap" });
  const fmtDate = (d) => d ? new Date(d).toLocaleDateString("it-IT", { day: "2-digit", month: "short", year: "numeric" }) : "-";
  const fmtDateTime = (d) => d ? new Date(d).toLocaleDateString("it-IT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "-";

  // ============================================================
  // TAB: PANORAMICA
  // ============================================================
  const renderOverview = () => {
    if (!stats) return null;
    const s = typeof stats === "string" ? JSON.parse(stats) : (Array.isArray(stats) ? stats[0] : stats);
    const kpis = [
      { label: "Utenti totali", value: s.total_users || 0, color: C.navy },
      { label: "Nuovi (7gg)", value: s.new_users_7d || 0, color: C.green },
      { label: "Nuovi (30gg)", value: s.new_users_30d || 0, color: C.accent },
      { label: "Progetti totali", value: s.total_projects || 0, color: C.navy },
      { label: "Condivisioni", value: s.total_shares || 0, color: "#8B5CF6" },
      { label: "Visitatori NDA", value: visitors.length, color: "#0EA5E9" },
      { label: "Snapshot attivi", value: allProjects.reduce((sum, p) => sum + (p.snapshot_count || 0), 0), color: "#D97706" },
    ];
    const funnel = funnelData ? (typeof funnelData === "string" ? JSON.parse(funnelData) : (Array.isArray(funnelData) ? funnelData[0] : funnelData)) : null;
    const funnelSteps = funnel ? [
      { label: "Registrazioni", value: funnel.registrations || 0 },
      { label: "Hanno creato progetto", value: funnel.created_project || 0 },
      { label: "Hanno condiviso", value: funnel.shared_project || 0 },
      { label: "Hanno esportato", value: funnel.exported || 0 },
    ] : [];
    const maxFunnel = funnelSteps.length > 0 ? Math.max(...funnelSteps.map(f => f.value), 1) : 1;

    return (
      <div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12, marginBottom: 24 }}>
          {kpis.map((k, i) => (
            <div key={i} style={{ ...cardStyle, borderLeft: `4px solid ${k.color}` }}>
              <div style={kpiLabel}>{k.label}</div>
              <div style={kpiVal}>{k.value}</div>
            </div>
          ))}
        </div>
        {funnelSteps.length > 0 && (
          <div style={cardStyle}>
            <div style={{ color: C.dark, fontSize: 16, fontWeight: 700, marginBottom: 16 }}>Funnel di conversione</div>
            {funnelSteps.map((f, i) => (
              <div key={i} style={{ marginBottom: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <span style={{ color: C.textMid, fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>{f.label}</span>
                  <span style={{ color: C.dark, fontSize: 13, fontWeight: 700, fontFamily: "-apple-system, sans-serif" }}>{f.value}</span>
                </div>
                <div style={{ height: 8, background: C.border, borderRadius: 4, overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${(f.value / maxFunnel) * 100}%`, background: C.accent, borderRadius: 4, transition: "width 0.5s ease" }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  // ============================================================
  // TAB: UTENTI (enhanced with actions)
  // ============================================================
  const renderUsers = () => {
    const users = Array.isArray(userList) ? userList : [];
    const q = searchTerm.toLowerCase();
    const filtered = q ? users.filter(u => (u.name || "").toLowerCase().includes(q) || (u.email || "").toLowerCase().includes(q)) : users;
    return (
      <div style={cardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
          <div style={{ color: C.dark, fontSize: 16, fontWeight: 700 }}>Utenti registrati ({filtered.length})</div>
        </div>
        <input type="text" placeholder="Cerca per nome o email..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} style={searchStyle} />
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>
            <thead>
              <tr style={{ borderBottom: `2px solid ${C.border}` }}>
                {["Nome", "Email", "Registrazione", "Ultima attivita", "Progetti", "Cond.", "Azioni"].map((h) => (
                  <th key={h} style={thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((u, i) => (
                <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                  <td style={{ ...tdStyle, color: C.dark, fontWeight: 600 }}>{u.name || "-"}</td>
                  <td style={tdStyle}>{u.email || "-"}</td>
                  <td style={tdStyle}>{fmtDate(u.created_at)}</td>
                  <td style={tdStyle}>{fmtDate(u.last_active)}</td>
                  <td style={{ ...tdStyle, color: C.dark, fontWeight: 700, textAlign: "center" }}>{u.project_count ?? 0}</td>
                  <td style={{ ...tdStyle, color: C.dark, fontWeight: 700, textAlign: "center" }}>{u.share_count ?? 0}</td>
                  <td style={{ ...tdStyle, display: "flex", gap: 4, flexWrap: "wrap" }}>
                    <button onClick={() => handleViewUserDetails(u.user_id)} style={actionBtn(C.navy)}>Dettagli</button>
                    <button onClick={() => handleResetPassword(u.email)} style={actionBtn(C.accent)}>Reset pwd</button>
                    {!ADMIN_EMAILS.includes(u.email) && (
                      <button onClick={() => handleAdminDeleteUser(u)} style={actionBtn(C.red)}>Elimina</button>
                    )}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={7} style={{ ...tdStyle, textAlign: "center", color: C.textLight, padding: 24 }}>Nessun utente trovato</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  // ============================================================
  // TAB: PROGETTI (new)
  // ============================================================
  const renderProjects = () => {
    const projects = Array.isArray(allProjects) ? allProjects : [];
    const q = searchTerm.toLowerCase();
    const filtered = q ? projects.filter(p => (p.name || "").toLowerCase().includes(q) || (p.owner_name || "").toLowerCase().includes(q) || (p.owner_email || "").toLowerCase().includes(q)) : projects;
    return (
      <div style={cardStyle}>
        <div style={{ color: C.dark, fontSize: 16, fontWeight: 700, marginBottom: 16 }}>Tutti i progetti ({filtered.length})</div>
        <input type="text" placeholder="Cerca per nome progetto o proprietario..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} style={searchStyle} />
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>
            <thead>
              <tr style={{ borderBottom: `2px solid ${C.border}` }}>
                {["Progetto", "Proprietario", "Email", "Aggiornato", "Cond.", "Snap.", "Azioni"].map((h) => (
                  <th key={h} style={thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((p, i) => (
                <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                  <td style={{ ...tdStyle, color: C.dark, fontWeight: 600 }}>{p.name || "Senza nome"}</td>
                  <td style={tdStyle}>{p.owner_name || "-"}</td>
                  <td style={tdStyle}>{p.owner_email || "-"}</td>
                  <td style={tdStyle}>{fmtDate(p.updated_at)}</td>
                  <td style={{ ...tdStyle, textAlign: "center", fontWeight: 700, color: C.dark }}>{p.share_count ?? 0}</td>
                  <td style={{ ...tdStyle, textAlign: "center", fontWeight: 700, color: C.dark }}>{p.snapshot_count ?? 0}</td>
                  <td style={{ ...tdStyle, display: "flex", gap: 4 }}>
                    <button onClick={() => setSelectedProject(p)} style={actionBtn(C.navy)}>Visualizza</button>
                    <button onClick={() => handleAdminDeleteProject(p)} style={actionBtn(C.red)}>Elimina</button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={7} style={{ ...tdStyle, textAlign: "center", color: C.textLight, padding: 24 }}>Nessun progetto trovato</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  // ============================================================
  // TAB: CONDIVISIONI (new)
  // ============================================================
  const renderShares = () => {
    const shares = Array.isArray(allShares) ? allShares : [];
    const q = searchTerm.toLowerCase();
    const filtered = q ? shares.filter(s => (s.project_name || "").toLowerCase().includes(q) || (s.shared_with_email || "").toLowerCase().includes(q) || (s.owner_name || "").toLowerCase().includes(q)) : shares;
    return (
      <div style={cardStyle}>
        <div style={{ color: C.dark, fontSize: 16, fontWeight: 700, marginBottom: 16 }}>Condivisioni attive ({filtered.length})</div>
        <input type="text" placeholder="Cerca per progetto, destinatario o proprietario..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} style={searchStyle} />
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>
            <thead>
              <tr style={{ borderBottom: `2px solid ${C.border}` }}>
                {["Progetto", "Proprietario", "Condiviso con", "Permesso", "Azioni"].map((h) => (
                  <th key={h} style={thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((s, i) => (
                <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                  <td style={{ ...tdStyle, color: C.dark, fontWeight: 600 }}>{s.project_name || "-"}</td>
                  <td style={tdStyle}>{s.owner_name || "-"}</td>
                  <td style={tdStyle}>{s.shared_with_email || "-"}</td>
                  <td style={tdStyle}>
                    <span style={{ background: s.permission === "edit" ? C.accentLight : C.border, color: s.permission === "edit" ? C.accent : C.textMid, padding: "2px 8px", borderRadius: 10, fontSize: 11, fontWeight: 700 }}>
                      {s.permission === "edit" ? "Modifica" : "Lettura"}
                    </span>
                  </td>
                  <td style={tdStyle}>
                    <button onClick={() => handleAdminRemoveShare(s)} style={actionBtn(C.red)}>Rimuovi</button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={5} style={{ ...tdStyle, textAlign: "center", color: C.textLight, padding: 24 }}>Nessuna condivisione trovata</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  // ============================================================
  // TAB: VISITATORI NDA (new — fixes dead state)
  // ============================================================
  const renderVisitors = () => {
    const vis = Array.isArray(visitors) ? visitors : [];
    const q = searchTerm.toLowerCase();
    const filtered = q ? vis.filter(v => (v.nome || "").toLowerCase().includes(q) || (v.cognome || "").toLowerCase().includes(q) || (v.email || "").toLowerCase().includes(q) || (v.cf || "").toLowerCase().includes(q) || (v.project_name || "").toLowerCase().includes(q)) : vis;
    return (
      <div style={cardStyle}>
        <div style={{ color: C.dark, fontSize: 16, fontWeight: 700, marginBottom: 16 }}>Visitatori NDA ({filtered.length})</div>
        <input type="text" placeholder="Cerca per nome, cognome, email, CF o progetto..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} style={searchStyle} />
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>
            <thead>
              <tr style={{ borderBottom: `2px solid ${C.border}` }}>
                {["Nome", "Cognome", "Email", "Codice Fiscale", "Progetto", "Proprietario", "Data accesso", "NDA", "Privacy"].map((h) => (
                  <th key={h} style={thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((v, i) => (
                <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                  <td style={{ ...tdStyle, color: C.dark, fontWeight: 600 }}>{v.nome || "-"}</td>
                  <td style={{ ...tdStyle, color: C.dark }}>{v.cognome || "-"}</td>
                  <td style={tdStyle}>{v.email || "-"}</td>
                  <td style={{ ...tdStyle, fontFamily: "monospace", fontSize: 12, letterSpacing: 0.5 }}>{v.cf || "-"}</td>
                  <td style={tdStyle}>{v.project_name || "-"}</td>
                  <td style={tdStyle}>{v.owner_name || "-"}</td>
                  <td style={tdStyle}>{fmtDateTime(v.visited_at)}</td>
                  <td style={tdStyle}>
                    <span style={{ background: v.nda_accepted ? C.greenBg : C.redBg, color: v.nda_accepted ? C.green : C.red, padding: "2px 8px", borderRadius: 10, fontSize: 11, fontWeight: 700 }}>
                      {v.nda_accepted ? "Firmato" : "No"}
                    </span>
                  </td>
                  <td style={tdStyle}>
                    <span style={{ background: v.privacy_consent ? C.greenBg : C.redBg, color: v.privacy_consent ? C.green : C.red, padding: "2px 8px", borderRadius: 10, fontSize: 11, fontWeight: 700 }}>
                      {v.privacy_consent ? "OK" : "No"}
                    </span>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={9} style={{ ...tdStyle, textAlign: "center", color: C.textLight, padding: 24 }}>Nessun visitatore trovato</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  // ============================================================
  // TAB: LEAD (calcolatore-frazionamento, lorenzoloseto.com)
  // ============================================================
  const renderLeads = () => {
    const leads = Array.isArray(leadsList) ? leadsList : [];
    return (
      <div style={cardStyle}>
        <div style={{ color: C.dark, fontSize: 16, fontWeight: 700, marginBottom: 16 }}>Lead catturati dal calcolatore ({leads.length})</div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>
            <thead>
              <tr style={{ borderBottom: `2px solid ${C.border}` }}>
                {["Data", "Nome", "Email", "Telefono", "Citta", "Margine", "ROI", "Campagna"].map((h) => (
                  <th key={h} style={thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {leads.map((l, i) => {
                const campagna = l.utm_campaign || l.utm_source || "-";
                return (
                  <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                    <td style={tdStyle}>{fmtDateTime(l.created_at)}</td>
                    <td style={{ ...tdStyle, color: C.dark, fontWeight: 600 }}>{l.nome || "-"}</td>
                    <td style={tdStyle}>{l.email || "-"}</td>
                    <td style={tdStyle}>{l.telefono || "-"}</td>
                    <td style={tdStyle}>{l.citta || "-"}</td>
                    <td style={{ ...tdStyle, color: C.dark, fontWeight: 700 }}>{l.margine_eur != null ? fmtEur(l.margine_eur) : "-"}</td>
                    <td style={{ ...tdStyle, color: C.accent, fontWeight: 700 }}>{l.roi_pct != null ? l.roi_pct + "%" : "-"}</td>
                    <td style={tdStyle}>{campagna}</td>
                  </tr>
                );
              })}
              {leads.length === 0 && (
                <tr><td colSpan={8} style={{ ...tdStyle, textAlign: "center", color: C.textLight, padding: 24 }}>Nessun lead ancora catturato</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  // ============================================================
  // TAB: ATTIVITA (enhanced with filter)
  // ============================================================
  const renderActivity = () => {
    const events = Array.isArray(recentEvents) ? recentEvents : [];
    const eventTypes = [...new Set(events.map(e => e.event_type))].sort();
    const filtered = activityFilter ? events.filter(e => e.event_type === activityFilter) : events;
    return (
      <div style={cardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
          <div style={{ color: C.dark, fontSize: 16, fontWeight: 700 }}>Ultimi eventi ({filtered.length})</div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            <button onClick={() => setActivityFilter("")} style={{ background: !activityFilter ? C.navy : "transparent", color: !activityFilter ? "#FFF" : C.textMid, border: `1px solid ${C.border}`, borderRadius: 4, padding: "4px 10px", fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Tutti</button>
            {eventTypes.map(t => (
              <button key={t} onClick={() => setActivityFilter(t)} style={{ background: activityFilter === t ? (EVENT_COLORS[t] || C.navy) : "transparent", color: activityFilter === t ? "#FFF" : C.textMid, border: `1px solid ${C.border}`, borderRadius: 4, padding: "4px 10px", fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>
                {EVENT_LABELS[t] || t}
              </button>
            ))}
          </div>
        </div>
        <div style={{ display: "grid", gap: 6 }}>
          {filtered.slice(0, 100).map((ev, i) => {
            const label = EVENT_LABELS[ev.event_type] || ev.event_type;
            const color = EVENT_COLORS[ev.event_type] || C.textMid;
            return (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", background: i % 2 === 0 ? C.bg : C.card, borderRadius: 4, fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>
                <span style={{ background: color, color: "#FFF", padding: "2px 8px", borderRadius: 10, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", minWidth: 80, textAlign: "center" }}>{label}</span>
                <span style={{ color: C.textMid, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {ev.user_email || "Anonimo"} {ev.metadata && Object.keys(ev.metadata).length > 0 ? "— " + JSON.stringify(ev.metadata) : ""}
                </span>
                <span style={{ color: C.textLight, fontSize: 11, whiteSpace: "nowrap" }}>
                  {fmtDateTime(ev.created_at)}
                </span>
              </div>
            );
          })}
          {filtered.length === 0 && <div style={{ color: C.textLight, padding: 20, textAlign: "center" }}>Nessun evento registrato</div>}
        </div>
      </div>
    );
  };

  // ============================================================
  // TAB: COMPORTAMENTO (unchanged)
  // ============================================================
  const renderAnalytics = () => {
    const wizardEvents = Array.isArray(recentEvents) ? recentEvents.filter(e => e.event_type === "wizard_step_change") : [];
    const stepCounts = {};
    wizardEvents.forEach(e => { const s = e.metadata?.from_step; if (s !== undefined) stepCounts[s] = (stepCounts[s] || 0) + 1; });
    const stepKeys = Object.keys(stepCounts).sort((a, b) => Number(a) - Number(b));
    const maxStepCount = stepKeys.length > 0 ? Math.max(...stepKeys.map(k => stepCounts[k]), 1) : 1;
    const dau = Array.isArray(dailyActive) ? dailyActive : [];
    const maxDau = dau.length > 0 ? Math.max(...dau.map(d => d.active_users || 0), 1) : 1;
    const allEvents = Array.isArray(recentEvents) ? recentEvents : [];
    const featureCounts = {};
    allEvents.forEach(e => { const label = EVENT_LABELS[e.event_type] || e.event_type; featureCounts[label] = (featureCounts[label] || 0) + 1; });
    const featureKeys = Object.keys(featureCounts).sort((a, b) => featureCounts[b] - featureCounts[a]);
    const maxFeature = featureKeys.length > 0 ? Math.max(...featureKeys.map(k => featureCounts[k]), 1) : 1;
    const anon = anonBehavior || {};
    const anonFunnel = Array.isArray(anon.funnel) ? anon.funnel : [];
    const maxAnonFunnel = anonFunnel.length > 0 ? Math.max(...anonFunnel.map((f) => f.sessions || 0), 1) : 1;
    const anonDau = Array.isArray(anon.dau) ? anon.dau : [];
    const maxAnonDau = anonDau.length > 0 ? Math.max(...anonDau.map((d) => d.sessions || 0), 1) : 1;
    const anonTotals = anon.totals || {};

    return (
      <div style={{ display: "grid", gap: 16 }}>
        <div style={cardStyle}>
          <div style={{ color: C.dark, fontSize: 16, fontWeight: 700, marginBottom: 4 }}>Comportamento anonimo — lorenzoloseto.com (ultimi 60 giorni)</div>
          <div style={{ color: C.textLight, fontSize: 11, marginBottom: 16, fontFamily: "-apple-system, sans-serif" }}>Solo visitatori senza account (traffico dal lead magnet/ads), su tutto lo storico del periodo — non limitato agli ultimi 100 eventi.</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12, marginBottom: 20 }}>
            <div>
              <div style={{ color: C.textLight, fontSize: 10, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase" }}>Sessioni anonime</div>
              <div style={{ color: C.dark, fontSize: 22, fontWeight: 700 }}>{anonTotals.sessioni_totali ?? "-"}</div>
            </div>
            <div>
              <div style={{ color: C.textLight, fontSize: 10, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase" }}>Lead catturati</div>
              <div style={{ color: C.dark, fontSize: 22, fontWeight: 700 }}>{anonTotals.lead_totali ?? "-"}</div>
            </div>
            <div>
              <div style={{ color: C.textLight, fontSize: 10, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase" }}>Click sul video</div>
              <div style={{ color: C.dark, fontSize: 22, fontWeight: 700 }}>{anonTotals.video_click_totali ?? "-"}</div>
            </div>
          </div>
          {anonFunnel.length > 0 ? (
            <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 160, padding: "0 8px" }}>
              {anonFunnel.map((f) => (
                <div key={f.step} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
                  <div style={{ color: C.dark, fontSize: 12, fontWeight: 700, marginBottom: 4, fontFamily: "-apple-system, sans-serif" }}>{f.sessions}</div>
                  <div style={{ width: "100%", maxWidth: 40, height: `${(f.sessions / maxAnonFunnel) * 120}px`, background: C.accent, borderRadius: "4px 4px 0 0", minHeight: 4 }} />
                  <div style={{ color: C.textMid, fontSize: 10, marginTop: 4, fontFamily: "-apple-system, sans-serif" }}>Step {f.step}</div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: C.textLight, textAlign: "center", padding: 20 }}>Nessun dato — esegui admin_get_anonymous_behavior su Supabase per attivare questa vista.</div>
          )}
        </div>
        {anonDau.length > 0 && (
          <div style={cardStyle}>
            <div style={{ color: C.dark, fontSize: 16, fontWeight: 700, marginBottom: 16 }}>Sessioni anonime giornaliere (ultimi 60 giorni)</div>
            <div style={{ display: "grid", gap: 4 }}>
              {anonDau.map((d, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontFamily: "-apple-system, sans-serif" }}>
                  <span style={{ color: C.textMid, minWidth: 70, textAlign: "right" }}>{d.day ? new Date(d.day).toLocaleDateString("it-IT", { day: "2-digit", month: "short" }) : ""}</span>
                  <div style={{ flex: 1, height: 14, background: C.border, borderRadius: 3, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${((d.sessions || 0) / maxAnonDau) * 100}%`, background: C.accent, borderRadius: 3, minWidth: d.sessions > 0 ? 4 : 0 }} />
                  </div>
                  <span style={{ color: C.dark, fontWeight: 700, minWidth: 24 }}>{d.sessions || 0}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        <div style={cardStyle}>
          <div style={{ color: C.dark, fontSize: 16, fontWeight: 700, marginBottom: 4 }}>Funnel wizard (per step)</div>
          <div style={{ color: C.textLight, fontSize: 11, marginBottom: 12, fontFamily: "-apple-system, sans-serif" }}>Utenti registrati + anonimi insieme, solo dagli ultimi 100 eventi totali — per il dato solo-anonimo su tutto lo storico usa il grafico sopra.</div>
          {stepKeys.length > 0 ? (
            <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 180, padding: "0 8px" }}>
              {stepKeys.map((k) => (
                <div key={k} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
                  <div style={{ color: C.dark, fontSize: 12, fontWeight: 700, marginBottom: 4, fontFamily: "-apple-system, sans-serif" }}>{stepCounts[k]}</div>
                  <div style={{ width: "100%", maxWidth: 40, height: `${(stepCounts[k] / maxStepCount) * 140}px`, background: C.navy, borderRadius: "4px 4px 0 0", minHeight: 4 }} />
                  <div style={{ color: C.textMid, fontSize: 10, marginTop: 4, fontFamily: "-apple-system, sans-serif" }}>Step {k}</div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: C.textLight, textAlign: "center", padding: 20 }}>Nessun dato wizard disponibile</div>
          )}
        </div>
        <div style={cardStyle}>
          <div style={{ color: C.dark, fontSize: 16, fontWeight: 700, marginBottom: 4 }}>Utenti attivi giornalieri (ultimi 30 giorni)</div>
          <div style={{ color: C.textLight, fontSize: 11, marginBottom: 12, fontFamily: "-apple-system, sans-serif" }}>Probabilmente conta solo utenti con account registrato, non i visitatori anonimi — da verificare nella funzione admin_get_dau.</div>
          {dau.length > 0 ? (
            <div style={{ display: "grid", gap: 4 }}>
              {dau.slice(-30).map((d, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontFamily: "-apple-system, sans-serif" }}>
                  <span style={{ color: C.textMid, minWidth: 70, textAlign: "right" }}>{d.day ? new Date(d.day).toLocaleDateString("it-IT", { day: "2-digit", month: "short" }) : ""}</span>
                  <div style={{ flex: 1, height: 14, background: C.border, borderRadius: 3, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${((d.active_users || 0) / maxDau) * 100}%`, background: C.accent, borderRadius: 3, minWidth: d.active_users > 0 ? 4 : 0 }} />
                  </div>
                  <span style={{ color: C.dark, fontWeight: 700, minWidth: 24 }}>{d.active_users || 0}</span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: C.textLight, textAlign: "center", padding: 20 }}>Nessun dato DAU disponibile</div>
          )}
        </div>
        <div style={cardStyle}>
          <div style={{ color: C.dark, fontSize: 16, fontWeight: 700, marginBottom: 16 }}>Utilizzo funzionalita</div>
          {featureKeys.length > 0 ? (
            <div style={{ display: "grid", gap: 8 }}>
              {featureKeys.map((k) => (
                <div key={k} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>
                  <span style={{ color: C.textMid, minWidth: 130, textAlign: "right" }}>{k}</span>
                  <div style={{ flex: 1, height: 16, background: C.border, borderRadius: 4, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${(featureCounts[k] / maxFeature) * 100}%`, background: C.green, borderRadius: 4, minWidth: 4 }} />
                  </div>
                  <span style={{ color: C.dark, fontWeight: 700, minWidth: 30 }}>{featureCounts[k]}</span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: C.textLight, textAlign: "center", padding: 20 }}>Nessun dato disponibile</div>
          )}
        </div>
      </div>
    );
  };

  // ============================================================
  // MODAL: DETTAGLI UTENTE
  // ============================================================
  const renderUserDetailsModal = () => {
    if (!selectedUser || !userDetails) return null;
    const p = userDetails.profile || {};
    const projects = userDetails.projects || [];
    const sharesGiven = userDetails.shares_given || [];
    const sharesReceived = userDetails.shares_received || [];
    const events = userDetails.recent_events || [];
    return (
      <div style={{ position: "fixed", inset: 0, background: `rgba(${NAVY_RGB},0.5)`, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: 16 }} onClick={() => { setSelectedUser(null); setUserDetails(null); }}>
        <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, borderRadius: 10, maxWidth: 700, width: "100%", maxHeight: "85vh", overflow: "auto", boxShadow: "0 8px 32px rgba(0,0,0,0.18)", border: `1px solid ${C.border}` }}>
          <div style={{ padding: "20px 24px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ color: C.dark, fontSize: 18, fontWeight: 700 }}>{p.name || "Utente"}</div>
              <div style={{ color: C.textMid, fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>{p.email || "-"}</div>
            </div>
            <button onClick={() => { setSelectedUser(null); setUserDetails(null); }} style={{ background: "transparent", border: "none", color: C.textLight, fontSize: 22, cursor: "pointer", padding: "4px 8px" }}>x</button>
          </div>
          <div style={{ padding: "16px 24px" }}>
            {/* Profile info */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 20 }}>
              <div style={cardStyle}><div style={kpiLabel}>Privacy consent</div><div style={{ color: C.dark, fontSize: 14, fontWeight: 600, marginTop: 4, fontFamily: "-apple-system, sans-serif" }}>{p.privacy_consent_at ? fmtDateTime(p.privacy_consent_at) : "Non dato"}</div></div>
              <div style={cardStyle}><div style={kpiLabel}>Progetti</div><div style={{ color: C.dark, fontSize: 14, fontWeight: 600, marginTop: 4, fontFamily: "-apple-system, sans-serif" }}>{projects.length}</div></div>
            </div>

            {/* Projects */}
            <div style={{ color: C.dark, fontSize: 15, fontWeight: 700, marginBottom: 8 }}>Progetti ({projects.length})</div>
            {projects.length > 0 ? (
              <div style={{ marginBottom: 20 }}>
                {projects.map((proj, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px", background: i % 2 === 0 ? C.bg : C.card, borderRadius: 4, fontSize: 13, fontFamily: "-apple-system, sans-serif", marginBottom: 2 }}>
                    <span style={{ color: C.dark, fontWeight: 600 }}>{proj.name || "Senza nome"}</span>
                    <span style={{ color: C.textLight, fontSize: 11 }}>{fmtDate(proj.updated_at)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: C.textLight, fontSize: 13, fontFamily: "-apple-system, sans-serif", marginBottom: 20 }}>Nessun progetto</div>
            )}

            {/* Shares given */}
            <div style={{ color: C.dark, fontSize: 15, fontWeight: 700, marginBottom: 8 }}>Condivisioni effettuate ({sharesGiven.length})</div>
            {sharesGiven.length > 0 ? (
              <div style={{ marginBottom: 20 }}>
                {sharesGiven.map((s, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px", background: i % 2 === 0 ? C.bg : C.card, borderRadius: 4, fontSize: 13, fontFamily: "-apple-system, sans-serif", marginBottom: 2 }}>
                    <span style={{ color: C.dark }}>{s.project_name || "-"} → {s.shared_with_email}</span>
                    <span style={{ background: C.accentLight, color: C.accent, padding: "2px 6px", borderRadius: 8, fontSize: 10, fontWeight: 700 }}>{s.permission}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: C.textLight, fontSize: 13, fontFamily: "-apple-system, sans-serif", marginBottom: 20 }}>Nessuna condivisione effettuata</div>
            )}

            {/* Shares received */}
            <div style={{ color: C.dark, fontSize: 15, fontWeight: 700, marginBottom: 8 }}>Condivisioni ricevute ({sharesReceived.length})</div>
            {sharesReceived.length > 0 ? (
              <div style={{ marginBottom: 20 }}>
                {sharesReceived.map((s, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px", background: i % 2 === 0 ? C.bg : C.card, borderRadius: 4, fontSize: 13, fontFamily: "-apple-system, sans-serif", marginBottom: 2 }}>
                    <span style={{ color: C.dark }}>{s.project_name || "-"} da {s.owner_name || "-"}</span>
                    <span style={{ background: C.border, color: C.textMid, padding: "2px 6px", borderRadius: 8, fontSize: 10, fontWeight: 700 }}>{s.permission}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: C.textLight, fontSize: 13, fontFamily: "-apple-system, sans-serif", marginBottom: 20 }}>Nessuna condivisione ricevuta</div>
            )}

            {/* Recent events */}
            <div style={{ color: C.dark, fontSize: 15, fontWeight: 700, marginBottom: 8 }}>Ultimi eventi ({events.length})</div>
            {events.length > 0 ? (
              <div style={{ maxHeight: 250, overflow: "auto" }}>
                {events.map((ev, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", background: i % 2 === 0 ? C.bg : C.card, borderRadius: 4, fontSize: 12, fontFamily: "-apple-system, sans-serif", marginBottom: 1 }}>
                    <span style={{ background: EVENT_COLORS[ev.event_type] || C.textMid, color: "#FFF", padding: "1px 6px", borderRadius: 8, fontSize: 10, fontWeight: 700, whiteSpace: "nowrap" }}>{EVENT_LABELS[ev.event_type] || ev.event_type}</span>
                    <span style={{ color: C.textLight, fontSize: 10, marginLeft: "auto", whiteSpace: "nowrap" }}>{fmtDateTime(ev.created_at)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: C.textLight, fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>Nessun evento</div>
            )}

            {/* Action buttons */}
            <div style={{ display: "flex", gap: 8, marginTop: 20, paddingTop: 16, borderTop: `1px solid ${C.border}` }}>
              <button onClick={() => handleResetPassword(p.email)} style={{ background: C.accent, color: "#FFF", border: "none", borderRadius: 6, padding: "10px 20px", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Reset password</button>
              {!ADMIN_EMAILS.includes(p.email) && (
                <button onClick={() => { setSelectedUser(null); setUserDetails(null); handleAdminDeleteUser({ user_id: selectedUser, name: p.name, email: p.email }); }} style={{ background: C.red, color: "#FFF", border: "none", borderRadius: 6, padding: "10px 20px", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Elimina utente</button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  // ============================================================
  // MODAL: VISUALIZZA PROGETTO
  // ============================================================
  const renderProjectModal = () => {
    if (!selectedProject) return null;
    const p = selectedProject;
    const d = typeof p.data === "string" ? JSON.parse(p.data) : (p.data || {});
    const sc = typeof p.scenari === "string" ? JSON.parse(p.scenari) : (p.scenari || {});
    const comp = typeof p.comparabili === "string" ? JSON.parse(p.comparabili) : (p.comparabili || []);
    const rist = typeof p.rist_items === "string" ? JSON.parse(p.rist_items) : (p.rist_items || []);
    const dataFields = [
      { k: "via", l: "Indirizzo" }, { k: "civico", l: "Civico" }, { k: "citta", l: "Citta" },
      { k: "metratura", l: "Superficie calpestabile" }, { k: "numUnita", l: "Unita" },
      { k: "prezzoAcquisto", l: "Prezzo acquisto" }, { k: "prezzoVenditaMq", l: "Prezzo vendita/mq" },
      { k: "costoRistMq", l: "Costo rist./mq" }, { k: "durataOp", l: "Durata (mesi)" },
    ];
    return (
      <div style={{ position: "fixed", inset: 0, background: `rgba(${NAVY_RGB},0.5)`, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: 16 }} onClick={() => setSelectedProject(null)}>
        <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, borderRadius: 10, maxWidth: 650, width: "100%", maxHeight: "85vh", overflow: "auto", boxShadow: "0 8px 32px rgba(0,0,0,0.18)", border: `1px solid ${C.border}` }}>
          <div style={{ padding: "20px 24px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ color: C.dark, fontSize: 18, fontWeight: 700 }}>{p.name || "Progetto"}</div>
              <div style={{ color: C.textMid, fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>{p.owner_name || "-"} ({p.owner_email || "-"})</div>
            </div>
            <button onClick={() => setSelectedProject(null)} style={{ background: "transparent", border: "none", color: C.textLight, fontSize: 22, cursor: "pointer", padding: "4px 8px" }}>x</button>
          </div>
          <div style={{ padding: "16px 24px" }}>
            <div style={{ color: C.dark, fontSize: 15, fontWeight: 700, marginBottom: 12 }}>Dati operazione</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 20 }}>
              {dataFields.map(f => (
                <div key={f.k} style={{ padding: "8px 12px", background: C.bg, borderRadius: 4 }}>
                  <div style={{ color: C.textLight, fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, fontFamily: "-apple-system, sans-serif" }}>{f.l}</div>
                  <div style={{ color: C.dark, fontSize: 14, fontWeight: 600, fontFamily: "-apple-system, sans-serif", marginTop: 2 }}>{d[f.k] ?? "-"}</div>
                </div>
              ))}
            </div>

            {/* Scenari */}
            {sc && Object.keys(sc).length > 0 && (
              <>
                <div style={{ color: C.dark, fontSize: 15, fontWeight: 700, marginBottom: 8 }}>Scenari</div>
                <div style={{ padding: "10px 14px", background: C.bg, borderRadius: 6, marginBottom: 20, fontSize: 12, fontFamily: "monospace", whiteSpace: "pre-wrap", color: C.textMid, maxHeight: 200, overflow: "auto" }}>
                  {JSON.stringify(sc, null, 2)}
                </div>
              </>
            )}

            {/* Comparabili */}
            {Array.isArray(comp) && comp.length > 0 && (
              <>
                <div style={{ color: C.dark, fontSize: 15, fontWeight: 700, marginBottom: 8 }}>Comparabili ({comp.length})</div>
                <div style={{ padding: "10px 14px", background: C.bg, borderRadius: 6, marginBottom: 20, fontSize: 12, fontFamily: "monospace", whiteSpace: "pre-wrap", color: C.textMid, maxHeight: 200, overflow: "auto" }}>
                  {JSON.stringify(comp, null, 2)}
                </div>
              </>
            )}

            {/* Ristrutturazione */}
            {Array.isArray(rist) && rist.length > 0 && (
              <>
                <div style={{ color: C.dark, fontSize: 15, fontWeight: 700, marginBottom: 8 }}>Voci ristrutturazione ({rist.length})</div>
                <div style={{ padding: "10px 14px", background: C.bg, borderRadius: 6, marginBottom: 20, fontSize: 12, fontFamily: "monospace", whiteSpace: "pre-wrap", color: C.textMid, maxHeight: 200, overflow: "auto" }}>
                  {JSON.stringify(rist, null, 2)}
                </div>
              </>
            )}

            <div style={{ display: "flex", gap: 8, marginTop: 12, paddingTop: 16, borderTop: `1px solid ${C.border}` }}>
              <button onClick={() => { setSelectedProject(null); handleAdminDeleteProject(p); }} style={{ background: C.red, color: "#FFF", border: "none", borderRadius: 6, padding: "10px 20px", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Elimina progetto</button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // ============================================================
  // MAIN RENDER
  // ============================================================
  return (
    <div style={{ background: C.bg, minHeight: "100vh", fontFamily: "'Georgia', serif" }}>
      {/* Toast notification */}
      {actionStatus && (
        <div style={{ position: "fixed", top: 16, right: 16, zIndex: 10000, background: actionStatus.type === "success" ? C.green : C.red, color: "#FFF", padding: "12px 20px", borderRadius: 8, fontSize: 13, fontWeight: 600, fontFamily: "-apple-system, sans-serif", boxShadow: "0 4px 16px rgba(0,0,0,0.15)", maxWidth: 360 }}>
          {actionStatus.message}
        </div>
      )}

      {/* Confirm dialog */}
      {confirmDialog && (
        <div style={{ position: "fixed", inset: 0, background: `rgba(${NAVY_RGB},0.5)`, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999 }} onClick={() => !confirmDialog.loading && setConfirmDialog(null)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, borderRadius: 10, padding: "28px 24px", maxWidth: 440, width: "90%", boxShadow: "0 8px 32px rgba(0,0,0,0.18)", border: confirmDialog.danger ? `2px solid ${C.red}` : `1px solid ${C.border}` }}>
            <div style={{ textAlign: "center", marginBottom: 20 }}>
              <div style={{ width: 48, height: 48, borderRadius: "50%", background: confirmDialog.danger ? C.redBg : C.accentLight, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 12px", fontSize: 22 }}>
                {confirmDialog.danger ? "!" : "i"}
              </div>
              <h3 style={{ color: confirmDialog.danger ? C.red : C.dark, fontSize: 18, fontWeight: 700, margin: "0 0 8px" }}>{confirmDialog.title}</h3>
              <p style={{ color: C.textMid, fontSize: 13, margin: 0, fontFamily: "-apple-system, sans-serif", lineHeight: 1.5 }}>{confirmDialog.message}</p>
            </div>
            <button onClick={confirmDialog.onConfirm} disabled={confirmDialog.loading} style={{ background: confirmDialog.danger ? C.red : C.navy, color: "#FFF", border: "none", borderRadius: 6, padding: "11px 24px", fontWeight: 700, fontSize: 15, cursor: confirmDialog.loading ? "not-allowed" : "pointer", fontFamily: "-apple-system, sans-serif", width: "100%", opacity: confirmDialog.loading ? 0.6 : 1, marginBottom: 10 }}>
              {confirmDialog.loading ? "Attendere..." : confirmDialog.confirmLabel}
            </button>
            <button onClick={() => setConfirmDialog(null)} disabled={confirmDialog.loading} style={{ background: "transparent", color: C.textMid, border: `1px solid ${C.border}`, borderRadius: 6, padding: "10px 24px", fontWeight: 600, fontSize: 14, cursor: "pointer", fontFamily: "-apple-system, sans-serif", width: "100%" }}>
              Annulla
            </button>
          </div>
        </div>
      )}

      {/* User details modal */}
      {renderUserDetailsModal()}

      {/* Project viewer modal */}
      {renderProjectModal()}

      {/* Header */}
      <div style={{ background: C.navy }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}>
              <LpBrandLogo size={16} />
              <div style={{ color: C.accent, fontWeight: 700, fontSize: 10, letterSpacing: 2.5, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>LORENZO LOSETO — Admin</div>
            </div>
            <div style={{ color: "#FFF", fontWeight: 700, fontSize: 16 }}>Pannello di controllo</div>
          </div>
          <button onClick={onClose} style={{ background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.7)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 4, padding: "7px 14px", fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Chiudi</button>
        </div>
        <div style={{ maxWidth: 1100, margin: "0 auto", padding: "0 16px", display: "flex", gap: 0, overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
          {tabs.map((t) => (
            <button key={t.id} onClick={() => { setActiveTab(t.id); setSearchTerm(""); }} style={{
              background: activeTab === t.id ? C.accent : "transparent", color: activeTab === t.id ? "#FFF" : "rgba(255,255,255,0.6)",
              border: "none", borderRadius: "6px 6px 0 0", padding: "8px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif", whiteSpace: "nowrap", flexShrink: 0,
            }}>{t.label}</button>
          ))}
        </div>
        <div style={{ height: 3, background: C.accent }} />
      </div>

      {/* Content */}
      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "24px 16px" }}>
        {loading ? (
          <div style={{ textAlign: "center", padding: "60px 20px", color: C.textMid, fontSize: 15, fontFamily: "-apple-system, sans-serif" }}>Caricamento dati...</div>
        ) : (
          <>
            {activeTab === "overview" && renderOverview()}
            {activeTab === "users" && renderUsers()}
            {activeTab === "projects" && renderProjects()}
            {activeTab === "shares" && renderShares()}
            {activeTab === "visitors" && renderVisitors()}
            {activeTab === "leads" && renderLeads()}
            {activeTab === "activity" && renderActivity()}
            {activeTab === "analytics" && renderAnalytics()}
          </>
        )}
      </div>
    </div>
  );
}

// ============================================================
// PDF -> PNG (lazy-load pdfjs from CDN)
// ============================================================
const PDFJS_VERSION = "3.11.174";
async function loadPdfJs() {
  if (window.pdfjsLib) return window.pdfjsLib;
  await new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.min.js`;
    s.onload = resolve;
    s.onerror = () => reject(new Error("Impossibile caricare il convertitore PDF"));
    document.head.appendChild(s);
  });
  window.pdfjsLib.GlobalWorkerOptions.workerSrc =
    `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.worker.min.js`;
  return window.pdfjsLib;
}

async function pdfFileToPngDataUrl(file) {
  const pdfjs = await loadPdfJs();
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
  const scale = 2;
  const canvases = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    canvases.push(canvas);
  }
  const gap = canvases.length > 1 ? 10 : 0;
  const totalW = Math.max(...canvases.map((c) => c.width));
  const totalH = canvases.reduce((s, c) => s + c.height, 0) + (canvases.length - 1) * gap;
  const out = document.createElement("canvas");
  out.width = totalW;
  out.height = totalH;
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, totalW, totalH);
  let y = 0;
  for (const c of canvases) {
    ctx.drawImage(c, (totalW - c.width) / 2, y);
    y += c.height + gap;
  }
  return out.toDataURL("image/png");
}

// Unified upload handler for planimetrie: PDF -> PNG, image -> data URL.
async function uploadPlanimetria(file, fieldName, updFn, setBusy) {
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) { alert("File troppo grande (max 10MB)"); return; }
  if (file.type === "application/pdf") {
    try {
      setBusy && setBusy(true);
      const png = await pdfFileToPngDataUrl(file);
      updFn(fieldName, png);
    } catch (err) {
      console.error(err);
      alert("Errore nella conversione del PDF in immagine: " + (err.message || err));
    } finally {
      setBusy && setBusy(false);
    }
  } else {
    const reader = new FileReader();
    reader.onload = (ev) => updFn(fieldName, ev.target.result);
    reader.readAsDataURL(file);
  }
}

// ============================================================
// MAIN APP
// ============================================================
// ============================================================
// CONTO ECONOMICO IMMOBILIARE — pagina libera, senza login e senza salvataggio.
// Versione leggera del calcolatore: poche voci, risultato immediato,
// i dati vivono solo in memoria e spariscono chiudendo la pagina.
// Rotta: /conto-economico-immobiliare (vedi main.jsx)
// ============================================================
const CE_FISSI = { provvigionePct: 0.03, notaio: 2000, speseTecniche: 5000 };
const CE_INIT = { citta: "", linkAnnuncio: "", prezzoAcquisto: "", metratura: "", tipoAcquisto: "privato_seconda", renditaCatastale: "", costoRistMq: 1000, prezzoVenditaMq: "" };
const CE_TIPI = [
  { key: "privato_prima", label: "Prima casa", desc: "Privato, sarà la tua residenza" },
  { key: "privato_seconda", label: "Seconda casa", desc: "Privato, non è la tua prima casa" },
  { key: "societa", label: "Società", desc: "Acquisto tramite SRL o altra società" },
];

const CeBrand = IN_SPACCA_APP ? "div" : "a";
const CE_SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const CE_LBL = { display: "block", color: C.textMid, fontSize: 12, fontWeight: 700, letterSpacing: 0.6, textTransform: "uppercase", fontFamily: CE_SANS, marginBottom: 6 };
const CE_INP = { width: "100%", boxSizing: "border-box", background: C.inputBg, border: `2px solid ${C.inputBorder}`, borderRadius: 8, color: C.dark, fontSize: 18, fontWeight: 700, padding: "12px 14px", outline: "none", fontFamily: "'Georgia', serif" };
// Definiti fuori dal componente: se fossero dentro, React li ricreerebbe a ogni
// render e l'input perderebbe il focus a ogni tasto.
function CeField({ label, value, onChange, suffix, placeholder, hint, step, type = "number", autoComplete }) {
  return (
    <div>
      <label style={CE_LBL}>{label}</label>
      <div style={{ position: "relative" }}>
        <input type={type} inputMode={type === "number" ? "decimal" : "text"} min={type === "number" ? "0" : undefined} step={type === "number" ? (step || 1) : undefined} autoComplete={autoComplete || (type === "text" ? "address-level2" : "off")} value={value} placeholder={placeholder || ""} onChange={(e) => onChange(e.target.value)}
          onFocus={(e) => (e.target.style.borderColor = C.inputFocus)} onBlur={(e) => (e.target.style.borderColor = C.inputBorder)}
          style={{ ...CE_INP, paddingRight: suffix ? 64 : 14 }} />
        {suffix && <span style={{ position: "absolute", right: 14, top: "50%", transform: "translateY(-50%)", color: C.textLight, fontSize: 13, fontWeight: 600, fontFamily: CE_SANS, pointerEvents: "none" }}>{suffix}</span>}
      </div>
      {hint && <div style={{ color: C.textLight, fontSize: 12, marginTop: 5, fontFamily: CE_SANS, lineHeight: 1.4 }}>{hint}</div>}
    </div>
  );
}
function CeRow({ label, sub, value, bold, color, top }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, padding: "9px 0", borderTop: top ? `1px solid ${C.border}` : "none" }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ color: bold ? C.dark : C.text, fontSize: bold ? 15 : 14, fontWeight: bold ? 700 : 500, fontFamily: CE_SANS }}>{label}</div>
        {sub && <div style={{ color: C.textLight, fontSize: 11.5, fontFamily: CE_SANS, marginTop: 1 }}>{sub}</div>}
      </div>
      <div style={{ color: color || C.dark, fontSize: bold ? 18 : 15, fontWeight: 700, fontFamily: "'Georgia', serif", whiteSpace: "nowrap" }}>{value}</div>
    </div>
  );
}

export function ContoEconomicoPage() {
  const [f, setF] = useState(CE_INIT);
  const [inv, setInv] = useState({ nome: "", email: "", telefono: "", note: "", privacy: false });
  const [invState, setInvState] = useState({ sending: false, sent: false, error: "" });
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [cookieOk, setCookieOk] = useState(() => { try { return localStorage.getItem("cookie_consent") === "1"; } catch { return true; } });
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" && window.innerWidth < 640);
  const upd = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const updInv = (k, v) => setInv((x) => ({ ...x, [k]: v }));
  const num = (v) => { const n = parseFloat(String(v).replace(/\./g, "").replace(",", ".")); return isFinite(n) && n > 0 ? n : 0; };

  useEffect(() => {
    document.title = `Conto Economico Immobiliare — ${SPACCA ? "Spacca il Mattone" : "Lorenzo Loseto"}`;
    DB.trackEvent("page_view", { path: window.location.pathname, page: "conto-economico" });
    const h = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener("resize", h);
    return () => window.removeEventListener("resize", h);
  }, []);

  const prezzo = num(f.prezzoAcquisto), mq = num(f.metratura), rendita = num(f.renditaCatastale);
  const ristMq = num(f.costoRistMq), vendMq = num(f.prezzoVenditaMq);
  // Rendita catastale stimata senza visura (3 nov 2026): metri × rendita media al mq delle
  // abitazioni (A/2-A/7) della città, dalle Statistiche catastali 2025 dell'Agenzia delle Entrate
  // (rendita totale / superficie totale per provincia, capoluogo e non capoluogo separati).
  // La tabella sta in public/catasto-rendita.json e si scarica solo quando serve.
  const [catasto, setCatasto] = useState(null);
  useEffect(() => {
    if (catasto || !f.citta.trim()) return;
    const url = (import.meta.env.BASE_URL || "/").replace(/\/$/, "") + "/catasto-rendita.json";
    fetch(url).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && j.p) setCatasto(j); }).catch(() => {});
  }, [f.citta, catasto]);
  const stimaRendita = useMemo(() => {
    const it = catasto ? catasto.it : { cap: 6.31, non: 3.47, tutte: 4.17 };
    const chiave = f.citta.trim().split(/[(,/]/)[0].normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’\-]/g, " ").split(/\s+/).filter(Boolean).join(" ");
    const cod = catasto && chiave ? catasto.n[chiave] : null;
    if (cod && catasto.p[cod.slice(0, 2)]) {
      const prov = cod.slice(0, 2), cap = cod.endsWith("1");
      const tasso = catasto.p[prov][cap ? "cap" : "non"] || it.tutte;
      return { tasso, dove: cap ? `nel capoluogo ${f.citta.trim()}` : `nei comuni della provincia di ${prov} fuori dal capoluogo`, trovata: true };
    }
    return { tasso: it.tutte, dove: "in Italia (media nazionale)", trovata: false };
  }, [catasto, f.citta]);
  const renditaStimata = mq > 0 ? Math.max(10, Math.round((mq * stimaRendita.tasso) / 10) * 10) : 0;
  const renditaUsata = rendita > 0 ? rendita : renditaStimata;
  const renditaBassa = rendita > 0 && renditaStimata > 0 && rendita < renditaStimata * 0.5;
  const fmtTasso = (t) => t.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const imp = useMemo(() => calcImposteAcquisto(prezzo, renditaUsata, false), [prezzo, renditaUsata]);
  const opz = imp.opzioni.find((o) => o.key === f.tipoAcquisto) || imp.opzioni[0];
  const imposte = prezzo > 0 ? opz.imposte : 0;
  const provvigione = prezzo * CE_FISSI.provvigionePct;
  const ristrutturazione = mq * ristMq;
  const ready = prezzo > 0 && mq > 0 && vendMq > 0;
  // Il conto si apre dal primo dato inserito (Lorenzo, 3 nov 2026): le voci mancanti restano "da inserire".
  const iniziato = !!f.citta.trim() || prezzo > 0 || mq > 0 || vendMq > 0;
  const investimento = iniziato ? prezzo + imposte + provvigione + CE_FISSI.notaio + CE_FISSI.speseTecniche + ristrutturazione : 0;
  const costoMq = mq > 0 ? investimento / mq : 0;
  const ricavo = mq > 0 && vendMq > 0 ? vendMq * mq : 0;
  const mancanti = [prezzo > 0 ? null : "il prezzo di acquisto", mq > 0 ? null : "i metri quadrati", vendMq > 0 ? null : "il prezzo di vendita"].filter(Boolean);
  const margine = ricavo - investimento;
  const isPrivato = f.tipoAcquisto !== "societa";
  // Tasse sulla vendita (uscita). Persona fisica: plusvalenza tassata con imposta
  // sostitutiva 26%, richiesta direttamente al notaio nell'atto di vendita.
  // Società: utile tassato IRES 24% + IRAP 3,9%. Se non c'è utile, niente tasse.
  const tasseUscita = isPrivato
    ? { aliquota: 0.26, label: "Persona fisica · imposta sostitutiva 26% sulla plusvalenza, pagata al notaio nell'atto" }
    : { aliquota: 0.279, label: "Società · IRES 24% + IRAP 3,9% sull'utile" };
  const tasseVendita = margine > 0 ? margine * tasseUscita.aliquota : 0;
  const margineNetto = margine - tasseVendita;
  const roi = investimento > 0 ? margineNetto / investimento : 0;
  const fullCalcUrl = (import.meta.env.BASE_URL || "/").replace(/\/$/, "") + "/?lead=1&utm_source=conto-economico&utm_medium=link";

  // Tracking leggero: una volta al primo risultato completo.
  const trackedRef = useRef(false);
  useEffect(() => {
    if (!ready || trackedRef.current) return;
    trackedRef.current = true;
    DB.trackEvent("conto_economico_calc", { citta: f.citta.trim(), prezzo_eur: prezzo, metratura_mq: mq, tipo: f.tipoAcquisto, investimento_eur: Math.round(investimento) });
  }, [ready]);

  // Riepilogo in testo semplice: è il corpo della mail che arriva a Lorenzo.
  const riepilogoTesto = () => {
    const r = [];
    r.push("CONTO ECONOMICO IMMOBILIARE (studio indicativo)");
    r.push("");
    r.push(`Città: ${citta || "-"}`);
    if (linkAnnuncio) r.push(`Annuncio: ${linkAnnuncio}`);
    r.push(`Prezzo di acquisto: ${fmtEur(prezzo)}  (${fmtEur(prezzo / mq)}/mq)`);
    r.push(`Superficie calpestabile: ${fmtMq(mq)}`);
    r.push(`Acquisto: ${opz.nome} · da privato (imposta di registro)${renditaUsata > 0 ? ` · rendita catastale ${fmtEur(renditaUsata)}${rendita > 0 ? "" : ` (stimata: ${fmt(mq)} mq × ${fmtTasso(stimaRendita.tasso)} €/mq, media Catasto ${stimaRendita.dove})`}` : ""}`);
    r.push("");
    r.push(`Imposte di acquisto: ${fmtEur(imposte)}  (${opz.dettaglio})`);
    r.push(`Provvigione agenzia 3%: ${fmtEur(provvigione)}`);
    r.push(`Notaio: ${fmtEur(CE_FISSI.notaio)}`);
    r.push(`Spese tecniche: ${fmtEur(CE_FISSI.speseTecniche)}`);
    r.push(`Ristrutturazione: ${fmtEur(ristrutturazione)}  (${fmtMq(mq)} × ${fmtEur(ristMq)}/mq)`);
    r.push(`INVESTIMENTO TOTALE: ${fmtEur(investimento)}  (${fmtEur(costoMq)}/mq)`);
    {
      r.push("");
      r.push(`Ricavo di vendita: ${fmtEur(ricavo)}  (${fmtMq(mq)} × ${fmtEur(vendMq)}/mq)`);
      r.push(`Margine lordo: ${fmtEur(margine)}`);
      r.push(`Tasse sulla vendita: ${fmtEur(tasseVendita)}  (${tasseUscita.label})`);
      r.push(`${margineNetto >= 0 ? "MARGINE NETTO" : "PERDITA"}: ${fmtEur(margineNetto)}  (ROI netto ${fmtPct(roi)})`);
    }
    return r.join("\n");
  };

  const citta = f.citta.trim();
  const linkAnnuncio = (() => { const l = f.linkAnnuncio.trim(); return l && !/^https?:\/\//i.test(l) ? "https://" + l : l; })();
  const inviaConto = async () => {
    const nome = inv.nome.trim(), email = inv.email.trim(), telefono = inv.telefono.trim(), note = inv.note.trim();
    if (!citta) return setInvState({ sending: false, sent: false, error: "Indica la città dell'immobile (primo campo in alto)" });
    if (!nome) return setInvState({ sending: false, sent: false, error: "Inserisci il tuo nome" });
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setInvState({ sending: false, sent: false, error: "Inserisci un'email valida" });
    if (!inv.privacy) return setInvState({ sending: false, sent: false, error: "Conferma di aver preso visione dell’informativa privacy" });
    setInvState({ sending: true, sent: false, error: "" });
    const riepilogo = riepilogoTesto();
    try {
      const res = await fetch("https://api.web3forms.com/submit", {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          access_key: "bf3b6b30-9edb-4998-bfd2-e89215260f58",
          subject: `[Conto economico] ${nome} — ${citta}, ${fmtEur(prezzo)}, ${fmtMq(mq)}`,
          from_name: "Conto Economico Immobiliare", replyto: email,
          name: nome, email, telefono: telefono || "-", informativa_versione: "2026-12-01", presa_visione_il: new Date().toISOString(), citta, link_annuncio: linkAnnuncio || "-",
          message: riepilogo + (note ? `\n\nNOTE DI ${nome.toUpperCase()}:\n${note}` : "") + "\n\nInviato da lorenzoloseto.com/conto-economicofacile",
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j.success === false) throw new Error(j.message || "invio fallito");
      setInvState({ sending: false, sent: true, error: "" });
    } catch (e) {
      setInvState({ sending: false, sent: false, error: "Errore nell'invio. Riprova tra poco o scrivi a info@lorenzoloseto.com" });
    }
  };

  const invInp = { width: "100%", boxSizing: "border-box", background: SPACCA ? C.inputBg : "#F7F9FB", border: `2px solid ${SPACCA ? C.inputBorder : "#D8E0E8"}`, borderRadius: 8, color: C.dark, fontSize: 15, fontWeight: 600, padding: "11px 13px", outline: "none", fontFamily: CE_SANS };
  const resetAll = () => { setF(CE_INIT); setInv({ nome: "", email: "", telefono: "", note: "", privacy: false }); setInvState({ sending: false, sent: false, error: "" }); trackedRef.current = false; };

  return (
    <div style={{ minHeight: "100vh", background: C.bg, fontFamily: CE_SANS }}>
      {/* NAVBAR */}
      <div style={{ background: C.navy, padding: "14px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        {SPACCA
          ? <CeBrand href={IN_SPACCA_APP ? undefined : SPACCA_COMMUNITY} style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none" }}>
              <img src={SPACCA_LOGO} alt="Spacca il Mattone" style={{ height: 44, width: "auto", display: "block" }} />
              <span style={{ color: C.goldBar, fontSize: 11, fontWeight: 800, letterSpacing: 2, textTransform: "uppercase" }}>Community</span>
            </CeBrand>
          : <a href="https://lorenzoloseto.com/" style={{ color: "#FFF", fontFamily: "'Georgia', serif", fontSize: 15, fontWeight: 700, letterSpacing: 2.5, textDecoration: "none" }}>LORENZO LOSETO</a>}
        <div style={{ color: "rgba(255,255,255,0.6)", fontSize: 11, fontWeight: 700, letterSpacing: 1.2, textTransform: "uppercase", whiteSpace: SPACCA ? "normal" : "nowrap", textAlign: "right" }}>A titolo di studio</div>
      </div>

      <div style={{ maxWidth: 1040, margin: "0 auto", padding: isMobile ? "28px 16px 40px" : "44px 24px 64px" }}>
        {/* HERO */}
        <div style={{ textAlign: "center", marginBottom: isMobile ? 22 : 30 }}>
          <div style={{ color: C.accent, fontSize: 11, fontWeight: 700, letterSpacing: 2, textTransform: "uppercase", marginBottom: 10 }}>Strumento gratuito · nessuna registrazione</div>
          <h1 style={{ color: C.navy, fontFamily: "'Playfair Display', 'Georgia', serif", fontSize: isMobile ? 30 : 42, lineHeight: 1.15, margin: "0 0 12px" }}>Conto economico immobiliare</h1>
          <p style={{ color: C.textMid, fontSize: isMobile ? 15 : 17, lineHeight: 1.5, margin: "0 auto", maxWidth: 560 }}>Inserisci prezzo di acquisto, metri quadrati e prezzo di vendita: vedi subito una stima di quanto costa l'operazione, imposte comprese, e di quanto potrebbe restare.</p>
        </div>

        {/* DISCLAIMER */}
        <div style={{ maxWidth: 720, margin: `0 auto ${isMobile ? 22 : 32}px`, background: C.highlight, border: `1px solid ${C.accentLight}`, borderLeft: `4px solid ${C.accent}`, borderRadius: 10, padding: "12px 16px", display: "flex", gap: 12, alignItems: "flex-start" }}>
          <div style={{ fontSize: 20, lineHeight: 1 }}>📐</div>
          <div style={{ color: C.dark, fontSize: 13.5, lineHeight: 1.55 }}>
            <strong>Strumento a solo titolo di studio.</strong> I numeri che vedi sono stime indicative, <strong>non dati certi</strong>: imposte, costi e prezzi reali dipendono dal singolo immobile, dal Comune e dalla tua situazione fiscale. Non è una consulenza e non sostituisce la verifica di un professionista.
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: isMobile ? 18 : 28, alignItems: "start" }}>
          {/* INPUT */}
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: isMobile ? "20px 16px" : 28, display: "flex", flexDirection: "column", gap: 18, boxShadow: `0 2px 12px rgba(${NAVY_RGB},0.05)` }}>
            <CeField type="text" value={f.citta} onChange={(v) => upd("citta", v)} label="Città dell'immobile" placeholder="es. Bari" />
            <CeField type="url" autoComplete="off" value={f.linkAnnuncio} onChange={(v) => upd("linkAnnuncio", v)} label="Link dell'annuncio" placeholder="es. idealista.it/immobile/..." hint="Più che facoltativo: se vuoi che analizziamo insieme il tuo investimento, incolla qui l'annuncio (Idealista, Immobiliare.it o altro)." />
            <CeField value={f.prezzoAcquisto} onChange={(v) => upd("prezzoAcquisto", v)} label="Prezzo di acquisto" suffix="€" placeholder="es. 150.000" step={1000} hint={prezzo > 0 && mq > 0 ? `Equivale a ${fmtEur(prezzo / mq)}/mq` : ""} />
            <CeField value={f.metratura} onChange={(v) => upd("metratura", v)} label="Superficie calpestabile" suffix="mq" placeholder="es. 90" step={5} />

            <div>
              <label style={CE_LBL}>Come acquisti?</label>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                {CE_TIPI.map((o) => {
                  const on = f.tipoAcquisto === o.key;
                  return (
                    <button key={o.key} onClick={() => upd("tipoAcquisto", o.key)} style={{ textAlign: "center", padding: "10px 6px", borderRadius: 8, cursor: "pointer", border: `2px solid ${on ? C.accent : C.borderDark}`, background: on ? C.highlight : C.card, fontFamily: CE_SANS }}>
                      <div style={{ color: C.dark, fontWeight: 700, fontSize: 13.5 }}>{o.label}</div>
                      <div style={{ color: C.textMid, fontSize: 10.5, marginTop: 2, lineHeight: 1.3 }}>{o.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {isPrivato && (
              <CeField value={f.renditaCatastale} onChange={(v) => upd("renditaCatastale", v)} label="Rendita catastale" suffix="€" placeholder={renditaStimata > 0 ? `stima ${renditaStimata}` : "la trovi in visura"} step={10}
                hint={renditaBassa ? `Attenzione: per ${fmt(mq)} mq ${stimaRendita.dove} la rendita media del Catasto è ${fmtEur(renditaStimata)} (${fmtTasso(stimaRendita.tasso)} € al mq). Controlla il valore in visura.` : rendita > 0 ? "Imposte stimate col prezzo-valore sul valore catastale della visura." : renditaStimata > 0 ? `Senza visura stimo ${fmtEur(renditaStimata)}: ${fmt(mq)} mq × ${fmtTasso(stimaRendita.tasso)} € al mq, la rendita media delle abitazioni ${stimaRendita.dove} secondo le Statistiche catastali 2025 dell'Agenzia delle Entrate.${stimaRendita.trovata ? "" : " Scrivi la città in alto per usare il dato della tua zona."} Se hai la visura, metti il valore vero.` : "La trovi in visura. Se la lasci vuota, la stimo dai metri e dalla città con i dati del Catasto."} />
            )}

            <CeField value={f.costoRistMq} onChange={(v) => upd("costoRistMq", v)} label="Costo ristrutturazione" suffix="€/mq" step={50} hint={`Valore suggerito: 1.000 €/mq, media italiana per una ristrutturazione completa. Puoi cambiarlo.${mq > 0 && ristMq > 0 ? ` Totale lavori: ${fmtEur(ristrutturazione)}` : ""}`} />
            <CeField value={f.prezzoVenditaMq} onChange={(v) => upd("prezzoVenditaMq", v)} label="Prezzo di vendita" suffix="€/mq" placeholder="es. 2.500" step={100} hint={vendMq > 0 && mq > 0 ? `Ricavo stimato: ${fmtEur(vendMq * mq)}` : "A quanto pensi di rivendere al metro quadro, finito."} />

            <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 12, color: C.textLight, fontSize: 12, lineHeight: 1.5 }}>
              Voci fisse incluse (valori medi di studio): provvigione agenzia 3%, notaio 2.000 €, spese tecniche 5.000 €.
            </div>
          </div>

          {/* RISULTATO */}
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: isMobile ? "20px 16px" : 28, boxShadow: `0 2px 12px rgba(${NAVY_RGB},0.05)`, position: isMobile ? "static" : "sticky", top: 20 }}>
            {!iniziato ? (
              <div style={{ textAlign: "center", padding: "36px 12px", color: C.textLight }}>
                <div style={{ fontSize: 40, marginBottom: 10 }}>🏠</div>
                <div style={{ color: C.textMid, fontSize: 15, lineHeight: 1.5 }}>Inserisci <strong style={{ color: C.dark }}>prezzo di acquisto</strong>, <strong style={{ color: C.dark }}>metri quadrati</strong> e <strong style={{ color: C.dark }}>prezzo di vendita</strong> per vedere il conto economico.</div>
                <div style={{ marginTop: 16, background: C.highlight, border: `1px solid ${C.accentLight}`, borderRadius: 8, padding: "12px 14px", color: C.dark, fontSize: 14, lineHeight: 1.5 }}>Per <strong>inviare a Lorenzo il conto economico</strong> e analizzarlo insieme, completa tutti i dati {isMobile ? "qui sopra" : "a sinistra"}: qui comparirà il modulo di invio.</div>
              </div>
            ) : (
              <div>
                <div style={{ color: C.accent, fontSize: 11, fontWeight: 700, letterSpacing: 1.5, textTransform: "uppercase", marginBottom: 6 }}>Costi dell'operazione · stima{f.citta.trim() ? ` · ${f.citta.trim()}` : ""}</div>
                <CeRow label="Prezzo di acquisto" value={prezzo > 0 ? fmtEur(prezzo) : "da inserire"} />
                <CeRow label="Imposte di acquisto" sub={prezzo > 0 ? `${opz.nome} · ${opz.dettaglio}` : "Si calcolano sul prezzo"} value={prezzo > 0 ? fmtEur(imposte) : "—"} top />
                <CeRow label="Provvigione agenzia" sub="3% del prezzo" value={prezzo > 0 ? fmtEur(provvigione) : "—"} top />
                <CeRow label="Notaio" value={fmtEur(CE_FISSI.notaio)} top />
                <CeRow label="Spese tecniche" sub="Pratiche, progetto, direzione lavori" value={fmtEur(CE_FISSI.speseTecniche)} top />
                <CeRow label="Ristrutturazione" sub={mq > 0 ? `${fmtMq(mq)} × ${fmtEur(ristMq)}/mq` : `${fmtEur(ristMq)}/mq × metri da inserire`} value={mq > 0 ? fmtEur(ristrutturazione) : "—"} top />
                <div style={{ background: C.navy, borderRadius: 10, padding: "14px 16px", margin: "12px 0 4px", display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
                  <div>
                    <div style={{ color: "rgba(255,255,255,0.7)", fontSize: 11, fontWeight: 700, letterSpacing: 1.2, textTransform: "uppercase" }}>Investimento totale</div>
                    <div style={{ color: "rgba(255,255,255,0.6)", fontSize: 12, marginTop: 2 }}>{mq > 0 ? `${fmtEur(costoMq)} al mq` : ready ? "" : "parziale: mancano dati"}</div>
                  </div>
                  <div style={{ color: "#FFF", fontFamily: "'Georgia', serif", fontSize: isMobile ? 22 : 26, fontWeight: 700, whiteSpace: "nowrap" }}>{fmtEur(investimento)}</div>
                </div>

                {!ready && (
                  <div style={{ marginTop: 14, background: C.highlight, border: `1px solid ${C.accentLight}`, borderRadius: 8, padding: "12px 14px", color: C.dark, fontSize: 13.5, lineHeight: 1.5 }}>
                    Per vedere ricavo, margine e tasse sulla vendita inserisci {mancanti.join(", ").replace(/, ([^,]*)$/, " e $1")} {isMobile ? "qui sopra" : "a sinistra"}. Poi comparirà anche il modulo per inviare il conto economico a Lorenzo.
                  </div>
                )}

                {ready && <div style={{ marginTop: 18 }}>
                    <div style={{ color: C.accent, fontSize: 11, fontWeight: 700, letterSpacing: 1.5, textTransform: "uppercase", marginBottom: 6 }}>Vendita · stima</div>
                    <CeRow label="Ricavo di vendita" sub={`${fmtMq(mq)} × ${fmtEur(vendMq)}/mq`} value={fmtEur(ricavo)} />
                    <CeRow label="Margine lordo" sub="Ricavo meno investimento totale" value={fmtEur(margine)} top />
                    <CeRow label="Tasse sulla vendita" sub={tasseUscita.label} value={fmtEur(tasseVendita)} top />
                    <div style={{ background: margineNetto >= 0 ? C.greenBg : C.redBg, borderRadius: 10, padding: "14px 16px", marginTop: 8, display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
                      <div>
                        <div style={{ color: margineNetto >= 0 ? C.green : C.red, fontSize: 11, fontWeight: 700, letterSpacing: 1.2, textTransform: "uppercase" }}>{margineNetto >= 0 ? "Margine netto" : "Perdita"}</div>
                        <div style={{ color: C.textMid, fontSize: 12, marginTop: 2 }}>ROI netto {fmtPct(roi)} sull'investimento</div>
                      </div>
                      <div style={{ color: margineNetto >= 0 ? C.green : C.red, fontFamily: "'Georgia', serif", fontSize: isMobile ? 22 : 26, fontWeight: 700, whiteSpace: "nowrap" }}>{fmtEur(margineNetto)}</div>
                    </div>
                    <div style={{ color: C.textLight, fontSize: 11.5, lineHeight: 1.45, marginTop: 8 }}>Netto stimato prima di interessi, imprevisti e altre spese. Le aliquote sono quelle ordinarie: casi particolari (prima casa abitata, rivendita oltre 5 anni, regimi diversi) cambiano il risultato. Stima di studio, non un dato certo.</div>
                </div>}

                {/* INVIO A LORENZO */}
                {ready && <div style={{ marginTop: 22, borderTop: `1px solid ${C.border}`, paddingTop: 18 }}>
                  {invState.sent ? (
                    <div style={{ background: C.greenBg, border: `1px solid #BFE3C8`, borderRadius: 10, padding: "16px 16px" }}>
                      <div style={{ color: C.green, fontSize: 16, fontWeight: 700, marginBottom: 4 }}>✓ Conto economico inviato</div>
                      <div style={{ color: C.textMid, fontSize: 13.5, lineHeight: 1.5 }}>L'ho ricevuto insieme ai tuoi dati. Ne parliamo brevemente al workshop: porta con te i numeri dell'immobile.</div>
                    </div>
                  ) : (
                    <div>
                      <div style={{ color: C.dark, fontSize: 16, fontWeight: 700, lineHeight: 1.35, marginBottom: 4 }}>Vuoi parlarne al workshop?</div>
                      <div style={{ color: C.textMid, fontSize: 13, lineHeight: 1.5, marginBottom: 14 }}>Inviami questo conto economico: lo leggo prima e al workshop ne parliamo brevemente insieme.</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        <input type="text" value={inv.nome} onChange={(e) => updInv("nome", e.target.value)} placeholder="Nome e cognome" autoComplete="name" style={invInp} />
                        <input type="email" value={inv.email} onChange={(e) => updInv("email", e.target.value)} placeholder="La tua email" inputMode="email" autoCapitalize="none" autoComplete="email" style={invInp} />
                        <input type="tel" value={inv.telefono} onChange={(e) => updInv("telefono", e.target.value)} placeholder="Telefono (facoltativo)" inputMode="tel" autoComplete="tel" style={invInp} />
                        <textarea value={inv.note} onChange={(e) => updInv("note", e.target.value)} placeholder="Due righe sull'operazione: dove si trova, cosa vorresti farci (facoltativo)" rows={3} style={{ ...invInp, resize: "vertical", fontWeight: 500, lineHeight: 1.4 }} />
                        <label style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer" }}>
                          <input type="checkbox" checked={inv.privacy} onChange={(e) => updInv("privacy", e.target.checked)} style={{ marginTop: 3, flexShrink: 0, accentColor: SPACCA ? C.accent : undefined }} />
                          <span style={{ color: C.textMid, fontSize: 12, lineHeight: 1.4 }}>Ho preso visione dell’<span onClick={(e) => { e.preventDefault(); setShowPrivacy(true); }} style={{ textDecoration: "underline", cursor: "pointer" }}>informativa privacy</span>: i dati servono solo a leggere il conto economico e ricontattarti in merito.</span>
                        </label>
                        {invState.error && <div style={{ background: "#FDECEC", border: "1px solid #F5C6C6", borderRadius: 6, color: "#B3261E", fontSize: 13, padding: "10px 12px" }}>{invState.error}</div>}
                        <button onClick={inviaConto} disabled={invState.sending} style={{ background: C.accent, color: "#FFF", border: "none", borderRadius: 8, padding: "14px 18px", fontWeight: 700, fontSize: 15, cursor: invState.sending ? "wait" : "pointer", fontFamily: CE_SANS, opacity: invState.sending ? 0.7 : 1, boxShadow: `0 4px 16px rgba(${ACCENT_RGB},0.35)` }}>
                          {invState.sending ? "Invio in corso..." : "Invia il conto economico a Lorenzo →"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>}
              </div>
            )}
          </div>
        </div>

        <div style={{ textAlign: "center", marginTop: 30, color: C.textLight, fontSize: 12, lineHeight: 1.7 }}>
          I dati inseriti non vengono salvati: chiudendo la pagina spariscono.
          {iniziato && <> · <span onClick={resetAll} style={{ color: C.accent, cursor: "pointer", textDecoration: "underline" }}>Ricomincia</span></>}
          <br />
          Strumento a solo titolo di studio: stime indicative, non dati certi, nessuna consulenza fiscale o d'investimento. <PrivacyLink onClick={() => setShowPrivacy(true)} />
          <br />
          {!IN_SPACCA_APP && <>Vuoi l'analisi completa con computo lavori e scenari? <a href={fullCalcUrl} onClick={() => DB.trackEvent("conto_economico_cta_click", { where: "footer" })} style={{ color: C.accent }}>Calcolatore Economico Professional</a></>}
        </div>
      </div>

      {showPrivacy && <PrivacyPolicyModal onClose={() => setShowPrivacy(false)} />}
      {!cookieOk && !IN_SPACCA_APP && <CookieBanner onClose={() => { try { localStorage.setItem("cookie_consent", "1"); } catch {} setCookieOk(true); }} onShowPrivacy={() => setShowPrivacy(true)} />}
    </div>
  );
}

export default function App() {
  // AUTH STATE
  const [user, setUser] = useState(() => ACCESSO_APP ? null : DB.getUser());
  const [archive, setArchive] = useState(null);
  const [revision, setRevision] = useState(0);
  const reloadArchive = () => setRevision(n => n + 1);
  const [busyProject, setBusyProject] = useState(null);
  const [switching, setSwitching] = useState(false);
  const actionRef = useRef(null);
  const [sharesForModal, setSharesForModal] = useState([]);
  const [authScreen, setAuthScreen] = useState(() => ARCHIVIO || (COLLABORAZIONE && !IN_SPACCA_APP && !user) ? "login" : null);
  const authScreenRef = useRef(null);
  const setAuthScreenTracked = (v) => { authScreenRef.current = v; setAuthScreen(v); };
  const [authForm, setAuthForm] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem("frazio_remember") || "null"); if (saved && saved.exp > Date.now() && saved.email) return { name: "", email: saved.email, password: "" }; } catch {}
    return { name: "", email: "", password: "" };
  });
  const [authLoading, setAuthLoading] = useState(false);
  const [pdfConverting, setPdfConverting] = useState(false);

  // Gestisci il callback OAuth e cambi di sessione
  useEffect(() => {
    // 0. Controlla se l'URL contiene type=recovery (link reset password da email)
    const hashParams = new URLSearchParams(window.location.hash.substring(1));
    const isRecovery = hashParams.get("type") === "recovery";
    if (isRecovery) {
      authScreenRef.current = "reset-password";
    }
    // 1. Controlla se c'è già una sessione attiva (anche dal redirect OAuth)
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        const u = {
          id: session.user.id,
          name: session.user.user_metadata?.name || session.user.user_metadata?.full_name || session.user.email?.split("@")[0] || "Utente",
          email: session.user.email,
        };
        DB._user = u;
        DB._wasAuthenticated = true;
        if (!ACCESSO_APP) DB.ensureProfile(u);
        setUser(u);
        setShowLanding(false);
        // Se è un recovery, NON mandare a projects — mostra il form nuova password
        if (authScreenRef.current === "reset-password") {
          setAuthScreen("reset-password");
        } else if (!__sharedId && !COLLABORAZIONE) {
          // Con un link condiviso (?s=) la vista resta sul progetto condiviso, non sui propri progetti
          setAuthScreen("projects");
          historyRef.current = ["projects"];
        }
        setAuthLoading(false);
      }
    });
    // 2. Ascolta cambi futuri di sessione
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        // Utente ha cliccato il link di reset password — mostra il form nuova password
        if (session?.user) {
          const u = {
            id: session.user.id,
            name: session.user.user_metadata?.name || session.user.user_metadata?.full_name || session.user.email?.split("@")[0] || "Utente",
            email: session.user.email,
          };
          DB._user = u;
          setUser(u);
        }
        setShowLanding(false);
        authScreenRef.current = "reset-password";
        setAuthScreen("reset-password");
        setAuthLoading(false);
        return;
      }
      if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "INITIAL_SESSION") && session?.user) {
        const u = {
          id: session.user.id,
          name: session.user.user_metadata?.name || session.user.user_metadata?.full_name || session.user.email?.split("@")[0] || "Utente",
          email: session.user.email,
        };
        DB._user = u;
        if (!ACCESSO_APP) DB.ensureProfile(u);
        setUser(u);
        setShowLanding(false);
        // Vai a projects e logga il login solo se l'utente non era già autenticato
        // (SIGNED_IN si ripete ad ogni handshake di Supabase: cambio tab, refresh token, ecc.)
        if (!DB._wasAuthenticated) {
          // sul sito (LEAD_MODE) chi entra lo fa per il livello Professional: resta sul calcolatore, niente lista progetti
          if (authScreenRef.current !== "reset-password" && !__sharedId && !LEAD_MODE && !COLLABORAZIONE) { setAuthScreen("projects"); historyRef.current = ["projects"]; }
          if (event === "SIGNED_IN") DB.trackEvent("login", { method: "google" });
        }
        DB._wasAuthenticated = true;
        setAuthLoading(false);
      } else if (event === "SIGNED_OUT") {
        DB._user = null;
        DB._wasAuthenticated = false;
        setUser(null);
      }
    });
    return () => subscription.unsubscribe();
  }, []);
  // Capacitor: status bar + deep link handler per OAuth callback
  useEffect(() => {
    if (!isNative) return;
    StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    const listener = CapApp.addListener("appUrlOpen", async (event) => {
      if (event.url.includes("auth/callback")) {
        await Browser.close().catch(() => {});
        const fakeUrl = new URL(event.url.replace("com.lorenzoloseto.frazio://", "https://placeholder/"));
        const params = new URLSearchParams(fakeUrl.hash.substring(1));
        const accessToken = params.get("access_token");
        const refreshToken = params.get("refresh_token");
        if (accessToken && refreshToken) {
          await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
        }
      }
    });
    return () => { listener.then(l => l.remove()); };
  }, []);
  // Carica dati condivisi da Supabase se c'è un __sharedId
  useEffect(() => {
    if (!__sharedId) return;
    loadProjectSnapshot(__sharedId).then((proj) => {
      if (proj) {
        setProjectName(proj.name);
        setData({ ...DEFAULT_DATA, ...proj.data });
        setScenari(proj.scenari);
        setComparabili(proj.comparabili);
        setRistItems(proj.ristItems);
        setShowDash(true);
        setViewOnly(true);
        if (proj.senzaNda) {
          // Link senza NDA: niente identificazione, si apre subito
          setShareGateCompleted(true);
          setVisitedLinks((prev) => {
            const next = [{ id: __sharedId, name: proj.name || "Progetto condiviso", at: Date.now() }, ...prev.filter((v) => v.id !== __sharedId)];
            try { localStorage.setItem("frazio_visited_links", JSON.stringify(next)); } catch {}
            return next;
          });
          DB.trackEvent("snapshot_view", { nda: false });
        }
      }
      setSharedLoading(false);
    });
  }, []);
  const [authError, setAuthError] = useState("");
  const [shareModal, setShareModal] = useState(null); // projectId to share
  const [shareEmail, setShareEmail] = useState("");
  const [sharePermission, setSharePermission] = useState("view");
  const [shareError, setShareError] = useState("");
  const [projectName, setProjectName] = useState("");
  const [editingProjectId, setEditingProjectId] = useState(null);
  const [renamingProject, setRenamingProject] = useState(null);
  const [renameValue, setRenameValue] = useState("");

  // BROWSER HISTORY — gestione tasto "indietro" del browser
  const historyRef = useRef([]); // stack delle schermate per gestire il back
  const pushScreen = (screen) => {
    historyRef.current.push(screen);
    window.history.pushState({ screen }, "");
  };
  useEffect(() => {
    // Setta lo stato iniziale della history
    window.history.replaceState({ screen: "landing" }, "");
    const onPopState = (e) => {
      // Rimuovi l'ultima schermata dallo stack
      historyRef.current.pop();
      const prev = historyRef.current[historyRef.current.length - 1];
      if (prev === "projects") {
        setShowDash(false);
        setAuthScreen("projects");
      } else if (prev === "dash") {
        setShowDash(true);
        setAuthScreen(null);
      } else if (prev === "wizard") {
        setShowDash(false);
        setAuthScreen(null);
      } else {
        // Nessuna schermata precedente nell'app: rimetti una entry nella history
        // per evitare di uscire dal sito al prossimo "indietro"
        window.history.pushState({ screen: "stay" }, "");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // APP STATE
  const [step, setStep] = useState(0);
  const [showDash, setShowDash] = useState(() => {
    if (!LEAD_MODE || __sharedId) return false;
    try { return localStorage.getItem("ll_lead_captured") === "1" && !!localStorage.getItem("ll_calc_state"); } catch { return false; }
  });
  const [dashTab, setDashTab] = useState("risultati");
  const [fadeIn, setFadeIn] = useState(true);
  const [viewOnly, setViewOnly] = useState(false);
  // In LEAD_MODE i dati del wizard sopravvivono al refresh via localStorage
  const leadSaved = useMemo(() => { if (!LEAD_MODE) return null; try { return JSON.parse(localStorage.getItem("ll_calc_state") || "null"); } catch { return null; } }, []);
  const [data, setData] = useState(() => leadSaved?.data ? { ...DEFAULT_DATA, ...leadSaved.data } : { ...DEFAULT_DATA });
  const [scenari, setScenari] = useState(() => leadSaved?.scenari ? { ...DEFAULT_SCENARI, ...leadSaved.scenari } : { ...DEFAULT_SCENARI });
  const [comparabili, setComparabili] = useState(() => leadSaved?.comparabili?.length ? leadSaved.comparabili : [{ indirizzo: "", mq: 0, prezzo: 0, prezzoMq: 0, note: "" }]);
  const [ristItems, setRistItems] = useState(() => mergeRistItems(leadSaved?.ristItems));
  const [ristCalcApplied, setRistCalcApplied] = useState(false);
  const [ristAppaltoApplied, setRistAppaltoApplied] = useState(false);
  const [tpUnlocked, setTpUnlocked] = useState(() => { try { return localStorage.getItem("ll_tp_unlocked") === "1"; } catch { return false; } });
  const [tpCanUnlock, setTpCanUnlock] = useState(false);
  // Membri "Spacca il Mattone Professional" (community): sezioni professionali sbloccate senza recensione (9 nov 2026)
  const [piano, setPiano] = useState("normale");
  useEffect(() => { let vivo = true; DB.getPiano(user?.id).then((p) => { if (vivo) setPiano(p); }).catch(() => {}); return () => { vivo = false; }; }, [user?.id]);
  const [contoCollab, setContoCollab] = useState(null);
  const [erroreContoCollab, setErroreContoCollab] = useState("");
  const [invioContoCollab, setInvioContoCollab] = useState(false);
  const [tentativoContoCollab, setTentativoContoCollab] = useState(0);
  const isPro = piano === "professional" || Boolean(contoCollab);
  useEffect(() => {
    if (!COLLABORAZIONE || !user?.id) return;
    let attivo = true;
    supabase.rpc("collab_conto", { chat_: COLLABORAZIONE }).then(({ data: conto, error }) => {
      if (!attivo) return;
      if (error || !conto) {
        setErroreContoCollab("Non riesco ad aprire il conto di questa collaborazione.");
        return;
      }
      const salvato = conto.dati;
      const superficie = Number(conto.immobile?.metratura);
      const prezzo = Number(conto.immobile?.prezzoAcquisto);
      const prezzoSuggerito = Number(conto.immobile?.suggerimento?.euroMq);
      setData({
        ...DEFAULT_DATA, citta: conto.immobile?.citta || conto.citta, via: conto.immobile?.via || "",
        prezzoAcquisto: Number.isFinite(prezzo) && prezzo > 0 ? prezzo : 0,
        metratura: Number.isFinite(superficie) && superficie > 0 ? superficie : 0,
        prezzoVenditaMq: Number.isFinite(prezzoSuggerito) && prezzoSuggerito > 0 ? prezzoSuggerito : 0,
        bufferPct: 0, provvigioniInPct: 0.03, provvigioniPct: 0, costiProfessionisti: 0,
        ...salvato?.data,
      });
      setScenari({ ...DEFAULT_SCENARI, ...salvato?.scenari });
      setComparabili(salvato?.comparabili || [{ indirizzo: "", mq: 0, prezzo: 0, prezzoMq: 0, note: "" }]);
      setRistItems(mergeRistItems(salvato?.ristItems));
      setProjectName(conto.titolo);
      setViewOnly(Boolean(conto.approvata));
      setShowLanding(false);
      setAuthScreen(null);
      setStep(1);
      setShowDash(Boolean(salvato));
      setContoCollab({ ...conto, utente: user.id });
    });
    return () => { attivo = false; };
  }, [user?.id, tentativoContoCollab]);
  useEffect(() => {
    if (!ACCESSO_APP || user) return;
    const avviso = setTimeout(() => window.ReactNativeWebView?.postMessage("serve-accesso"), 1500);
    return () => clearTimeout(avviso);
  }, [user]);
  const tpLocked = LEAD_MODE && !tpUnlocked && !isPro;
  const handleTpGoReview = () => {
    window.open(TRUSTPILOT_URL, "_blank");
    DB.trackEvent("trustpilot_review_click");
    setTimeout(() => setTpCanUnlock(true), 8000);
  };
  const handleTpUnlock = () => {
    setTpUnlocked(true);
    try { localStorage.setItem("ll_tp_unlocked", "1"); } catch {}
    DB.trackEvent("trustpilot_unlock");
  };
  const [shareLinkUrl, setShareLinkUrl] = useState("");
  const [linkCopied, setLinkCopied] = useState(false);
  const [shareLinkLoading, setShareLinkLoading] = useState(false);
  const [shareAsk, setShareAsk] = useState(null); // scelta con/senza NDA: { current: true } (conto aperto) oppure { p: progetto della lista }
  const [shareLinkSenzaNda, setShareLinkSenzaNda] = useState(false);
  const [sharedLoading, setSharedLoading] = useState(!!__sharedId);
  // Link ?s= già aperti su questo dispositivo: NDA firmata una sola volta, poi accesso diretto
  const [visitedLinks, setVisitedLinks] = useState(() => {
    try { return JSON.parse(localStorage.getItem("frazio_visited_links") || "[]"); } catch { return []; }
  });
  const [shareGateCompleted, setShareGateCompleted] = useState(() => {
    if (!__sharedId) return false;
    try { return (JSON.parse(localStorage.getItem("frazio_visited_links") || "[]")).some((v) => v.id === __sharedId); } catch { return false; }
  });
  const [gateForm, setGateForm] = useState({ nome: '', cognome: '', email: '', giorno: '', mese: '', anno: '', sesso: '', luogoNascita: '', cf: '' });
  const [gateError, setGateError] = useState('');
  const [gateNda, setGateNda] = useState(false);
  const [gatePrivacy, setGatePrivacy] = useState(false);
  const [gateCfConsent, setGateCfConsent] = useState(false);
  const [rememberMe, setRememberMe] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem("frazio_remember") || "null"); return saved && saved.exp > Date.now(); } catch { return false; }
  });
  const [regPrivacy, setRegPrivacy] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showTos, setShowTos] = useState(false);
  const [regTos, setRegTos] = useState(false);
  const [cookieBannerDismissed, setCookieBannerDismissed] = useState(() => IN_SPACCA_APP || localStorage.getItem("cookie_consent") === "1");
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deleteAccountLoading, setDeleteAccountLoading] = useState(false);
  const [projectVisitors, setProjectVisitors] = useState({});
  const [expandedVisitors, setExpandedVisitors] = useState({});
  // LANDING STATE
  const [showLanding, setShowLanding] = useState(() => {
    if (ACCESSO_APP || COLLABORAZIONE || ARCHIVIO) return false;
    if (LEAD_MODE && !__sharedId) {
      try { if (localStorage.getItem("ll_lead_captured") === "1" && localStorage.getItem("ll_calc_state")) return false; } catch {}
    }
    return !DB.getUser() && !__sharedId;
  });
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 768);
  const [hoveredFeature, setHoveredFeature] = useState(null);
  const [dashMockupHover, setDashMockupHover] = useState(false);
  // LEAD MODE STATE
  const [leadCaptured, setLeadCaptured] = useState(() => LEAD_MODE && localStorage.getItem("ll_lead_captured") === "1");
  const [showLeadGate, setShowLeadGate] = useState(false);
  const [leadForm, setLeadForm] = useState({ nome: "", email: "" });
  const [leadError, setLeadError] = useState("");
  const [leadSubmitting, setLeadSubmitting] = useState(false);
  const [leadPrivacy, setLeadPrivacy] = useState(false);
  const [showVideoPopup, setShowVideoPopup] = useState(false);
  const [justCaptured, setJustCaptured] = useState(false);

  // DERIVED
  const ristTotale = useMemo(() => ristItems.reduce((s, it) => s + it.qty * it.prezzo, 0), [ristItems]);
  const addComparabile = () => setComparabili((prev) => [...prev, { indirizzo: "", mq: 0, prezzo: 0, prezzoMq: 0, note: "" }]);
  const removeComparabile = (idx) => setComparabili((prev) => prev.filter((_, i) => i !== idx));
  const updComparabile = (idx, field, value) => setComparabili((prev) => prev.map((c, i) => {
    if (i !== idx) return c;
    const updated = { ...c, [field]: value };
    if (field === "prezzo" || field === "mq") updated.prezzoMq = updated.mq > 0 ? Math.round(updated.prezzo / updated.mq) : 0;
    return updated;
  }));
  const mediaComparabili = useMemo(() => {
    const valid = comparabili.filter((c) => c.prezzoMq > 0);
    if (valid.length === 0) return { mediaMq: 0, mediaPrezzo: 0, mediaPrezzoMq: 0, count: 0 };
    const tot = valid.reduce((acc, c) => ({ mq: acc.mq + c.mq, prezzo: acc.prezzo + c.prezzo, prezzoMq: acc.prezzoMq + c.prezzoMq }), { mq: 0, prezzo: 0, prezzoMq: 0 });
    return { mediaMq: Math.round(tot.mq / valid.length), mediaPrezzo: Math.round(tot.prezzo / valid.length), mediaPrezzoMq: Math.round(tot.prezzoMq / valid.length), count: valid.length };
  }, [comparabili]);

  const updRist = useCallback((idx, field, val) => {
    setRistItems((prev) => prev.map((it, i) => i === idx ? { ...it, [field]: val } : it));
  }, []);
  const upd = useCallback((f, v) => setData((p) => ({ ...p, [f]: v })), []);
  const addAlloggio = useCallback(() => setData((p) => ({ ...p, venditaMode: "alloggi", alloggi: [...(p.alloggi || []), { nome: "", prezzo: 0 }] })), []);
  const removeAlloggio = useCallback((idx) => setData((p) => ({ ...p, alloggi: (p.alloggi || []).filter((_, i) => i !== idx) })), []);
  const updAlloggio = useCallback((idx, field, val) => setData((p) => ({ ...p, alloggi: (p.alloggi || []).map((a, i) => i === idx ? { ...a, [field]: val } : a) })), []);
  const updAppalto = useCallback((f, v) => setData((p) => ({ ...p, appalto: { ...DEFAULT_DATA.appalto, ...p.appalto, [f]: v } })), []);
  const updReddito = useCallback((f, v) => setData((p) => ({ ...p, reddito: { ...DEFAULT_DATA.reddito, ...p.reddito, [f]: v } })), []);
  const animTo = useCallback((fn) => { setFadeIn(false); setTimeout(() => { fn(); setFadeIn(true); }, 180); }, []);
  const goNext = () => {
    const timeOnStep = window._stepEnteredAt ? Math.round((Date.now() - window._stepEnteredAt) / 1000) : null;
    DB.trackEvent("wizard_step_change", { from_step: step, to_step: step < STEPS.length - 1 ? step + 1 : "dashboard", direction: "next", seconds_on_step: timeOnStep, citta: data.citta || "", metratura: data.metratura, prezzo_acquisto: data.prezzoAcquisto, prezzo_vendita_mq: data.prezzoVenditaMq });
    if (step < STEPS.length - 1) animTo(() => { setStep((s) => Math.min(s + 1, STEPS.length - 1)); window._stepEnteredAt = Date.now(); }); // min: due tocchi veloci non devono superare l'ultimo passo (pagina bianca)
    else if (LEAD_MODE && !leadCaptured && piano !== "professional") { openLeadGate(); }
    else animTo(() => {
      setShowDash(true);
      window._stepEnteredAt = Date.now();
      // Auto-crea progetto al primo accesso alla dashboard se loggato
      if (user && !editingProjectId && !COLLABORAZIONE) {
        setTimeout(async () => {
          const res = await handleSaveProject();
          if (res.ok) setEditingProjectId(res.project.id);
        }, 300);
      }
    });
  };
  const goBack = () => { if (step > 0) { const timeOnStep = window._stepEnteredAt ? Math.round((Date.now() - window._stepEnteredAt) / 1000) : null; DB.trackEvent("wizard_step_change", { from_step: step, to_step: step - 1, direction: "back", seconds_on_step: timeOnStep, citta: data.citta || "", metratura: data.metratura, prezzo_acquisto: data.prezzoAcquisto, prezzo_vendita_mq: data.prezzoVenditaMq }); animTo(() => { setStep((s) => s - 1); window._stepEnteredAt = Date.now(); }); } };

  // ============================================================
  // AUTOSAVE — salva automaticamente ogni volta che i dati cambiano
  // ============================================================
  const autoSaveTimer = useRef(null);
  const [saveStatus, setSaveStatus] = useState(""); // "" | "saving" | "saved"
  useEffect(() => {
    if (!user || !editingProjectId || viewOnly) return;
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    setSaveStatus("saving");
    autoSaveTimer.current = setTimeout(async () => {
      await handleSaveProject(true);
      setSaveStatus("saved");
      setTimeout(() => setSaveStatus(""), 2000);
    }, 1200);
    return () => { if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current); };
  }, [data, scenari, comparabili, ristItems, user, editingProjectId, viewOnly]);

  // ============================================================
  // AUTH HANDLERS
  // ============================================================
  const handleLogin = async () => {
    setAuthError("");
    const res = await DB.login(authForm.email, authForm.password);
    if (res.ok) {
      if (rememberMe) {
        localStorage.setItem("frazio_remember", JSON.stringify({ email: authForm.email, exp: Date.now() + 30 * 24 * 60 * 60 * 1000 }));
      } else {
        localStorage.removeItem("frazio_remember");
      }
      setUser(res.user);
      if (ARCHIVIO) {
        setAuthScreen("projects");
        historyRef.current = ["projects"];
      } else setAuthScreen(null);
      setAuthForm({ name: "", email: "", password: "" }); DB.trackEvent("login", { method: "email" });
    }
    else setAuthError(res.error);
  };
  const handleRegister = async () => {
    setAuthError("");
    if (!authForm.name.trim()) { setAuthError("Inserisci il tuo nome"); return; }
    if (!authForm.email.trim()) { setAuthError("Inserisci la tua email"); return; }
    if (authForm.password.length < 8) { setAuthError("La password deve essere di almeno 8 caratteri"); return; }
    if (!regPrivacy) { setAuthError("Devi accettare l'informativa privacy per proseguire"); return; }
    if (!regTos) { setAuthError("Devi accettare i Termini di Servizio per proseguire"); return; }
    const res = await DB.register(authForm.name, authForm.email, authForm.password);
    if (res.ok && res.user) {
      supabase.from("profiles").update({ privacy_consent_at: new Date().toISOString() }).eq("id", res.user.id).then(() => {});
      setUser(res.user); setAuthScreen(null); setAuthForm({ name: "", email: "", password: "" }); setRegPrivacy(false); setRegTos(false);
      DB.trackEvent("register", { method: "email" });
    }
    else if (res.ok && res.confirmEmail) { setAuthError("Controlla la tua email per confermare la registrazione, poi accedi."); }
    else setAuthError(res.error);
  };
  const handleForgotPassword = async () => {
    setAuthError("");
    if (!authForm.email.trim()) { setAuthError("Inserisci la tua email per ricevere il link di reset"); return; }
    const res = await DB.resetPasswordForEmail(authForm.email);
    if (res.ok) { setAuthError("✅ Email inviata! Controlla la tua casella (anche spam) e clicca il link per reimpostare la password."); }
    else setAuthError(res.error);
  };
  const handleUpdatePassword = async () => {
    setAuthError("");
    if (!newPassword.trim() || newPassword.length < 8) { setAuthError("La nuova password deve essere di almeno 8 caratteri"); return; }
    if (newPassword !== confirmPassword) { setAuthError("Le password non coincidono"); return; }
    const res = await DB.updatePassword(newPassword);
    if (res.ok) {
      setNewPassword(""); setConfirmPassword("");
      authScreenRef.current = "projects";
      setAuthScreen("projects");
      DB.trackEvent("password_reset");
    } else setAuthError(res.error);
  };
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const handleLogout = async () => { DB.trackEvent("logout"); await DB.logout(); setUser(null); setAuthScreen(COLLABORAZIONE ? "login" : null); };
  const canSwitchAccount = () => !editingProjectId || saveStatus !== "saving" ||
    confirm("Vuoi cambiare account? Le modifiche non salvate andranno perse.");
  const switchAccount = async () => {
    if (switching || actionRef.current) return;
    if (!canSwitchAccount()) return;
    setSwitching(true);
    try {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) throw error;
      try { localStorage.removeItem("frazio_remember"); } catch {}
      // Riparti senza dati del conto precedente, lasciando attive le altre sessioni.
      window.location.replace(window.location.pathname + "?app=1&archivio=1");
    } catch {
      setSwitching(false);
      alert("Non riesco a cambiare account. Controlla la connessione e riprova.");
    }
  };
  const handleLogo = () => {
    if (!ACCESSO_APP) setShowLanding(true);
    else if (COLLABORAZIONE) location.assign(URL_CHAT_COLLAB);
    else setAuthScreen("projects");
  };
  const handleLandingCTA = (goToAuth = false) => {
    setShowLanding(false);
    if (goToAuth) { setAuthScreen("login"); window.scrollTo(0, 0); }
  };

  // ── Barra "anteprima flusso" INTERNA al calcolatore (solo ?flow=1, solo Lorenzo) ──
  // Salta a ogni schermata del wizard (Welcome → 5 passaggi → Dati → Risultato)
  // per ispezionarla senza compilare. I lead (senza ?flow=1) non la vedono.
  const FLOW_ON = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("flow") === "1";
  const FLOW_STEPS = [["Landing", "landing"], ["Welcome", 0], ["Acquisto", 1], ["Indirizzo", 2], ["Superf.+Prezzo", 3], ["Vendita+Rist.", 4], ["Durata", 5], ["Dati", "gate"], ["Risultato", "result"]];
  const goScreen = (key) => {
    setShowLeadGate(false);
    if (key === "landing") { setShowLanding(true); return; }
    setShowLanding(false);
    if (key === "gate") { setShowDash(false); setShowLeadGate(true); return; }
    if (key === "result") { setShowDash(true); return; }
    setShowDash(false); setStep(key);
    window.scrollTo(0, 0);
  };
  const renderFlowBar = () => {
    if (!FLOW_ON) return null;
    const curKey = showLanding ? "landing" : showLeadGate ? "gate" : showDash ? "result" : step;
    return (
      <div style={{ position: "sticky", top: 0, zIndex: 2147483647, display: "flex", alignItems: "center", gap: 10, background: "#0B1220", borderBottom: "1px solid #233148", padding: "7px 10px", fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif" }}>
        <span style={{ flex: "0 0 auto", color: `${C.accent}`, fontWeight: 800, fontSize: 10, letterSpacing: 0.8, textTransform: "uppercase" }}>🔧 STEP · solo tu</span>
        <nav style={{ flex: "1 1 auto", display: "flex", gap: 6, overflowX: "auto", whiteSpace: "nowrap" }}>
          {FLOW_STEPS.map(([label, key]) => {
            const cur = String(key) === String(curKey);
            return (
              <button key={String(key)} onClick={() => goScreen(key)} style={{ flex: "0 0 auto", cursor: "pointer", borderRadius: 7, padding: "5px 9px", fontSize: 12, fontWeight: 600, fontFamily: "inherit", background: cur ? C.accent : "#131c2e", color: cur ? "#0B1220" : "#9fb0c6", border: `1px solid ${cur ? C.accent : "#233148"}` }}>{label}</button>
            );
          })}
        </nav>
      </div>
    );
  };
  // LEAD MODE — atterraggio: un evento per sessione (denominatore del funnel).
  useEffect(() => {
    if (!LEAD_MODE || __sharedId) return;
    DB.trackEvent("page_view", { path: window.location.pathname });
  }, []);
  // LEAD MODE — persistenza del wizard e richiesta facoltativa di ricontatto
  useEffect(() => {
    if (!LEAD_MODE) return;
    try { localStorage.setItem("ll_calc_state", JSON.stringify({ data, scenari, comparabili, ristItems })); } catch {}
  }, [data, scenari, comparabili, ristItems]);
  // LEAD MODE — popup video strategico 15s dopo l'arrivo sulla dashboard (una volta per sessione)
  useEffect(() => {
    // Lorenzo, 11 nov 2026: niente popup per chi arriva dalla community (tema Spacca) e per i membri Professional
    if (!LEAD_MODE || !showDash || SPACCA || piano === "professional") return;
    try { if (sessionStorage.getItem("ll_video_popup_shown") === "1") return; } catch {}
    const t = setTimeout(() => {
      try { sessionStorage.setItem("ll_video_popup_shown", "1"); } catch {}
      setShowVideoPopup(true);
      DB.trackEvent("video_popup_view", {});
    }, 15000);
    return () => clearTimeout(t);
  }, [showDash, piano]);
  const openLeadGate = () => {
    setShowLeadGate(true);
  };
  const openPublicResults = (contactRequested = false) => {
    try { localStorage.setItem("ll_lead_captured", "1"); } catch {}
    setLeadCaptured(true);
    setJustCaptured(contactRequested);
    setShowLeadGate(false);
    animTo(() => { setShowDash(true); window._stepEnteredAt = Date.now(); });
  };
  const handleLeadSubmit = async () => {
    if (leadSubmitting) return;
    setLeadError("");
    const nome = leadForm.nome.trim(), email = leadForm.email.trim();
    if (!nome) { setLeadError("Inserisci nome e cognome"); return; }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setLeadError("Inserisci un’email valida"); return; }
    if (!leadPrivacy) { setLeadError("Conferma di aver preso visione dell’informativa privacy"); return; }
    setLeadSubmitting(true);
    try {
      const response = await fetch("https://api.web3forms.com/submit", {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          access_key: "bf3b6b30-9edb-4998-bfd2-e89215260f58", subject: "[Calcolatore] Richiesta di ricontatto", from_name: "Calcolatore Economico",
          name: nome, email, replyto: email,
          message: "Il visitatore chiede di essere ricontattato per parlare della propria analisi.",
          informativa_versione: "2026-12-01", presa_visione_il: new Date().toISOString(),
        }),
      });
      if (!response.ok || !(await response.json()).success) throw new Error("Invio non riuscito");
      openPublicResults(true);
    } catch {
      setLeadError("Richiesta non inviata. Puoi comunque vedere i risultati o scriverci a info@lorenzoloseto.com.");
    } finally { setLeadSubmitting(false); }
  };
  // Landing: responsive
  useEffect(() => { const h = () => setIsMobile(window.innerWidth < 768); window.addEventListener("resize", h); return () => window.removeEventListener("resize", h); }, []);
  const handleDeleteAccount = async () => {
    if (!user) return;
    setDeleteAccountLoading(true);
    try {
      // 1. Cancella condivisioni dei progetti dell'utente
      const ownProjects = await DB.getOwnProjects(user);
      for (const p of ownProjects) {
        // Cancella condivisioni
        await supabase.from("project_shares").delete().eq("project_id", p.id);
        // Cancella snapshot e visitatori
        const { data: snapshots } = await supabase.from("shared_snapshots").select("id").eq("project_id", p.id);
        if (snapshots) {
          for (const s of snapshots) {
            await supabase.from("snapshot_visitors").delete().eq("snapshot_id", s.id);
          }
          await supabase.from("shared_snapshots").delete().eq("project_id", p.id);
        }
        // Cancella progetto
        await supabase.from("projects").delete().eq("id", p.id);
      }
      // 2. Cancella condivisioni ricevute
      await supabase.from("project_shares").delete().eq("shared_with_email", user.email);
      // 3. Cancella profilo
      await supabase.from("profiles").delete().eq("id", user.id);
      // 4. Logout
      await DB.logout();
      setUser(null);
      setAuthScreen(null);
      setShowDeleteAccount(false);
      setDeleteAccountLoading(false);
      alert("Il tuo account e tutti i dati associati sono stati cancellati con successo.");
    } catch (err) {
      console.error("Errore cancellazione account:", err);
      setDeleteAccountLoading(false);
      alert("Si è verificato un errore durante la cancellazione. Riprova o contatta lorenzoloseto@hotmail.it");
    }
  };
  const handleSaveProject = async (isAutoSave = false) => {
    const indirizzo = [data.via, data.civico].filter(Boolean).join(" ");
    const nome = projectName || [indirizzo, data.citta].filter(Boolean).join(", ") || "Nuova operazione";
    const isCreate = !editingProjectId;
    const res = await DB.saveProject({
      id: editingProjectId,
      name: nome,
      data: { ...data },
      scenari: { ...scenari },
      comparabili: [...comparabili],
      ristItems: [...ristItems],
    });
    if (res.ok) {
      setEditingProjectId(res.project.id); setProjectName(nome);
      if (!isAutoSave) DB.trackEvent(isCreate ? "project_create" : "project_save", { project_id: res.project.id, project_name: nome });
    }
    return res;
  };
  // Condividi (Lorenzo, 16 nov 2026): dalla dashboard (accanto a "Esporta Excel") e dalla lista
  // progetti. Prima si sceglie con o senza NDA (shareAsk), poi si crea il link. Dalla dashboard
  // il conto economico aperto viene prima salvato (serve un id).
  // Se la linea cade a metà ("Failed to fetch", capitato a Lorenzo il 16 nov 2026: un conto con le
  // planimetrie pesa circa 500 KB) si riprova da soli due volte prima di mostrare l'errore.
  const erroreRete = (m) => /failed to fetch|load failed|networkerror|network request failed/i.test(String(m || ""));
  const conRitento = async (fn) => {
    let r;
    for (let i = 0; i < 3; i++) {
      try { r = await fn(); } catch (e) { r = { ok: false, error: e?.message || String(e) }; }
      if (r.ok || !erroreRete(r.error)) break;
      if (i < 2) await new Promise((res) => setTimeout(res, 1500));
    }
    return r;
  };
  const avvisoLink = (err) => alert(erroreRete(err) ? "La connessione si è interrotta mentre preparavo il link. Controlla la linea e riprova." : "Errore: " + (err || "link non creato"));
  const creaLinkCondiviso = async (target, senzaNda) => {
    if (shareLinkLoading || !target) return;
    setShareLinkLoading(true);
    let pid, nome, d, sc, comp, rist;
    if (target.p) {
      const p = target.p;
      pid = p.id; nome = p.name; d = p.data || {}; sc = p.scenari || {}; comp = p.comparabili || []; rist = p.rist_items || [];
    } else {
      const saved = await conRitento(() => handleSaveProject(true));
      if (!saved.ok) { setShareLinkLoading(false); avvisoLink(saved.error || "salvataggio non riuscito"); return; }
      pid = saved.project.id; nome = saved.project.name || projectName || "Conto economico"; d = data; sc = scenari; comp = comparabili; rist = ristItems;
    }
    const res = await conRitento(() => saveProjectSnapshot(pid, nome, d, sc, comp, rist, senzaNda));
    setShareLinkLoading(false);
    if (res.ok) {
      // Il destinatario apre il link pubblico, anche se il mittente usa la WebView privata.
      const base = COMMUNITY_APP ? "https://www.lorenzoloseto.com/calcolatore-economicoprofessional/" : isNative ? WEB_ORIGIN : `${window.location.origin}${import.meta.env.BASE_URL || "/"}`;
      setShareAsk(null);
      setShareLinkSenzaNda(!!senzaNda);
      setShareLinkUrl(`${base}?s=${res.id}`); setLinkCopied(false);
      DB.trackEvent("link_share", { project_id: pid, from: target.p ? "projects" : "dashboard", nda: !senzaNda });
    } else { avvisoLink(res.error); }
  };
  const handleLoadProject = (project) => {
    // Cancella autosave in coda per evitare che salvi dati vecchi sul nuovo progetto
    if (autoSaveTimer.current) { clearTimeout(autoSaveTimer.current); autoSaveTimer.current = null; }
    setEditingProjectId(project.id);
    setProjectName(project.name);
    setData({ ...DEFAULT_DATA, ...project.data });
    setScenari({ ...DEFAULT_SCENARI, ...project.scenari });
    setComparabili(project.comparabili || [{ indirizzo: "", mq: 0, prezzo: 0, prezzoMq: 0, note: "" }]);
    setRistItems(mergeRistItems(project.rist_items));
    setViewOnly(project._shared && project._permission === "view");
    setShowDash(true);
    setAuthScreen(null);
    pushScreen("dash");
    DB.trackEvent("project_open", { project_id: project.id, project_name: project.name });
  };
  const handleNewProject = () => {
    setData({ ...DEFAULT_DATA });
    setScenari({ ...DEFAULT_SCENARI });
    setComparabili([{ indirizzo: "", mq: 0, prezzo: 0, prezzoMq: 0, note: "" }]);
    setRistItems([...RIST_INIT]);
    setEditingProjectId(null);
    setProjectName("");
    setViewOnly(false);
    setShowDash(false);
    setStep(0);
    setAuthScreen(null);
    pushScreen("wizard");
  };
  const handleShare = async () => {
    setShareError("");
    if (!shareEmail.trim()) { setShareError("Inserisci un'email"); return; }
    const res = await DB.shareProject(shareModal, shareEmail, sharePermission);
    if (res.ok) { setShareEmail(""); setShareError(""); const sh = await DB.getShares(shareModal); setSharesForModal(sh); DB.trackEvent("project_share", { project_id: shareModal, shared_with_email: shareEmail }); }
    else setShareError(res.error);
  };
  const handleGateSubmit = () => {
    setGateError('');
    const { nome, cognome, email, giorno, mese, anno, sesso, luogoNascita, cf } = gateForm;
    if (!nome.trim()) { setGateError("Inserisci il nome"); return; }
    if (!cognome.trim()) { setGateError("Inserisci il cognome"); return; }
    if (!email.trim() || !email.includes('@')) { setGateError("Inserisci un'email valida"); return; }
    if (!giorno || !mese || !anno) { setGateError("Inserisci la data di nascita completa"); return; }
    const g = Number(giorno), m = Number(mese), a = Number(anno);
    if (g < 1 || g > 31) { setGateError("Giorno di nascita non valido"); return; }
    if (m < 1 || m > 12) { setGateError("Mese di nascita non valido"); return; }
    if (a < 1920 || a > 2010) { setGateError("Anno di nascita non valido"); return; }
    if (!sesso) { setGateError("Seleziona il sesso"); return; }
    if (!luogoNascita.trim()) { setGateError("Inserisci il luogo di nascita"); return; }
    if (!cf.trim()) { setGateError("Inserisci il codice fiscale"); return; }
    const cfErr = validateCF(cf, nome, cognome, g, m, a, sesso);
    if (cfErr) { setGateError(cfErr); return; }
    if (!gatePrivacy) { setGateError("Devi accettare l'informativa privacy per il trattamento dei dati"); return; }
    if (!gateCfConsent) { setGateError("Devi acconsentire al trattamento del codice fiscale per proseguire"); return; }
    if (!gateNda) { setGateError("Devi accettare l'impegno di non divulgazione per proseguire"); return; }
    // Salva dati visitatore su Supabase (con consensi GDPR)
    supabase.from("snapshot_visitors").insert({
      snapshot_id: __sharedId,
      nome: nome.trim(), cognome: cognome.trim(), email: email.trim(),
      cf: cf.toUpperCase(), data_nascita: `${giorno}/${mese}/${anno}`,
      sesso, luogo_nascita: luogoNascita.trim(),
      privacy_consent: true, nda_accepted: true, cf_consent: true
    }).then(() => {});
    setShareGateCompleted(true);
    // Ricorda il link su questo dispositivo (sezione "Aperti via link" nella pagina progetti)
    setVisitedLinks((prev) => {
      const next = [{ id: __sharedId, name: projectName || "Progetto condiviso", at: Date.now() }, ...prev.filter((v) => v.id !== __sharedId)];
      try { localStorage.setItem("frazio_visited_links", JSON.stringify(next)); } catch {}
      return next;
    });
    DB.trackEvent("snapshot_view", { visitor_email: gateForm.email?.trim() || "" });
  };
  // L'archivio vuoto è uno stato valido solo dopo una lettura riuscita.
  useEffect(() => {
    if (authScreen !== "projects" || !user) return;
    let active = true;
    setArchive(null);
    setBusyProject(null);
    setProjectVisitors({});
    Promise.allSettled([DB.getOwnProjects(user), DB.getSharedProjects(user)]).then(async ([own, shared]) => {
      if (!active) return;
      const error = own.status === "rejected" ? "Non riesco a caricare i tuoi conti economici."
        : shared.status === "rejected" ? "Non riesco a caricare i conti condivisi con te." : "";
      setArchive({ userId: user.id, own: own.value || [], shared: shared.value || [], error });
      if (!own.value?.length) return;
      const { data: visitors } = await supabase.from("snapshot_visitors")
        .select("*, shared_snapshots!inner(project_id)")
        .in("shared_snapshots.project_id", own.value.map(p => p.id))
        .order("visited_at", { ascending: false });
      if (!active || !visitors) return;
      const byProject = {};
      visitors.forEach(v => {
        const pid = v.shared_snapshots?.project_id;
        if (pid) (byProject[pid] ||= []).push(v);
      });
      setProjectVisitors(byProject);
    });
    return () => { active = false; actionRef.current = null; setArchive(null); };
  }, [authScreen, user?.id, user?.email, revision]);

  const withProject = async (summary, action) => {
    if (actionRef.current || switching) return;
    const token = Symbol();
    actionRef.current = token;
    setBusyProject(summary.id);
    const current = () => actionRef.current === token && DB._user?.id === user.id;
    try {
      const project = await DB.getProject(summary);
      if (!current()) return;
      if (action === "open") handleLoadProject(project);
      else if (action === "share") setShareAsk({ p: project });
      else if (action === "duplicate") {
        const result = await DB.saveProject({ name: "Copia di " + project.name, data: project.data,
          scenari: project.scenari, comparabili: project.comparabili, ristItems: project.rist_items });
        if (!current()) return;
        if (!result.ok) throw new Error(result.error);
        DB.trackEvent("project_duplicate", { source_project_id: project.id, new_project_id: result.project.id });
        handleLoadProject(result.project);
      }
    } catch {
      if (current()) alert("Non riesco a completare l’operazione. Controlla la connessione e riprova.");
    } finally {
      if (actionRef.current === token) {
        actionRef.current = null;
        setBusyProject(null);
      }
    }
  };
  // Load shares when opening share modal
  useEffect(() => {
    if (shareModal && user) { DB.getShares(shareModal).then(setSharesForModal); }
    else setSharesForModal([]);
  }, [shareModal, user]);

  // ============================================================
  // CALCULATIONS
  // ============================================================
  const calc = useMemo(() => {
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
  }, [data, scenari]);
  const verdict = calc.pess.margine > 0;
  const tipologiaOperazione = String(data.tipologiaOperazione || "").trim();
  const righeContoCollab = contoCollab ? [
    ["Città", data.citta?.trim()],
    ...(tipologiaOperazione ? [["Tipologia", tipologiaOperazione]] : []),
    ["Superficie", fmtMq(data.metratura)],
    ["Prezzo di acquisto", fmtEur(data.prezzoAcquisto)],
    ["Agenzia all'acquisto", fmtPct(data.provvigioniInPct || 0)],
    ["Agenzia alla vendita", fmtPct(data.provvigioniPct)],
    ["Buffer imprevisti", fmtPct(data.bufferPct)],
    ["Professionisti", fmtEur(data.costiProfessionisti)],
    ["Ricavo di rivendita previsto", fmtEur(calc.ricTot)],
    ["Investimento totale", fmtEur(calc.inv)],
    ["Margine lordo previsionale", fmtEur(calc.margine)],
    ["Tempi previsti", fmtMesi(data.durataOp)],
    ["ROI previsionale", fmtPct(calc.roi)],
  ] : [];
  const suggerimentoCollab = contoCollab?.immobile?.suggerimento;
  const notaPrezzoCollab = suggerimentoCollab?.euroMq
    ? `Suggerito: ${fmtEur(suggerimentoCollab.euroMq)}/m², mediana di ${suggerimentoCollab.numero} ${suggerimentoCollab.numero === 1 ? "annuncio ristrutturato" : "annunci ristrutturati"} in vendita entro 300 m in linea d’aria. Puoi modificarlo.`
    : "Nessun prezzo suggerito dai comparabili entro 300 m. Inserisci il tuo prezzo di rivendita.";
  const inviaContoCollaborazione = async () => {
    if (!contoCollab || contoCollab.approvata || invioContoCollab) return;
    if (!data.citta?.trim() || !(data.prezzoAcquisto > 0) || !(data.metratura > 0)
      || !Number.isInteger(data.durataOp) || data.durataOp < 1
      || !(calc.inv > 0) || !(calc.ricTot > 0) || !Number.isFinite(calc.roi)) {
      setErroreContoCollab("Inserisci città, prezzo di acquisto, superficie, ricavo di vendita e durata dell'operazione.");
      return;
    }
    setErroreContoCollab("");
    setInvioContoCollab(true);
    try {
      const testo = ["Conto economico confermato", ...righeContoCollab.map(([voce, valore]) => `${voce}: ${valore}`)].join("\n");
      const { error } = await supabase.rpc("collab_pubblica_conto", {
        chat_: COLLABORAZIONE,
        dati_: {
          data: { ...data, tipologiaOperazione }, scenari, comparabili, ristItems,
          riepilogo: { investimentoTotale: Math.round(calc.inv) },
        },
        roi_pct_: Number((calc.roi * 100).toFixed(1)),
        testo_: testo,
      });
      if (error) throw error;
      window.location.assign(URL_CHAT_COLLAB);
    } catch {
      setErroreContoCollab("Non riesco a pubblicare il conto. Riprova o riapri la collaborazione per verificarne lo stato.");
      setInvioContoCollab(false);
    }
  };

  // ============================================================
  // MESSA A REDDITO — seconda uscita: si affitta invece di rivendere.
  // Parte dallo stesso investimento iniziale (calc.inv) e calcola rendita,
  // cash flow e rientro, confrontando i regimi fiscali sull'affitto.
  // ============================================================
  const calcReddito = useMemo(() => {
    const r = { ...DEFAULT_DATA.reddito, ...(data.reddito || {}) };
    const inv = calc.inv;
    const breve = r.tipo === "breve";
    // Ricavo lordo annuo
    const nottiOccupate = Math.round(365 * (r.occupazionePct || 0));
    const lordoAnnuo = breve
      ? (r.prezzoNotte || 0) * nottiOccupate
      : (r.canoneMensile || 0) * Math.max(0, 12 - (r.mesiSfitto || 0));
    // Costi variabili tipici dell'affitto breve
    const commissioni = breve ? lordoAnnuo * (r.commissionePiattaformaPct || 0) : 0;
    const pulizie = breve ? (r.pulizieANotte || 0) * nottiOccupate : 0;
    const gestione = lordoAnnuo * (r.gestionePct || 0);
    const costiFissi = (r.imuAnnua || 0) + (r.condominioAnnuo || 0) + (r.manutenzioneAnnua || 0) + (r.assicurazioneAnnua || 0);
    const costiAnnui = costiFissi + gestione + commissioni + pulizie;
    // Tassazione: la cedolare si applica sul canone lordo, IRPEF sul 95%,
    // la societa' sull'utile (ricavi - costi). Stima indicativa.
    const tasseRegime = (regime) => {
      if (regime === "cedolare21") return lordoAnnuo * 0.21;
      if (regime === "cedolare10") return lordoAnnuo * 0.10;
      if (regime === "irpef") return lordoAnnuo * 0.95 * (r.aliquotaIrpef || 0.35);
      return Math.max(0, lordoAnnuo - costiAnnui) * (0.24 + 0.039); // societa': IRES + IRAP
    };
    const opzioniFiscali = [
      { key: "cedolare21", nome: "Cedolare secca 21%", nota: "Affitto libero: imposta piatta sul canone, niente IRPEF ne' addizionali.", tasse: tasseRegime("cedolare21") },
      { key: "cedolare10", nome: "Cedolare secca 10%", nota: "Canone concordato in comuni ad alta tensione abitativa: canone piu' basso ma tassazione minima.", tasse: tasseRegime("cedolare10") },
      { key: "irpef", nome: "IRPEF ordinaria", nota: "Il canone (95%) si somma agli altri redditi: conviene solo con redditi bassi.", tasse: tasseRegime("irpef") },
      { key: "societa", nome: "Societa' (IRES+IRAP)", nota: "Tassa l'utile al netto dei costi: i costi sono deducibili, l'utile e' tassato ~28%.", tasse: tasseRegime("societa") },
    ];
    const tasse = tasseRegime(r.regimeFiscale);
    const nettoAnnuo = lordoAnnuo - costiAnnui - tasse;
    // Mutuo: rata con ammortamento francese
    const i = (r.mutuoTassoPct || 0) / 12, n = (r.mutuoAnni || 0) * 12;
    const rataMensile = (r.mutuoImporto || 0) > 0 && n > 0
      ? (i > 0 ? (r.mutuoImporto * i) / (1 - Math.pow(1 + i, -n)) : r.mutuoImporto / n)
      : 0;
    const rataAnnua = rataMensile * 12;
    const cashFlowAnnuo = nettoAnnuo - rataAnnua;
    const capitaleProprio = Math.max(0, inv - (r.mutuoImporto || 0));
    return {
      r, breve, nottiOccupate, lordoAnnuo, commissioni, pulizie, gestione, costiFissi, costiAnnui,
      tasse, opzioniFiscali, nettoAnnuo, rataMensile, rataAnnua, cashFlowAnnuo, capitaleProprio,
      cashFlowMensile: cashFlowAnnuo / 12,
      yieldLordo: inv > 0 ? lordoAnnuo / inv : 0,
      yieldNetto: inv > 0 ? nettoAnnuo / inv : 0,
      cashOnCash: capitaleProprio > 0 ? cashFlowAnnuo / capitaleProprio : 0,
      anniRientro: cashFlowAnnuo > 0 ? capitaleProprio / cashFlowAnnuo : 0,
      investimento: inv,
    };
  }, [data.reddito, calc.inv]);

  // Confronto imposte di acquisto: società vs persona fisica (prima/seconda casa)
  const confrontoAcquisto = useMemo(
    () => calcImposteAcquisto(data.prezzoAcquisto, data.renditaCatastale, data.acquistoDaImpresa),
    [data.prezzoAcquisto, data.renditaCatastale, data.acquistoDaImpresa]
  );

  // Contesto (città + numeri chiave del calcolo) allegato agli eventi di
  // comportamento, per capire poi quali città guardano e come usano il tool.
  const behaviorCtx = useCallback(() => ({
    citta: data.citta || "",
    metratura_mq: data.metratura,
    unita: data.numUnita,
    investimento_eur: Math.round(calc.inv),
    margine_eur: Math.round(calc.margine),
    roi_pct: Number((calc.roi * 100).toFixed(1)),
  }), [data.citta, data.metratura, data.numUnita, calc.inv, calc.margine, calc.roi]);

  // ============================================================
  // EXPORT EXCEL (same as v1)
  // ============================================================
  const exportExcel = useCallback(() => {
    DB.trackEvent("excel_export", { project_id: editingProjectId });
    const indirizzo = (() => { const s = [data.via, data.civico].filter(Boolean).join(" "); return [s, data.citta].filter(Boolean).join(", ") || "Nuova operazione"; })();
    const r = Math.round;
    const esc = (v) => String(v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
    const cell = (v, opts = {}) => {
      const { bold, bg, color, head, pct, eur } = opts;
      let type = "String", val = esc(v);
      if (typeof v === "number" && !pct) { type = "Number"; val = v; }
      const sid = [];
      if (bold) sid.push("font-weight:700;");
      if (color) sid.push(`color:${color};`);
      if (bg) sid.push(`mso-pattern:${bg} none;`);
      if (head) sid.push("font-weight:700;color:#FFFFFF;mso-pattern:#0D2240 none;");
      if (eur && typeof v === "number") { sid.push('mso-number-format:"#,##0 €";'); type = "Number"; val = v; }
      if (pct) { sid.push('mso-number-format:"0.0%";'); type = "Number"; val = v; }
      const s = sid.length ? ` style="${sid.join("")}"` : "";
      return `<td${s}>${type === "Number" ? `<Data ss:Type="Number">${val}</Data>` : val}</td>`;
    };
    const row = (...cells) => `<tr>${cells.join("")}</tr>`;
    const blank = () => row(cell(""));
    const section = (title) => row(cell(title, { bold: true, bg: "#F5E6CC", color: "#0D2240" }));
    const dataRow = (label, value, unit, opts = {}) => {
      if (opts.eur) return row(cell(label), cell(value, { eur: true }), cell(unit || "€"));
      if (opts.pct) return row(cell(label), cell(value, { pct: true }), cell(""));
      return row(cell(label), cell(value), cell(unit || ""));
    };
    let sh1 = "";
    sh1 += row(cell("ANALISI OPERAZIONE IMMOBILIARE", { bold: true, bg: "#0D2240", color: "#FFFFFF" }));
    sh1 += row(cell(indirizzo, { bold: true, color: "#C4841D" }));
    sh1 += blank();
    sh1 += section("DATI IMMOBILE");
    sh1 += dataRow("Prezzo acquisto", r(data.prezzoAcquisto), "€", { eur: true });
    sh1 += dataRow("Superficie calpestabile", r(data.metratura), "mq");
    sh1 += dataRow("Prezzo/mq acquisto", r(calc.pMqAcq), "€/mq", { eur: true });
    sh1 += dataRow("Numero unità", data.numUnita, "");
    sh1 += dataRow("Superficie per unità", r(calc.mqU), "mq");
    sh1 += dataRow("Prezzo vendita/mq", r(data.prezzoVenditaMq), "€/mq", { eur: true });
    sh1 += dataRow("Incremento valore/mq", calc.incMq, "", { pct: true });
    sh1 += dataRow("Ricavo per unità", r(calc.ricU), "€", { eur: true });
    sh1 += dataRow("Durata operazione", data.durataOp, "mesi");
    sh1 += blank();
    sh1 += section("STRUTTURA COSTI");
    sh1 += dataRow("Ristrutturazione totale", r(calc.costoRistTot), "€", { eur: true });
    sh1 += dataRow("Oneri comunali", r(data.oneriComunali), "€", { eur: true });
    sh1 += dataRow("Professionisti", r(data.costiProfessionisti), "€", { eur: true });
    sh1 += dataRow("Provvigioni IN", r(calc.provvigioniIn), "€", { eur: true });
    sh1 += dataRow("Notaio competenze", r(data.notaio || 0), "€", { eur: true });
    sh1 += dataRow("Tasse acquisto", r(calc.tasseAcquisto), "€", { eur: true });
    sh1 += dataRow("Allacciamenti utenze", r(data.allacciamentiUtenze), "€", { eur: true });
    sh1 += dataRow("Bollette Gas, Luce ecc", r(data.bolletteGasLuce), "€", { eur: true });
    sh1 += dataRow("Consulenze Tecniche", r(data.consulenzeTecniche), "€", { eur: true });
    sh1 += dataRow("Rendering", r(data.rendering), "€", { eur: true });
    sh1 += dataRow("IMU", r(data.imu || 0), "€", { eur: true });
    sh1 += dataRow("Spese condominio", r(data.speseCondominio || 0), "€", { eur: true });
    sh1 += dataRow("Interessi Banca", r(calc.speseBancarie), "€", { eur: true });
    sh1 += dataRow("Interessi Investitori", r(calc.interessi), "€", { eur: true });
    sh1 += dataRow("Buffer imprevisti", r(calc.buffer), "€", { eur: true });
    sh1 += dataRow("Totale costi", r(calc.costiFraz), "€", { eur: true });
    sh1 += blank();
    sh1 += section("RISULTATI");
    sh1 += dataRow("Investimento totale", r(calc.inv), "€", { eur: true });
    sh1 += dataRow("Ricavo lordo", r(calc.ricTot), "€", { eur: true });
    sh1 += dataRow("Provvigioni vendita (OUT)", r(calc.prov), "€", { eur: true });
    sh1 += dataRow("Ricavo netto", r(calc.ricNet), "€", { eur: true });
    sh1 += row(cell("MARGINE", { bold: true }), cell(r(calc.margine), { bold: true, eur: true, color: calc.margine >= 0 ? "#1A7F37" : "#C82333" }), cell("€"));
    sh1 += dataRow("ROI", calc.roi, "", { pct: true });
    sh1 += dataRow("ROI annualizzato", calc.roiAnn, "", { pct: true });
    let sh2 = "";
    sh2 += row(cell("COMPUTO RISTRUTTURAZIONE", { bold: true, bg: "#0D2240", color: "#FFFFFF" }));
    sh2 += row(cell("Voce", { head: true }), cell("Q.tà", { head: true }), cell("U.M.", { head: true }), cell("Prezzo", { head: true }), cell("Totale", { head: true }));
    ristItems.forEach((it) => { const tot = it.qty * it.prezzo; sh2 += row(cell(it.nome, tot > 0 ? { bold: true } : {}), cell(it.qty), cell(it.unita), cell(it.prezzo, { eur: true }), cell(tot, { eur: true, bold: tot > 0 })); });
    sh2 += row(cell("TOTALE", { bold: true, bg: "#F5E6CC" }), cell(""), cell(""), cell(""), cell(ristTotale, { bold: true, eur: true, bg: "#F5E6CC" }));
    let sh3 = "";
    sh3 += row(cell("ANALISI SCENARI", { bold: true, bg: "#0D2240", color: "#FFFFFF" }));
    sh3 += row(cell(""), cell("Pessimistico", { head: true }), cell("Realistico", { head: true }), cell("Ottimistico", { head: true }));
    sh3 += row(cell("Margine", { bold: true }), cell(r(calc.pess.margine), { eur: true }), cell(r(calc.real.margine), { eur: true }), cell(r(calc.ott.margine), { eur: true }));
    sh3 += row(cell("ROI"), cell(calc.pess.roi, { pct: true }), cell(calc.real.roi, { pct: true }), cell(calc.ott.roi, { pct: true }));
    sh3 += row(cell("ROI annualizzato"), cell(calc.pess.roiAnn, { pct: true }), cell(calc.real.roiAnn, { pct: true }), cell(calc.ott.roiAnn, { pct: true }));
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="UTF-8"><!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Riepilogo</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet><x:ExcelWorksheet><x:Name>Ristrutturazione</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet><x:ExcelWorksheet><x:Name>Scenari</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]--><style>td{padding:4px 10px;font-family:Arial,sans-serif;font-size:11pt;border:1px solid #E5E1D8;vertical-align:middle}</style></head><body><table>${sh1}</table><div style="page-break-before:always"></div><table>${sh2}</table><div style="page-break-before:always"></div><table>${sh3}</table></body></html>`;
    const blob = new Blob([html], { type: "application/vnd.ms-excel" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const nome = indirizzo.replace(/[^a-zA-Z0-9\u00C0-\u00FA ]/g, "").trim().replace(/\s+/g, "_") || "Analisi";
    a.href = url; a.download = `FRAZIO_${nome}.xls`; a.click();
    URL.revokeObjectURL(url);
  }, [data, calc, ristItems, ristTotale]);

  // ============================================================
  // GENERA CONTRATTO D'APPALTO (Word)
  // ============================================================
  const exportContrattoAppalto = useCallback(() => {
    DB.trackEvent("contratto_appalto_export", { project_id: editingProjectId });
    const ap = { ...DEFAULT_DATA.appalto, ...data.appalto };
    const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const blank = (v) => (v && String(v).trim() ? esc(v) : "___________________");
    const committentiValidi = (ap.committentiList || []).filter((c) => c.nome || c.sede || c.cf || c.rea || c.pec);
    const committentiDesc = committentiValidi.length ? committentiValidi.map((cm) => {
      let s = cm.nome ? esc(cm.nome) : "___________________";
      const dettagli = [];
      if (cm.sede) dettagli.push(`con sede/residenza in ${esc(cm.sede)}`);
      if (cm.cf) dettagli.push(`Codice Fiscale/P.IVA ${esc(cm.cf)}`);
      if (cm.rea) dettagli.push(`R.E.A. ${esc(cm.rea)}`);
      if (cm.pec) dettagli.push(`PEC/Email ${esc(cm.pec)}`);
      return dettagli.length ? `${s}, ${dettagli.join(", ")}` : s;
    }).join("; ") : "___________________";
    const indirizzoImmobile = (() => { const s = [data.via, data.civico].filter(Boolean).join(" "); return [s, data.citta].filter(Boolean).join(", "); })();
    const costoAppalto = ap.costoAppalto > 0 ? ap.costoAppalto : Math.round(calc.costoRistTot);
    const durataLavori = ap.durataLavoriMesi > 0 ? ap.durataLavoriMesi : data.durataOp;
    const dataContrattoFmt = (() => { if (!ap.dataContratto) return "__________________"; const d = new Date(ap.dataContratto + "T00:00:00"); return isNaN(d) ? "__________________" : d.toLocaleDateString("it-IT", { day: "2-digit", month: "long", year: "numeric" }); })();
    const p = (t) => `<p>${t}</p>`;
    const art = (n, title, body) => (title ? `<h2>Art. ${n}<br/>(${esc(title)})</h2>` : `<h2>Art. ${n}</h2>`) + body;
    let c = "";
    c += `<h1>C O N T R A T T O&nbsp;&nbsp;S P E C I A L E&nbsp;&nbsp;D’ A P P A L T O</h1>`;
    c += `<p class="center">TRA</p>`;
    c += p(`${committentiDesc} in qualità di “Committente”,`);
    c += `<p class="center">E</p>`;
    c += p(`la società “${blank(ap.appaltatoreNome)}” (di seguito denominata “Società Appaltatrice”) con sede in ${blank(ap.appaltatoreSede)}, Codice Fiscale Partita Iva e numero iscrizione registro delle imprese ${blank(ap.appaltatoreCf)}, iscritta presso la Camera Di Commercio con il numero R.E.A. ${blank(ap.appaltatoreRea)}, con indirizzo di posta elettronica (Pec) ${blank(ap.appaltatorePec)} rappresentata nel presente contratto dall’amministratore unico sig. ${blank(ap.appaltatoreRappresentante)} e domiciliato presso la sede della società che rappresenta,`);
    c += `<p class="center">* * * * * * * * * * * *</p>`;
    c += `<p><strong>Premesso che</strong></p>`;
    c += `<ul>`;
    c += `<li>Che ${committentiDesc} ovvero “Committente” si impegna ad attribuire specifico incarico di appalto in favore della ${blank(ap.appaltatoreNome)} ovvero “Società Appaltatrice” presso l’immobile sito in ${blank(indirizzoImmobile)};</li>`;
    c += `</ul>`;
    c += p(`Tutto quanto premesso che forma parte integrante e sostanziale del presente contratto le parti convengono e stipulano quanto segue:`);
    c += art(1, "Oggetto del contratto", p(`I committenti ${committentiDesc}, in relazione alle qualità sopra specificate, affidano all’impresa “${blank(ap.appaltatoreNome)}” come rappresentata, che accetta, i lavori relativi alla ristrutturazione edilizia della proprietà in oggetto.`)
      + p(`I lavori da realizzarsi, di cui al seguente articolo 2, saranno eseguiti conformemente per tipologia e consistenza, come da computi metrici allegati per la ristrutturazione edilizia sulle singole unità immobiliari, così come opportunamente dettagliato negli allegati richiamati nelle premesse tutte parti integranti del presente contratto.`)
      + p(`I lavori vengono commessi e appaltati alle condizioni contrattuali di cui ai seguenti articoli.`));
    c += art(2, null, p(`I lavori oggetto del presente contratto consisteranno nella realizzazione di tutte le opere di ristrutturazione edilizia sulle singole unità immobiliari descritte nel computo metrico allegato.`));
    c += art(3, "Oneri a carico della committente", p(`I committenti ${committentiDesc} si obbligano ad intervenire in prima persona o tramite loro procuratori, in ogni atto pubblico e/o privato e richiesta, per i quali necessiti la sottoscrizione, anche presso pubblici uffici, ovvero attraverso l’attestazione del proprio consenso, il tutto finalizzato all’acquisizione documentale, alle attività di ricerca presso pubblici archivi, al rilascio di concessioni, autorizzazioni, pareri e quant’altro necessario per il conseguimento del presente contratto.`));
    c += art(4, null, p(`Saranno a carico della società appaltatrice: le spese per la fornitura dell'energia elettrica e dell’acqua, oltre tutto quanto riportato nei successivi articoli.`));
    c += art(5, null, p(`Nell’esecuzione dei lavori la società appaltatrice adotterà ogni accorgimento atto a salvaguardare la vita degli operai, subappaltatori e quella di estranei al cantiere con assoluta diligenza.`)
      + p(`La società appaltatrice si impegna alla scrupolosa osservanza di tutte le norme di legge e regolamenti vigenti e/o emanati, ed è responsabile della loro scrupolosa applicazione ed osservanza con particolare riferimento a quelle relative alla prevenzione degli infortuni sul lavoro.`)
      + p(`La società appaltatrice nell'esecuzione dei lavori dovrà attenersi alla normativa vigente, nonché alle relative direttive impartite dal Direttore dei lavori e dal Coordinatore e Responsabile per la Sicurezza dei lavori.`)
      + p(`La società appaltatrice assume al riguardo ogni responsabilità per i vizi o difetti dell'opera e per eventuali violazioni alle predette disposizioni, nonché per ogni eventuale danno o conseguenza negativa che dovesse derivare alla società committente, ai suoi aventi causa o a terzi in genere.`)
      + p(`La società appaltatrice si impegna ad osservare tutte le disposizioni dettate dal D.lgs. 81/2008 in materia di prevenzione infortuni sul lavoro, igiene e sicurezza ed ogni altra disposizione in vigore che potrà intervenire in corso di esecuzione per la tutela materiale dei lavoratori, sollevando i committenti da qualsiasi responsabilità in merito.`));
    c += art(6, null, p(`I lavori saranno eseguiti a regola d’arte.`)
      + p(`La società appaltatrice è responsabile di tutte le opere attinenti alle lavorazioni svolte.`));
    c += art(7, null, p(`I lavori imprevisti ovvero le opere non previste nel disciplinare tecnico di costruzioni allegato, o che venissero impartite dalla committenza o dalla direzione lavori, saranno comunque discusse dalle parti prima della loro realizzazione e confermate per iscritto, in maniera tale da stabilirne il compenso.`)
      + p(`Tali opere saranno pagate all’appaltatrice prima della loro realizzazione.`));
    c += art(8, null, p(`Il costo dell’appalto è di € ${esc(fmt(costoAppalto))} Iva esclusa.`)
      + p(`I pagamenti saranno così predisposti:`)
      + p(`€ ${esc(fmt(costoAppalto))} compreso di spese tecniche, iva esclusa come per legge, riferiti all’esecuzione delle opere di ristrutturazione sulle singole unità immobiliari, versati a mezzo bonifico da parte dei committenti alla società appaltatrice secondo le seguenti modalità:`)
      + `<ul><li>SAL 1, ${esc(ap.sal1Pct)}%, ad inizio lavori;</li><li>SAL 2, ${esc(ap.sal2Pct)}%, ad inizio dei lavori impiantistici idrici, termici ed elettrici;</li><li>SAL 3, ${esc(ap.sal3Pct)}%, alla conclusione della chiusura degli impianti e relativo inizio di opere di rifinitura quali pitturazione, rivestimenti e montaggio infissi;</li><li>SAL 4, ${esc(ap.sal4Pct)}%, alla consegna delle certificazioni impiantistiche e alla presentazione delle SCIA presso il comune di riferimento.</li></ul>`);
    c += art(9, null, p(`I lavori avranno una durata di mesi ${esc(durataLavori)} dall’inizio dei lavori che verrà dichiarata ufficialmente con comunicazione da parte del Direttore Lavori a seguito del rilascio dell’approvazione comunale di inizio lavori di idoneo documento urbanistico. Qualsiasi variazione aggiuntiva ai lavori del presente contratto, regolata come specificato al precedente art. 7, comporterà sempre la concessione di un termine suppletivo per l’ultimazione dei lavori stessi, da convenirsi tra le parti o proporzionalmente all’entità dei lavori aggiunti e al termine inizialmente stabilito per l’esecuzione dei lavori commissionati.`));
    c += art(10, null, p(`Le attività tecniche di progettazione, sicurezza, direzione dei lavori e quant’altro necessario sarà affidata al ${blank(ap.direttoreLavori)} incaricato dalla ${blank(ap.appaltatoreNome)}, manlevando sin d’ora la committente da qualsivoglia onere e/o spesa e/o responsabilità.`));
    c += art(11, null, p(`A carico della parte che si renda inadempiente a qualsiasi degli obblighi assunti con il presente atto, o che solo ritardi senza giustificato motivo all'adempimento, si conviene concordemente, ai sensi dell'articolo 1382 del Codice Civile, una penale di € ${esc(fmt(ap.penaleGiornaliera))} per ogni giorno di ritardo, salvi ulteriori eventuali danni e fatta salva la facoltà della parte adempiente o pronta ad adempiere di chiedere l'esecuzione in forma specifica del presente contratto ai sensi dell'articolo 2932 del Codice Civile.`));
    c += art(12, null, p(`La ditta appaltatrice avrà la possibilità di subappaltare in toto o in parte le opere previste dal contratto.`)
      + p(`Il riferimento unico della committente rimarrà sempre la società appaltatrice che risponderà per eventuali vizi e difetti riconducibili alle sue lavorazioni.`));
    c += art(13, null, p(`Le eventuali altre società subappaltatrici, le quali, sotto la supervisione della società appaltatrice si impegneranno a dichiarare che gli operai addetti ai lavori saranno regolarmente assicurati a norma delle vigenti leggi in materia al momento dell’inizio dei lavori.`));
    c += art(14, null, p(`La società ${blank(ap.appaltatoreNome)} si obbliga a verificare, ai sensi e per gli effetti del decreto legge 34/20, che i tecnici incaricati quali ingegneri, architetti, geometri e periti in particolare, abbiano sottoscritto polizza assicurativa con idoneo massimale che dovrà adeguarsi alla quantità delle attestazioni o delle asseverazioni rilasciate, oltre che agli importi degli interventi oggetto delle attestazioni o asseverazioni. Altresì, la suddetta società dovrà verificare che allegati al documento di asseverazione, ci siano copie delle polizze assicurative RC professionali dei tecnici incaricati, che costituiscono parte integrante del documento, unitamente alla copia del documento di riconoscimento. A tal riguardo, i committenti ${committentiDesc}, sono esonerati da qualsiasi responsabilità in capo alla mancata o regolare sottoscrizione della polizza de quo, e potranno esercitare il diritto di rivalsa nei confronti della società ${blank(ap.appaltatoreNome)}.`));
    c += art(15, null, p(`Sono a carico della parte inadempiente i danni derivanti dalla inosservanza delle norme contrattuali.`));
    c += art(16, null, p(`La società appaltatrice dichiara di essersi resa conto perfettamente dell’entità dell’opera da realizzare, dei lavori in contratto, delle modalità costruttive e dei materiali da impiegare, delle condizioni e dei tempi di attuazione e di pagamento, di aver visionato attentamente la conformazione dei luoghi, il progetto architettonico, i disegni esecutivi delle opere e rifiniture. Per tutto quanto non previsto dal presente contratto e dal computo metrico si rinvia alle norme del codice civile in materia di appalti.`));
    c += art(17, null, p(`Le Parti si danno reciprocamente atto che il trattamento dei dati personali dovrà avvenire nel rispetto della normativa vigente in materia, ivi incluso il Regolamento (UE) 2016/679 relativo alla protezione delle persone fisiche con riguardo al trattamento dei dati personali (GDPR) e sarà effettuato esclusivamente per le finalità previste nel presente Contratto. Con la sottoscrizione del Contratto ciascuna Parte presta il consenso al trattamento dei dati personali e a trasmetterli esclusivamente ai soggetti ai quali la comunicazione è consentita per legge ovvero ai soggetti per i quali la comunicazione è necessaria ai fini dell’esecuzione degli obblighi di cui al Contratto.`)
      + p(`I Dati Personali oggetto di trattamento, per le finalità di cui sopra, saranno conservati nel rispetto dei principi di proporzionalità e necessità e, comunque, fino a 180 giorni dalla data di scadenza del Contratto ovvero dalla data di risoluzione o cessazione dello stesso, per qualsivoglia causa, fatto in ogni caso salvo quanto debba essere conservato ai sensi di legge. Decorso tale termine, ciascuna Parte avrà l’obbligo di cancellare tutti i dati acquisiti nell’esecuzione del rapporto contrattuale.`));
    c += p(`A norma degli articoli 1341 e 1342 del Codice Civile, le parti dichiarano di approvare specificatamente tutte le clausole contenute nel presente contratto di cui agli articoli 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17.`);
    if (ap.computoMetrico?.length) {
      c += `<h2>Allegato 1<br/>(Computo metrico)</h2>`;
      c += `<table style="width:100%;border-collapse:collapse;font-size:11pt;margin-bottom:10pt"><tr><td style="border:1px solid #999;padding:4px 8px"><strong>Voce</strong></td><td style="border:1px solid #999;padding:4px 8px;text-align:right"><strong>Q.tà</strong></td><td style="border:1px solid #999;padding:4px 8px"><strong>U.M.</strong></td><td style="border:1px solid #999;padding:4px 8px;text-align:right"><strong>Prezzo</strong></td><td style="border:1px solid #999;padding:4px 8px;text-align:right"><strong>Totale</strong></td></tr>`
        + ap.computoMetrico.map((v) => `<tr><td style="border:1px solid #999;padding:4px 8px">${esc(v.nome)}</td><td style="border:1px solid #999;padding:4px 8px;text-align:right">${esc(v.qty)}</td><td style="border:1px solid #999;padding:4px 8px">${esc(v.unita)}</td><td style="border:1px solid #999;padding:4px 8px;text-align:right">€ ${esc(fmt(v.prezzo))}</td><td style="border:1px solid #999;padding:4px 8px;text-align:right">€ ${esc(fmt(v.qty * v.prezzo))}</td></tr>`).join("")
        + `<tr><td style="border:1px solid #999;padding:4px 8px" colspan="4"><strong>Totale</strong></td><td style="border:1px solid #999;padding:4px 8px;text-align:right"><strong>€ ${esc(fmt(ap.computoMetrico.reduce((s, v) => s + v.qty * v.prezzo, 0)))}</strong></td></tr>`
        + `</table>`;
    }
    c += p(`Il presente contratto, redatto in duplice originale, si compone di più facciate di fogli formato A4 completamente dattiloscritte e firmate dalle parti, più eventuali allegati.`);
    c += p(`Letto, confermato e sottoscritto.`);
    c += p(`Bari, lì ${dataContrattoFmt}`);
    c += `<br/><table style="width:100%;border:none;margin-top:24pt"><tr><td style="border:none;width:50%">LA SOCIETA’ APPALTATRICE<br/><br/><br/>_______________________</td><td style="border:none;width:50%">I COMMITTENTI<br/><br/><br/>_______________________</td></tr></table>`;
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="UTF-8"><!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View></w:WordDocument></xml><![endif]--><style>body{font-family:'Times New Roman',serif;font-size:12pt;line-height:1.5}h1{font-size:14pt;text-align:center;font-weight:bold;letter-spacing:1pt}h2{font-size:12pt;font-weight:bold;margin-top:18pt;margin-bottom:4pt}p{margin:0 0 8pt;text-align:justify}.center{text-align:center;font-weight:bold}ul{margin:4pt 0 8pt}li{margin-bottom:4pt}</style></head><body>${c}</body></html>`;
    const blob = new Blob([html], { type: "application/msword" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const nome = indirizzo.replace(/[^a-zA-Z0-9À-ú ]/g, "").trim().replace(/\s+/g, "_") || "Analisi";
    a.href = url; a.download = `Contratto_appalto_${nome}.doc`; a.click();
    URL.revokeObjectURL(url);
  }, [data, calc]);

  // ============================================================
  // AUTH SCREENS
  // ============================================================
  const btnPrimary = { background: C.navy, color: "#FFF", border: "none", borderRadius: 6, padding: "11px 24px", fontWeight: 700, fontSize: 15, cursor: "pointer", fontFamily: "-apple-system, sans-serif", width: "100%" };
  const btnSecondary = { background: "transparent", color: C.accent, border: `1px solid ${C.accent}`, borderRadius: 6, padding: "10px 24px", fontWeight: 600, fontSize: 14, cursor: "pointer", fontFamily: "-apple-system, sans-serif", width: "100%" };
  // Finestra col link protetto: si apre dalla lista progetti e dal bottone Condividi della dashboard
  const shareAskModal = shareAsk ? (
          <div style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, background: `rgba(${NAVY_RGB},0.5)`, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999 }} onClick={() => { if (!shareLinkLoading) setShareAsk(null); }}>
            <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, borderRadius: 10, padding: "28px 24px", maxWidth: 480, width: "90%", boxShadow: "0 8px 32px rgba(0,0,0,0.18)", border: `1px solid ${C.border}` }}>
              <h3 style={{ color: C.dark, fontSize: 18, fontWeight: 700, margin: "0 0 6px" }}>Che link vuoi creare?</h3>
              <p style={{ color: C.textMid, fontSize: 13, margin: "0 0 18px", fontFamily: "-apple-system, sans-serif" }}>{shareLinkLoading ? "Preparo il link..." : "Scegli come si apre il conto economico per chi riceve il link."}</p>
              <button disabled={shareLinkLoading} onClick={() => creaLinkCondiviso(shareAsk, false)} style={{ ...btnPrimary, textAlign: "left", padding: "14px 16px", opacity: shareLinkLoading ? 0.6 : 1 }}>
                <span style={{ display: "block", fontSize: 15 }}>Link con NDA</span>
                <span style={{ display: "block", fontSize: 12, fontWeight: 400, opacity: 0.85, marginTop: 3, lineHeight: 1.4 }}>Chi lo apre si identifica con il codice fiscale e firma la riservatezza.</span>
              </button>
              <button disabled={shareLinkLoading} onClick={() => creaLinkCondiviso(shareAsk, true)} style={{ ...btnSecondary, textAlign: "left", padding: "14px 16px", marginTop: 10, opacity: shareLinkLoading ? 0.6 : 1 }}>
                <span style={{ display: "block", fontSize: 15 }}>Link senza NDA</span>
                <span style={{ display: "block", fontSize: 12, fontWeight: 400, color: C.textMid, marginTop: 3, lineHeight: 1.4 }}>Chi ha il link lo apre subito, senza dati e senza firma.</span>
              </button>
              <button disabled={shareLinkLoading} onClick={() => setShareAsk(null)} style={{ background: "none", border: "none", color: C.textLight, fontSize: 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif", width: "100%", marginTop: 14, padding: 6 }}>Annulla</button>
            </div>
          </div>
  ) : null;
  const shareLinkModal = shareAskModal || (shareLinkUrl ? (
          <div style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, background: `rgba(${NAVY_RGB},0.5)`, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999 }} onClick={() => setShareLinkUrl("")}>
            <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, borderRadius: 10, padding: "28px 24px", maxWidth: 480, width: "90%", boxShadow: "0 8px 32px rgba(0,0,0,0.18)", border: `1px solid ${C.border}` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
                <div style={{ width: 40, height: 40, borderRadius: "50%", background: C.accentLight, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <span style={{ color: C.accent, fontSize: 18 }}>🔗</span>
                </div>
                <div>
                  <h3 style={{ color: C.dark, fontSize: 18, fontWeight: 700, margin: 0 }}>{shareLinkSenzaNda ? "Link senza NDA" : "Link protetto con NDA"}</h3>
                  <p style={{ color: C.textMid, fontSize: 13, margin: "2px 0 0", fontFamily: "-apple-system, sans-serif" }}>{shareLinkSenzaNda ? "Chi ha questo link apre subito il conto economico, senza identificarsi e senza firmare. Mandalo solo a chi vuoi tu." : "Chi accede al link dovrà identificarsi con codice fiscale e firmare un NDA prima di visualizzare il progetto."}</p>
                </div>
              </div>
              <div style={{ background: C.inputBg, border: `1px solid ${C.inputBorder}`, borderRadius: 6, padding: "10px 12px", marginBottom: 16, wordBreak: "break-all", fontSize: 12, color: C.textMid, fontFamily: "monospace", maxHeight: 80, overflow: "auto" }}>
                {shareLinkUrl}
              </div>
              <button onClick={() => { navigator.clipboard.writeText(shareLinkUrl).then(() => { setLinkCopied(true); setTimeout(() => setLinkCopied(false), 2500); }); }} style={{ ...btnPrimary, background: linkCopied ? C.green : C.navy, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                {linkCopied ? "✓ Link copiato!" : "Copia link"}
              </button>
              {typeof navigator !== "undefined" && navigator.share && (
                <button onClick={() => { navigator.share({ title: "Conto economico", url: shareLinkUrl }).catch(() => {}); }} style={{ ...btnSecondary, marginTop: 10 }}>Invia il link (WhatsApp, mail...)</button>
              )}
              <button onClick={() => setShareLinkUrl("")} style={{ ...btnSecondary, marginTop: 10 }}>Chiudi</button>
            </div>
          </div>
  ) : null);

  // ============================================================
  // LANDING PAGE
  // ============================================================
  const LP_FEATURES = LEAD_MODE ? [
    { Icon: LpIconLightning, title: "Conto Economico Immediato", desc: "Rispondi a poche domande sulla tua operazione e ottieni subito margine, ROI e ROI annualizzato. Nessuna registrazione." },
    { Icon: LpIconChart, title: "3 Scenari a Confronto", desc: "Pessimistico, realistico e ottimistico. Scopri se l'operazione regge anche quando i prezzi scendono e i costi salgono." },
    { Icon: LpIconGrid, title: "Ristrutturazione Voce per Voce", desc: "30 voci di costo precaricate: impianti, infissi, frazionamento catastale, oneri. Affina la stima come un cantiere vero." },
    { Icon: LpIconServer, title: "Confronto Comparabili", desc: "Inserisci gli immobili in vendita nella zona e confronta il tuo prezzo di uscita con la media reale del mercato." },
    { Icon: LpIconDownload, title: "Export Excel Professionale", desc: "Scarica il conto economico completo, pronto per banche, soci e finanziatori." },
    { Icon: LpIconShield, title: "Il Metodo di un Costruttore", desc: "La stessa struttura di analisi che Lorenzo Loseto usa da 20 anni sulle sue operazioni immobiliari a Bari." },
  ] : [
    { Icon: LpIconShield, title: "NDA e Identificazione Integrati", desc: "Ogni destinatario deve identificarsi con codice fiscale verificato e firmare un impegno di non divulgazione prima di accedere." },
    { Icon: LpIconLock, title: "Tracciamento Completo degli Accessi", desc: "Ogni accesso è registrato con identità verificata, data, ora e IP. Sai sempre chi ha visto i tuoi numeri." },
    { Icon: LpIconLightning, title: "Conto Economico in 30 Secondi", desc: "Inserisci i dati dell'operazione e ottieni margine, ROI e scenari. Il wizard ti guida passo per passo." },
    { Icon: LpIconChart, title: "3 Scenari a Confronto", desc: "Pessimistico, realistico e ottimistico. Valuta la sostenibilità dell'operazione in ogni condizione di mercato." },
    { Icon: LpIconCloud, title: "Multi-Progetto Cloud", desc: "Gestisci tutte le tue operazioni in un unico spazio sicuro. Autosalvataggio e accesso da qualsiasi dispositivo." },
    { Icon: LpIconDownload, title: "Export Professionale", desc: "Scarica il conto economico completo in formato Excel, pronto per finanziatori e istituti di credito." },
  ];
  const LP_STEPS = LEAD_MODE ? [
    { num: "01", title: "Rispondi in pochi passaggi", desc: "Tipo di acquisto, indirizzo, superficie, prezzo di acquisto e di vendita al mq, costo ristrutturazione e durata. Senza registrazione." },
    { num: "02", title: "Sblocca il conto economico", desc: "Margine netto, ROI, investimento totale e verdetto automatico: l'operazione regge anche nello scenario pessimistico?" },
    { num: "03", title: "Affina i numeri", desc: "Ristrutturazione voce per voce, comparabili di zona, scenari personalizzati. Poi scarica tutto in Excel." },
  ] : [
    { num: "01", title: "Costruisci l'analisi", desc: "Inserisci i dati dell'operazione: indirizzo, metratura, prezzi, costi. Il wizard guidato ti accompagna in ogni passaggio." },
    { num: "02", title: "Visualizza i risultati", desc: "Dashboard professionale con margine netto, ROI, scenari e verdetto automatico. Tutto in tempo reale." },
    { num: "03", title: "Condividi con NDA", desc: "Genera un link protetto. Chi lo riceve deve identificarsi con codice fiscale e firmare la riservatezza prima di accedere." },
  ];
  const LP_TRUST = LEAD_MODE ? [
    { Icon: LpIconShield, title: "20 Anni di Cantieri", desc: "Lorenzo Loseto è costruttore e investitore immobiliare a Bari, terza generazione. Il calcolatore replica il suo metodo di analisi, non una formula teorica." },
    { Icon: LpIconChart, title: "200+ Operazioni Completate", desc: "Frazionamenti, ristrutturazioni e rivendite. Ogni voce di costo del calcolatore viene dall'esperienza diretta sulle operazioni reali." },
    { Icon: LpIconServer, title: "500+ Investitori Formati", desc: "Il metodo dietro questo strumento è lo stesso insegnato nei percorsi di formazione di Lorenzo a investitori in tutta Italia." },
  ] : [
    { Icon: LpIconShield, title: "GDPR Compliant", desc: "Trattamento conforme al Regolamento UE 2016/679. Doppio consenso esplicito: uno per il trattamento dati, uno specifico per il codice fiscale ai sensi dell'Art. 9." },
    { Icon: LpIconLock, title: "NDA con Valore Legale", desc: "Ogni destinatario firma digitalmente un impegno di non divulgazione. Identificazione univoca tramite codice fiscale verificato algoritmicamente." },
    { Icon: LpIconServer, title: "Infrastruttura Cloud UE", desc: "Dati custoditi su server nell'Unione Europea. Ogni accesso è registrato con timestamp, identità verificata e indirizzo IP." },
  ];

  // Landing scroll-reveal hooks
  const [statsRef, statsVisible] = useScrollReveal();
  const [featRef, featVisible] = useScrollReveal();
  const [howRef, howVisible] = useScrollReveal();
  const [dashRef, dashVisible] = useScrollReveal();
  const [trustRef, trustVisible] = useScrollReveal();
  const [ctaRef, ctaVisible] = useScrollReveal();
  const stat1 = useAnimatedCounter(3, 1200, statsVisible);
  const stat2 = useAnimatedCounter(LEAD_MODE ? 30 : 16, 1800, statsVisible);
  const stat3 = useAnimatedCounter(100, 2000, statsVisible);

  if (ACCESSO_APP && (!user || authScreen === "login")) {
    return (
      <main style={{ minHeight: "100vh", background: C.bg, color: C.dark, padding: "32px 20px", fontFamily: CE_SANS }}>
        <p role="status">Apro il calcolatore con il tuo account della Community…</p>
        <a href={URL_CHAT_COLLAB || SPACCA_COMMUNITY} style={{ color: C.accent }}>
          {COLLABORAZIONE ? "Torna alla collaborazione" : "Torna alla Community"}
        </a>
      </main>
    );
  }
  if (COLLABORAZIONE && user && contoCollab?.utente !== user.id) {
    return (
      <main style={{ minHeight: "100vh", background: C.bg, color: C.dark, padding: "32px 20px", fontFamily: CE_SANS }}>
        <h1 style={{ fontSize: 25, marginBottom: 12 }}>Conto economico Professional</h1>
        <p role="status" style={{ marginBottom: 12 }}>{erroreContoCollab || "Apro il conto della collaborazione…"}</p>
        {erroreContoCollab && <button type="button" onClick={() => { setErroreContoCollab(""); setTentativoContoCollab(v => v + 1); }}>Riprova</button>}
        <p style={{ marginTop: 12 }}><a href={URL_CHAT_COLLAB} style={{ color: C.accent }}>Torna alla collaborazione</a></p>
      </main>
    );
  }
  if (switching) return <div role="status" style={{ padding: 24 }}>Cambio account in corso…</div>;
  if (showLanding && !__sharedId) {
    const sectionPad = { maxWidth: 1200, margin: "0 auto", padding: isMobile ? "48px 20px" : "80px 24px" };
    const overline = { color: C.accent, fontSize: 11, fontWeight: 700, letterSpacing: 3, textTransform: "uppercase", marginBottom: 12, fontFamily: "-apple-system, sans-serif" };
    const sectionTitle = (color = C.dark) => ({ color, fontSize: isMobile ? 28 : 40, fontWeight: 700, lineHeight: 1.2, margin: "0 0 16px", fontFamily: "'Playfair Display', Georgia, serif" });
    return (
      <div style={{ background: C.bg, fontFamily: "'Georgia', serif", overflowX: "hidden" }}>
        {renderFlowBar()}
        <style>{`
          @keyframes lp-fadeUp { from { opacity: 0; transform: translateY(40px); } to { opacity: 1; transform: translateY(0); } }
          @keyframes lp-gradientShift { 0% { background-position: 0% 50%; } 50% { background-position: 100% 50%; } 100% { background-position: 0% 50%; } }
          @keyframes lp-float { 0%, 100% { transform: translateY(0px); } 50% { transform: translateY(-12px); } }
          @keyframes lp-shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
          @keyframes lp-borderGlow { 0%, 100% { box-shadow: 0 20px 60px rgba(${NAVY_RGB},0.15); } 50% { box-shadow: 0 20px 60px rgba(${ACCENT_RGB},0.25); } }
          @keyframes lp-strokeDraw { from { stroke-dashoffset: inherit; opacity: 0.2; } to { stroke-dashoffset: 0; opacity: 1; } }
          @keyframes lp-split { 0% { transform: translateX(0); } 100% { transform: translateX(3px); } }
          @keyframes lp-splitLeft { 0% { transform: translateX(0); } 100% { transform: translateX(-3px); } }
        `}</style>

        {/* === NAVBAR === */}
        <div style={{ position: "sticky", top: 0, zIndex: 1000, background: C.navy, borderBottom: "1px solid rgba(255,255,255,0.08)", paddingTop: "max(env(safe-area-inset-top), 14px)" }}>
          <div style={{ maxWidth: 1200, margin: "0 auto", padding: isMobile ? "0 16px" : "0 24px", height: isMobile ? 56 : 60, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} style={{ display: "flex", flexDirection: "column", cursor: "pointer", lineHeight: 1.1 }}>
              {SPACCA && <img src={SPACCA_LOGO} alt="Spacca il Mattone" style={{ height: isMobile ? 44 : 56, width: "auto", display: "block", marginBottom: 0 }} />}
              {!SPACCA && <>
              <div style={{
                fontSize: SPACCA ? (isMobile ? 11 : 13) : (isMobile ? 12 : 16), fontWeight: 800, letterSpacing: isMobile ? 0.3 : 1, textTransform: "uppercase",
                fontFamily: "-apple-system, sans-serif",
                background: SPACCA ? C.goldBar : `linear-gradient(90deg, ${C.accent} 0%, ${C.goldLight} 50%, ${C.accent} 100%)`,
                backgroundSize: "200% auto", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
                backgroundClip: "text", animation: "lp-shimmer 3s linear infinite"
              }}>Calcolatore Economico Professional</div>
              <div style={{ color: "rgba(255,255,255,0.55)", fontSize: isMobile ? 8 : 10, fontWeight: 600, letterSpacing: isMobile ? 0.5 : 1.2, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif", marginTop: 1 }}>{SPACCA ? "Spacca il Mattone · Community" : "Professional tool by Lorenzo Loseto"}</div>

              </>}
            </div>
            <div style={{ display: "flex", gap: isMobile ? 8 : 10 }}>
              {!LEAD_MODE && <button onClick={() => handleLandingCTA(true)} style={{ background: "transparent", color: "rgba(255,255,255,0.7)", border: "1px solid rgba(255,255,255,0.2)", borderRadius: 6, padding: isMobile ? "10px 16px" : "8px 20px", fontWeight: 600, fontSize: isMobile ? 12 : 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif", minHeight: 40 }}>Accedi</button>}
              <button onClick={() => handleLandingCTA(false)} style={{ background: C.accent, color: "#FFF", border: "none", borderRadius: 6, padding: isMobile ? "10px 16px" : "8px 20px", fontWeight: 700, fontSize: isMobile ? 12 : 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif", minHeight: 40 }}>{LEAD_MODE ? "Calcola ora" : "Inizia gratis"}</button>
            </div>
          </div>
        </div>

        {/* === HERO === */}
        <div style={{ background: `linear-gradient(135deg, ${C.navy} 0%, ${C.navy2} 40%, ${C.navy3} 70%, ${C.navy} 100%)`, backgroundSize: "400% 400%", animation: "lp-gradientShift 15s ease infinite", minHeight: isMobile ? "auto" : "92vh", display: "flex", alignItems: "center" }}>
          <div style={{ maxWidth: 1200, margin: "0 auto", padding: isMobile ? "48px 20px 56px" : "80px 24px", display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: isMobile ? 40 : 60, alignItems: "center", width: "100%" }}>
            <div>
              <div style={{ ...overline, animation: "lp-fadeUp 0.8s ease-out both" }}>{LEAD_MODE ? "Il calcolatore gratuito per le operazioni immobiliari" : "La piattaforma per condividere conti economici in sicurezza"}</div>
              <h1 style={{ color: "#FFF", fontSize: isMobile ? 34 : 50, fontWeight: 700, lineHeight: 1.15, margin: "0 0 20px", fontFamily: "'Playfair Display', Georgia, serif", animation: "lp-fadeUp 0.8s ease-out 0.1s both" }}>
                {LEAD_MODE ? <>Quanto rende davvero la tua <span style={{ color: C.accent }}>operazione immobiliare</span>?</> : <>Condividi i tuoi conti economici con <span style={{ color: C.accent }}>protezione NDA</span></>}
              </h1>
              <p style={{ color: "rgba(255,255,255,0.65)", fontSize: isMobile ? 16 : 18, lineHeight: 1.6, margin: "0 0 32px", fontFamily: "-apple-system, sans-serif", animation: "lp-fadeUp 0.8s ease-out 0.2s both" }}>
                {LEAD_MODE ? "Non comprare un immobile senza aver fatto i conti. Inserisci i dati e scopri subito margine, ROI e i costi reali dell'operazione, come un operatore con 20 anni di esperienza. Gratis." : "Crea il conto economico della tua operazione immobiliare e condividilo con partner, finanziatori e collaboratori. Chi accede si identifica con codice fiscale e firma un impegno di riservatezza."}
              </p>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", animation: "lp-fadeUp 0.8s ease-out 0.35s both" }}>
                {!LEAD_MODE && !user && !IN_SPACCA_APP && !isNative && <GoogleButton compact={!isMobile} />}
                <button onClick={() => handleLandingCTA(false)} style={{ background: C.accent, color: "#FFF", border: "none", borderRadius: 8, padding: isMobile ? "14px 28px" : "16px 36px", fontWeight: 700, fontSize: isMobile ? 15 : 16, cursor: "pointer", fontFamily: "-apple-system, sans-serif", boxShadow: `0 4px 20px rgba(${ACCENT_RGB},0.4)` }}>
                  {LEAD_MODE ? "Calcola la tua operazione →" : "Crea il tuo primo progetto →"}
                </button>
                <button onClick={() => document.getElementById("lp-how")?.scrollIntoView({ behavior: "smooth" })} style={{ background: "transparent", color: "#FFF", border: "1px solid rgba(255,255,255,0.25)", borderRadius: 8, padding: isMobile ? "14px 24px" : "16px 28px", fontWeight: 600, fontSize: isMobile ? 14 : 15, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>
                  Scopri come funziona
                </button>
              </div>
              <p style={{ color: "rgba(255,255,255,0.35)", fontSize: 13, marginTop: 20, fontFamily: "-apple-system, sans-serif", animation: "lp-fadeUp 0.8s ease-out 0.5s both" }}>
                {LEAD_MODE ? "Gratuito · Nessuna registrazione · Risultato immediato" : "Gratuito · NDA integrato · Identificazione con codice fiscale"}
              </p>
            </div>
            {!isMobile && (
              <div style={{ animation: "lp-float 6s ease-in-out infinite, lp-fadeUp 1s ease-out 0.6s both" }}>
                <div style={{ animation: "lp-borderGlow 4s ease-in-out infinite", borderRadius: 12 }}>
                  <LpDashboardMockup />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* === STATS BAR === */}
        <div ref={statsRef} style={{ background: C.bg, borderBottom: `1px solid ${C.border}` }}>
          <div style={{ ...sectionPad, padding: isMobile ? "36px 20px" : "48px 24px", display: "flex", flexDirection: isMobile ? "column" : "row", alignItems: "center", justifyContent: "center", gap: isMobile ? 28 : 0, opacity: statsVisible ? 1 : 0, transition: "opacity 0.6s ease" }}>
            {(LEAD_MODE
              ? [[stat1, "scenari calcolati per ogni operazione"], [stat2, "voci di costo ristrutturazione precaricate"], [stat3, "% gratuito, senza carta di credito"]]
              : [[stat1, "verifiche prima dell'accesso"], [stat2, "caratteri di codice fiscale controllati"], [stat3, "% degli accessi tracciati e registrati"]]
            ).map(([num, label], i) => (
              <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: 1, position: "relative" }}>
                {i > 0 && !isMobile && <div style={{ position: "absolute", left: 0, top: "50%", transform: "translateY(-50%)", width: 1, height: 40, background: C.border }} />}
                <div style={{ color: C.navy, fontSize: 48, fontWeight: 700, fontFamily: "'Georgia', serif", lineHeight: 1 }}>{num}</div>
                <div style={{ color: C.textMid, fontSize: 14, marginTop: 6, fontFamily: "-apple-system, sans-serif", textAlign: "center" }}>{label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* === FEATURES === */}
        <div ref={featRef} style={{ background: C.navy }}>
          <div style={{ ...sectionPad, textAlign: "center" }}>
            <div style={overline}>{LEAD_MODE ? "Il calcolatore" : "La piattaforma"}</div>
            <h2 style={sectionTitle("#FFF")}>{LEAD_MODE ? "Tutto quello che serve per valutare un'operazione immobiliare" : "Condivisione protetta e analisi professionale in un unico strumento"}</h2>
            <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(3, 1fr)", gap: 20, marginTop: 48 }}>
              {LP_FEATURES.map(({ Icon, title, desc }, i) => (
                <div key={i}
                  onMouseEnter={() => !isMobile && setHoveredFeature(i)} onMouseLeave={() => setHoveredFeature(null)}
                  style={{
                    background: hoveredFeature === i ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.04)",
                    border: `1px solid ${hoveredFeature === i ? C.accent : "rgba(255,255,255,0.08)"}`,
                    borderRadius: 12, padding: "28px 24px", textAlign: "left",
                    transform: hoveredFeature === i ? "translateY(-4px)" : "translateY(0)",
                    transition: "all 0.3s ease",
                    opacity: featVisible ? 1 : 0, animation: featVisible ? `lp-fadeUp 0.6s ease-out ${i * 0.1}s both` : "none",
                  }}>
                  <div style={{ width: 44, height: 44, borderRadius: "50%", background: `rgba(${ACCENT_RGB},0.15)`, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 16 }}>
                    <Icon />
                  </div>
                  <div style={{ color: "#FFF", fontSize: 17, fontWeight: 700, marginBottom: 8, fontFamily: "'Georgia', serif" }}>{title}</div>
                  <div style={{ color: "rgba(255,255,255,0.6)", fontSize: 14, lineHeight: 1.6, fontFamily: "-apple-system, sans-serif" }}>{desc}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* === HOW IT WORKS === */}
        <div ref={howRef} id="lp-how" style={{ background: C.bg }}>
          <div style={{ ...sectionPad, textAlign: "center" }}>
            <div style={overline}>Come funziona</div>
            <h2 style={sectionTitle()}>{LEAD_MODE ? "Dal dubbio al verdetto in 3 passaggi" : "Da zero a condivisione protetta in 3 passaggi"}</h2>
            <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", gap: isMobile ? 32 : 24, marginTop: 48, alignItems: isMobile ? "center" : "flex-start" }}>
              {LP_STEPS.map(({ num, title, desc }, i) => (
                <div key={i} style={{ flex: 1, textAlign: "center", position: "relative", opacity: howVisible ? 1 : 0, animation: howVisible ? `lp-fadeUp 0.6s ease-out ${i * 0.15}s both` : "none" }}>
                  {i > 0 && !isMobile && (
                    <div style={{ position: "absolute", top: 30, left: -12, width: 24, height: 0, borderTop: `2px dashed ${C.accent}` }} />
                  )}
                  <div style={{ width: 60, height: 60, borderRadius: "50%", border: `2px solid ${C.accent}`, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px", background: C.highlight }}>
                    <span style={{ color: C.accent, fontSize: 22, fontWeight: 700, fontFamily: "'Georgia', serif" }}>{num}</span>
                  </div>
                  <div style={{ color: C.dark, fontSize: 20, fontWeight: 700, marginBottom: 8, fontFamily: "'Georgia', serif" }}>{title}</div>
                  <div style={{ color: C.textMid, fontSize: 14, lineHeight: 1.6, fontFamily: "-apple-system, sans-serif", maxWidth: 320, margin: "0 auto" }}>{desc}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* === DASHBOARD PREVIEW === */}
        <div ref={dashRef} style={{ background: C.navy }}>
          <div style={{ ...sectionPad, textAlign: "center" }}>
            <div style={overline}>L'esperienza</div>
            <h2 style={sectionTitle("#FFF")}>{LEAD_MODE ? "Una dashboard da operatore professionale" : "Protezione di livello professionale"}</h2>
            <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 16, marginBottom: 40, fontFamily: "-apple-system, sans-serif" }}>
              {LEAD_MODE ? "Verdetto automatico sull'operazione, KPI a colpo d'occhio, scenari a confronto e dettaglio costi completo. Quello che un professionista costruisce in ore, tu lo vedi subito." : "Ogni link condiviso richiede identificazione con codice fiscale, consenso GDPR e firma NDA. I tuoi conti economici sono accessibili solo a chi autorizzato."}
            </p>
            <div
              onMouseEnter={() => !isMobile && setDashMockupHover(true)} onMouseLeave={() => setDashMockupHover(false)}
              style={{
                maxWidth: 700, margin: "0 auto",
                transform: !isMobile ? (dashMockupHover ? "perspective(1200px) rotateY(0deg) rotateX(0deg)" : "perspective(1200px) rotateY(-3deg) rotateX(2deg)") : "none",
                transition: "transform 0.5s ease",
                opacity: dashVisible ? 1 : 0, animation: dashVisible ? "lp-fadeUp 0.8s ease-out both" : "none",
              }}>
              <div style={{ animation: "lp-borderGlow 4s ease-in-out infinite", borderRadius: 12 }}>
                <LpDashboardMockup />
              </div>
            </div>
            <button onClick={() => handleLandingCTA(false)} style={{ marginTop: 40, background: C.accent, color: "#FFF", border: "none", borderRadius: 8, padding: "16px 36px", fontWeight: 700, fontSize: 16, cursor: "pointer", fontFamily: "-apple-system, sans-serif", boxShadow: `0 4px 20px rgba(${ACCENT_RGB},0.4)` }}>
              Prova gratuitamente →
            </button>
          </div>
        </div>

        {/* === TRUST === */}
        <div ref={trustRef} style={{ background: C.bg, borderTop: `3px solid ${C.accent}`, backgroundImage: `radial-gradient(circle, ${C.border} 1px, transparent 1px)`, backgroundSize: "20px 20px" }}>
          <div style={{ ...sectionPad, textAlign: "center" }}>
            <h2 style={sectionTitle()}>{LEAD_MODE ? "Chi c'è dietro il calcolatore" : "Sicurezza e conformità legale"}</h2>
            <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(3, 1fr)", gap: 20, marginTop: 40 }}>
              {LP_TRUST.map(({ Icon, title, desc }, i) => (
                <div key={i} style={{
                  background: "#FFF", borderTop: `3px solid ${C.accent}`, borderRadius: 8, padding: "28px 24px", textAlign: "left",
                  boxShadow: "0 4px 20px rgba(0,0,0,0.06)",
                  opacity: trustVisible ? 1 : 0, animation: trustVisible ? `lp-fadeUp 0.6s ease-out ${i * 0.12}s both` : "none",
                }}>
                  <div style={{ width: 48, height: 48, borderRadius: "50%", background: C.accentLight, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 16 }}>
                    <Icon />
                  </div>
                  <div style={{ color: C.dark, fontSize: 16, fontWeight: 700, marginBottom: 8, fontFamily: "'Georgia', serif" }}>{title}</div>
                  <div style={{ color: C.textMid, fontSize: 14, lineHeight: 1.6, fontFamily: "-apple-system, sans-serif" }}>{desc}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* === CTA FINALE + FOOTER === */}
        <div ref={ctaRef} style={{ background: C.navy }}>
          <div style={{ ...sectionPad, textAlign: "center", padding: isMobile ? "56px 20px 32px" : "80px 24px 40px" }}>
            <h2 style={{ ...sectionTitle("#FFF"), fontSize: isMobile ? 26 : 38, opacity: ctaVisible ? 1 : 0, animation: ctaVisible ? "lp-fadeUp 0.8s ease-out both" : "none" }}>
              {LEAD_MODE ? "Scopri quanto rende la tua operazione" : "Pronto a condividere le tue analisi in sicurezza?"}
            </h2>
            <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 18, marginBottom: 36, fontFamily: "-apple-system, sans-serif" }}>{LEAD_MODE ? "Gratuito · Nessuna registrazione · Risultato immediato" : "Gratuito · NDA integrato · Tutela legale"}</p>
            <div style={{ display: "inline-block", padding: 2, borderRadius: 10, background: `linear-gradient(90deg, transparent 0%, rgba(${ACCENT_RGB},0.4) 50%, transparent 100%)`, backgroundSize: "200% 100%", animation: "lp-shimmer 3s infinite" }}>
              <button onClick={() => handleLandingCTA(false)} style={{ background: C.accent, color: "#FFF", border: "none", borderRadius: 8, padding: isMobile ? "16px 36px" : "18px 56px", fontWeight: 700, fontSize: isMobile ? 16 : 18, cursor: "pointer", fontFamily: "-apple-system, sans-serif", display: "block" }}>
                Inizia ora →
              </button>
            </div>
            {!LEAD_MODE && <div style={{ marginTop: 20 }}>
              <button onClick={() => handleLandingCTA(true)} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.45)", fontSize: 14, cursor: "pointer", fontFamily: "-apple-system, sans-serif", textDecoration: "underline" }}>
                Hai già un account? Accedi
              </button>
            </div>}
            <div style={{ marginTop: 60, borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 20 }}>
              <p style={{ color: "rgba(255,255,255,0.25)", fontSize: 11, margin: "0 0 8px", fontFamily: "-apple-system, sans-serif" }}>Lorenzo Loseto · Calcolatore Economico Professional · lorenzoloseto.com/calcolatore-economicoprofessional</p>
              <div style={{ display: "flex", justifyContent: "center", gap: 16 }}>
                <span onClick={() => setShowPrivacy(true)} style={{ color: "rgba(255,255,255,0.35)", cursor: "pointer", textDecoration: "underline", fontSize: 12, fontFamily: "-apple-system, sans-serif" }}>Informativa Privacy</span>
                <span onClick={() => setShowTos(true)} style={{ color: "rgba(255,255,255,0.35)", cursor: "pointer", textDecoration: "underline", fontSize: 12, fontFamily: "-apple-system, sans-serif" }}>Termini di Servizio</span>
              </div>
            </div>
          </div>
        </div>

        {showPrivacy && <PrivacyPolicyModal onClose={() => setShowPrivacy(false)} />}
        {showTos && <TosModal onClose={() => setShowTos(false)} />}
      </div>
    );
  }

  // ============================================================
  // SHARE — Loading e Gate
  // ============================================================
  if (__sharedId && sharedLoading) {
    return (
      <div style={{ background: C.bg, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <p style={{ color: C.textMid, fontSize: 16, fontFamily: "-apple-system, sans-serif" }}>Caricamento progetto condiviso...</p>
      </div>
    );
  }
  if (__sharedId && !shareGateCompleted) {
    return (
      <div style={{ background: C.bg, minHeight: "100vh", fontFamily: "'Georgia', serif", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
        <div style={{ background: C.card, borderRadius: 10, padding: "32px 28px", maxWidth: 480, width: "100%", border: `1px solid ${C.border}`, boxShadow: "0 4px 24px rgba(0,0,0,0.08)" }}>
          <div style={{ width: 48, height: 4, background: C.accent, margin: "0 auto 20px", borderRadius: 2 }} />
          <h2 style={{ color: C.dark, fontSize: 20, fontWeight: 700, textAlign: "center", margin: "0 0 6px" }}>Verifica identità e riservatezza</h2>
          <p style={{ color: C.textMid, fontSize: 13, textAlign: "center", margin: "0 0 24px", fontFamily: "-apple-system, sans-serif" }}>Per accedere a questo conto economico riservato, è necessario verificare la tua identità e sottoscrivere un impegno di non divulgazione.</p>
          {gateError && <div style={{ background: C.redBg, color: C.red, padding: "8px 12px", borderRadius: 4, fontSize: 13, marginBottom: 14, fontFamily: "-apple-system, sans-serif" }}>{gateError}</div>}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 12px" }}>
            <AuthInput label="Nome" value={gateForm.nome} onChange={(v) => setGateForm(p => ({ ...p, nome: v }))} placeholder="Mario" autoFocus />
            <AuthInput label="Cognome" value={gateForm.cognome} onChange={(v) => setGateForm(p => ({ ...p, cognome: v }))} placeholder="Rossi" />
          </div>
          <AuthInput label="Email" type="email" value={gateForm.email} onChange={(v) => setGateForm(p => ({ ...p, email: v }))} placeholder="mario@email.com" />
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: "block", color: C.textMid, fontSize: 12, fontWeight: 600, marginBottom: 4, fontFamily: "-apple-system, sans-serif" }}>Data di nascita</label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr 1.2fr", gap: 8 }}>
              <input type="number" value={gateForm.giorno} onChange={(e) => setGateForm(p => ({ ...p, giorno: e.target.value }))} placeholder="GG" min={1} max={31}
                style={{ width: "100%", boxSizing: "border-box", padding: "10px 12px", border: `1px solid ${C.borderDark}`, borderRadius: 6, fontSize: 15, color: C.dark, outline: "none", fontFamily: "-apple-system, sans-serif", background: C.card, textAlign: "center" }} />
              <select value={gateForm.mese} onChange={(e) => setGateForm(p => ({ ...p, mese: e.target.value }))}
                style={{ width: "100%", boxSizing: "border-box", padding: "10px 12px", border: `1px solid ${C.borderDark}`, borderRadius: 6, fontSize: 15, color: gateForm.mese ? C.dark : C.textLight, outline: "none", fontFamily: "-apple-system, sans-serif", background: C.card }}>
                <option value="">Mese</option>
                {["Gennaio","Febbraio","Marzo","Aprile","Maggio","Giugno","Luglio","Agosto","Settembre","Ottobre","Novembre","Dicembre"].map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
              </select>
              <input type="number" value={gateForm.anno} onChange={(e) => setGateForm(p => ({ ...p, anno: e.target.value }))} placeholder="AAAA" min={1920} max={2010}
                style={{ width: "100%", boxSizing: "border-box", padding: "10px 12px", border: `1px solid ${C.borderDark}`, borderRadius: 6, fontSize: 15, color: C.dark, outline: "none", fontFamily: "-apple-system, sans-serif", background: C.card, textAlign: "center" }} />
            </div>
          </div>
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: "block", color: C.textMid, fontSize: 12, fontWeight: 600, marginBottom: 4, fontFamily: "-apple-system, sans-serif" }}>Sesso</label>
            <div style={{ display: "flex", gap: 8 }}>
              {[["M", "Maschio"], ["F", "Femmina"]].map(([val, lbl]) => (
                <button key={val} onClick={() => setGateForm(p => ({ ...p, sesso: val }))} style={{
                  flex: 1, padding: "10px 12px", borderRadius: 6, border: `2px solid ${gateForm.sesso === val ? C.accent : C.border}`,
                  background: gateForm.sesso === val ? C.accentLight : C.card, color: gateForm.sesso === val ? C.accent : C.textMid,
                  fontWeight: 600, fontSize: 14, cursor: "pointer", fontFamily: "-apple-system, sans-serif",
                }}>{lbl}</button>
              ))}
            </div>
          </div>
          <AuthInput label="Luogo di nascita (Comune)" value={gateForm.luogoNascita} onChange={(v) => setGateForm(p => ({ ...p, luogoNascita: v }))} placeholder="Es. Roma" />
          <AuthInput label="Codice Fiscale" value={gateForm.cf} onChange={(v) => setGateForm(p => ({ ...p, cf: v.toUpperCase() }))} placeholder="RSSMRA80A01H501X" />
          <div style={{ marginBottom: 12, display: "flex", alignItems: "flex-start", gap: 10, background: C.card, borderRadius: 6, padding: "12px 16px", border: `1px solid ${C.border}` }}>
            <input type="checkbox" checked={gatePrivacy} onChange={(e) => setGatePrivacy(e.target.checked)}
              style={{ marginTop: 3, accentColor: C.accent, flexShrink: 0, width: 18, height: 18, cursor: "pointer" }} />
            <label style={{ color: C.textMid, fontSize: 12, lineHeight: 1.5, fontFamily: "-apple-system, sans-serif", cursor: "pointer" }} onClick={() => setGatePrivacy(p => !p)}>
              Ho letto e accetto l'<span onClick={(e) => { e.stopPropagation(); setShowPrivacy(true); }} style={{ color: C.accent, textDecoration: "underline", cursor: "pointer" }}>Informativa Privacy</span> per il trattamento dei miei dati personali ai sensi del GDPR.
            </label>
          </div>
          <div style={{ marginBottom: 12, display: "flex", alignItems: "flex-start", gap: 10, background: C.card, borderRadius: 6, padding: "12px 16px", border: `1px solid ${C.border}` }}>
            <input type="checkbox" checked={gateCfConsent} onChange={(e) => setGateCfConsent(e.target.checked)}
              style={{ marginTop: 3, accentColor: C.accent, flexShrink: 0, width: 18, height: 18, cursor: "pointer" }} />
            <label style={{ color: C.textMid, fontSize: 12, lineHeight: 1.5, fontFamily: "-apple-system, sans-serif", cursor: "pointer" }} onClick={() => setGateCfConsent(p => !p)}>
              Ai sensi dell'Art. 9 del GDPR, <strong style={{ color: C.dark }}>acconsento al trattamento del mio codice fiscale</strong> per le finalità di identificazione univoca descritte nell'informativa privacy.
            </label>
          </div>
          <div style={{ marginBottom: 20, display: "flex", alignItems: "flex-start", gap: 10, background: C.highlight, borderRadius: 6, padding: "14px 16px", border: `1px solid ${C.accentLight}` }}>
            <input type="checkbox" checked={gateNda} onChange={(e) => setGateNda(e.target.checked)}
              style={{ marginTop: 3, accentColor: C.accent, flexShrink: 0, width: 18, height: 18, cursor: "pointer" }} />
            <label style={{ color: C.textMid, fontSize: 12, lineHeight: 1.5, fontFamily: "-apple-system, sans-serif", cursor: "pointer" }} onClick={() => setGateNda(p => !p)}>
              Dichiaro di impegnarmi a <strong style={{ color: C.dark }}>non divulgare, condividere o riprodurre</strong> in alcun modo le informazioni riservate contenute nel progetto che sto per visualizzare. Riconosco che tali informazioni sono proprietà esclusiva del titolare e che qualsiasi violazione potrà avere conseguenze legali.
            </label>
          </div>
          <button onClick={handleGateSubmit} style={btnPrimary}>Accedi al progetto</button>
          <div style={{ textAlign: "center", marginTop: 14 }}>
            <PrivacyLink onClick={() => setShowPrivacy(true)} />
          </div>
        </div>
        {showPrivacy && <PrivacyPolicyModal onClose={() => setShowPrivacy(false)} />}
        {!cookieBannerDismissed && <CookieBanner onClose={() => { localStorage.setItem("cookie_consent", "1"); setCookieBannerDismissed(true); }} onShowPrivacy={() => setShowPrivacy(true)} />}
      </div>
    );
  }

  if (authScreen === "login" || authScreen === "register") {
    const isLogin = authScreen === "login";
    return (
      <div style={{ background: C.bg, paddingBottom: cookieBannerDismissed ? 0 : 104, minHeight: "100vh", fontFamily: "'Georgia', serif", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ background: C.card, borderRadius: 10, padding: isMobile ? "24px 18px" : "36px 32px", maxWidth: 400, width: "90%", border: `1px solid ${C.border}`, boxShadow: "0 4px 24px rgba(0,0,0,0.08)" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 20 }}>
            <LpBrandLogo size={28} />
            {!SPACCA && <div style={{ color: C.accent, fontWeight: 800, fontSize: 14, letterSpacing: 3, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>LORENZO LOSETO</div>}
          </div>
          <h2 style={{ color: C.dark, fontSize: 22, fontWeight: 700, textAlign: "center", margin: "0 0 6px" }}>
            {isLogin ? "Accedi" : "Registrati"}
          </h2>
          <p style={{ color: C.textMid, fontSize: 14, textAlign: "center", margin: "0 0 24px", fontFamily: "-apple-system, sans-serif" }}>
            {isLogin ? "Accedi per gestire e condividere i tuoi conti economici in sicurezza" : "Crea un account per condividere le tue analisi con protezione NDA"}
          </p>
          {authError && <div style={{ background: C.redBg, color: C.red, padding: "8px 12px", borderRadius: 4, fontSize: 13, marginBottom: 14, fontFamily: "-apple-system, sans-serif" }}>{authError}</div>}
          <GoogleButton />
          <button onClick={async () => await DB.loginWithApple()} style={{ ...btnSecondary, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 8, background: "#000", color: "#FFF", border: "1px solid #333" }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="#FFF"><path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/></svg>
            Continua con Apple
          </button>
          <p style={{ color: C.textLight, fontSize: 11, textAlign: "center", margin: "10px 0 0", fontFamily: "-apple-system, sans-serif", lineHeight: 1.4 }}>
            Accedendo con Google o Apple, i tuoi dati di profilo (nome ed email) saranno condivisi con il provider per l'autenticazione. Consulta la <span onClick={() => setShowPrivacy(true)} style={{ color: C.accent, textDecoration: "underline", cursor: "pointer" }}>Privacy Policy</span>.
          </p>
          <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "18px 0" }}>
            <div style={{ flex: 1, height: 1, background: C.border }} />
            <span style={{ color: C.textLight, fontSize: 12, fontFamily: "-apple-system, sans-serif" }}>oppure</span>
            <div style={{ flex: 1, height: 1, background: C.border }} />
          </div>
          <div onKeyDown={(e) => e.key === "Enter" && (isLogin ? handleLogin() : handleRegister())}>
            {!isLogin && <AuthInput label="Nome completo" value={authForm.name} onChange={(v) => setAuthForm((p) => ({ ...p, name: v }))} placeholder="Mario Rossi" autoFocus={!isMobile} />}
            <AuthInput label="Email" type="email" value={authForm.email} onChange={(v) => setAuthForm((p) => ({ ...p, email: v }))} placeholder="mario@email.com" autoFocus={isLogin && !isMobile} />
            <AuthInput label="Password" type="password" value={authForm.password} onChange={(v) => setAuthForm((p) => ({ ...p, password: v }))} placeholder="••••••••" />
          </div>
          {!isLogin && (
            <>
            <div style={{ marginBottom: 10, display: "flex", alignItems: "flex-start", gap: 10 }}>
              <input type="checkbox" checked={regPrivacy} onChange={(e) => setRegPrivacy(e.target.checked)}
                style={{ marginTop: 3, accentColor: C.accent, flexShrink: 0, width: 16, height: 16, cursor: "pointer" }} />
              <label style={{ color: C.textMid, fontSize: 12, lineHeight: 1.5, fontFamily: "-apple-system, sans-serif", cursor: "pointer" }} onClick={() => setRegPrivacy(p => !p)}>
                Ho letto e accetto l'<span onClick={(e) => { e.stopPropagation(); setShowPrivacy(true); }} style={{ color: C.accent, textDecoration: "underline", cursor: "pointer" }}>Informativa Privacy</span>
              </label>
            </div>
            <div style={{ marginBottom: 16, display: "flex", alignItems: "flex-start", gap: 10 }}>
              <input type="checkbox" checked={regTos} onChange={(e) => setRegTos(e.target.checked)}
                style={{ marginTop: 3, accentColor: C.accent, flexShrink: 0, width: 16, height: 16, cursor: "pointer" }} />
              <label style={{ color: C.textMid, fontSize: 12, lineHeight: 1.5, fontFamily: "-apple-system, sans-serif", cursor: "pointer" }} onClick={() => setRegTos(p => !p)}>
                Accetto i <span onClick={(e) => { e.stopPropagation(); setShowTos(true); }} style={{ color: C.accent, textDecoration: "underline", cursor: "pointer" }}>Termini di Servizio</span>
              </label>
            </div>
            </>
          )}
          {isLogin && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)}
                  style={{ accentColor: C.accent, width: 14, height: 14, cursor: "pointer" }} />
                <label onClick={() => setRememberMe(p => !p)} style={{ color: C.textMid, fontSize: 12, fontFamily: "-apple-system, sans-serif", cursor: "pointer" }}>
                  Ricordami per 30 giorni
                </label>
              </div>
              <button onClick={() => { setAuthScreen("forgot"); setAuthError(""); }} style={{ background: "none", border: "none", color: C.accent, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif", textDecoration: "underline" }}>
                Password dimenticata?
              </button>
            </div>
          )}
          <button onClick={isLogin ? handleLogin : handleRegister} style={btnPrimary}>{isLogin ? "Accedi" : "Crea account"}</button>
          <div style={{ textAlign: "center", marginTop: 16 }}>
            <button onClick={() => { setAuthScreen(isLogin ? "register" : "login"); setAuthError(""); }} style={{ background: "none", border: "none", color: C.accent, fontSize: 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>
              {isLogin ? "Non hai un account? Registrati" : "Hai già un account? Accedi"}
            </button>
          </div>
          <div style={{ textAlign: "center", marginTop: 10 }}>
            <button onClick={() => { setAuthScreen(null); setShowLanding(true); }} style={{ background: "none", border: "none", color: C.textLight, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>
              ← Torna indietro
            </button>
          </div>
          <div style={{ textAlign: "center", marginTop: 14, borderTop: `1px solid ${C.border}`, paddingTop: 12, display: "flex", justifyContent: "center", gap: 16 }}>
            <PrivacyLink onClick={() => setShowPrivacy(true)} />
            <span onClick={() => setShowTos(true)} style={{ color: C.accent, cursor: "pointer", textDecoration: "underline", fontSize: 12, fontFamily: "-apple-system, sans-serif" }}>Termini di Servizio</span>
          </div>
        </div>
        {showPrivacy && <PrivacyPolicyModal onClose={() => setShowPrivacy(false)} />}
        {showTos && <TosModal onClose={() => setShowTos(false)} />}
        {!cookieBannerDismissed && <CookieBanner onClose={() => { localStorage.setItem("cookie_consent", "1"); setCookieBannerDismissed(true); }} onShowPrivacy={() => setShowPrivacy(true)} />}
      </div>
    );
  }

  // ============================================================
  // FORGOT PASSWORD SCREEN (richiesta email)
  // ============================================================
  if (authScreen === "forgot") {
    return (
      <div style={{ background: C.bg, minHeight: "100vh", fontFamily: "'Georgia', serif", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ background: C.card, borderRadius: 10, padding: "36px 32px", maxWidth: 400, width: "90%", border: `1px solid ${C.border}`, boxShadow: "0 4px 24px rgba(0,0,0,0.08)" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 20 }}>
            <LpBrandLogo size={28} />
            {!SPACCA && <div style={{ color: C.accent, fontWeight: 800, fontSize: 14, letterSpacing: 3, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>LORENZO LOSETO</div>}
          </div>
          <h2 style={{ color: C.dark, fontSize: 22, fontWeight: 700, textAlign: "center", margin: "0 0 6px" }}>Password dimenticata</h2>
          <p style={{ color: C.textMid, fontSize: 14, textAlign: "center", margin: "0 0 24px", fontFamily: "-apple-system, sans-serif" }}>
            Inserisci la tua email e ti invieremo un link per reimpostare la password.
          </p>
          {authError && <div style={{ background: authError.startsWith("✅") ? "#e8f5e9" : C.redBg, color: authError.startsWith("✅") ? "#2e7d32" : C.red, padding: "8px 12px", borderRadius: 4, fontSize: 13, marginBottom: 14, fontFamily: "-apple-system, sans-serif" }}>{authError}</div>}
          <div onKeyDown={(e) => e.key === "Enter" && handleForgotPassword()}>
            <AuthInput label="Email" type="email" value={authForm.email} onChange={(v) => setAuthForm((p) => ({ ...p, email: v }))} placeholder="mario@email.com" autoFocus />
          </div>
          <button onClick={handleForgotPassword} style={btnPrimary}>Invia link di reset</button>
          <div style={{ textAlign: "center", marginTop: 16 }}>
            <button onClick={() => { setAuthScreen("login"); setAuthError(""); }} style={{ background: "none", border: "none", color: C.accent, fontSize: 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>
              ← Torna al login
            </button>
          </div>
        </div>
        {!cookieBannerDismissed && <CookieBanner onClose={() => { localStorage.setItem("cookie_consent", "1"); setCookieBannerDismissed(true); }} onShowPrivacy={() => setShowPrivacy(true)} />}
      </div>
    );
  }

  // ============================================================
  // RESET PASSWORD SCREEN (inserimento nuova password)
  // ============================================================
  if (authScreen === "reset-password") {
    return (
      <div style={{ background: C.bg, minHeight: "100vh", fontFamily: "'Georgia', serif", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ background: C.card, borderRadius: 10, padding: "36px 32px", maxWidth: 400, width: "90%", border: `1px solid ${C.border}`, boxShadow: "0 4px 24px rgba(0,0,0,0.08)" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 20 }}>
            <LpBrandLogo size={28} />
            {!SPACCA && <div style={{ color: C.accent, fontWeight: 800, fontSize: 14, letterSpacing: 3, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>LORENZO LOSETO</div>}
          </div>
          <h2 style={{ color: C.dark, fontSize: 22, fontWeight: 700, textAlign: "center", margin: "0 0 6px" }}>Nuova password</h2>
          <p style={{ color: C.textMid, fontSize: 14, textAlign: "center", margin: "0 0 24px", fontFamily: "-apple-system, sans-serif" }}>
            Scegli una nuova password per il tuo account.
          </p>
          {authError && <div style={{ background: C.redBg, color: C.red, padding: "8px 12px", borderRadius: 4, fontSize: 13, marginBottom: 14, fontFamily: "-apple-system, sans-serif" }}>{authError}</div>}
          <div onKeyDown={(e) => e.key === "Enter" && handleUpdatePassword()}>
            <AuthInput label="Nuova password" type="password" value={newPassword} onChange={setNewPassword} placeholder="Minimo 8 caratteri" autoFocus />
            <AuthInput label="Conferma password" type="password" value={confirmPassword} onChange={setConfirmPassword} placeholder="Ripeti la password" />
          </div>
          <button onClick={handleUpdatePassword} style={btnPrimary}>Salva nuova password</button>
        </div>
        {!cookieBannerDismissed && <CookieBanner onClose={() => { localStorage.setItem("cookie_consent", "1"); setCookieBannerDismissed(true); }} onShowPrivacy={() => setShowPrivacy(true)} />}
      </div>
    );
  }

  // ============================================================
  // PROJECTS SCREEN (I MIEI CONTI ECONOMICI)
  // ============================================================
  if (authScreen === "projects" && user) {
    const loaded = archive?.userId === user.id;
    const returnToCommunity = COMMUNITY_APP && historyRef.current.length <= 1;
    const closeArchive = () => {
      if (!returnToCommunity) { setAuthScreen(null); return; }
      if (document.referrer.startsWith(SPACCA_COMMUNITY) && history.length > 1) history.back();
      else location.replace("/dashboard");
    };
    const ownProjects = loaded ? archive.own : [];
    const sharedProjects = loaded ? archive.shared : [];
    const locked = !!busyProject || switching;
    return (
      <div style={{ background: C.bg, minHeight: "100vh", fontFamily: "'Georgia', serif" }}>
        <div style={{ background: C.navy, paddingTop: "max(env(safe-area-inset-top), 14px)" }}>
          <div style={{ maxWidth: 800, margin: "0 auto", padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}>
                <LpBrandLogo size={16} />
                {!SPACCA && <div style={{ color: C.accent, fontWeight: 700, fontSize: 10, letterSpacing: 2.5, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>LORENZO LOSETO</div>}
              </div>
              <div style={{ color: "#FFF", fontWeight: 700, fontSize: 16 }}>I miei conti economici</div>
            </div>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              {ADMIN_EMAILS.includes(user?.email) && <button onClick={() => setAuthScreen("admin")} style={{ background: "rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.8)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 4, padding: "7px 10px", fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif", display: "flex", alignItems: "center", gap: 5 }} title="Admin Dashboard"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg> Admin</button>}
              <button onClick={handleNewProject} style={{ background: C.accent, color: "#FFF", border: "none", borderRadius: 4, padding: "7px 14px", fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>+ Nuova analisi</button>
              <button onClick={closeArchive} style={{ background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.7)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 4, padding: "7px 14px", fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>{returnToCommunity ? "Community" : "Chiudi"}</button>
            </div>
          </div>
          <div style={{ height: 3, background: C.accent }} />
        </div>
        <div style={{ maxWidth: 800, margin: "0 auto", padding: "24px 16px" }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 20, fontFamily: "-apple-system, sans-serif" }}>
            <div style={{ color: C.textMid, fontSize: 13, overflowWrap: "anywhere" }}>
              Account attivo<br /><strong style={{ color: C.dark }}>{user.email || "Accesso con telefono"}</strong>
            </div>
            {!IN_SPACCA_APP && !isNative && <button disabled={locked} onClick={switchAccount}
              style={{ background: C.card, border: "1px solid " + C.border, color: C.accent, fontWeight: 700, padding: "12px", borderRadius: 8, cursor: "pointer" }}>
              {switching ? "Attendi…" : "Cambia account"}
            </button>}
            {!IN_SPACCA_APP && !isNative && <GoogleButton disabled={locked} beforeLogin={canSwitchAccount} compact={!isMobile} />}
          </div>
          {loaded && archive.error && <div role="alert" style={{ marginBottom: 20, color: C.red }}>
            {archive.error} <button onClick={reloadArchive} style={{ ...btnPrimary, width: "auto", padding: "10px 18px" }}>Riprova</button>
          </div>}
          {!loaded ? <div role="status">Carico i conti economici…</div>
            : !archive.error && !ownProjects.length && !sharedProjects.length ? (
            <div style={{ textAlign: "center", padding: "60px 20px" }}>
              <div style={{ fontSize: 40, marginBottom: 16 }}>📋</div>
              <div style={{ color: C.dark, fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Nessun conto economico salvato</div>
              <div style={{ color: C.textMid, fontSize: 14, marginBottom: 24, fontFamily: "-apple-system, sans-serif" }}>Se hai già salvato dei conti, verifica l’account indicato sopra.</div>
              <button onClick={handleNewProject} style={{ ...btnPrimary, width: "auto", padding: "11px 32px" }}>Crea nuova analisi</button>
            </div>
          ) : (
            <div>
              {[["I tuoi conti economici", ownProjects], ["Condivisi con te", sharedProjects]].filter(([, list]) => list.length > 0).map(([label, list], si) => (
                <div key={label} style={{ marginTop: si > 0 ? 32 : 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                    <div style={{ color: C.accent, fontWeight: 700, fontSize: 11, letterSpacing: 2, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>{label}</div>
                    <span style={{ color: C.textLight, fontSize: 11, fontFamily: "-apple-system, sans-serif" }}>({list.length})</span>
                    <div style={{ flex: 1, height: 1, background: C.border }} />
                  </div>
                  <div style={{ display: "grid", gap: 12 }}>
              {list.map((p) => {
                const isShared = p._shared;
                const perm = p._permission;
                return (
                  <div key={p.id} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: "16px 20px", boxShadow: "0 1px 4px rgba(0,0,0,0.04)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                        <div style={{ color: C.dark, fontSize: 16, fontWeight: 700 }}>{p.name}</div>
                        {isShared && (
                          <span style={{ background: perm === "edit" ? C.accentLight : "#E8E5FF", color: perm === "edit" ? C.accent : "#6B5CE7", fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 10, fontFamily: "-apple-system, sans-serif" }}>
                            {perm === "edit" ? "Modifica" : "Solo lettura"}
                          </span>
                        )}
                      </div>
                      <div style={{ color: C.textMid, fontSize: 12, fontFamily: "-apple-system, sans-serif" }}>
                        {isShared ? `Condiviso da ${p.owner_name}` : `Aggiornato: ${new Date(p.updated_at).toLocaleDateString("it-IT", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}`}
                      </div>
                      {p.metratura != null && (
                        <div style={{ marginTop: 6, display: "flex", gap: 12, flexWrap: "wrap" }}>
                          <span style={{ color: C.textLight, fontSize: 11, fontFamily: "-apple-system, sans-serif" }}>Acquisto: {fmtEur(p.prezzoAcquisto || 0)}</span>
                          <span style={{ color: C.textLight, fontSize: 11, fontFamily: "-apple-system, sans-serif" }}>{p.metratura || 0} mq</span>
                          <span style={{ color: C.textLight, fontSize: 11, fontFamily: "-apple-system, sans-serif" }}>{p.numUnita || 0} unità</span>
                        </div>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      {busyProject === p.id && <span role="status" style={{ width: "100%", fontSize: 13 }}>Carico il conto…</span>}
                      <button disabled={locked} onClick={() => withProject(p, "open")} style={{ background: C.navy, color: "#FFF", border: "none", borderRadius: 4, padding: "7px 14px", fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Apri</button>
                      {!isShared && (
                        <>
                          <button disabled={locked} onClick={() => { setRenamingProject(p); setRenameValue(p.name); }} style={{ background: `rgba(${NAVY_RGB},0.06)`, color: C.textMid, border: `1px solid ${C.borderDark}`, borderRadius: 4, padding: "7px 10px", fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }} title="Rinomina"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
                          <button disabled={locked} onClick={() => withProject(p, "duplicate")} style={{ background: `rgba(${NAVY_RGB},0.06)`, color: C.textMid, border: `1px solid ${C.borderDark}`, borderRadius: 4, padding: "7px 10px", fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }} title="Duplica"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg></button>
                          <button disabled={locked} onClick={() => withProject(p, "share")} style={{ background: `rgba(${ACCENT_RGB},0.1)`, color: C.accent, border: `1px solid ${C.accent}`, borderRadius: 4, padding: "7px 14px", fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>{shareLinkLoading ? "..." : "Condividi"}</button>
                          <button disabled={locked} onClick={async () => { if (confirm("Eliminare questo conto economico?")) { if (!(await DB.deleteProject(p.id)).ok) return alert("Non riesco a eliminare il conto. Riprova."); DB.trackEvent("project_delete", { project_id: p.id }); reloadArchive(); } }} style={{ background: "rgba(200,35,51,0.08)", color: C.red, border: "1px solid rgba(200,35,51,0.2)", borderRadius: 4, padding: "7px 10px", fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>✕</button>
                        </>
                      )}
                    </div>
                    {!isShared && projectVisitors[p.id] && projectVisitors[p.id].length > 0 && (
                      <div style={{ width: "100%", borderTop: `1px solid ${C.border}`, marginTop: 8, paddingTop: 8 }}>
                        <div onClick={() => setExpandedVisitors(prev => ({ ...prev, [p.id]: !prev[p.id] }))}
                          style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", color: C.textMid, fontSize: 12, fontFamily: "-apple-system, sans-serif" }}>
                          <span>{expandedVisitors[p.id] ? "▾" : "▸"}</span>
                          <span style={{ fontWeight: 600 }}>👥 {projectVisitors[p.id].length} visitator{projectVisitors[p.id].length === 1 ? "e" : "i"}</span>
                        </div>
                        {expandedVisitors[p.id] && (
                          <div style={{ marginTop: 8, display: "grid", gap: 6 }}>
                            {projectVisitors[p.id].map((v, vi) => (
                              <div key={vi} style={{ background: C.bg, borderRadius: 6, padding: "8px 12px", fontSize: 12, fontFamily: "-apple-system, sans-serif", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                                <div>
                                  <span style={{ color: C.dark, fontWeight: 600 }}>{v.nome} {v.cognome}</span>
                                  <span style={{ color: C.textLight, marginLeft: 8 }}>{v.email}</span>
                                </div>
                                <div style={{ display: "flex", gap: 12, color: C.textLight, fontSize: 11 }}>
                                  <span>CF: {v.cf}</span>
                                  <span>{new Date(v.visited_at).toLocaleDateString("it-IT", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
                  </div>
                </div>
              ))}
            </div>
          )}
          {visitedLinks.length > 0 && (
            <div style={{ marginTop: 32 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <div style={{ color: C.accent, fontWeight: 700, fontSize: 11, letterSpacing: 2, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>Aperti via link</div>
                <span style={{ color: C.textLight, fontSize: 11, fontFamily: "-apple-system, sans-serif" }}>({visitedLinks.length})</span>
                <div style={{ flex: 1, height: 1, background: C.border }} />
              </div>
              <div style={{ color: C.textLight, fontSize: 11, fontFamily: "-apple-system, sans-serif", marginBottom: 12 }}>Conti economici condivisi con te tramite link, in sola lettura. Disponibili solo su questo dispositivo.</div>
              <div style={{ display: "grid", gap: 12 }}>
                {visitedLinks.map((v) => (
                  <div key={v.id} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: "16px 20px", boxShadow: "0 1px 4px rgba(0,0,0,0.04)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                        <div style={{ color: C.dark, fontSize: 16, fontWeight: 700 }}>{v.name}</div>
                        <span style={{ background: "#E8E5FF", color: "#6B5CE7", fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 10, fontFamily: "-apple-system, sans-serif" }}>Solo lettura</span>
                      </div>
                      <div style={{ color: C.textMid, fontSize: 12, fontFamily: "-apple-system, sans-serif" }}>Aperto: {new Date(v.at).toLocaleDateString("it-IT", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</div>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                      <button onClick={() => { window.location.href = `${window.location.pathname}?s=${v.id}`; }} style={{ background: C.navy, color: "#FFF", border: "none", borderRadius: 4, padding: "7px 14px", fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Apri</button>
                      <button onClick={() => { const next = visitedLinks.filter((x) => x.id !== v.id); setVisitedLinks(next); try { localStorage.setItem("frazio_visited_links", JSON.stringify(next)); } catch {} }} style={{ background: "rgba(200,35,51,0.08)", color: C.red, border: "1px solid rgba(200,35,51,0.2)", borderRadius: 4, padding: "7px 10px", fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }} title="Rimuovi dall'elenco">✕</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {!ACCESSO_APP && <div style={{ borderTop: `1px solid ${C.border}`, marginTop: 32, paddingTop: 20, textAlign: "center" }}>
            <button onClick={() => setShowDeleteAccount(true)} style={{ background: "none", border: "none", color: C.red, fontSize: 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif", textDecoration: "underline", opacity: 0.7 }}>
              Cancella il mio account e tutti i dati
            </button>
          </div>}
        </div>
        {/* RENAME PROJECT MODAL */}
        {renamingProject && (
          <div style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, background: `rgba(${NAVY_RGB},0.5)`, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999 }} onClick={() => setRenamingProject(null)}>
            <div style={{ background: C.card, borderRadius: 12, padding: 24, maxWidth: 400, width: "90%", boxShadow: "0 8px 32px rgba(0,0,0,0.15)" }} onClick={(e) => e.stopPropagation()}>
              <h3 style={{ color: C.dark, fontSize: 18, fontWeight: 700, margin: "0 0 16px" }}>Rinomina progetto</h3>
              <input
                type="text" value={renameValue} onChange={(e) => setRenameValue(e.target.value)} autoFocus
                onKeyDown={(e) => { if (e.key === "Enter" && renameValue.trim()) { DB.renameProject(renamingProject.id, renameValue.trim()).then(async (res) => { if (res.ok) { reloadArchive(); setRenamingProject(null); } }); } }}
                style={{ width: "100%", boxSizing: "border-box", padding: "10px 14px", border: `1px solid ${C.borderDark}`, borderRadius: 6, fontSize: 15, color: C.dark, outline: "none", fontFamily: "-apple-system, sans-serif", background: C.bg }}
                placeholder="Nome del progetto"
              />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
                <button onClick={() => setRenamingProject(null)} style={{ background: "transparent", color: C.textMid, border: `1px solid ${C.borderDark}`, borderRadius: 6, padding: "8px 16px", fontWeight: 600, fontSize: 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Annulla</button>
                <button onClick={async () => { if (renameValue.trim()) { const res = await DB.renameProject(renamingProject.id, renameValue.trim()); if (res.ok) { reloadArchive(); setRenamingProject(null); } } }} style={{ background: C.navy, color: "#FFF", border: "none", borderRadius: 6, padding: "8px 16px", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Salva</button>
              </div>
            </div>
          </div>
        )}
        {/* DELETE ACCOUNT MODAL */}
        {showDeleteAccount && (
          <div style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, background: `rgba(${NAVY_RGB},0.5)`, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999 }} onClick={() => !deleteAccountLoading && setShowDeleteAccount(false)}>
            <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, borderRadius: 10, padding: "28px 24px", maxWidth: 440, width: "90%", boxShadow: "0 8px 32px rgba(0,0,0,0.18)", border: `2px solid ${C.red}` }}>
              <div style={{ textAlign: "center", marginBottom: 20 }}>
                <div style={{ width: 48, height: 48, borderRadius: "50%", background: C.redBg, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 12px" }}>
                  <span style={{ fontSize: 22 }}>⚠️</span>
                </div>
                <h3 style={{ color: C.red, fontSize: 18, fontWeight: 700, margin: "0 0 8px" }}>Cancella account</h3>
                <p style={{ color: C.textMid, fontSize: 13, margin: 0, fontFamily: "-apple-system, sans-serif", lineHeight: 1.5 }}>
                  Stai per cancellare definitivamente il tuo account e <strong>tutti i dati associati</strong>: profilo, progetti, condivisioni, snapshot e visitatori. Questa azione è <strong>irreversibile</strong>.
                </p>
              </div>
              <button onClick={handleDeleteAccount} disabled={deleteAccountLoading} style={{ background: C.red, color: "#FFF", border: "none", borderRadius: 6, padding: "11px 24px", fontWeight: 700, fontSize: 15, cursor: deleteAccountLoading ? "not-allowed" : "pointer", fontFamily: "-apple-system, sans-serif", width: "100%", opacity: deleteAccountLoading ? 0.6 : 1, marginBottom: 10 }}>
                {deleteAccountLoading ? "Cancellazione in corso..." : "Sì, cancella tutto"}
              </button>
              <button onClick={() => setShowDeleteAccount(false)} disabled={deleteAccountLoading} style={{ background: "transparent", color: C.textMid, border: `1px solid ${C.border}`, borderRadius: 6, padding: "10px 24px", fontWeight: 600, fontSize: 14, cursor: "pointer", fontFamily: "-apple-system, sans-serif", width: "100%" }}>
                Annulla
              </button>
            </div>
          </div>
        )}
        {/* SHARE MODAL */}
        {shareModal && (
          <div style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, background: `rgba(${NAVY_RGB},0.5)`, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999 }} onClick={() => setShareModal(null)}>
            <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, borderRadius: 10, padding: "28px 24px", maxWidth: 440, width: "90%", boxShadow: "0 8px 32px rgba(0,0,0,0.18)" }}>
              <h3 style={{ color: C.dark, fontSize: 18, fontWeight: 700, margin: "0 0 6px" }}>Condividi con protezione NDA</h3>
              <p style={{ color: C.textMid, fontSize: 13, margin: "0 0 18px", fontFamily: "-apple-system, sans-serif" }}>Il destinatario riceverà accesso al progetto. Per visualizzarlo dovrà identificarsi con codice fiscale e firmare un impegno di riservatezza.</p>
              {shareError && <div style={{ background: C.redBg, color: C.red, padding: "8px 12px", borderRadius: 4, fontSize: 13, marginBottom: 12, fontFamily: "-apple-system, sans-serif" }}>{shareError}</div>}
              <div onKeyDown={(e) => e.key === "Enter" && handleShare()}>
                <AuthInput label="Email destinatario" type="email" value={shareEmail} onChange={setShareEmail} placeholder="collaboratore@email.com" autoFocus />
              </div>
              <div style={{ marginBottom: 18 }}>
                <label style={{ display: "block", color: C.textMid, fontSize: 12, fontWeight: 600, marginBottom: 6, fontFamily: "-apple-system, sans-serif" }}>Permesso</label>
                <div style={{ display: "flex", gap: 8 }}>
                  {[["view", "Solo visualizzazione"], ["edit", "Può modificare"]].map(([val, lbl]) => (
                    <button key={val} onClick={() => setSharePermission(val)} style={{
                      flex: 1, padding: "10px 12px", borderRadius: 6, border: `2px solid ${sharePermission === val ? C.accent : C.border}`,
                      background: sharePermission === val ? C.accentLight : C.card, color: sharePermission === val ? C.accent : C.textMid,
                      fontWeight: 600, fontSize: 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif",
                    }}>{lbl}</button>
                  ))}
                </div>
              </div>
              <button onClick={handleShare} style={btnPrimary}>Condividi</button>
              {/* Show existing shares */}
              {sharesForModal.length > 0 && (
                  <div style={{ marginTop: 18, borderTop: `1px solid ${C.border}`, paddingTop: 14 }}>
                    <div style={{ color: C.textMid, fontSize: 11, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase", marginBottom: 8, fontFamily: "-apple-system, sans-serif" }}>Condiviso con</div>
                    {sharesForModal.map((s, i) => (
                      <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0", borderBottom: `1px solid ${C.border}` }}>
                        <div>
                          <div style={{ color: C.dark, fontSize: 13, fontWeight: 600 }}>{s.shared_with_email}</div>
                          <div style={{ color: C.textLight, fontSize: 11 }}>{s.permission === "edit" ? "Può modificare" : "Solo lettura"}</div>
                        </div>
                        <button onClick={async () => { await DB.removeShare(shareModal, s.shared_with_email); const sh = await DB.getShares(shareModal); setSharesForModal(sh); }} style={{ background: "none", border: "none", color: C.red, fontSize: 14, cursor: "pointer", fontWeight: 700 }}>✕</button>
                      </div>
                    ))}
                  </div>
              )}
              <button onClick={() => setShareModal(null)} style={{ ...btnSecondary, marginTop: 12 }}>Chiudi</button>
            </div>
          </div>
        )}
        {shareLinkModal}
        {/* GDPR: Privacy Modal + Cookie Banner */}
        {showPrivacy && <PrivacyPolicyModal onClose={() => setShowPrivacy(false)} />}
        {!cookieBannerDismissed && <CookieBanner onClose={() => { localStorage.setItem("cookie_consent", "1"); setCookieBannerDismissed(true); }} onShowPrivacy={() => setShowPrivacy(true)} />}
      </div>
    );
  }

  // ============================================================
  // ADMIN DASHBOARD SCREEN
  // ============================================================
  if (authScreen === "admin" && ADMIN_EMAILS.includes(user?.email)) {
    return <AdminDashboard user={user} onClose={() => setAuthScreen(null)} />;
  }

  // ============================================================
  // WIZARD SCREEN
  // ============================================================
  if (!showDash) {
    const s = STEPS[step];
    const progress = (step / STEPS.length) * 100;
    return (
      <div style={{ background: C.bg, minHeight: "100vh", paddingBottom: cookieBannerDismissed ? 0 : 96, fontFamily: "'Georgia', 'Times New Roman', serif" }} onKeyDown={(e) => e.key === "Enter" && goNext()}>
        {renderFlowBar()}
        <div style={{ background: C.navy, paddingTop: "max(env(safe-area-inset-top), 14px)" }}>
          <div style={{ height: 3, background: "#0a1a33" }}>
            <div style={{ height: 3, background: C.accent, width: `${progress}%`, transition: "width 0.4s ease" }} />
          </div>
          <div style={{ maxWidth: 600, margin: "0 auto", padding: "12px 24px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div onClick={handleLogo} style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <LpBrandLogo size={18} />
              {!SPACCA && <div style={{ color: C.accent, fontWeight: 700, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>LORENZO LOSETO</div>}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {step > 0 && <span style={{ color: "#6B7B94", fontSize: 12, fontFamily: "-apple-system, sans-serif" }}>{step} / {STEPS.length - 1}</span>}
              {user && !COLLABORAZIONE ? (
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <button onClick={() => { setAuthScreen("projects"); pushScreen("projects"); }} style={{ background: `rgba(${ACCENT_RGB},0.15)`, color: C.accent, border: "none", borderRadius: 4, padding: "4px 10px", fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>I miei progetti</button>
                  {ADMIN_EMAILS.includes(user?.email) && <button onClick={() => setAuthScreen("admin")} style={{ background: `rgba(${NAVY_RGB},0.15)`, color: "#FFF", border: "none", borderRadius: 4, padding: "4px 8px", fontSize: 11, cursor: "pointer", fontFamily: "-apple-system, sans-serif", display: "flex", alignItems: "center" }} title="Admin Dashboard"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg></button>}
                  {!ACCESSO_APP && <button onClick={handleLogout} style={{ background: "none", border: "none", color: "#6B7B94", fontSize: 11, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Esci</button>}
                </div>
              ) : !user && !LEAD_MODE ? (
                <button onClick={() => setAuthScreen("login")} style={{ background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.7)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 4, padding: "4px 10px", fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Accedi</button>
              ) : null}
            </div>
          </div>
        </div>
        <div style={{ maxWidth: 520, margin: "0 auto", padding: "40px 20px 30px", textAlign: "center", opacity: fadeIn ? 1 : 0, transform: fadeIn ? "translateY(0)" : "translateY(16px)", transition: "all 0.2s ease" }}>
          {s.isWelcome && <div style={{ width: 64, height: 4, background: C.accent, margin: "0 auto 24px", borderRadius: 2 }} />}
          <h1 style={{ color: C.dark, fontSize: s.isWelcome ? 28 : 22, fontWeight: 700, lineHeight: 1.3, margin: "0 0 10px", whiteSpace: "pre-line" }}>{LEAD_MODE && s.isWelcome ? "Calcola la tua\noperazione immobiliare" : s.title}</h1>
          <p style={{ color: C.textMid, fontSize: 15, margin: "0 0 36px", lineHeight: 1.5, fontFamily: "-apple-system, sans-serif" }}>{LEAD_MODE && s.isWelcome ? "Rispondi in pochi passaggi. Al termine vedrai margine, ROI e analisi scenari come un operatore professionale." : s.subtitle}</p>
          {s.type === "address" && (
            <div style={{ maxWidth: 400, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", gap: 10 }}>
                <div style={{ flex: 3 }}>
                  <label style={{ display: "block", color: C.textMid, fontSize: 11, fontWeight: 600, letterSpacing: 0.3, textTransform: "uppercase", marginBottom: 4, textAlign: "left" }}>Via</label>
                  <input type="text" value={data.via} onChange={(e) => upd("via", e.target.value)} placeholder="Es. Via Roma" autoFocus={!COLLABORAZIONE}
                    style={{ width: "100%", boxSizing: "border-box", background: C.card, border: `2px solid ${C.accent}`, borderRadius: 8, color: C.dark, fontSize: 18, fontWeight: 600, padding: "12px 14px", outline: "none", fontFamily: "'Georgia', serif" }} />
                </div>
                <div style={{ flex: 1, minWidth: 70 }}>
                  <label style={{ display: "block", color: C.textMid, fontSize: 11, fontWeight: 600, letterSpacing: 0.3, textTransform: "uppercase", marginBottom: 4, textAlign: "left" }}>N.</label>
                  <input type="text" value={data.civico} onChange={(e) => upd("civico", e.target.value)} placeholder={COLLABORAZIONE ? undefined : "10"}
                    style={{ width: "100%", boxSizing: "border-box", background: C.card, border: `2px solid ${C.accent}`, borderRadius: 8, color: C.dark, fontSize: 18, fontWeight: 600, padding: "12px 14px", outline: "none", fontFamily: "'Georgia', serif", textAlign: "center" }} />
                </div>
              </div>
              <div>
                <label style={{ display: "block", color: C.textMid, fontSize: 11, fontWeight: 600, letterSpacing: 0.3, textTransform: "uppercase", marginBottom: 4, textAlign: "left" }}>Città</label>
                <input type="text" value={data.citta} onChange={(e) => upd("citta", e.target.value)} placeholder="Es. Milano"
                  style={{ width: "100%", boxSizing: "border-box", background: C.card, border: `2px solid ${C.accent}`, borderRadius: 8, color: C.dark, fontSize: 18, fontWeight: 600, padding: "12px 14px", outline: "none", fontFamily: "'Georgia', serif" }} />
              </div>
            </div>
          )}
          {s.type === "number" && <WizardNumberInput value={data[s.field]} onChange={(v) => upd(s.field, v)} suffix={s.suffix} step={s.step} />}
          {s.type === "number-group" && (
            <div style={{ maxWidth: 340, margin: "0 auto", display: "flex", flexDirection: "column", gap: 22 }}>
              {s.fields.map((f, i) => (
                <div key={f.field}>
                  <label style={{ display: "block", color: C.textMid, fontSize: 11, fontWeight: 600, letterSpacing: 0.3, textTransform: "uppercase", marginBottom: 8, textAlign: "center", fontFamily: "-apple-system, sans-serif" }}>{COLLABORAZIONE && f.field === "metratura" ? "Superficie dell'immobile" : f.label}</label>
                  <WizardNumberInput value={COLLABORAZIONE && !data[f.field] ? "" : data[f.field]} onChange={(v) => upd(f.field, v)} suffix={f.suffix} step={f.step} autoFocus={i === 0 && !COLLABORAZIONE} />
                  {f.field === "prezzoAcquisto" && contoCollab?.immobile?.tipoPrezzo && <p style={{ marginTop: 8, color: C.textMid, fontSize: 13 }}>Valore iniziale dalla scheda asta: {contoCollab.immobile.tipoPrezzo === "offerta_minima" ? "offerta minima" : "base d'asta"}.</p>}
                  {f.field === "prezzoVenditaMq" && contoCollab && <p style={{ marginTop: 8, color: C.textMid, fontSize: 13 }}>{notaPrezzoCollab}</p>}
                  {f.field === "prezzoAcquisto" && data.metratura > 0 && <div style={{ marginTop: 8, color: C.textLight, fontSize: 13, textAlign: "center", fontFamily: "-apple-system, sans-serif" }}>Equivale a {fmtEur(Math.round(data.prezzoAcquisto / data.metratura))}/mq</div>}
                  {f.field === "prezzoVenditaMq" && data.metratura > 0 && <div style={{ marginTop: 8, color: C.textLight, fontSize: 13, textAlign: "center", fontFamily: "-apple-system, sans-serif" }}>Ricavo totale stimato: <strong style={{ color: C.dark }}>{fmtEur(data.prezzoVenditaMq * data.metratura)}</strong></div>}
                </div>
              ))}
            </div>
          )}
          {s.type === "slider" && <WizardSlider value={data[s.field]} onChange={(v) => upd(s.field, v)} min={s.min} max={s.max} labels={s.labels} unit={s.unit} />}
          {s.type === "buyerType" && (
            <div style={{ maxWidth: 400, margin: "0 auto", display: "flex", flexDirection: "column", gap: 10 }}>
              {[
                { key: "societa", label: "Società", desc: "Acquisto tramite SRL o altra società" },
                { key: "privato_prima", label: "Privato — prima casa", desc: "Sarà la tua residenza principale" },
                { key: "privato_seconda", label: "Privato — seconda casa", desc: "Non è la tua prima casa" },
              ].map((o) => (
                <button key={o.key} onClick={() => {
                  upd("tipoAcquisto", o.key);
                  const opt = confrontoAcquisto.opzioni.find((x) => x.key === o.key);
                  if (opt) upd("tasseAcquistoPct", Math.round(opt.pctEff * 10000) / 10000);
                  setTimeout(goNext, 200); // auto-avanza: scegliere l'opzione porta subito allo step dopo
                }} style={{
                  textAlign: "left", padding: "14px 16px", borderRadius: 8, cursor: "pointer",
                  border: `2px solid ${data.tipoAcquisto === o.key ? C.accent : C.borderDark}`,
                  background: data.tipoAcquisto === o.key ? C.highlight : C.card,
                  fontFamily: "-apple-system, sans-serif",
                }}>
                  <div style={{ color: C.dark, fontWeight: 700, fontSize: 15 }}>{o.label}</div>
                  <div style={{ color: C.textMid, fontSize: 12.5, marginTop: 2 }}>{o.desc}</div>
                </button>
              ))}
              <p style={{ color: C.textLight, fontSize: 12, margin: "4px 0 0", lineHeight: 1.5 }}>Determina le imposte di acquisto (registro o IVA). Potrai confrontare le opzioni in dettaglio e cambiare scelta più avanti.</p>
            </div>
          )}
          {s.field === "prezzoAcquisto" && data.metratura > 0 && <div style={{ marginTop: 14, color: C.textLight, fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>Equivale a {fmtEur(Math.round(data.prezzoAcquisto / data.metratura))}/mq</div>}
          {s.field === "prezzoVenditaMq" && <div style={{ marginTop: 14, color: C.textLight, fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>Ricavo totale stimato: <strong style={{ color: C.dark }}>{fmtEur(data.prezzoVenditaMq * data.metratura)}</strong></div>}
        </div>
        <div style={{ maxWidth: 520, margin: "0 auto", padding: "0 20px 24px", display: "flex", justifyContent: "center", gap: 10 }}>
          {step > 0 && <button onClick={goBack} style={{ background: "transparent", color: C.textMid, border: `1px solid ${C.borderDark}`, borderRadius: 6, padding: "12px 24px", fontWeight: 600, fontSize: 14, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Indietro</button>}
          <button onClick={goNext} style={{ background: C.navy, color: "#FFF", border: "none", borderRadius: 6, padding: "12px 36px", fontWeight: 700, fontSize: 15, cursor: "pointer", fontFamily: "-apple-system, sans-serif", boxShadow: `0 2px 8px rgba(${NAVY_RGB},0.2)` }}>
            {s.isWelcome ? "Inizia l'analisi" : step === STEPS.length - 1 ? "Vedi i risultati" : "Avanti"}
          </button>
        </div>
        {step > 0 && step < STEPS.length - 1 && <div style={{ textAlign: "center", paddingBottom: 20 }}><button onClick={goNext} style={{ background: "none", border: "none", color: C.textLight, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif", textDecoration: "underline" }}>Salta questa domanda</button></div>}
        {showLeadGate && <LeadGateModal form={leadForm} setForm={setLeadForm} error={leadError} submitting={leadSubmitting} privacy={leadPrivacy} setPrivacy={setLeadPrivacy} onSubmit={handleLeadSubmit} onSkip={() => openPublicResults()} onClose={() => setShowLeadGate(false)} onShowPrivacy={() => setShowPrivacy(true)} />}
        {/* GDPR: Privacy Modal + Cookie Banner */}
        {showPrivacy && <PrivacyPolicyModal onClose={() => setShowPrivacy(false)} />}
        {!cookieBannerDismissed && <CookieBanner onClose={() => { localStorage.setItem("cookie_consent", "1"); setCookieBannerDismissed(true); }} onShowPrivacy={() => setShowPrivacy(true)} />}
      </div>
    );
  }

  // ============================================================
  // DASHBOARD
  // ============================================================
  const tabs = [
    { id: "risultati", label: "Riepilogo operazione" },
    { id: "reddito", label: "Messa a reddito" },
    { id: "ristrutturazione", label: "Computo lavori" },
    { id: "scenari", label: "Analisi scenari" },
    { id: "comparabili", label: "Confronto comparabili" },
    { id: "appalto", label: "Contratto appalto" },
  ];
  const indirizzo = (() => { const street = [data.via, data.civico].filter(Boolean).join(" "); return [street, data.citta].filter(Boolean).join(", ") || "Nuova operazione"; })();
  // Tema Spacca (11 nov 2026): per chi non è Professional le altre schede si vedono ma non si aprono
  const spaccaBlocco = SPACCA && !isPro && !viewOnly;
  const tabAttivo = spaccaBlocco ? "risultati" : dashTab;

  return (
    <div style={{ background: C.bg, minHeight: "100vh", fontFamily: "'Georgia', 'Times New Roman', serif" }}>
      {renderFlowBar()}
      {LEAD_MODE && <style>{`
        @keyframes ll-ctaPulse { 0%, 100% { box-shadow: 0 4px 16px rgba(${ACCENT_RGB},0.35); } 50% { box-shadow: 0 0 26px 7px rgba(${ACCENT_RGB},0.6); } }
        @keyframes ll-popIn { 0% { opacity: 0; transform: translateY(18px) scale(0.97); } 100% { opacity: 1; transform: translateY(0) scale(1); } }
      `}</style>}
      {/* HEADER */}
      <div style={{ background: C.navy, paddingTop: "max(env(safe-area-inset-top), 14px)" }}>
        <div style={{ maxWidth: 960, margin: "0 auto", padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div onClick={handleLogo} style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", marginBottom: 1 }}>
              <LpBrandLogo size={18} />
              {!SPACCA && <div style={{ color: C.accent, fontWeight: 700, fontSize: 10, letterSpacing: 2.5, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>LORENZO LOSETO</div>}
            </div>
            {!SPACCA && <div style={{ color: "#FFF", fontWeight: 700, fontSize: 16, lineHeight: 1.2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{indirizzo}</div>}
            {viewOnly && <span style={{ background: "rgba(255,255,255,0.15)", color: "#FFD580", fontSize: 10, fontWeight: 600, padding: "2px 8px", borderRadius: 10, fontFamily: "-apple-system, sans-serif" }}>Solo lettura</span>}
          </div>
          <div style={{ display: "flex", gap: 6, flexShrink: 0, flexWrap: "wrap" }}>
            {user && !COLLABORAZIONE && (
              <>
                {saveStatus && (
                  <span style={{ color: saveStatus === "saving" ? "#6B7B94" : "#6FCF97", fontSize: 11, fontWeight: 600, fontFamily: "-apple-system, sans-serif", padding: "6px 4px", display: "flex", alignItems: "center", gap: 4 }}>
                    {saveStatus === "saving" ? "Salvataggio..." : "✓ Salvato"}
                  </span>
                )}
                <button onClick={() => { setAuthScreen("projects"); pushScreen("projects"); }} style={{ background: `rgba(${ACCENT_RGB},0.15)`, color: C.accent, border: "none", borderRadius: 4, padding: "6px 10px", fontWeight: 600, fontSize: 11, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>
                  I miei progetti
                </button>
                {ADMIN_EMAILS.includes(user?.email) && <button onClick={() => setAuthScreen("admin")} style={{ background: `rgba(${NAVY_RGB},0.15)`, color: "#FFF", border: "none", borderRadius: 4, padding: "6px 8px", fontSize: 11, cursor: "pointer", fontFamily: "-apple-system, sans-serif", display: "flex", alignItems: "center" }} title="Admin Dashboard"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg></button>}
              </>
            )}
            {!user && !LEAD_MODE && <button onClick={() => setAuthScreen("login")} style={{ background: `rgba(${ACCENT_RGB},0.15)`, color: C.accent, border: "none", borderRadius: 4, padding: "6px 10px", fontWeight: 600, fontSize: 11, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Accedi per condividere</button>}
            {user && !viewOnly && !__sharedId && !COLLABORAZIONE && <button onClick={() => setShareAsk({ current: true })} disabled={shareLinkLoading} style={{ background: `rgba(${ACCENT_RGB},0.15)`, color: C.accent, border: `1px solid ${C.accent}`, borderRadius: 4, padding: "6px 10px", fontWeight: 600, fontSize: 11, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>{shareLinkLoading ? "Preparo il link..." : "Condividi"}</button>}
            <button onClick={exportExcel} style={{ background: "rgba(26,127,55,0.15)", color: "#6FCF97", border: "1px solid rgba(26,127,55,0.3)", borderRadius: 4, padding: "6px 10px", fontWeight: 600, fontSize: 11, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Esporta Excel</button>
            {!contoCollab?.approvata && <button onClick={() => { setShowDash(false); setStep(0); }} style={{ background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.7)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 4, padding: "6px 10px", fontWeight: 600, fontSize: 11, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Modifica dati</button>}
            {user && isPro && <span title="Membro Spacca il Mattone Professional: sezioni professionali sbloccate" style={{ background: `rgba(${ACCENT_RGB},0.2)`, color: C.accent, borderRadius: 4, padding: "6px 8px", fontWeight: 700, fontSize: 10, letterSpacing: 1, fontFamily: "-apple-system, sans-serif" }}>PROFESSIONAL</span>}
            {user && !ACCESSO_APP && !COLLABORAZIONE && <button onClick={handleLogout} style={{ background: "none", border: "none", color: "#6B7B94", fontSize: 11, cursor: "pointer", fontFamily: "-apple-system, sans-serif", padding: "6px 4px" }}>Esci</button>}
          </div>
        </div>
        <div style={{ height: 3, background: C.accent }} />
      </div>

      <div style={{ maxWidth: 960, margin: "0 auto", padding: "20px 16px" }}>
        {contoCollab && <section style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 12, padding: 16, marginBottom: 16, display: "grid", gap: 9 }}>
          <h2 style={{ color: C.dark, fontSize: 17 }}>{contoCollab.titolo}</h2>
          <p style={{ color: C.textMid, fontSize: 14 }}>{contoCollab.approvata ? "Approvata e visibile in Operazioni." : "Controlla i dati che saranno pubblicati nella chat della collaborazione."}</p>
          {contoCollab.approvata && tipologiaOperazione && <p style={{ color: C.textMid, fontSize: 14 }}>{tipologiaOperazione}</p>}
          {!contoCollab.approvata && <label style={{ display: "grid", gap: 4, color: C.dark, fontSize: 14 }}>
            Tipologia intervento
            <input type="text" maxLength={60} value={data.tipologiaOperazione || ""}
              onChange={(e) => upd("tipologiaOperazione", e.target.value)} placeholder="Es. Frazionamento"
              style={{ width: "100%", padding: "9px 11px", border: "1px solid " + C.inputBorder, borderRadius: 8, background: C.inputBg, color: C.dark, fontSize: 16 }} />
          </label>}
          {!contoCollab.approvata && <dl style={{ display: "grid", gap: 5, color: C.dark, fontSize: 14 }}>
            {righeContoCollab.map(([voce, valore]) => <div key={voce} style={{ display: "flex", gap: 12, justifyContent: "space-between" }}><dt>{voce}</dt><dd style={{ fontWeight: 700, textAlign: "right", overflowWrap: "anywhere" }}>{valore}</dd></div>)}
          </dl>}
          {!contoCollab.approvata && <button type="button" onClick={inviaContoCollaborazione} disabled={invioContoCollab} style={{ justifySelf: "start", background: C.accent, color: "#fff", border: 0, borderRadius: 8, padding: "12px 16px", fontWeight: 700, maxWidth: "100%" }}>
            {invioContoCollab ? "Pubblicazione in corso…" : "Conferma e pubblica nella collaborazione"}
          </button>}
          {erroreContoCollab && <p role="alert" style={{ color: C.accent }}>{erroreContoCollab}</p>}
          <a href={URL_CHAT_COLLAB} style={{ color: C.accent, fontSize: 14 }}>Torna alla collaborazione</a>
        </section>}

        {/* LEAD MODE — conferma post-iscrizione (solo subito dopo il gate) */}
        {LEAD_MODE && justCaptured && (
          <div style={{ background: C.greenBg, border: "1px solid #B8DFC9", borderLeft: `4px solid ${C.green}`, borderRadius: 6, padding: "12px 16px", marginBottom: 14, display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ color: C.green, fontSize: 20, fontWeight: 700, lineHeight: 1 }}>✓</span>
            <div style={{ color: C.dark, fontSize: 14, fontFamily: "-apple-system, sans-serif", lineHeight: 1.4 }}>
              <strong>Richiesta di ricontatto inviata.</strong> Nel frattempo puoi consultare la tua analisi.
            </div>
          </div>
        )}
        {/* LEAD MODE — CTA verso il funnel MFIB (mai nel tema Spacca né per i Professional: funnel separati) */}
        {LEAD_MODE && !SPACCA && piano !== "professional" && (
          <div style={{ background: C.navy, borderRadius: 8, padding: "16px 18px", marginBottom: 18, display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ color: C.accent, fontWeight: 700, fontSize: 10, letterSpacing: 1.5, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif", marginBottom: 4 }}>Il prossimo passo</div>
              <div style={{ color: "#FFF", fontWeight: 700, fontSize: 15, fontFamily: "-apple-system, sans-serif", lineHeight: 1.4 }}>
                {calc.margine > 0 ? `Margine potenziale di ${fmtEur(calc.margine)}. Lorenzo ti mostra come blindarlo prima del rogito.` : "Margine a rischio? Lorenzo ti mostra come trovare e validare operazioni migliori."}
              </div>
            </div>
            <a href="https://lorenzoloseto.com/video-mfib/?from=calcolatore" onClick={() => DB.trackEvent("video_cta_click", { source: "banner" })} style={{ background: C.accent, color: "#FFF", borderRadius: 8, padding: "13px 20px", fontWeight: 700, fontSize: 14, fontFamily: "-apple-system, sans-serif", textDecoration: "none", maxWidth: "100%", boxSizing: "border-box", textAlign: "center", animation: "ll-ctaPulse 2.4s ease-in-out infinite" }}>
              Guarda il video strategico gratuito →
            </a>
          </div>
        )}
        {LEAD_MODE && showVideoPopup && !SPACCA && piano !== "professional" && (
          <div style={{ position: "fixed", inset: 0, background: `rgba(${NAVY_RGB},0.85)`, backdropFilter: "blur(4px)", zIndex: 6000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, overflowY: "auto" }}>
            <div style={{ background: "#FFF", borderRadius: 12, maxWidth: 460, width: "100%", boxSizing: "border-box", padding: "30px 24px", boxShadow: "0 20px 60px rgba(0,0,0,0.45)", textAlign: "center", animation: "ll-popIn 0.35s ease-out both" }}>
              <div style={{ color: C.accent, fontSize: 11, fontWeight: 700, letterSpacing: 1.5, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif", marginBottom: 12 }}>Prima di continuare</div>
              <h2 style={{ color: C.dark, fontSize: 22, fontWeight: 700, lineHeight: 1.3, margin: "0 0 10px", fontFamily: "'Georgia', serif" }}>
                {calc.margine > 0 ? <>Hai {fmtEur(calc.margine)} di margine sulla carta. In cantiere è un'altra storia.</> : <>I numeri ti stanno dicendo qualcosa. Ascoltali prima del rogito.</>}
              </h2>
              <p style={{ color: C.textMid, fontSize: 14, lineHeight: 1.55, margin: "0 0 22px", fontFamily: "-apple-system, sans-serif" }}>
                Nel video strategico gratuito Lorenzo ti mostra dove il margine sparisce prima del rogito e come blindarlo, con i numeri di operazioni reali.
              </p>
              <a href="https://lorenzoloseto.com/video-mfib/?from=calcolatore-popup" onClick={() => DB.trackEvent("video_cta_click", { source: "popup" })} style={{ display: "block", background: C.accent, color: "#FFF", borderRadius: 8, padding: "15px 20px", fontWeight: 700, fontSize: 16, fontFamily: "-apple-system, sans-serif", textDecoration: "none", boxSizing: "border-box", boxShadow: `0 4px 16px rgba(${ACCENT_RGB},0.35)` }}>
                Guarda il video strategico gratuito →
              </a>
              <button onClick={() => { setShowVideoPopup(false); DB.trackEvent("video_popup_dismiss", {}); }} style={{ background: "none", border: "none", color: C.textLight, fontSize: 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif", textDecoration: "underline", marginTop: 14 }}>
                No grazie, preferisco rischiare da solo
              </button>
            </div>
          </div>
        )}
        {/* KPI CARDS */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8, marginBottom: 18 }}>
          <KpiCard label="Investimento totale" value={fmtEur(calc.inv)} subvalue={`${fmtEur(Math.round(calc.pMqAcq))}/mq acquisto`} />
          <KpiCard label="Ricavo netto" value={fmtEur(calc.ricNet)} subvalue={`${calc.numUnitaEff} unità x ${fmtEur(Math.round(calc.ricU))}`} />
          <KpiCard label="Margine lordo" value={fmtEur(calc.margine)} negative={calc.margine < 0} subvalue={`Margine % ${fmtPct(calc.roi)}`} />
          <KpiCard label="ROI" value={fmtPct(calc.roi)} colorOverride={verdict ? "#3AA35C" : C.red} subvalue={`Annualizzato: ${fmtPct(calc.roiAnn)}`} />
        </div>
        {/* TABS */}
        <div style={{ borderBottom: `2px solid ${C.border}`, display: "flex", gap: 0, marginBottom: 20, overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
          {tabs.map((t) => { const bloccato = spaccaBlocco && t.id !== "risultati"; return (
            <button key={t.id} disabled={bloccato} aria-disabled={bloccato} title={bloccato ? "Non attiva" : undefined} onClick={() => {
              if (bloccato) return;
              // Tab sempre liberi anche nel lead magnet: il conto economico (rivendita)
              // e la messa a reddito. Sono i due motori di calcolo, l'amo del tool.
              const FREE_TABS = ["risultati", "reddito"];
              const locked = LEAD_MODE && tpLocked && !FREE_TABS.includes(t.id);
              DB.trackEvent("dash_tab_open", { tab: t.id, tab_label: t.label, locked, ...behaviorCtx() });
              setDashTab(t.id);
            }} style={{
              background: "transparent", border: "none", borderBottom: tabAttivo === t.id ? `2px solid ${C.accent}` : "2px solid transparent",
              color: tabAttivo === t.id ? C.dark : C.textLight, padding: "10px 14px", fontWeight: tabAttivo === t.id ? 700 : 500, fontSize: 13, cursor: bloccato ? "not-allowed" : "pointer",
              fontFamily: "-apple-system, sans-serif", marginBottom: -2, transition: "all 0.15s", whiteSpace: "nowrap", flexShrink: 0,
              opacity: bloccato ? 0.45 : 1, display: "inline-flex", alignItems: "center", gap: 5,
            }}>{bloccato && <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>}{t.label}</button>
          ); })}
        </div>

        {/* RISULTATI TAB */}
        {tabAttivo === "risultati" && (<>
          {/* BANNER SBLOCCA FUNZIONALITÀ — solo lead magnet, finché non sbloccato.
              Risolve il problema di scoperta: i tab avanzati scorrono fuori schermo e
              gli utenti (es. Francesco) non si accorgono che Computo/Scenari/ecc. esistono. */}
          {((LEAD_MODE && tpLocked) || spaccaBlocco) && (() => {
            const advanced = [
              ...(spaccaBlocco ? [{ id: "reddito", Icon: LpIconDownload, title: "Messa a reddito", desc: "La stessa operazione vista come affitto invece che come rivendita." }] : []),
              { id: "ristrutturazione", Icon: LpIconGrid, title: "Computo lavori", desc: "Ristrutturazione voce per voce: 30 voci precaricate (impianti, infissi, frazionamento, oneri)." },
              { id: "scenari", Icon: LpIconChart, title: "Analisi scenari", desc: "3 scenari a confronto: pessimistico, realistico e ottimistico." },
              { id: "comparabili", Icon: LpIconServer, title: "Confronto comparabili", desc: "Confronta il tuo prezzo di uscita con la media reale del mercato di zona." },
              { id: "appalto", Icon: LpIconShield, title: "Contratto d'appalto", desc: "Genera il contratto d'appalto della tua operazione, pronto da firmare." },
            ];
            return (
              <div style={{ background: `linear-gradient(135deg, rgba(${ACCENT_RGB},0.09), rgba(${ACCENT_RGB},0.02))`, border: `1px solid ${C.accent}`, borderRadius: 8, padding: "16px 18px", marginBottom: 18 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                  <LpIconLock />
                  <div style={{ color: C.dark, fontWeight: 700, fontSize: 16, fontFamily: "-apple-system, sans-serif" }}>{spaccaBlocco ? "Altre sezioni del calcolatore" : "Sblocca tutte le funzionalità"}</div>
                </div>
                <div style={{ color: C.textMid, fontSize: 13, marginBottom: 14, fontFamily: "-apple-system, sans-serif", lineHeight: 1.5 }}>{spaccaBlocco ? "Il conto economico è solo l'inizio. Queste sezioni per ora non sono attive." : "Il conto economico è solo l'inizio: ci sono altre 4 sezioni professionali pronte per la tua operazione."}{!user && !spaccaBlocco && <> Sei membro <b>Spacca il Mattone Professional</b>? <button onClick={() => setAuthScreen("login")} style={{ background: "none", border: "none", padding: 0, color: C.accent, fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif", textDecoration: "underline" }}>Accedi</button> e hai tutto sbloccato.</>}</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 10 }}>
                  {advanced.map(({ id, Icon, title, desc }) => (
                    <button key={id} disabled={spaccaBlocco} onClick={() => { if (spaccaBlocco) return; DB.trackEvent("unlock_banner_click", { section: id, ...behaviorCtx() }); setDashTab(id); }}
                      style={{ textAlign: "left", background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: "12px 14px", cursor: spaccaBlocco ? "default" : "pointer", opacity: spaccaBlocco ? 0.7 : 1, display: "flex", flexDirection: "column", gap: 6, fontFamily: "-apple-system, sans-serif" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <Icon />
                        <span style={{ fontSize: 11, fontWeight: 700, color: C.accent }}>{spaccaBlocco ? "Non attiva" : "Sblocca →"}</span>
                      </div>
                      <div style={{ color: C.dark, fontWeight: 700, fontSize: 13 }}>{title}</div>
                      <div style={{ color: C.textMid, fontSize: 11.5, lineHeight: 1.4 }}>{desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
          {/* Riordino: prima i dati core dell'operazione, poi il confronto fiscale (via CSS order) */}
          <div style={{ display: "flex", flexDirection: "column" }}>
          {/* CONFRONTO ACQUISTO: SOCIETÀ VS PERSONA FISICA */}
          <div style={{ order: 2, background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.04)", marginBottom: 16 }}>
            <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, marginBottom: 6, fontFamily: "-apple-system, sans-serif", borderBottom: `2px solid ${C.accent}`, paddingBottom: 6 }}>Come conviene acquistare?</div>
            <p style={{ color: C.textMid, fontSize: 12, margin: "0 0 12px", fontFamily: "-apple-system, sans-serif", lineHeight: 1.5 }}>Confronto delle imposte di acquisto su un prezzo di {fmtEur(data.prezzoAcquisto)}: società vs persona fisica (prima o seconda casa).</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
              <DashInput label="Rendita catastale" value={data.renditaCatastale || 0} onChange={(v) => upd("renditaCatastale", v)} suffix="€" step={50} disabled={viewOnly} info="La trovi in visura catastale. Serve per il prezzo-valore: se compri da privato come persona fisica, il registro si calcola sul valore catastale (rendita rivalutata) invece che sul prezzo." />
              <div style={{ marginBottom: 10 }}>
                <label style={{ color: C.textMid, fontSize: 11, fontWeight: 600, letterSpacing: 0.3, display: "block", marginBottom: 3, textTransform: "uppercase" }}>Venditore<InfoTip text="Da chi compri: da un privato si paga l'imposta di registro; da un'impresa con vendita soggetta a IVA (es. costruttore entro 5 anni da fine lavori) si paga l'IVA sul prezzo." /></label>
                <div style={{ display: "flex", gap: 6 }}>
                  {[{ v: false, l: "Privato" }, { v: true, l: "Impresa (IVA)" }].map((o) => (
                    <button key={o.l} disabled={viewOnly} onClick={() => upd("acquistoDaImpresa", o.v)} style={{ flex: 1, padding: "8px 6px", borderRadius: 4, border: `1px solid ${!!data.acquistoDaImpresa === o.v ? C.accent : C.inputBorder}`, background: !!data.acquistoDaImpresa === o.v ? C.highlight : C.inputBg, color: !!data.acquistoDaImpresa === o.v ? C.dark : C.textMid, fontWeight: 600, fontSize: 12, cursor: viewOnly ? "default" : "pointer", fontFamily: "-apple-system, sans-serif" }}>{o.l}</button>
                  ))}
                </div>
              </div>
            </div>
            {confrontoAcquisto.stimaSuPrezzo && (
              <p style={{ color: C.accent, fontSize: 11, margin: "0 0 12px", fontFamily: "-apple-system, sans-serif" }}>⚠ Senza rendita catastale la stima per persona fisica è calcolata sul prezzo: inserisci la rendita per un confronto realistico (di solito molto più favorevole).</p>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>
              {confrontoAcquisto.opzioni.map((o) => {
                const selected = data.tipoAcquisto === o.key;
                return (
                <div key={o.nome} style={{ border: `${selected ? 2 : 1}px solid ${selected ? C.accent : C.border}`, background: selected ? C.highlight : "transparent", borderRadius: 6, padding: "16px 14px 14px", position: "relative" }}>
                  {selected && <div style={{ position: "absolute", top: -9, left: 10, background: C.accent, color: "#fff", fontSize: 9, fontWeight: 700, letterSpacing: 0.5, padding: "2px 8px", borderRadius: 10, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>La tua scelta</div>}
                  <div style={{ color: C.textLight, fontSize: 10, fontWeight: 700, letterSpacing: 0.8, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>{o.nome}</div>
                  <div style={{ color: C.dark, fontSize: 22, fontWeight: 700, margin: "4px 0 2px" }}>{fmtEur(Math.round(o.imposte))}</div>
                  <div style={{ color: C.textMid, fontSize: 11, fontFamily: "-apple-system, sans-serif" }}>{fmtPct(o.pctEff)} del prezzo · {o.dettaglio}</div>
                  <p style={{ color: C.textLight, fontSize: 10.5, lineHeight: 1.5, margin: "8px 0 0", fontFamily: "-apple-system, sans-serif" }}>{o.note}</p>
                  {!viewOnly && <button onClick={() => { upd("tasseAcquistoPct", Math.round(o.pctEff * 10000) / 10000); upd("tipoAcquisto", o.key); }} style={{ marginTop: 10, width: "100%", background: selected ? C.accent : "transparent", border: `1px solid ${selected ? C.accent : C.navy}`, color: selected ? "#fff" : C.navy, borderRadius: 4, padding: "6px 8px", fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>{selected ? "Selezionata ✓" : "Usa nel calcolo"}</button>}
                </div>
              );})}
            </div>
            <p style={{ color: C.textLight, fontSize: 10.5, lineHeight: 1.5, margin: "12px 0 0", fontFamily: "-apple-system, sans-serif" }}>Stima indicativa a fini di confronto (aliquote standard, esclusi casi lusso/agevolazioni particolari): verifica sempre con notaio e commercialista. "Usa nel calcolo" imposta la voce Tasse acquisto alla percentuale effettiva dell'opzione scelta.</p>
          </div>
          <div style={{ order: 1, display: "grid", gridTemplateColumns: "1fr", gap: 16, marginBottom: 16 }}>
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.04)" }}>
              <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, marginBottom: 14, fontFamily: "-apple-system, sans-serif", borderBottom: `2px solid ${C.accent}`, paddingBottom: 6 }}>Dati immobile</div>
              <DashInput label="Prezzo acquisto" value={data.prezzoAcquisto} onChange={(v) => upd("prezzoAcquisto", v)} suffix="€" step={5000} disabled={viewOnly} info="Prezzo di acquisto dell'immobile come da rogito, escluse imposte e costi accessori (che inserisci nelle voci sotto)." />
              <DashInput label="Superficie calpestabile" value={data.metratura} onChange={(v) => upd("metratura", v)} suffix="mq" disabled={viewOnly} info="Superficie calpestabile dell'immobile in mq. È la base per calcolare ristrutturazione e ricavi di vendita al mq." />
              <div style={{ marginBottom: 10 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
                  <label style={{ color: C.textMid, fontSize: 11, fontWeight: 600, letterSpacing: 0.3, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>Prezzo di vendita<InfoTip text="Definisci il ricavo di vendita in due modi: al metro quadro (metratura × €/mq), oppure alloggio per alloggio con il prezzo che decidi tu." /></label>
                  {!viewOnly && <div style={{ display: "flex", gap: 3, background: C.bg, borderRadius: 6, padding: 2 }}>
                    {[{ k: "mq", l: "Al mq" }, { k: "alloggi", l: "Per alloggio" }].map((m) => {
                      const on = (data.venditaMode || "mq") === m.k;
                      return <button key={m.k} onClick={() => { if (m.k === "alloggi" && (!data.alloggi || !data.alloggi.length)) { setData((p) => ({ ...p, venditaMode: "alloggi", alloggi: [{ nome: "", prezzo: 0 }] })); } else { upd("venditaMode", m.k); } }} style={{ border: "none", background: on ? C.accent : "transparent", color: on ? "#fff" : C.textMid, borderRadius: 5, padding: "5px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>{m.l}</button>;
                    })}
                  </div>}
                </div>
                {(data.venditaMode || "mq") === "mq" ? (
                  <>
                    <div style={{ display: "flex", alignItems: "center", background: viewOnly ? C.bg : "#FFF", border: `1px solid ${C.inputBorder}`, borderRadius: 4 }}>
                      <input type="number" value={data.prezzoVenditaMq} onChange={(e) => upd("prezzoVenditaMq", Number(e.target.value) || 0)} step={100} disabled={viewOnly} style={{ flex: 1, border: "none", outline: "none", background: "transparent", padding: "9px 12px", fontSize: 15, fontWeight: 700, color: C.dark, fontFamily: "-apple-system, sans-serif", minWidth: 0 }} />
                      <span style={{ padding: "0 12px", color: C.textMid, fontSize: 13, fontWeight: 600 }}>€/mq</span>
                    </div>
                    <p style={{ color: C.textLight, fontSize: 11, margin: "4px 0 0", fontFamily: "-apple-system, sans-serif" }}>Ricavo totale: {fmtEur(Math.round(calc.ricTot))}</p>
                  </>
                ) : (
                  <div>
                    {(data.alloggi || []).map((a, i) => (
                      <div key={i} style={{ display: "flex", gap: 6, marginBottom: 6, alignItems: "center" }}>
                        <input type="text" value={a.nome} onChange={(e) => updAlloggio(i, "nome", e.target.value)} placeholder={`Alloggio ${i + 1}`} disabled={viewOnly} style={{ flex: 1, border: `1px solid ${C.inputBorder}`, borderRadius: 4, padding: "8px 10px", fontSize: 13, fontFamily: "-apple-system, sans-serif", color: C.dark, outline: "none", minWidth: 0, background: viewOnly ? C.bg : "#FFF" }} />
                        <div style={{ display: "flex", alignItems: "center", border: `1px solid ${C.inputBorder}`, borderRadius: 4, background: viewOnly ? C.bg : "#FFF", flex: "0 0 130px" }}>
                          <input type="number" value={a.prezzo || ""} onChange={(e) => updAlloggio(i, "prezzo", Number(e.target.value) || 0)} placeholder="Prezzo" step={5000} disabled={viewOnly} style={{ width: "100%", border: "none", outline: "none", background: "transparent", padding: "8px 8px", fontSize: 14, fontWeight: 700, color: C.dark, fontFamily: "-apple-system, sans-serif", minWidth: 0 }} />
                          <span style={{ padding: "0 8px", color: C.textMid, fontSize: 13 }}>€</span>
                        </div>
                        {!viewOnly && (data.alloggi || []).length > 1 && <button onClick={() => removeAlloggio(i)} title="Rimuovi alloggio" style={{ flex: "0 0 auto", background: "rgba(200,35,51,0.08)", color: C.red, border: "1px solid rgba(200,35,51,0.2)", borderRadius: 4, width: 30, height: 34, fontSize: 13, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>✕</button>}
                      </div>
                    ))}
                    {!viewOnly && <button onClick={addAlloggio} style={{ marginTop: 2, background: "transparent", border: `1px dashed ${C.accent}`, color: C.accent, borderRadius: 4, padding: "8px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer", width: "100%", fontFamily: "-apple-system, sans-serif" }}>+ Aggiungi alloggio</button>}
                    <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, paddingTop: 8, borderTop: `1px solid ${C.border}` }}>
                      <span style={{ color: C.textMid, fontSize: 12, fontWeight: 600, fontFamily: "-apple-system, sans-serif" }}>Ricavo totale ({(data.alloggi || []).length} allogg{(data.alloggi || []).length === 1 ? "io" : "i"})</span>
                      <span style={{ color: C.dark, fontSize: 14, fontWeight: 700, fontFamily: "'Georgia', serif" }}>{fmtEur(Math.round(calc.ricTot))}</span>
                    </div>
                  </div>
                )}
              </div>
              <DashInput label="Durata operazione" value={data.durataOp} onChange={(v) => upd("durataOp", v)} suffix="mesi" min={1} disabled={viewOnly} info="Durata stimata dell'operazione in mesi, dall'acquisto alla vendita dell'ultima unità. Serve per calcolare il ROI annualizzato." />
              <div style={{ marginTop: 12, borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
                <DataRow label="Prezzo/mq acquisto" value={fmtEur(Math.round(calc.pMqAcq)) + "/mq"} />
                <DataRow label="Superficie per unità" value={fmtMq(Math.round(calc.mqU))} />
                <DataRow label="Incremento valore/mq" value={"+" + fmtPct(calc.incMq)} />
                <DataRow label="Ricavo per unità" value={fmtEur(Math.round(calc.ricU))} border={false} />
              </div>
            </div>
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.04)" }}>
              <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, marginBottom: 14, fontFamily: "-apple-system, sans-serif", borderBottom: `2px solid ${C.accent}`, paddingBottom: 6 }}>Struttura costi</div>
              <DashInput label="Ristrutturazione/mq" value={data.costoRistMq} onChange={(v) => { upd("costoRistMq", v); upd("costoRistCorpo", data.metratura > 0 ? Math.round(v * data.metratura) : 0); }} suffix="€/mq" step={50} note="Comprensivo di impiantistica" disabled={viewOnly} info="Costo di ristrutturazione al metro quadro, impianti compresi. Modificandolo si aggiorna anche il costo a corpo." />
              <DashInput label="Ristrutturazione a corpo" value={data.costoRistCorpo} onChange={(v) => { upd("costoRistCorpo", v); upd("costoRistMq", data.metratura > 0 ? Math.round(v / data.metratura) : 0); }} suffix="€" step={1000} note="Il costo/mq si allinea automaticamente" disabled={viewOnly} info="Costo totale della ristrutturazione a corpo (cifra unica pattuita con l'impresa). Il costo/mq si ricalcola in automatico." />
              <DashInput label="Oneri comunali" value={data.oneriComunali} onChange={(v) => upd("oneriComunali", v)} suffix="€" step={500} disabled={viewOnly} info="Oneri di urbanizzazione e contributi dovuti al Comune per le pratiche edilizie (CILA/SCIA), il frazionamento e eventuali cambi di destinazione d'uso." />
              <DashInput label="Professionisti" value={data.costiProfessionisti} onChange={(v) => upd("costiProfessionisti", v)} suffix="€" step={1000} disabled={viewOnly} info="Compensi di architetto, geometra e ingegnere: progetto, direzione lavori, pratiche edilizie e catastali, APE." />
              <DashPctInput label="Provvigioni agenzia (IN)" value={data.provvigioniInPct || 0} onChange={(v) => upd("provvigioniInPct", v)} note="Sull'acquisto" disabled={viewOnly} info="Provvigione dell'agenzia immobiliare sull'acquisto, in % sul prezzo di acquisto. Lascia 0 se compri senza agenzia." />
              <DashPctInput label="Provvigioni agenzia (OUT)" value={data.provvigioniPct} onChange={(v) => upd("provvigioniPct", v)} note="Sulla vendita" disabled={viewOnly} info="Provvigione dell'agenzia sulla vendita delle unità, in % sul ricavo totale. Viene sottratta dal ricavo lordo." />
              <DashInput label="Notaio competenze" value={data.notaio || 0} onChange={(v) => upd("notaio", v)} suffix="€" step={500} disabled={viewOnly} info="Onorario del notaio per l'atto di acquisto (ed eventuali atti successivi come mutuo o deposito prezzo). Le imposte sono nella voce Tasse acquisto." />
              <DashPctInput label="Tasse acquisto" value={data.tasseAcquistoPct} onChange={(v) => upd("tasseAcquistoPct", v)} note="Società da privato: registro 9%" disabled={viewOnly} info="Imposte sull'acquisto in % sul prezzo (registro/IVA, ipotecaria e catastale). Usa il confronto 'Come conviene acquistare?' in cima ai risultati per calcolarla in base a società, prima o seconda casa." />
              <DashInput label="Allacciamenti utenze" value={data.allacciamentiUtenze} onChange={(v) => upd("allacciamentiUtenze", v)} suffix="€" step={500} disabled={viewOnly} info="Costi per i nuovi contatori e gli allacci di luce, gas e acqua delle unità create con il frazionamento." />
              <DashInput label="Bollette Gas, Luce ecc" value={data.bolletteGasLuce} onChange={(v) => upd("bolletteGasLuce", v)} suffix="€" step={100} disabled={viewOnly} info="Utenze consumate durante il cantiere e fino alla vendita delle unità (energia per i lavori, riscaldamento, acqua)." />
              <DashInput label="Consulenze Tecniche" value={data.consulenzeTecniche} onChange={(v) => upd("consulenzeTecniche", v)} suffix="€" step={500} disabled={viewOnly} info="Perizie e consulenze specialistiche: verifiche strutturali, relazioni acustiche o termotecniche, consulenze legali o fiscali." />
              <DashInput label="Rendering" value={data.rendering} onChange={(v) => upd("rendering", v)} suffix="€" step={100} disabled={viewOnly} info="Render fotorealistici e materiale marketing per vendere le unità già durante i lavori." />
              <DashInput label="IMU" value={data.imu} onChange={(v) => upd("imu", v)} suffix="€" step={100} disabled={viewOnly} info="IMU dovuta sull'immobile per i mesi in cui resta di tua proprietà durante l'operazione." />
              <DashInput label="Spese condominio" value={data.speseCondominio || 0} onChange={(v) => upd("speseCondominio", v)} suffix="€" step={100} disabled={viewOnly} info="Spese condominiali ordinarie (ed eventuali straordinarie deliberate) a tuo carico finché le unità non sono vendute." />
              <div style={{ marginBottom: 10 }}>
                <label style={{ color: C.textMid, fontSize: 11, fontWeight: 600, letterSpacing: 0.3, display: "block", marginBottom: 3, textTransform: "uppercase" }}>Interessi Banca<InfoTip text="Costo del finanziamento bancario: inserisci la somma finanziata e il tasso di interesse per la durata dell'operazione. Il costo è calcolato come somma × %." /></label>
                <div style={{ display: "flex", gap: 8 }}>
                  <div style={{ flex: 1 }}><DashInput label="Somma" value={data.speseBancarieSomma} onChange={(v) => upd("speseBancarieSomma", v)} suffix="€" step={1000} disabled={viewOnly} /></div>
                  <div style={{ flex: 1 }}><DashPctInput label="%" value={data.speseBancariePct} onChange={(v) => upd("speseBancariePct", v)} disabled={viewOnly} /></div>
                </div>
                <p style={{ color: C.textLight, fontSize: 10, margin: "0" }}>Costo: {fmtEur(Math.round(data.speseBancarieSomma * data.speseBancariePct))}</p>
              </div>
              <div style={{ marginBottom: 10 }}>
                <label style={{ color: C.textMid, fontSize: 11, fontWeight: 600, letterSpacing: 0.3, display: "block", marginBottom: 3, textTransform: "uppercase" }}>Interessi Investitori<InfoTip text="Remunerazione riconosciuta a eventuali investitori privati che finanziano l'operazione: somma raccolta × % pattuita." /></label>
                <div style={{ display: "flex", gap: 8 }}>
                  <div style={{ flex: 1 }}><DashInput label="Somma" value={data.interessiSomma} onChange={(v) => upd("interessiSomma", v)} suffix="€" step={1000} disabled={viewOnly} /></div>
                  <div style={{ flex: 1 }}><DashPctInput label="%" value={data.interessiPct} onChange={(v) => upd("interessiPct", v)} disabled={viewOnly} /></div>
                </div>
                <p style={{ color: C.textLight, fontSize: 10, margin: "0" }}>Costo: {fmtEur(Math.round(data.interessiSomma * data.interessiPct))}</p>
              </div>
              <DashPctInput label="Buffer imprevisti" value={data.bufferPct} onChange={(v) => upd("bufferPct", v)} note={contoCollab ? undefined : "Consigliato: 15-20%"} disabled={viewOnly} info={"Riserva di sicurezza per gli imprevisti di cantiere, calcolata in % sul costo di ristrutturazione." + (contoCollab ? "" : " Consigliato il 15-20%.")} />
              <div style={{ marginTop: 12, borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
                <DataRow label="Ristrutturazione + impianti" value={fmtEur(calc.costoRistTot)} />
                <DataRow label="Oneri comunali" value={fmtEur(data.oneriComunali)} />
                <DataRow label="Professionisti" value={fmtEur(data.costiProfessionisti)} />
                <DataRow label="Provvigioni IN" value={fmtEur(Math.round(calc.provvigioniIn))} />
                <DataRow label="Notaio competenze" value={fmtEur(data.notaio || 0)} />
                <DataRow label="Tasse acquisto" value={fmtEur(Math.round(calc.tasseAcquisto))} />
                <DataRow label="Allacciamenti utenze" value={fmtEur(data.allacciamentiUtenze)} />
                <DataRow label="Bollette Gas, Luce ecc" value={fmtEur(data.bolletteGasLuce)} />
                <DataRow label="Consulenze Tecniche" value={fmtEur(data.consulenzeTecniche)} />
                <DataRow label="Rendering" value={fmtEur(data.rendering)} />
                <DataRow label="IMU" value={fmtEur(data.imu || 0)} />
                <DataRow label="Spese condominio" value={fmtEur(data.speseCondominio || 0)} />
                <DataRow label="Interessi Banca" value={fmtEur(Math.round(calc.speseBancarie))} />
                <DataRow label="Interessi Investitori" value={fmtEur(Math.round(calc.interessi))} />
                <DataRow label="Buffer imprevisti" value={fmtEur(Math.round(calc.buffer))} />
                <DataRow label="Totale costi" value={fmtEur(Math.round(calc.costiFraz))} bold highlight border={false} />
              </div>
            </div>
          </div>
          </div>
          {/* PLANIMETRIA STATO DI FATTO */}
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.04)", marginTop: 16 }}>
            <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, marginBottom: 14, fontFamily: "-apple-system, sans-serif", borderBottom: `2px solid ${C.accent}`, paddingBottom: 6 }}>Planimetria stato di fatto</div>
            {data.planimetria ? (
              <div style={{ position: "relative" }}>
                <img src={data.planimetria} alt="Planimetria stato di fatto" style={{ width: "100%", maxHeight: 600, objectFit: "contain", borderRadius: 4, border: `1px solid ${C.border}`, cursor: "pointer" }} onClick={() => window.open(data.planimetria, "_blank")} />
                {!viewOnly && (
                  <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                    <label style={{ background: C.navy, color: "#FFF", border: "none", borderRadius: 4, padding: "8px 16px", fontSize: 12, fontWeight: 600, cursor: pdfConverting ? "wait" : "pointer", fontFamily: "-apple-system, sans-serif", opacity: pdfConverting ? 0.6 : 1 }}>
                      {pdfConverting ? "Conversione PDF…" : "Sostituisci file"}
                      <input type="file" accept="image/*,application/pdf" disabled={pdfConverting} style={{ display: "none" }} onChange={(e) => uploadPlanimetria(e.target.files[0], "planimetria", upd, setPdfConverting)} />
                    </label>
                    <button onClick={() => upd("planimetria", null)} style={{ background: "rgba(220,53,69,0.1)", color: "#DC3545", border: `1px solid rgba(220,53,69,0.3)`, borderRadius: 4, padding: "8px 16px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Rimuovi</button>
                  </div>
                )}
              </div>
            ) : (
              <label style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: 180, border: `2px dashed ${C.border}`, borderRadius: 8, cursor: viewOnly ? "default" : (pdfConverting ? "wait" : "pointer"), background: C.bg, transition: "border-color 0.2s" }}>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke={C.textLight} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                <div style={{ color: C.textMid, fontSize: 13, fontWeight: 600, marginTop: 10, fontFamily: "-apple-system, sans-serif" }}>{viewOnly ? "Nessuna planimetria caricata" : (pdfConverting ? "Conversione PDF in corso…" : "Carica planimetria")}</div>
                {!viewOnly && !pdfConverting && <div style={{ color: C.textLight, fontSize: 11, marginTop: 4, fontFamily: "-apple-system, sans-serif" }}>Clicca per caricare un'immagine o un PDF (max 10MB)</div>}
                {!viewOnly && <input type="file" accept="image/*,application/pdf" disabled={pdfConverting} style={{ display: "none" }} onChange={(e) => uploadPlanimetria(e.target.files[0], "planimetria", upd, setPdfConverting)} />}
              </label>
            )}
          </div>
          {/* PLANIMETRIA PROGETTO */}
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.04)", marginTop: 16 }}>
            <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, marginBottom: 14, fontFamily: "-apple-system, sans-serif", borderBottom: `2px solid ${C.accent}`, paddingBottom: 6 }}>Planimetria progetto</div>
            {data.planimetriaProgetto ? (
              <div style={{ position: "relative" }}>
                <img src={data.planimetriaProgetto} alt="Planimetria progetto" style={{ width: "100%", maxHeight: 600, objectFit: "contain", borderRadius: 4, border: `1px solid ${C.border}`, cursor: "pointer" }} onClick={() => window.open(data.planimetriaProgetto, "_blank")} />
                {!viewOnly && (
                  <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                    <label style={{ background: C.navy, color: "#FFF", border: "none", borderRadius: 4, padding: "8px 16px", fontSize: 12, fontWeight: 600, cursor: pdfConverting ? "wait" : "pointer", fontFamily: "-apple-system, sans-serif", opacity: pdfConverting ? 0.6 : 1 }}>
                      {pdfConverting ? "Conversione PDF…" : "Sostituisci file"}
                      <input type="file" accept="image/*,application/pdf" disabled={pdfConverting} style={{ display: "none" }} onChange={(e) => uploadPlanimetria(e.target.files[0], "planimetriaProgetto", upd, setPdfConverting)} />
                    </label>
                    <button onClick={() => upd("planimetriaProgetto", null)} style={{ background: "rgba(220,53,69,0.1)", color: "#DC3545", border: `1px solid rgba(220,53,69,0.3)`, borderRadius: 4, padding: "8px 16px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Rimuovi</button>
                  </div>
                )}
              </div>
            ) : (
              <label style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: 180, border: `2px dashed ${C.border}`, borderRadius: 8, cursor: viewOnly ? "default" : (pdfConverting ? "wait" : "pointer"), background: C.bg, transition: "border-color 0.2s" }}>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke={C.textLight} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                <div style={{ color: C.textMid, fontSize: 13, fontWeight: 600, marginTop: 10, fontFamily: "-apple-system, sans-serif" }}>{viewOnly ? "Nessuna planimetria caricata" : (pdfConverting ? "Conversione PDF in corso…" : "Carica planimetria progetto")}</div>
                {!viewOnly && !pdfConverting && <div style={{ color: C.textLight, fontSize: 11, marginTop: 4, fontFamily: "-apple-system, sans-serif" }}>Clicca per caricare un'immagine o un PDF (max 10MB)</div>}
                {!viewOnly && <input type="file" accept="image/*,application/pdf" disabled={pdfConverting} style={{ display: "none" }} onChange={(e) => uploadPlanimetria(e.target.files[0], "planimetriaProgetto", upd, setPdfConverting)} />}
              </label>
            )}
          </div>
          {/* LINK IMMOBILE E VENDITA */}
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.04)", marginTop: 16 }}>
            <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, marginBottom: 14, fontFamily: "-apple-system, sans-serif", borderBottom: `2px solid ${C.accent}`, paddingBottom: 6 }}>Link immobile e comparabile</div>
            <div style={{ display: "grid", gap: 14 }}>
              <div>
                <label style={{ display: "block", color: C.textMid, fontSize: 12, fontWeight: 600, marginBottom: 6, fontFamily: "-apple-system, sans-serif" }}>Link immobile (annuncio di acquisto)</label>
                <div style={{ display: "flex", gap: 6 }}>
                  <input type="url" value={data.linkImmobile || ""} onChange={(e) => upd("linkImmobile", e.target.value)} disabled={viewOnly} placeholder="https://www.immobiliare.it/..." style={{ flex: 1, padding: "9px 12px", border: `1px solid ${C.border}`, borderRadius: 4, fontSize: 13, fontFamily: "-apple-system, sans-serif", background: viewOnly ? C.bg : "#FFF", color: C.dark, outline: "none" }} />
                  {data.linkImmobile && <button onClick={() => window.open(data.linkImmobile, "_blank")} style={{ background: C.navy, color: "#FFF", border: "none", borderRadius: 4, padding: "0 16px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "-apple-system, sans-serif", whiteSpace: "nowrap" }}>Apri ↗</button>}
                </div>
              </div>
              <div>
                <label style={{ display: "block", color: C.textMid, fontSize: 12, fontWeight: 600, marginBottom: 6, fontFamily: "-apple-system, sans-serif" }}>Link comparabile</label>
                <div style={{ display: "flex", gap: 6 }}>
                  <input type="url" value={data.linkComparabile || ""} onChange={(e) => upd("linkComparabile", e.target.value)} disabled={viewOnly} placeholder="https://www.immobiliare.it/..." style={{ flex: 1, padding: "9px 12px", border: `1px solid ${C.border}`, borderRadius: 4, fontSize: 13, fontFamily: "-apple-system, sans-serif", background: viewOnly ? C.bg : "#FFF", color: C.dark, outline: "none" }} />
                  {data.linkComparabile && <button onClick={() => window.open(data.linkComparabile, "_blank")} style={{ background: C.navy, color: "#FFF", border: "none", borderRadius: 4, padding: "0 16px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "-apple-system, sans-serif", whiteSpace: "nowrap" }}>Apri ↗</button>}
                </div>
              </div>
            </div>
          </div>
        </>)}

        {/* MESSA A REDDITO TAB — seconda uscita dell'operazione: affittare invece di rivendere */}
        {tabAttivo === "reddito" && (() => {
          const R = calcReddito, red = R.r;
          const posCF = R.cashFlowMensile >= 0;
          return (
          <>
            {/* KPI reddito */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8, marginBottom: 16 }}>
              <KpiCard label="Cash flow mensile" value={fmtEur(Math.round(R.cashFlowMensile))} colorOverride={posCF ? "#3AA35C" : C.red} subvalue={R.rataMensile > 0 ? `Dopo rata mutuo di ${fmtEur(Math.round(R.rataMensile))}` : "Nessun mutuo"} />
              <KpiCard label="Rendita netta" value={fmtPct(R.yieldNetto)} subvalue={`Lorda: ${fmtPct(R.yieldLordo)}`} />
              <KpiCard label="Cash-on-cash" value={fmtPct(R.cashOnCash)} subvalue={`Su ${fmtEur(Math.round(R.capitaleProprio))} di capitale tuo`} />
              <KpiCard label="Rientro capitale" value={R.anniRientro > 0 ? `${R.anniRientro.toFixed(1)} anni` : "—"} subvalue={R.anniRientro > 0 ? "Con il cash flow attuale" : "Cash flow non positivo"} />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
              {/* AFFITTO */}
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.04)" }}>
                <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, marginBottom: 12, fontFamily: "-apple-system, sans-serif", borderBottom: `2px solid ${C.accent}`, paddingBottom: 6 }}>Affitto</div>
                <label style={{ color: C.textMid, fontSize: 11, fontWeight: 600, letterSpacing: 0.3, display: "block", marginBottom: 5, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>Tipo di affitto<InfoTip text="Lungo termine (4+4): canone stabile, poco sfitto. Transitorio/studenti: canone piu' alto ma piu' turnover. Breve/turistico: si ragiona a notti e occupazione, con costi di gestione piu' alti." /></label>
                <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
                  {[{ k: "lungo", l: "Lungo (4+4)" }, { k: "transitorio", l: "Transitorio" }, { k: "breve", l: "Breve" }].map((t) => (
                    <button key={t.k} disabled={viewOnly} onClick={() => updReddito("tipo", t.k)} style={{ flex: 1, minWidth: 90, padding: "8px 6px", borderRadius: 4, border: `1px solid ${red.tipo === t.k ? C.accent : C.inputBorder}`, background: red.tipo === t.k ? C.highlight : C.inputBg, color: red.tipo === t.k ? C.dark : C.textMid, fontWeight: 700, fontSize: 12, cursor: viewOnly ? "default" : "pointer", fontFamily: "-apple-system, sans-serif" }}>{t.l}</button>
                  ))}
                </div>
                {R.breve ? (
                  <>
                    <DashInput label="Prezzo a notte" value={red.prezzoNotte} onChange={(v) => updReddito("prezzoNotte", v)} suffix="€" step={5} disabled={viewOnly} info="Prezzo medio per notte al netto degli sconti." />
                    <DashPctInput label="Occupazione" value={red.occupazionePct} onChange={(v) => updReddito("occupazionePct", v)} note={`${R.nottiOccupate} notti/anno`} disabled={viewOnly} info="Percentuale di notti occupate sull'anno. In Italia una media realistica e' 50-70%." />
                    <DashInput label="Pulizie a notte" value={red.pulizieANotte} onChange={(v) => updReddito("pulizieANotte", v)} suffix="€" step={1} disabled={viewOnly} info="Costo medio di pulizia e biancheria rapportato alla notte." />
                    <DashPctInput label="Commissioni piattaforma" value={red.commissionePiattaformaPct} onChange={(v) => updReddito("commissionePiattaformaPct", v)} note="Airbnb / Booking" disabled={viewOnly} info="Commissione trattenuta dal portale sul lordo (tipicamente 15-18%)." />
                  </>
                ) : (
                  <>
                    <DashInput label="Canone mensile" value={red.canoneMensile} onChange={(v) => updReddito("canoneMensile", v)} suffix="€" step={50} disabled={viewOnly} info="Canone di locazione mensile richiesto." />
                    <DashInput label="Mesi di sfitto" value={red.mesiSfitto} onChange={(v) => updReddito("mesiSfitto", v)} suffix="mesi" step={1} disabled={viewOnly} info="Mesi all'anno in cui l'immobile resta vuoto tra un inquilino e l'altro. Nel lungo termine 0-1, nel transitorio anche 2-3." />
                  </>
                )}
                <DashPctInput label="Gestione / agenzia" value={red.gestionePct} onChange={(v) => updReddito("gestionePct", v)} note="Sul canone lordo" disabled={viewOnly} info="Compenso di agenzia o property manager, in % sul canone. Lascia 0 se gestisci tu." />
                <div style={{ marginTop: 12, borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
                  <DataRow label="Ricavo lordo annuo" value={fmtEur(Math.round(R.lordoAnnuo))} />
                  {R.breve && <DataRow label="Commissioni piattaforma" value={"−" + fmtEur(Math.round(R.commissioni))} />}
                  {R.breve && <DataRow label="Pulizie" value={"−" + fmtEur(Math.round(R.pulizie))} />}
                  {R.gestione > 0 && <DataRow label="Gestione" value={"−" + fmtEur(Math.round(R.gestione))} border={false} />}
                </div>
              </div>

              {/* COSTI + MUTUO */}
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.04)" }}>
                <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, marginBottom: 12, fontFamily: "-apple-system, sans-serif", borderBottom: `2px solid ${C.accent}`, paddingBottom: 6 }}>Costi annui e mutuo</div>
                <DashInput label="IMU annua" value={red.imuAnnua} onChange={(v) => updReddito("imuAnnua", v)} suffix="€" step={100} disabled={viewOnly} info="IMU dovuta ogni anno sull'immobile affittato (non dovuta sull'abitazione principale)." />
                <DashInput label="Condominio a tuo carico" value={red.condominioAnnuo} onChange={(v) => updReddito("condominioAnnuo", v)} suffix="€" step={100} disabled={viewOnly} info="Quota di spese condominiali che resta al proprietario (straordinarie e parte delle ordinarie)." />
                <DashInput label="Manutenzione annua" value={red.manutenzioneAnnua} onChange={(v) => updReddito("manutenzioneAnnua", v)} suffix="€" step={100} disabled={viewOnly} info="Accantonamento per riparazioni e usura. Una regola prudente e' l'5-10% del canone annuo." />
                <DashInput label="Assicurazione" value={red.assicurazioneAnnua} onChange={(v) => updReddito("assicurazioneAnnua", v)} suffix="€" step={50} disabled={viewOnly} info="Polizza fabbricato ed eventuale copertura sui mancati pagamenti." />
                <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${C.border}` }}>
                  <DashInput label="Mutuo — importo" value={red.mutuoImporto} onChange={(v) => updReddito("mutuoImporto", v)} suffix="€" step={5000} disabled={viewOnly} info="Somma finanziata dalla banca. Lascia 0 se compri senza mutuo." />
                  <div style={{ display: "flex", gap: 8 }}>
                    <div style={{ flex: 1 }}><DashPctInput label="Tasso" value={red.mutuoTassoPct} onChange={(v) => updReddito("mutuoTassoPct", v)} disabled={viewOnly} info="Tasso annuo del mutuo." /></div>
                    <div style={{ flex: 1 }}><DashInput label="Durata" value={red.mutuoAnni} onChange={(v) => updReddito("mutuoAnni", v)} suffix="anni" step={1} disabled={viewOnly} info="Durata del mutuo in anni." /></div>
                  </div>
                  {R.rataMensile > 0 && <p style={{ color: C.textLight, fontSize: 11, margin: 0, fontFamily: "-apple-system, sans-serif" }}>Rata mensile: <strong style={{ color: C.dark }}>{fmtEur(Math.round(R.rataMensile))}</strong></p>}
                </div>
                <div style={{ marginTop: 12, borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
                  <DataRow label="Investimento iniziale" value={fmtEur(Math.round(R.investimento))} />
                  <DataRow label="Costi annui totali" value={"−" + fmtEur(Math.round(R.costiAnnui))} />
                  <DataRow label="Tasse sull'affitto" value={"−" + fmtEur(Math.round(R.tasse))} />
                  <DataRow label="Netto annuo" value={fmtEur(Math.round(R.nettoAnnuo))} bold highlight border={false} />
                </div>
              </div>
            </div>

            {/* CONFRONTO REGIMI FISCALI */}
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.04)", marginTop: 16 }}>
              <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, marginBottom: 6, fontFamily: "-apple-system, sans-serif", borderBottom: `2px solid ${C.accent}`, paddingBottom: 6 }}>Come conviene tassare l'affitto?</div>
              <p style={{ color: C.textMid, fontSize: 12, margin: "0 0 12px", fontFamily: "-apple-system, sans-serif", lineHeight: 1.5 }}>Confronto delle imposte annue su un canone lordo di {fmtEur(Math.round(R.lordoAnnuo))}.</p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>
                {R.opzioniFiscali.map((o) => {
                  const sel = red.regimeFiscale === o.key;
                  return (
                    <div key={o.key} style={{ border: `${sel ? 2 : 1}px solid ${sel ? C.accent : C.border}`, background: sel ? C.highlight : "transparent", borderRadius: 6, padding: "16px 14px 14px", position: "relative" }}>
                      {sel && <div style={{ position: "absolute", top: -9, left: 10, background: C.accent, color: "#fff", fontSize: 9, fontWeight: 700, letterSpacing: 0.5, padding: "2px 8px", borderRadius: 10, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>La tua scelta</div>}
                      <div style={{ color: C.textLight, fontSize: 10, fontWeight: 700, letterSpacing: 0.8, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>{o.nome}</div>
                      <div style={{ color: C.dark, fontSize: 22, fontWeight: 700, margin: "4px 0 2px" }}>{fmtEur(Math.round(o.tasse))}</div>
                      <div style={{ color: C.textMid, fontSize: 11, fontFamily: "-apple-system, sans-serif" }}>imposte annue</div>
                      <p style={{ color: C.textLight, fontSize: 10.5, lineHeight: 1.5, margin: "8px 0 0", fontFamily: "-apple-system, sans-serif" }}>{o.nota}</p>
                      {!viewOnly && <button onClick={() => updReddito("regimeFiscale", o.key)} style={{ marginTop: 10, width: "100%", background: sel ? C.accent : "transparent", border: `1px solid ${sel ? C.accent : C.navy}`, color: sel ? "#fff" : C.navy, borderRadius: 4, padding: "6px 8px", fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>{sel ? "Selezionata ✓" : "Usa nel calcolo"}</button>}
                    </div>
                  );
                })}
              </div>
              <p style={{ color: C.textLight, fontSize: 10.5, lineHeight: 1.5, margin: "12px 0 0", fontFamily: "-apple-system, sans-serif" }}>Stima indicativa: la cedolare si calcola sul canone lordo, l'IRPEF sul 95% sommato agli altri redditi, la societa' sull'utile al netto dei costi. Verifica sempre con il tuo commercialista.</p>
            </div>
          </>
          );
        })()}

        {/* RISTRUTTURAZIONE TAB */}
        {tabAttivo === "ristrutturazione" && (
          <TrustpilotGate locked={tpLocked} canUnlock={tpCanUnlock} onGoReview={handleTpGoReview} onUnlock={handleTpUnlock} onLogin={!user ? () => setAuthScreen("login") : undefined}>
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, boxShadow: "0 1px 4px rgba(0,0,0,0.04)", overflow: "hidden" }}>
            <div style={{ padding: "16px 20px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div>
                <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, fontFamily: "-apple-system, sans-serif" }}>Computo ristrutturazione</div>
                <div style={{ color: C.textMid, fontSize: 12, fontFamily: "-apple-system, sans-serif", marginTop: 2 }}>Inserisci le quantità per calcolare il costo totale</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ color: C.textLight, fontSize: 9, fontWeight: 700, letterSpacing: 0.8, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>Totale</div>
                <div style={{ color: C.dark, fontSize: 22, fontWeight: 700 }}>{fmtEur(ristTotale)}</div>
                {data.metratura > 0 && <div style={{ color: C.textMid, fontSize: 11, fontFamily: "-apple-system, sans-serif" }}>{fmtEur(Math.round(ristTotale / data.metratura))}/mq</div>}
              </div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: "-apple-system, sans-serif", fontSize: 13 }}>
                <thead>
                  <tr style={{ background: C.navy }}>
                    {["Voce", "Q.tà", "U.M.", "Prezzo", "Prezzo IA", "Totale", "%", "Appalto"].map((h, i) => (
                      <th key={h} style={{ color: "#FFF", fontWeight: 600, fontSize: 10, letterSpacing: 0.5, textTransform: "uppercase", padding: "8px " + (i === 0 ? "12" : "8") + "px", textAlign: i === 7 ? "center" : (i < 3 ? (i === 0 ? "left" : "center") : "right") }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    let prevGruppo = null;
                    return ristItems.map((it, idx) => {
                      const tot = it.qty * it.prezzo;
                      const pct = ristTotale > 0 ? (tot / ristTotale) * 100 : 0;
                      const hasValue = tot > 0;
                      const showHeader = it.gruppo !== prevGruppo;
                      prevGruppo = it.gruppo;
                      const groupSubtotale = showHeader ? ristItems.filter((r) => r.gruppo === it.gruppo).reduce((s, r) => s + r.qty * r.prezzo, 0) : 0;
                      return (
                        <Fragment key={idx}>
                          {showHeader && (
                            <tr>
                              <td colSpan={8} style={{ background: C.navy, padding: "6px 12px" }}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                  <span style={{ color: "#FFF", fontWeight: 700, fontSize: 11, letterSpacing: 0.6, textTransform: "uppercase" }}>{RIST_GRUPPI[it.gruppo] || it.gruppo}</span>
                                  <span style={{ color: "rgba(255,255,255,0.75)", fontWeight: 600, fontSize: 11 }}>{fmtEur(groupSubtotale)}</span>
                                </div>
                              </td>
                            </tr>
                          )}
                          <tr style={{ background: hasValue ? C.highlight : "transparent", borderBottom: `1px solid ${C.border}` }}>
                            <td style={{ padding: "6px 12px", color: C.dark, fontWeight: hasValue ? 600 : 400 }}>{it.nome}<InfoTip text={it.desc} /></td>
                            <td style={{ padding: "4px 4px", textAlign: "center" }}>
                              <input type="number" value={it.qty} min={0} disabled={viewOnly}
                                onChange={(e) => updRist(idx, "qty", Math.max(0, Number(e.target.value) || 0))}
                                style={{ width: 54, background: viewOnly ? "#f0f0f0" : C.inputBg, border: `1px solid ${C.inputBorder}`, borderRadius: 3, padding: "4px 6px", textAlign: "center", fontSize: 13, fontWeight: 600, color: C.dark, outline: "none", fontFamily: "inherit" }} />
                            </td>
                            <td style={{ padding: "6px 8px", textAlign: "center", color: C.textLight, fontSize: 11 }}>{it.unita}</td>
                            <td style={{ padding: "4px 4px", textAlign: "right" }}>
                              <input type="number" value={it.prezzo} min={0} step={5} disabled={viewOnly}
                                onChange={(e) => updRist(idx, "prezzo", Math.max(0, Number(e.target.value) || 0))}
                                style={{ width: 74, background: viewOnly ? "#f0f0f0" : C.inputBg, border: `1px solid ${C.inputBorder}`, borderRadius: 3, padding: "4px 6px", textAlign: "right", fontSize: 13, fontWeight: 500, color: C.dark, outline: "none", fontFamily: "inherit" }} />
                            </td>
                            <td style={{ padding: "6px 12px", textAlign: "right", color: C.textLight, fontSize: 12, fontStyle: "italic" }}>{fmtEur(it.prezzoIA)}</td>
                            <td style={{ padding: "6px 12px", textAlign: "right", color: hasValue ? C.dark : C.textLight, fontWeight: hasValue ? 700 : 400, fontFamily: "'Georgia', serif" }}>{fmtEur(tot)}</td>
                            <td style={{ padding: "6px 12px", textAlign: "right", color: hasValue ? C.accent : C.textLight, fontWeight: 600, fontSize: 12 }}>{hasValue ? pct.toFixed(1) + "%" : "—"}</td>
                            <td style={{ padding: "6px 8px", textAlign: "center" }}>
                              <input type="checkbox" checked={!!it.selApp} disabled={viewOnly} onChange={(e) => updRist(idx, "selApp", e.target.checked)} style={{ width: 16, height: 16, cursor: viewOnly ? "default" : "pointer" }} />
                            </td>
                          </tr>
                        </Fragment>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>
            <div style={{ padding: "14px 20px", borderTop: `2px solid ${C.navy}`, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
              <span style={{ color: C.dark, fontWeight: 700, fontSize: 15 }}>TOTALE COSTI</span>
              <div style={{ color: C.dark, fontSize: 22, fontWeight: 700, fontFamily: "'Georgia', serif" }}>{fmtEur(ristTotale)}</div>
            </div>
            {ristTotale > 0 && data.metratura > 0 && !viewOnly && (
              <div style={{ padding: "12px 20px", background: C.highlight, borderTop: `1px solid ${C.accentLight}`, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <div style={{ color: C.textMid, fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>Costo calcolato: <strong style={{ color: C.dark }}>{fmtEur(Math.round(ristTotale / data.metratura))}/mq</strong></div>
                <button onClick={() => { upd("costoRistMq", Math.round(ristTotale / data.metratura)); setRistCalcApplied(true); setTimeout(() => setRistCalcApplied(false), 2500); }} style={{ background: ristCalcApplied ? C.green : C.navy, color: "#FFF", border: "none", borderRadius: 4, padding: "6px 14px", fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif", transition: "background 0.15s" }}>{ristCalcApplied ? "✓ Applicato!" : "Applica al calcolo"}</button>
              </div>
            )}
            {!viewOnly && (() => {
              const selCount = ristItems.filter((it) => it.selApp).length;
              return (
                <div style={{ padding: "12px 20px", borderTop: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <div style={{ color: C.textMid, fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>Spunta le voci nella colonna "Appalto" per inserirle come computo metrico dettagliato nel contratto d'appalto{selCount > 0 && <strong style={{ color: C.dark }}> ({selCount} selezionate)</strong>}.</div>
                  <button disabled={selCount === 0} onClick={() => { updAppalto("computoMetrico", ristItems.filter((it) => it.selApp).map((it) => ({ nome: it.nome, qty: it.qty, unita: it.unita, prezzo: it.prezzo }))); setRistAppaltoApplied(true); setTimeout(() => setRistAppaltoApplied(false), 2500); }}
                    style={{ background: ristAppaltoApplied ? C.green : (selCount > 0 ? C.navy : "#ccc"), color: "#FFF", border: "none", borderRadius: 4, padding: "6px 14px", fontWeight: 600, fontSize: 12, cursor: selCount > 0 ? "pointer" : "not-allowed", fontFamily: "-apple-system, sans-serif", transition: "background 0.15s" }}>{ristAppaltoApplied ? "✓ Applicato!" : "Applica al contratto d'appalto"}</button>
                </div>
              );
            })()}
          </div>
          </TrustpilotGate>
        )}

        {/* SCENARI TAB */}
        {tabAttivo === "scenari" && (
          <TrustpilotGate locked={tpLocked} canUnlock={tpCanUnlock} onGoReview={handleTpGoReview} onUnlock={handleTpUnlock} onLogin={!user ? () => setAuthScreen("login") : undefined}>
          <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, marginBottom: 20 }}>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 16, borderTop: `3px solid ${C.red}` }}>
                <div style={{ color: C.red, fontWeight: 700, fontSize: 11, letterSpacing: 0.8, marginBottom: 10, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>Scenario pessimistico</div>
                <DashPctInput label="Var. prezzo vendita" value={scenari.varPrezzoDown} onChange={(v) => setScenari((p) => ({ ...p, varPrezzoDown: v }))} disabled={viewOnly} info="Di quanto scende in % il prezzo di vendita in questo scenario rispetto al caso base." />
                <DashPctInput label="Var. costi" value={scenari.varCostiUp} onChange={(v) => setScenari((p) => ({ ...p, varCostiUp: v }))} disabled={viewOnly} info="Di quanto aumentano in % i costi dell'operazione in questo scenario rispetto al caso base." />
                <DashInput label="Mesi aggiuntivi" value={scenari.mesiExtra} onChange={(v) => setScenari((p) => ({ ...p, mesiExtra: v }))} suffix="mesi" min={0} disabled={viewOnly} info="Mesi in più rispetto alla durata prevista: allunga l'operazione e peggiora il ROI annualizzato." />
              </div>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 16, borderTop: `3px solid ${C.green}` }}>
                <div style={{ color: C.green, fontWeight: 700, fontSize: 11, letterSpacing: 0.8, marginBottom: 10, textTransform: "uppercase", fontFamily: "-apple-system, sans-serif" }}>Scenario ottimistico</div>
                <DashPctInput label="Var. prezzo vendita" value={scenari.varPrezzoUp} onChange={(v) => setScenari((p) => ({ ...p, varPrezzoUp: v }))} disabled={viewOnly} info="Di quanto sale in % il prezzo di vendita in questo scenario rispetto al caso base." />
                <DashPctInput label="Var. costi" value={scenari.varCostiDown} onChange={(v) => setScenari((p) => ({ ...p, varCostiDown: v }))} disabled={viewOnly} info="Di quanto si riducono in % i costi dell'operazione in questo scenario rispetto al caso base." />
                <DashInput label="Mesi in meno" value={scenari.mesiMeno} onChange={(v) => setScenari((p) => ({ ...p, mesiMeno: v }))} suffix="mesi" min={0} disabled={viewOnly} info="Mesi in meno rispetto alla durata prevista: accorcia l'operazione e migliora il ROI annualizzato." />
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 20 }}>
              <ScenarioBlock title="Pessimistico" subtitle="Worst case" color={C.red} borderColor="#F5C6C6" {...calc.pess} />
              <ScenarioBlock title="Realistico" subtitle="Base case" color={C.accent} borderColor={C.accentLight} {...calc.real} />
              <ScenarioBlock title="Ottimistico" subtitle="Best case" color={C.green} borderColor="#B8DFC9" {...calc.ott} />
            </div>
            <div style={{ background: verdict ? C.greenBg : C.redBg, borderLeft: `4px solid ${verdict ? C.green : C.red}`, borderRadius: 4, padding: "16px 20px" }}>
              <div style={{ color: verdict ? C.green : C.red, fontWeight: 700, fontSize: 15, fontFamily: "-apple-system, sans-serif" }}>{verdict ? "L'operazione regge in tutti gli scenari" : "L'operazione non supera lo stress test"}</div>
              <div style={{ color: C.textMid, fontSize: 13, marginTop: 4, fontFamily: "-apple-system, sans-serif" }}>{verdict ? "Il margine resta positivo anche nelle condizioni peggiori." : "Il margine diventa negativo nello scenario pessimistico."}</div>
            </div>
          </>
          </TrustpilotGate>
        )}

        {/* COMPARABILI TAB */}
        {tabAttivo === "comparabili" && (
          <TrustpilotGate locked={tpLocked} canUnlock={tpCanUnlock} onGoReview={handleTpGoReview} onUnlock={handleTpUnlock} onLogin={!user ? () => setAuthScreen("login") : undefined}>
          <>
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, boxShadow: "0 1px 4px rgba(0,0,0,0.04)", overflow: "hidden" }}>
              <div style={{ padding: "16px 20px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <div>
                  <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, fontFamily: "-apple-system, sans-serif" }}>Immobili comparabili</div>
                  <div style={{ color: C.textLight, fontSize: 11 }}>Inserisci gli immobili venduti nella zona per validare il prezzo di vendita al mq</div>
                </div>
                {!viewOnly && <button onClick={addComparabile} style={{ background: C.accent, color: "#FFF", border: "none", borderRadius: 4, padding: "6px 14px", fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>+ Aggiungi</button>}
              </div>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, fontFamily: "-apple-system, sans-serif" }}>
                  <thead>
                    <tr style={{ background: "#F5F3EE" }}>
                      {["#", "Indirizzo", "Mq", "Prezzo", "€/mq", "Note", ""].map((h, i) => (
                        <th key={i} style={{ padding: "8px 12px", textAlign: i > 1 && i < 5 ? "right" : "left", color: C.textMid, fontSize: 10, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase", borderBottom: `1px solid ${C.border}` }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {comparabili.map((c, i) => (
                      <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                        <td style={{ padding: "6px 12px", color: C.textLight, fontWeight: 600 }}>{i + 1}</td>
                        <td style={{ padding: "6px 12px" }}>
                          <input type="text" value={c.indirizzo} onChange={(e) => updComparabile(i, "indirizzo", e.target.value)} placeholder="Via, zona..." disabled={viewOnly}
                            style={{ background: viewOnly ? "#f0f0f0" : C.inputBg, border: `1px solid ${C.inputBorder}`, borderRadius: 4, padding: "5px 8px", width: "100%", minWidth: 120, color: C.dark, fontSize: 13, fontFamily: "inherit", outline: "none" }} />
                        </td>
                        <td style={{ padding: "6px 12px" }}>
                          <input type="number" value={c.mq} onChange={(e) => updComparabile(i, "mq", Number(e.target.value) || 0)} step={5} disabled={viewOnly}
                            style={{ background: viewOnly ? "#f0f0f0" : C.inputBg, border: `1px solid ${C.inputBorder}`, borderRadius: 4, padding: "5px 8px", width: 70, textAlign: "right", color: C.dark, fontSize: 13, fontFamily: "inherit", outline: "none" }} />
                        </td>
                        <td style={{ padding: "6px 12px" }}>
                          <input type="number" value={c.prezzo} onChange={(e) => updComparabile(i, "prezzo", Number(e.target.value) || 0)} step={5000} disabled={viewOnly}
                            style={{ background: viewOnly ? "#f0f0f0" : C.inputBg, border: `1px solid ${C.inputBorder}`, borderRadius: 4, padding: "5px 8px", width: 100, textAlign: "right", color: C.dark, fontSize: 13, fontFamily: "inherit", outline: "none" }} />
                        </td>
                        <td style={{ padding: "6px 12px", textAlign: "right", fontWeight: 600, fontFamily: "'Georgia', serif", color: c.prezzoMq > 0 ? C.dark : C.textLight }}>{c.prezzoMq > 0 ? fmtEur(c.prezzoMq) : "—"}</td>
                        <td style={{ padding: "6px 12px" }}>
                          <input type="text" value={c.note} onChange={(e) => updComparabile(i, "note", e.target.value)} placeholder="Note..." disabled={viewOnly}
                            style={{ background: viewOnly ? "#f0f0f0" : C.inputBg, border: `1px solid ${C.inputBorder}`, borderRadius: 4, padding: "5px 8px", width: "100%", minWidth: 80, color: C.dark, fontSize: 13, fontFamily: "inherit", outline: "none" }} />
                        </td>
                        <td style={{ padding: "6px 12px", textAlign: "center" }}>
                          {comparabili.length > 1 && !viewOnly && <button onClick={() => removeComparabile(i)} style={{ background: "none", border: "none", color: C.red, cursor: "pointer", fontSize: 16, fontWeight: 700, padding: "2px 6px" }}>x</button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            {mediaComparabili.count > 0 && (
              <>
                <div style={{ marginTop: 20, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 14 }}>
                  <KpiCard label="Media €/mq comparabili" value={fmtEur(mediaComparabili.mediaPrezzoMq)} accent subvalue={`su ${mediaComparabili.count} immobili`} />
                  <KpiCard label="Tuo prezzo vendita/mq" value={fmtEur(data.prezzoVenditaMq)} positive={data.prezzoVenditaMq <= mediaComparabili.mediaPrezzoMq} negative={data.prezzoVenditaMq > mediaComparabili.mediaPrezzoMq} subvalue={data.prezzoVenditaMq <= mediaComparabili.mediaPrezzoMq ? "In linea o sotto media" : "Sopra la media zona"} />
                  <KpiCard label="Differenza" value={fmtEur(data.prezzoVenditaMq - mediaComparabili.mediaPrezzoMq)} positive={data.prezzoVenditaMq <= mediaComparabili.mediaPrezzoMq} negative={data.prezzoVenditaMq > mediaComparabili.mediaPrezzoMq} subvalue={fmtPct(mediaComparabili.mediaPrezzoMq > 0 ? (data.prezzoVenditaMq - mediaComparabili.mediaPrezzoMq) / mediaComparabili.mediaPrezzoMq : 0) + " rispetto alla media"} />
                  <KpiCard label="Media superficie" value={fmtMq(mediaComparabili.mediaMq)} subvalue={`Media prezzo: ${fmtEur(mediaComparabili.mediaPrezzo)}`} />
                </div>
                <div style={{ marginTop: 16, background: data.prezzoVenditaMq <= mediaComparabili.mediaPrezzoMq ? C.greenBg : C.redBg, borderLeft: `4px solid ${data.prezzoVenditaMq <= mediaComparabili.mediaPrezzoMq ? C.green : C.red}`, borderRadius: 4, padding: "16px 20px" }}>
                  <div style={{ color: data.prezzoVenditaMq <= mediaComparabili.mediaPrezzoMq ? C.green : C.red, fontWeight: 700, fontSize: 15, fontFamily: "-apple-system, sans-serif" }}>{data.prezzoVenditaMq <= mediaComparabili.mediaPrezzoMq ? "Prezzo di vendita competitivo" : "Prezzo di vendita sopra la media"}</div>
                  <div style={{ color: C.textMid, fontSize: 13, marginTop: 4, fontFamily: "-apple-system, sans-serif" }}>{data.prezzoVenditaMq <= mediaComparabili.mediaPrezzoMq ? "Il prezzo è in linea o inferiore alla media. Buone probabilità di vendita rapida." : "Il prezzo è superiore alla media. Valuta se la ristrutturazione giustifica il premium."}</div>
                </div>
              </>
            )}
          </>
          </TrustpilotGate>
        )}
        {tabAttivo === "appalto" && (() => {
          const ap = { ...DEFAULT_DATA.appalto, ...data.appalto };
          const uA = (f, v) => updAppalto(f, v);
          const committenti = ap.committentiList?.length ? ap.committentiList : [{ nome: "", sede: "", cf: "", rea: "", pec: "" }];
          const updCommittente = (idx, f, v) => uA("committentiList", committenti.map((c, i) => (i === idx ? { ...c, [f]: v } : c)));
          const addCommittente = () => uA("committentiList", [...committenti, { nome: "", sede: "", cf: "", rea: "", pec: "" }]);
          const removeCommittente = (idx) => uA("committentiList", committenti.filter((_, i) => i !== idx));
          return (
          <TrustpilotGate locked={tpLocked} canUnlock={tpCanUnlock} onGoReview={handleTpGoReview} onUnlock={handleTpUnlock} onLogin={!user ? () => setAuthScreen("login") : undefined}>
          <>
            <p style={{ color: C.textMid, fontSize: 12.5, margin: "0 0 16px", lineHeight: 1.5, fontFamily: "-apple-system, sans-serif" }}>Compila i dati mancanti e genera una bozza di contratto d'appalto Word, basata sul modello standard tra committente e società appaltatrice per la ristrutturazione. Alcuni dati (indirizzo, superficie, costo ristrutturazione) sono già ripresi dal progetto.</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.04)" }}>
                <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, marginBottom: 14, fontFamily: "-apple-system, sans-serif", borderBottom: `2px solid ${C.accent}`, paddingBottom: 6 }}>Le parti</div>
                <div style={{ color: C.textLight, fontSize: 10, fontWeight: 700, letterSpacing: 0.8, textTransform: "uppercase", marginBottom: 6 }}>Committente/i<InfoTip text="Chi acquista/commissiona i lavori (i 'promissari acquirenti'): persona fisica o società, uno o più d'uno. Aggiungi una scheda per ciascuno: compariranno tutti nel contratto generato con i rispettivi dati." /></div>
                {committenti.map((c, idx) => (
                  <div key={idx} style={{ border: `1px solid ${C.border}`, borderRadius: 4, padding: "12px 12px 2px", marginBottom: 10, position: "relative", background: C.inputBg }}>
                    {committenti.length > 1 && !viewOnly && <button onClick={() => removeCommittente(idx)} style={{ position: "absolute", top: 6, right: 6, background: "none", border: "none", color: C.red, cursor: "pointer", fontSize: 14, fontWeight: 700, padding: "2px 6px" }}>×</button>}
                    <DashTextInput label="Nome / Ragione sociale" value={c.nome} onChange={(v) => updCommittente(idx, "nome", v)} placeholder="Es. Mario Rossi, o Rossi Immobiliare Srl" disabled={viewOnly} />
                    <DashTextInput label="Residenza / Sede" value={c.sede} onChange={(v) => updCommittente(idx, "sede", v)} placeholder="Es. Bari, Via Roma 10" disabled={viewOnly} />
                    <DashTextInput label="Codice fiscale / P.IVA" value={c.cf} onChange={(v) => updCommittente(idx, "cf", v)} disabled={viewOnly} />
                    <DashTextInput label="N. R.E.A. (se società)" value={c.rea} onChange={(v) => updCommittente(idx, "rea", v)} placeholder="Solo se il committente è una società" disabled={viewOnly} />
                    <DashTextInput label="PEC / Email" value={c.pec} onChange={(v) => updCommittente(idx, "pec", v)} disabled={viewOnly} />
                  </div>
                ))}
                {!viewOnly && <button onClick={addCommittente} style={{ background: "transparent", border: `1px solid ${C.accent}`, color: C.accent, borderRadius: 4, padding: "6px 14px", fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "-apple-system, sans-serif", marginBottom: 14 }}>+ Aggiungi committente</button>}
                <div style={{ marginTop: 14, marginBottom: 6, color: C.textLight, fontSize: 10, fontWeight: 700, letterSpacing: 0.8, textTransform: "uppercase" }}>Società appaltatrice</div>
                <DashTextInput label="Ragione sociale" value={ap.appaltatoreNome} onChange={(v) => uA("appaltatoreNome", v)} disabled={viewOnly} info="Chi esegue i lavori: nome della società appaltatrice." />
                <DashTextInput label="Sede" value={ap.appaltatoreSede} onChange={(v) => uA("appaltatoreSede", v)} disabled={viewOnly} />
                <DashTextInput label="C.F./P.IVA e n. iscrizione registro imprese" value={ap.appaltatoreCf} onChange={(v) => uA("appaltatoreCf", v)} disabled={viewOnly} />
                <DashTextInput label="N. R.E.A." value={ap.appaltatoreRea} onChange={(v) => uA("appaltatoreRea", v)} disabled={viewOnly} />
                <DashTextInput label="PEC" value={ap.appaltatorePec} onChange={(v) => uA("appaltatorePec", v)} disabled={viewOnly} />
                <DashTextInput label="Amministratore/rappresentante" value={ap.appaltatoreRappresentante} onChange={(v) => uA("appaltatoreRappresentante", v)} disabled={viewOnly} />
              </div>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.04)" }}>
                <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, marginBottom: 14, fontFamily: "-apple-system, sans-serif", borderBottom: `2px solid ${C.accent}`, paddingBottom: 6 }}>Immobile e catasto</div>
                <DataRow label="Indirizzo" value={indirizzo} />
                <DataRow label="Superficie calpestabile" value={fmtMq(data.metratura)} />
                <DataRow label="Comune catasto" value={data.citta || "—"} />
                <div style={{ marginTop: 10 }} />
                <DashTextInput label="Foglio" value={ap.foglio} onChange={(v) => uA("foglio", v)} placeholder="Es. 88" disabled={viewOnly} info="Dati del Catasto Fabbricati: li trovi in visura catastale." />
                <DashTextInput label="Particella" value={ap.particella} onChange={(v) => uA("particella", v)} placeholder="Es. 65" disabled={viewOnly} />
                <DashTextInput label="Subalterno/i" value={ap.subalterni} onChange={(v) => uA("subalterni", v)} placeholder="Es. da 1 a 6" disabled={viewOnly} />
                <DashTextInput label="Categoria catastale" value={ap.categoria} onChange={(v) => uA("categoria", v)} placeholder="Es. A3/A5" disabled={viewOnly} />
                <div style={{ marginTop: 14, marginBottom: 6, color: C.textLight, fontSize: 10, fontWeight: 700, letterSpacing: 0.8, textTransform: "uppercase" }}>Importi e tempi</div>
                <DashInput label="Costo dell'appalto" value={ap.costoAppalto > 0 ? ap.costoAppalto : Math.round(calc.costoRistTot)} onChange={(v) => uA("costoAppalto", v)} suffix="€" step={1000} disabled={viewOnly} info="Prezzo pattuito per l'appalto (IVA esclusa), Art. 8 del contratto. Precompilato con il costo di ristrutturazione del progetto: modificalo se concordi un importo diverso." />
                <DashInput label="Durata lavori" value={ap.durataLavoriMesi > 0 ? ap.durataLavoriMesi : data.durataOp} onChange={(v) => uA("durataLavoriMesi", v)} suffix="mesi" min={1} disabled={viewOnly} info="Durata prevista dei lavori (Art. 9). Precompilata con la durata operazione del progetto." />
                <div style={{ marginBottom: 10 }}>
                  <label style={{ color: C.textMid, fontSize: 11, fontWeight: 600, letterSpacing: 0.3, display: "block", marginBottom: 3, textTransform: "uppercase" }}>Data del contratto<InfoTip text="Data di sottoscrizione. Lasciala vuota se non ancora decisa: nel documento generato comparirà uno spazio da compilare a mano." /></label>
                  <input type="date" value={ap.dataContratto} onChange={(e) => uA("dataContratto", e.target.value)} disabled={viewOnly} style={{ width: "100%", boxSizing: "border-box", background: viewOnly ? "#f0f0f0" : C.inputBg, border: `1px solid ${C.inputBorder}`, borderRadius: 4, padding: "7px 8px", fontSize: 14, fontWeight: 600, fontFamily: "inherit", color: C.dark, outline: "none" }} />
                </div>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16, marginTop: 16 }}>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.04)" }}>
                <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, marginBottom: 14, fontFamily: "-apple-system, sans-serif", borderBottom: `2px solid ${C.accent}`, paddingBottom: 6 }}>Clausole del contratto</div>
                <div style={{ marginBottom: 4 }}>
                  <div style={{ color: C.textLight, fontSize: 10, fontWeight: 700, letterSpacing: 0.8, textTransform: "uppercase", marginBottom: 4 }}>Pagamenti (SAL)<InfoTip text="Percentuali di pagamento a stato avanzamento lavori (Art. 8): SAL 1 a inizio lavori, SAL 2 a inizio impianti, SAL 3 a fine impianti/inizio rifiniture, SAL 4 a consegna certificazioni. Dovrebbero sommare a 100%." /></div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <div style={{ flex: 1 }}><DashInput label="SAL 1" value={ap.sal1Pct} onChange={(v) => uA("sal1Pct", v)} suffix="%" step={5} disabled={viewOnly} /></div>
                    <div style={{ flex: 1 }}><DashInput label="SAL 2" value={ap.sal2Pct} onChange={(v) => uA("sal2Pct", v)} suffix="%" step={5} disabled={viewOnly} /></div>
                    <div style={{ flex: 1 }}><DashInput label="SAL 3" value={ap.sal3Pct} onChange={(v) => uA("sal3Pct", v)} suffix="%" step={5} disabled={viewOnly} /></div>
                    <div style={{ flex: 1 }}><DashInput label="SAL 4" value={ap.sal4Pct} onChange={(v) => uA("sal4Pct", v)} suffix="%" step={5} disabled={viewOnly} /></div>
                  </div>
                </div>
                <DashInput label="Penale per ritardo" value={ap.penaleGiornaliera} onChange={(v) => uA("penaleGiornaliera", v)} suffix="€/giorno" step={10} disabled={viewOnly} info="Penale dovuta dalla parte inadempiente per ogni giorno di ritardo ingiustificato (Art. 11, ai sensi dell'art. 1382 Codice Civile)." />
                <DashTextInput label="Direttore Lavori" value={ap.direttoreLavori} onChange={(v) => uA("direttoreLavori", v)} disabled={viewOnly} info="Tecnico incaricato di progettazione, sicurezza e direzione dei lavori (Art. 10)." />
              </div>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,0.04)" }}>
                <div style={{ color: C.dark, fontWeight: 700, fontSize: 14, marginBottom: 14, fontFamily: "-apple-system, sans-serif", borderBottom: `2px solid ${C.accent}`, paddingBottom: 6 }}>Documento</div>
                <DashTextInput label="Link al contratto (firmato/scansione)" value={ap.linkDocumento} onChange={(v) => uA("linkDocumento", v)} placeholder="Link Google Drive, Dropbox..." disabled={viewOnly} info="Incolla qui il link al file del contratto (es. la scansione firmata su Drive), per ritrovarlo facilmente insieme al resto del progetto." />
                {ap.computoMetrico?.length > 0 && (
                  <div style={{ marginTop: 10, marginBottom: 4, background: C.highlight, border: `1px solid ${C.accentLight}`, borderRadius: 4, padding: "8px 10px" }}>
                    <div style={{ color: C.textMid, fontSize: 11, fontFamily: "-apple-system, sans-serif" }}>Computo metrico allegato: <strong style={{ color: C.dark }}>{ap.computoMetrico.length} voci</strong> ({fmtEur(ap.computoMetrico.reduce((s, v) => s + v.qty * v.prezzo, 0))})</div>
                    {!viewOnly && <button onClick={() => uA("computoMetrico", [])} style={{ marginTop: 6, background: "none", border: "none", color: C.red, fontSize: 11, cursor: "pointer", fontFamily: "-apple-system, sans-serif", textDecoration: "underline", padding: 0 }}>Rimuovi allegato</button>}
                  </div>
                )}
                {!viewOnly && <button onClick={exportContrattoAppalto} style={{ marginTop: 8, width: "100%", background: C.navy, color: "#FFF", border: "none", borderRadius: 4, padding: "10px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "-apple-system, sans-serif" }}>Genera contratto Word (.doc)</button>}
                <p style={{ color: C.textLight, fontSize: 10.5, lineHeight: 1.5, margin: "10px 0 0", fontFamily: "-apple-system, sans-serif" }}>Bozza generata automaticamente sul modello standard: rileggila e falla verificare da un legale prima della firma. I campi lasciati vuoti compaiono come spazi da completare a mano.</p>
              </div>
            </div>
          </>
          </TrustpilotGate>
          );
        })()}
      </div>

      {/* FOOTER */}
      <div style={{ borderTop: `1px solid ${C.border}`, padding: "16px 0", marginTop: 32 }}>
        <div style={{ maxWidth: 960, margin: "0 auto", padding: "0 24px", textAlign: "center" }}>
          <p style={{ color: C.textLight, fontSize: 11, margin: "0 0 6px", fontFamily: "-apple-system, sans-serif" }}>Lorenzo Loseto · Calcolatore Economico Professional · lorenzoloseto.com/calcolatore-economicoprofessional</p>
          <PrivacyLink onClick={() => setShowPrivacy(true)} />
        </div>
      </div>


      {shareLinkModal}
      {/* GDPR: Privacy Modal + Cookie Banner */}
      {showPrivacy && <PrivacyPolicyModal onClose={() => setShowPrivacy(false)} />}
      {!cookieBannerDismissed && <CookieBanner onClose={() => { localStorage.setItem("cookie_consent", "1"); setCookieBannerDismissed(true); }} onShowPrivacy={() => setShowPrivacy(true)} />}
    </div>
  );
}
