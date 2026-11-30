// Connect one provider: ChatGPT or OpenRouter sign-in, or a pasted API key. Shared by Settings > Models and the first run.
import React, { useEffect, useState } from "react";
import { providerDef, type ProviderId } from "../providers";
import { useStore } from "../store";
import { connectProvider } from "../runtime";
import { makePkce, signInOpenRouter, type Pkce } from "../auth";
import { cancelPending, finishPasted, hasPending, newAttempt, openSignIn, type Attempt } from "../chatgpt";
import { External } from "./icons";

export const Beta = () => <span className="beta">Beta</span>;

function KeyForm({ id, onDone }: { id: ProviderId; onDone?: () => void }) {
  const p = providerDef(id)!;
  const [key, setKey] = useState("");
  const [msg, setMsg] = useState("");
  const save = async () => {
    const k = key.trim();
    // A light check on how the key starts, never a claim that it works.
    if (p.keyPrefix && !k.startsWith(p.keyPrefix)) { setMsg(`That doesn't look like a ${p.name} key. They start with ${p.keyPrefix}`); return; }
    await connectProvider(id, "key", k); setKey(""); setMsg(""); onDone?.();
  };
  return (
    <div className="cform">
      <form className="fld" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <input className="in" type="password" autoComplete="off" spellCheck={false} placeholder={(p.keyPrefix ?? "") + "…"} aria-label={`${p.name} API key`} value={key} onChange={(e) => setKey(e.target.value)} />
        <button className="btn pri" disabled={!key.trim()}>Save key</button>
      </form>
      {msg && <div className="err" role="alert">{msg}</div>}
      <a className="geta" href={p.keyUrl} target="_blank" rel="noopener noreferrer">Get a key<External /></a>
    </div>
  );
}

// ChatGPT: OpenAI only accepts a loopback redirect, so the sign-in ends on a page that cannot load and the user pastes its address.
function ChatgptSignIn({ onDone }: { onDone?: () => void }) {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [waiting, setWaiting] = useState(hasPending());
  const [paste, setPaste] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { void newAttempt().then(setAttempt); }, []);
  const start = () => { if (!attempt) return; setErr(""); openSignIn(attempt); setWaiting(true); };
  const finish = async () => {
    setBusy(true); setErr("");
    try { const cred = await finishPasted(paste); await connectProvider("openai", "chatgpt", JSON.stringify(cred)); setPaste(""); setWaiting(false); onDone?.(); }
    catch (e: any) { setErr(String(e?.message ?? e)); }
    setBusy(false);
  };
  return (
    <div className="cform">
      <div className="fld" style={{ alignItems: "center" }}>
        <button className="btn pri" disabled={!attempt} onClick={start}>Sign in with ChatGPT</button><Beta />
      </div>
      {waiting && (
        <div className="paste" role="group" aria-label="Finish ChatGPT sign-in">
          <ul className="how">
            <li><b>1.</b><span>Sign in and allow tablins in the tab that opened.</span></li>
            <li><b>2.</b><span>It ends on a page that won't load (that's expected). Copy the address from that tab and paste it here.</span></li>
          </ul>
          <form className="fld" onSubmit={(e) => { e.preventDefault(); void finish(); }}>
            <input className="in" type="text" autoComplete="off" spellCheck={false} placeholder="http://127.0.0.1:1455/auth/callback?code=…" aria-label="Address from the sign-in tab" value={paste} onChange={(e) => setPaste(e.target.value)} />
            <button className="btn pri" disabled={!paste.trim() || busy}>{busy ? "Finishing…" : "Finish"}</button>
          </form>
          <div className="fld" style={{ alignItems: "center" }}>
            <button className="linkbtn" onClick={() => { cancelPending(); setWaiting(false); setErr(""); void newAttempt().then(setAttempt); }}>Cancel</button>
          </div>
        </div>
      )}
      {err && <div className="err" role="alert">{err}</div>}
    </div>
  );
}

function OpenRouterSignIn({ onDone }: { onDone?: () => void }) {
  const [pkce, setPkce] = useState<Pkce | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { void makePkce().then(setPkce); }, []);
  const go = () => {
    if (!pkce) return;
    setErr(""); setBusy(true);
    const w = signInOpenRouter(pkce);
    void makePkce().then(setPkce);
    w.done.then(async (key) => { await connectProvider("openrouter", "key", key); onDone?.(); }).catch((e) => setErr(String(e?.message ?? e))).finally(() => setBusy(false));
  };
  return (
    <div className="cform">
      <div className="fld" style={{ alignItems: "center" }}><button className="btn pri" disabled={!pkce || busy} onClick={go}>{busy ? "Waiting for OpenRouter…" : "Sign in with OpenRouter"}</button></div>
      {err && <div className="err" role="alert">{err}</div>}
    </div>
  );
}

/** What to show under a provider that is not connected yet. */
export function ProviderConnect({ id, onDone }: { id: ProviderId; onDone?: () => void }) {
  const p = providerDef(id)!;
  const [keyOpen, setKeyOpen] = useState(false);
  const signIn = p.auth.includes("chatgpt") || p.auth.includes("openrouter");
  return (
    <div className="connect">
      {id === "openai" && <ChatgptSignIn onDone={onDone} />}
      {id === "openrouter" && <OpenRouterSignIn onDone={onDone} />}
      {signIn && !keyOpen && <button className="linkbtn" onClick={() => setKeyOpen(true)}>or use an API key</button>}
      {(!signIn || keyOpen) && <KeyForm id={id} onDone={onDone} />}
      <div className="fine" style={{ margin: 0 }}>Kept encrypted in this browser and sent only to {p.name}, never to us.</div>
    </div>
  );
}

/** "Connected · ChatGPT plan" style headline for a provider. */
export function useProviderStatus(id: ProviderId) {
  const kind = useStore((s) => s.creds[id]);
  return { connected: !!kind, headline: kind === "chatgpt" ? "Connected · ChatGPT plan" : kind ? "Connected · API key" : "Not connected" };
}
