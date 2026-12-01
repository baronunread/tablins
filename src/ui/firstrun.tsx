// First run: who the team is, then a two-step setup (a model, optionally computers), then what each bot does.
import React, { useState } from "react";
import { BOTS, isEmulator, needsKey, set, useStore, type Status } from "../store";
import { selectModel } from "../runtime";
import { BOT_DEFS } from "../bots";
import { PROVIDERS, providerDef, type ProviderId } from "../providers";
import { Face } from "./face";
import { Arrow, Check } from "./icons";
import { BoatSignIn } from "./controls";
import { ProviderConnect } from "./connect";

const TILES: { id: ProviderId; sub: string }[] = [
  { id: "openai", sub: "GPT, with an API key" },
  { id: "openrouter", sub: "Hundreds of models" },
  { id: "anthropic", sub: "Claude, with an API key" },
];
const MORE: ProviderId[] = ["xai", "groq", "mistral", "deepseek"];
const DOES = new Map([
  ["Chief of Staff", "Plans a bakery landing page and hands the work to Builder."],
  ["Builder", "Builds the site on its own computer and gives you a public link."],
  ["Scout", "Researches a topic in a real browser and reports with sources."],
]);

export function FirstRun() {
  const creds = useStore((s) => s.creds);
  const auth = useStore((s) => s.auth.mode);
  const devModel = useStore((s) => !!s.config?.devModel);
  const emu = useStore(isEmulator);
  const noModel = useStore(needsKey);
  const [pick, setPick] = useState<ProviderId | null>(null);
  const [more, setMore] = useState(false);
  const connected = PROVIDERS.filter((p) => creds[p.id]);
  const tile = (id: ProviderId, sub: string) => {
    const p = providerDef(id)!,
      ok = !!creds[id];
    return (
      <button
        key={id}
        className="tile"
        aria-pressed={pick === id}
        data-ok={ok}
        onClick={() => setPick(pick === id ? null : id)}
      >
        <span className="tn1">
          {p.name}
          {ok && (
            <i className="tick" aria-label="connected">
              <Check />
            </i>
          )}
        </span>
        <small>{ok ? "Connected" : sub}</small>
      </button>
    );
  };
  return (
    <main className="main" style={{ overflowY: "auto" }}>
      <div className="ob">
        <header className="hero">
          <div className="faces" aria-label="The team">
            {BOTS.map((b) => (
              <Face key={b} name={b} size={64} />
            ))}
          </div>
          <h1>Your bot team, in this tab</h1>
          <p>
            Three bots that plan, build and research in your browser. You bring the model; we store
            nothing.
          </p>
        </header>
        <div className="steps2">
          <section className="step" aria-label="Choose a model">
            <div className="h">
              <span className="num">{!noModel ? <Check /> : "1"}</span>Choose a model
              <span className="tag">
                {emu
                  ? "Dev emulator"
                  : connected.length
                    ? `${connected.length} connected`
                    : "Stays in this browser"}
              </span>
            </div>
            <div className="tiles">
              {TILES.map((t) => tile(t.id, t.sub))}
              {!more && (
                <button className="tile more" onClick={() => setMore(true)}>
                  <span className="tn1">More</span>
                  <small>xAI, Groq, Mistral, DeepSeek</small>
                </button>
              )}
              {more && MORE.map((id) => tile(id, "API key"))}
            </div>
            {pick && !creds[pick] && (
              <div className="tilepanel">
                <ProviderConnect key={pick} id={pick} onDone={() => setPick(null)} />
              </div>
            )}
            {devModel && !emu && (
              <div>
                <button className="btn sm" onClick={() => selectModel("emulator", "dev")}>
                  Use the dev emulator instead (local only)
                </button>
              </div>
            )}
          </section>
          <section className="step" aria-label="Computers">
            <div className="h">
              <span className="num">{auth !== "none" ? <Check /> : "2"}</span>Computers (optional)
              <span className="tag">
                {auth !== "none"
                  ? auth === "owner"
                    ? "Owner dev account"
                    : "Signed in"
                  : "Optional"}
              </span>
            </div>
            <small>
              Bots get real Linux machines with Chrome in your boat account. You pay boat directly.
              Without one they can still plan, write files and run commands in this tab.
            </small>
            {auth === "none" && <BoatSignIn />}
          </section>
        </div>
        <button
          className="btn pri startbtn"
          disabled={noModel}
          onClick={() =>
            set({
              onboarded: true,
              status: Object.fromEntries(
                BOTS.map((b) => [
                  b,
                  { state: "idle", line: BOT_DEFS[b]!.tagline } satisfies Status,
                ]),
              ),
            })
          }
        >
          Start the team
          <Arrow />
        </button>
        <div className="does" aria-label="What the bots do">
          {BOTS.map((b) => (
            <div key={b} className="dcard">
              <Face name={b} size={32} />
              <b>{b}</b>
              <p>{DOES.get(b)}</p>
            </div>
          ))}
        </div>
        <p className="trust">
          Keys stay encrypted in this browser · Nothing stored by us · Apache-2.0
        </p>
      </div>
    </main>
  );
}
