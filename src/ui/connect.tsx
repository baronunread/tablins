// Connect one provider: OpenRouter sign-in, or a pasted API key. Shared by Settings > Models and the first run.
import React, { useEffect, useState } from "react";
import { providerDef, type ProviderId } from "../providers";
import { useStore } from "../store";
import { connectProvider } from "../runtime";
import { makePkce, signInOpenRouter, type Pkce } from "../auth";
import { External } from "./icons";

function KeyForm({
  id,
  remember,
  onDone,
}: {
  id: ProviderId;
  remember: boolean;
  onDone?: () => void;
}) {
  const p = providerDef(id)!;
  const [key, setKey] = useState("");
  const [msg, setMsg] = useState("");
  const save = async () => {
    const k = key.trim();
    // A light check on how the key starts, never a claim that it works.
    if (p.keyPrefix && !k.startsWith(p.keyPrefix)) {
      setMsg(`That doesn't look like a ${p.name} key. They start with ${p.keyPrefix}`);
      return;
    }
    await connectProvider(id, "key", k, remember);
    setKey("");
    setMsg("");
    onDone?.();
  };
  return (
    <div className="cform">
      <form
        className="fld"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          className="in"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={(p.keyPrefix ?? "") + "…"}
          aria-label={`${p.name} API key`}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <button className="btn pri" disabled={!key.trim()}>
          Save key
        </button>
      </form>
      {msg && (
        <div className="err" role="alert">
          {msg}
        </div>
      )}
      <a className="geta" href={p.keyUrl} target="_blank" rel="noopener noreferrer">
        Get a key
        <External />
      </a>
    </div>
  );
}

function OpenRouterSignIn({ remember, onDone }: { remember: boolean; onDone?: () => void }) {
  const [pkce, setPkce] = useState<Pkce | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void makePkce().then(setPkce);
  }, []);
  const go = () => {
    if (!pkce) return;
    setErr("");
    setBusy(true);
    const w = signInOpenRouter(pkce);
    void makePkce().then(setPkce);
    w.done
      .then(async (key) => {
        await connectProvider("openrouter", "key", key, remember);
        onDone?.();
      })
      .catch((e) => setErr(String(e?.message ?? e)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="cform">
      <div className="fld" style={{ alignItems: "center" }}>
        <button className="btn pri" disabled={!pkce || busy} onClick={go}>
          {busy ? "Waiting for OpenRouter…" : "Sign in with OpenRouter"}
        </button>
      </div>
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
    </div>
  );
}

/** What to show under a provider that is not connected yet. */
export function ProviderConnect({ id, onDone }: { id: ProviderId; onDone?: () => void }) {
  const p = providerDef(id)!;
  const [keyOpen, setKeyOpen] = useState(false);
  const [remember, setRemember] = useState(true);
  const signIn = p.auth.includes("openrouter");
  return (
    <div className="connect">
      {id === "openrouter" && <OpenRouterSignIn remember={remember} onDone={onDone} />}
      {signIn && !keyOpen && (
        <button className="linkbtn" onClick={() => setKeyOpen(true)}>
          or use an API key
        </button>
      )}
      {(!signIn || keyOpen) && <KeyForm id={id} remember={remember} onDone={onDone} />}
      <label className="chk">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        <span>
          <b>Remember on this device</b>
          <small>
            {remember
              ? `Kept encrypted in this browser and sent only to ${p.name}, never to us.`
              : `Kept in this tab's memory only, and sent only to ${p.name}. Reloading forgets it.`}
          </small>
        </span>
      </label>
      <div className="fine" style={{ margin: 0 }}>
        {id === "openrouter"
          ? "Set a credit limit on the key (OpenRouter, Settings, Keys), so a leaked key can only cost that much."
          : "Use a key with a spending limit, or keep a small prepaid balance, so a leaked key can only cost that much."}
      </div>
    </div>
  );
}

/** "Connected · API key" style headline for a provider. */
export function useProviderStatus(id: ProviderId) {
  const kind = useStore((s) => s.creds[id]);
  return { connected: !!kind, headline: kind ? "Connected · API key" : "Not connected" };
}
