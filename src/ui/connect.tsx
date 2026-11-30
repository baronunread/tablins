// Connect one provider: ChatGPT or OpenRouter sign-in, or a pasted API key. Shared by Settings > Models and the first run.
import React, { useEffect, useRef, useState } from "react";
import { providerDef, type ProviderId } from "../providers";
import { useStore } from "../store";
import { connectProvider } from "../runtime";
import { makePkce, signInOpenRouter, type Pkce } from "../auth";
import { cancelPending, finishPasted, hasPending, looksLikeCallback, newAttempt, openSignIn, type Attempt } from "../chatgpt";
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

/** A small picture of the page the ChatGPT sign-in ends on, with its address bar marked as the thing to copy. */
function LandingPreview() {
  return (
    <figure className="lp" aria-label="Preview: the sign-in window ends on a page that says the site can't be reached. Copy its address.">
      <div className="lpbar" aria-hidden="true">
        <i /><i /><i />
        <span className="lpurl">127.0.0.1:1455/auth/callback?code=…</span>
      </div>
      <div className="lpbody" aria-hidden="true">
        <span className="lpface">:(</span>
        <span className="lpmsg">This site can't be reached</span>
      </div>
    </figure>
  );
}

// ChatGPT: OpenAI only accepts a loopback redirect for this client, and a web page can't listen on one, so the sign-in
// ends on a page that cannot load and the user brings its address back. Desktop apps (T3 Code, Codex) catch it locally;
// their remote sign-in is this same paste step. The UI says so up front so the error page reads as a step, not a failure.
function ChatgptSignIn({ onDone }: { onDone?: () => void }) {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [waiting, setWaiting] = useState(hasPending());
  const [paste, setPaste] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { void newAttempt().then(setAttempt); }, []);
  // Coming back from the sign-in window: put the cursor in the field so a plain paste finishes it.
  useEffect(() => {
    if (!waiting) return;
    const onFocus = () => input.current?.focus({ preventScroll: true });
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [waiting]);
  const start = () => { if (!attempt) return; setErr(""); openSignIn(attempt); setWaiting(true); };
  const reopen = () => { if (attempt) openSignIn(attempt); };
  const finish = async (text: string) => {
    if (busy) return;
    setBusy(true); setErr("");
    try { const cred = await finishPasted(text); await connectProvider("openai", "chatgpt", JSON.stringify(cred)); setPaste(""); setWaiting(false); onDone?.(); }
    catch (e: any) { setErr(String(e?.message ?? e)); }
    setBusy(false);
  };
  const fromClipboard = async () => {
    setErr("");
    let text = "";
    try { text = await navigator.clipboard.readText(); }
    catch { setErr("This browser didn't share the clipboard. Click the field below and paste."); input.current?.focus(); return; }
    if (!looksLikeCallback(text)) { setErr("The clipboard doesn't hold the sign-in address yet. Copy it from the window's address bar first."); return; }
    setPaste(text); void finish(text);
  };
  const cancel = () => { cancelPending(); setWaiting(false); setErr(""); setPaste(""); void newAttempt().then(setAttempt); };

  if (!waiting) return (
    <div className="cform">
      <div className="fld" style={{ alignItems: "center" }}>
        <button className="btn pri" disabled={!attempt} onClick={start}>Sign in with ChatGPT</button><Beta />
      </div>
      <div className="cgnote">
        <LandingPreview />
        <p>After you allow tablins, the window lands on a page that can't load. That's expected: it's where desktop apps catch the sign-in. You'll copy its address and paste it here.</p>
      </div>
      {err && <div className="err" role="alert">{err}</div>}
    </div>
  );
  return (
    <div className="paste cg" role="group" aria-label="Finish ChatGPT sign-in" aria-busy={busy}>
      <ol className="cgsteps">
        <li>
          <span className="cgn" aria-hidden="true">1</span>
          <div><b>Sign in and allow tablins</b><span>In the ChatGPT window. <button className="linkbtn" onClick={reopen}>Open it again</button></span></div>
        </li>
        <li>
          <span className="cgn" aria-hidden="true">2</span>
          <div><b>Copy the address it lands on</b><span>The page says it can't be reached. Copy the whole address from its bar.</span><LandingPreview /></div>
        </li>
        <li>
          <span className="cgn" aria-hidden="true">3</span>
          <div><b>Bring it back here</b></div>
        </li>
      </ol>
      <div className="cgact">
        <button className="btn pri" disabled={busy} onClick={() => void fromClipboard()}>{busy ? "Connecting…" : "Paste address"}</button>
        <button className="btn quiet" disabled={busy} onClick={cancel}>Cancel</button>
      </div>
      <form className="fld" onSubmit={(e) => { e.preventDefault(); if (paste.trim()) void finish(paste); }}>
        <input ref={input} className="in" type="text" autoComplete="off" spellCheck={false} placeholder="or paste it here" aria-label="Address from the sign-in window" value={paste} disabled={busy}
          onChange={(e) => setPaste(e.target.value)}
          onPaste={(e) => { const t = e.clipboardData.getData("text"); if (looksLikeCallback(t)) { e.preventDefault(); setPaste(t.trim()); void finish(t); } }} />
      </form>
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
