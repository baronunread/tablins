// Settings: a page (not a dialog). A section nav, then per section an h2 over a rounded card of rows split by hairlines.
// A row is a title and a short description on the left, its control on the right.
import React, { useEffect, useState } from "react";
import { z } from "zod";
import {
  Select,
  SelectContent,
  SelectEmpty,
  SelectGroup,
  SelectGroupLabel,
  SelectInput,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectList,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import {
  PERM_LABELS,
  boatUsdToday,
  computersOn,
  get,
  isEmulator,
  resetAll,
  set,
  useBots,
  useStore,
  type PermType,
} from "../store";
import { disconnectProvider, resetConversations, selectModel } from "../runtime";
import {
  PROVIDERS,
  findModel,
  modelGroups,
  priceLabel,
  shortName,
  type ProviderId,
} from "../providers";
import { askNotifications } from "../perms";
import { signOut } from "../auth";
import { connectGithub, disconnectGithub } from "../github";
import { BoatMark, BoatSignIn, ConfirmBtn, Pick, type SectionId } from "./controls";
import { ProviderConnect, useProviderStatus } from "./connect";
import { applyTheme, theme } from "./theme";
import {
  Back,
  Check,
  ChevronDown,
  External,
  GitHubMark,
  IcEnv,
  IcMemory,
  IcModels,
  IcShield,
  IcSkill,
  IcSliders,
} from "./icons";
import { MEM_CAP, setText, textOf, TEAM } from "../memory";
import { MAX_SKILLS, discover, install, type Found } from "../skills";

const usd = (n: number) => "$" + (n < 0.1 ? n.toFixed(3) : n.toFixed(2));
export const SECTIONS: { id: SectionId; label: string; icon: React.ReactNode }[] = [
  { id: "models", label: "Models", icon: <IcModels /> },
  { id: "environments", label: "Environments", icon: <IcEnv /> },
  { id: "permissions", label: "Permissions", icon: <IcShield /> },
  { id: "memory", label: "Memory", icon: <IcMemory /> },
  { id: "skills", label: "Skills", icon: <IcSkill /> },
  { id: "general", label: "General", icon: <IcSliders /> },
];

export const Row = ({
  title,
  desc,
  children,
  stack,
}: {
  title: React.ReactNode;
  desc?: React.ReactNode;
  children?: React.ReactNode;
  stack?: boolean;
}) => (
  <div className={"srow" + (stack ? " stack" : "")}>
    <div className="st">
      <div className="stt">{title}</div>
      {desc && <div className="std">{desc}</div>}
    </div>
    {children && <div className="sc">{children}</div>}
  </div>
);
const Card = ({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: React.ReactNode;
}) => (
  <section className="scard-w">
    <h2>{title}</h2>
    {intro && <p className="sintro">{intro}</p>}
    <div className="scard">{children}</div>
  </section>
);
const Dot = ({ on }: { on: boolean }) => <i className="sdot" data-on={on} aria-hidden="true" />;

// ---- Models ---------------------------------------------------------------------------------------------------------------------
function ModelPicker() {
  const creds = useStore((s) => s.creds);
  const model = useStore((s) => s.settings.model);
  const [all, setAll] = useState(false);
  const emu = useStore(isEmulator);
  const groups = modelGroups(creds, all, model);
  const cur =
    model && model.provider !== "emulator" ? findModel(model.provider, model.id) : undefined;
  if (emu)
    return (
      <Row
        title="Dev emulator"
        desc="Scripted dev model: no key is used and no money is spent. Connect a provider below to use a real model."
      />
    );
  if (!groups.length)
    return <Row title="No model yet" desc="Connect a provider below and pick a model here." />;
  // Option values are plain "m0", "m1"…: the select builds element ids from values and cuts them at ":" and "/", so model ids
  // like "anthropic/claude-sonnet-5.5" all collided as one option and search could not filter them.
  // A free twin of a paid model ("Nemotron 3 Ultra" and its ":free" variant) needs telling apart outside the Free group.
  const free = (m: any) => m.id.endsWith(":free") || (m.cost && !m.cost.input && !m.cost.output);
  const opts = groups
    .flatMap((g) =>
      g.models.map((m) => ({
        provider: g.provider.id,
        id: m.id,
        label: shortName(m) + (free(m) && !g.key.endsWith(":free") ? " · Free" : ""),
      })),
    )
    .map((o, i) => ({ ...o, value: "m" + i }));
  // Grouped data: the select filters it by the search and hands the matches back to SelectList, which draws them below.
  const items: any[] = [];
  let k = 0;
  for (const g of groups)
    items.push({
      type: "group",
      label: g.label,
      items: g.models.map(() => {
        const o = opts[k++]!;
        return { value: o.value, label: o.label };
      }),
    });
  const value = opts.find((o) => o.provider === model?.provider && o.id === model?.id)?.value ?? "";
  return (
    <>
      <Row
        title="Model"
        desc={cur ? priceLabel(cur) || "Price not listed" : "Pick the model every bot uses."}
      >
        <Select
          items={items}
          value={value}
          onValueChange={(v) => {
            const o = opts.find((x) => x.value === v);
            if (o) selectModel(o.provider, o.id);
          }}
        >
          <SelectTrigger className="sel wide" aria-label="Team model">
            <SelectValue placeholder="Pick a model" />
            <ChevronDown />
          </SelectTrigger>
          <SelectContent className="menu selc big" sideOffset={4} align="end">
            {all && (
              <SelectInput
                aria-label="Search models"
                placeholder="Search models…"
                className="selsearch"
              />
            )}
            <SelectEmpty className="selempty">No model matches.</SelectEmpty>
            <SelectList>
              {(st: any) =>
                (st.items ?? []).map((g: any) => (
                  <SelectGroup key={g.label}>
                    <SelectGroupLabel className="selgl">{g.label}</SelectGroupLabel>
                    {g.items.map((it: any) => (
                      <SelectItem key={it.value} value={it.value} label={it.label}>
                        <SelectItemText>{it.label}</SelectItemText>
                        <SelectItemIndicator>
                          <Check />
                        </SelectItemIndicator>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))
              }
            </SelectList>
          </SelectContent>
        </Select>
      </Row>
      <Row
        title="Show all models"
        desc="Every model your providers offer, with search. OpenRouter alone lists hundreds."
      >
        <label className="swl">
          <span className="sr">Show all models</span>
          <Switch checked={all} onCheckedChange={(v) => setAll(!!v)} className="sw">
            <SwitchThumb className="swt" />
          </Switch>
        </label>
      </Row>
    </>
  );
}

function ProviderCard({ id }: { id: ProviderId }) {
  const p = PROVIDERS.find((x) => x.id === id)!;
  const { connected, headline } = useProviderStatus(id);
  const used = useStore((s) => s.settings.model?.provider === id);
  const [open, setOpen] = useState(false);
  return (
    <div className="prov" data-connected={connected}>
      <div className="srow">
        <div className="st">
          <div className="stt">
            {p.name}
            {used && <span className="usedtag">Team model</span>}
          </div>
          <div className="std">{p.blurb}</div>
          <div className="pstat">
            <Dot on={connected} />
            {headline}
          </div>
        </div>
        <div className="sc">
          {connected ? (
            <ConfirmBtn
              label="Disconnect"
              confirm={used ? "Stops running bots. Chats stay." : "Remove it from this browser?"}
              onConfirm={() => disconnectProvider(id)}
            />
          ) : (
            <button className="btn sm" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? "Close" : "Connect"}
            </button>
          )}
        </div>
      </div>
      {!connected && open && (
        <div className="pbody">
          <ProviderConnect id={id} onDone={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

function Models() {
  const creds = useStore((s) => s.creds);
  const emuOk = useStore((s) => !!s.config?.devModel);
  const model = useStore((s) => s.settings.model);
  const ordered = [...PROVIDERS].sort((a, b) => Number(!!creds[b.id]) - Number(!!creds[a.id]));
  return (
    <>
      <Card title="Team model">
        <ModelPicker />
        {emuOk && model?.provider !== "emulator" && (
          <Row title="Dev emulator" desc="Local dev only: a scripted model.">
            <button className="btn sm" onClick={() => selectModel("emulator", "dev")}>
              Use it
            </button>
          </Row>
        )}
      </Card>
      <section className="scard-w">
        <h2>Providers</h2>
        <p className="sintro">
          Keys and sign-ins stay encrypted in this browser and go only to that provider, never to
          us.
        </p>
        <div className="scard">
          {ordered.map((p) => (
            <ProviderCard key={p.id} id={p.id} />
          ))}
        </div>
      </section>
    </>
  );
}

// ---- Environments ---------------------------------------------------------------------------------------------------------------
const LINUX = { off: "Off", booting: "Starting", on: "On" } as const;
export function BoatCard() {
  const auth = useStore((s) => s.auth.mode);
  const on = useStore(computersOn);
  const spend = useStore((s) => boatUsdToday(s));
  const idle = useStore((s) => s.settings.idleSleepSec);
  const signedIn = auth !== "none";
  return (
    <Card title="Computers">
      <Row
        stack
        title={
          <span className="boatname">
            <BoatMark />
            boat
          </span>
        }
        desc="Bots get real Linux machines with Chrome in your boat account. You pay boat directly."
      >
        {!signedIn && <BoatSignIn />}
        {signedIn && (
          <div className="pstat">
            <Dot on />
            {auth === "owner" ? "Owner dev account · local only" : "Signed in"}
          </div>
        )}
      </Row>
      {signedIn && (
        <>
          <Row
            title="In use today"
            desc={`${on} ${on === 1 ? "computer" : "computers"} on · ${usd(spend)} computer spend today`}
          />
          <Row
            title="Sleep idle computers after"
            desc="They wake when a bot needs them, in about 1 to 3 s."
          >
            <Pick
              label="Sleep idle computers after"
              value={String(idle)}
              onChange={(v) =>
                set((x) => ({ settings: { ...x.settings, idleSleepSec: Number(v) } }))
              }
              options={[
                ["60", "1 minute"],
                ["300", "5 minutes"],
                ["900", "15 minutes"],
              ]}
            />
          </Row>
          <Row
            title={auth === "owner" ? "Owner dev account" : "Your boat account"}
            desc={
              auth === "owner"
                ? "Local only: the dev server holds the key."
                : "Computers are created in it and billed by boat."
            }
          >
            <button
              className="btn quiet sm"
              onClick={() => {
                try {
                  localStorage.removeItem("tablins.owner");
                } catch {}
                signOut();
              }}
            >
              Sign out
            </button>
          </Row>
        </>
      )}
    </Card>
  );
}
// GitHub: the tablins GitHub App, acting as you, only in the repos you pick. Tokens stay in this browser (github.ts).
function GitHubCard() {
  const gh = useStore((s) => s.github);
  const cfg = useStore((s) => s.config?.github);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = (mode: "authorize" | "install") => {
    setErr("");
    setBusy(true);
    // Open the window inside the click (popup blockers), then point it at GitHub once the PKCE values are ready.
    const w = window.open("about:blank", "github-signin", "popup=yes,width=1000,height=760");
    void connectGithub(mode, setErr, w).finally(() => setBusy(false));
  };
  return (
    <Card title="Code">
      <Row
        stack
        title={
          <span className="boatname">
            <GitHubMark />
            GitHub
          </span>
        }
        desc="Bots clone your repos, push a branch and open a pull request, as you. Only in the repos you pick; you approve every push and pull request."
      >
        {!cfg && <small className="mut">Not switched on for this site yet</small>}
        {cfg && !gh && (
          <div className="fld" style={{ alignItems: "center" }}>
            <button className="btn pri" disabled={busy} onClick={() => go("install")}>
              {busy ? "Waiting for GitHub…" : "Connect GitHub"}
            </button>
            <button className="linkbtn" disabled={busy} onClick={() => go("authorize")}>
              Already installed? Sign in
            </button>
          </div>
        )}
        {gh && (
          <div className="pstat">
            <Dot on />
            Connected as @{gh.login}
          </div>
        )}
        {err && (
          <div className="err" role="alert">
            {err}
          </div>
        )}
      </Row>
      {gh && cfg && (
        <>
          <Row title="Repositories" desc="Add or remove the repos bots can see, on GitHub.">
            <a
              className="btn sm"
              href={`https://github.com/apps/${cfg.slug}/installations/new`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Choose repos <External />
            </a>
          </Row>
          <Row
            title="Your GitHub account"
            desc="Disconnecting deletes the login from this browser and revokes it on GitHub."
          >
            <ConfirmBtn
              label="Disconnect"
              confirm="Disconnect GitHub?"
              onConfirm={() => disconnectGithub()}
            />
          </Row>
        </>
      )}
    </Card>
  );
}

function Environments() {
  const linux = useStore((s) => s.linux.state);
  return (
    <>
      <Card title="This tab">
        <Row
          title={
            <span className="pstat tight">
              <Dot on={linux === "on"} />
              Linux in this page · {LINUX[linux]}
            </span>
          }
          desc="Where bots keep their files and run commands. It starts when needed and is saved in this browser."
        />
      </Card>
      <BoatCard />
      <GitHubCard />
    </>
  );
}

// ---- Permissions / General ------------------------------------------------------------------------------------------------------
// SAFETY: PERM_LABELS has exactly one entry per PermType, so its keys are PermTypes.
const PERM_TYPES = Object.keys(PERM_LABELS) as PermType[];
const PermModeChoice = z.enum(["allow", "ask", "block"]);
function Permissions() {
  const perms = useStore((s) => s.settings.perms);
  return (
    <Card title="What bots may do">
      {PERM_TYPES.map((p) => (
        <Row key={p} title={PERM_LABELS[p].label} desc={PERM_LABELS[p].hint}>
          <Pick
            label={PERM_LABELS[p].label}
            value={perms[p]}
            onChange={(v) => {
              const mode = PermModeChoice.safeParse(v).data;
              if (mode)
                set((x) => ({
                  settings: { ...x.settings, perms: { ...x.settings.perms, [p]: mode } },
                }));
            }}
            options={[
              ["allow", "Allow"],
              ["ask", "Ask first"],
              ["block", "Block"],
            ]}
          />
        </Row>
      ))}
    </Card>
  );
}
// ---- Memory ---------------------------------------------------------------------------------------------------------------------
const when = (at: number) =>
  new Date(at).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
/** One memory as an editable text (one "- fact" per line), saved when you leave the box, with its earlier versions to restore. */
function MemEditor({ scope, title, desc }: { scope: string; title: string; desc: string }) {
  const saved = useStore((s) => textOf(s.memory, scope));
  const history = useStore((s) => s.memory.history);
  const [v, setV] = useState(saved);
  useEffect(() => {
    setV(saved);
  }, [saved]); // a bot may change it while this is open
  const old = history
    .map((h, i) => ({ ...h, i }))
    .filter((h) => h.scope === scope)
    .reverse();
  const save = () => {
    if (v !== saved) set((s) => ({ memory: setText(s.memory, scope, v) }));
  };
  return (
    <div className="srow stack">
      <div className="st">
        <div className="stt">{title}</div>
        <div className="std">{desc}</div>
      </div>
      <div className="memed">
        <textarea
          className="in memta"
          rows={4}
          value={v}
          maxLength={MEM_CAP}
          aria-label={`${title} memory`}
          placeholder="Nothing remembered yet. One fact per line."
          onChange={(e) => setV(e.target.value)}
          onBlur={save}
        />
        <div className="memfoot">
          <small className="mut tn">
            {v.length.toLocaleString("en")} of {MEM_CAP.toLocaleString("en")} characters
          </small>
          {old.length > 0 && (
            <Pick
              label={`${title} history`}
              width={200}
              value=""
              onChange={(i) => {
                const h = history[Number(i)];
                if (h) set((s) => ({ memory: setText(s.memory, scope, h.text) }));
              }}
              options={[
                ["", `History (${old.length})`],
                ...old.map((h): [string, string] => [
                  String(h.i),
                  `${when(h.at)} · ${h.text.replace(/^- /, "").replace(/\s+/g, " ").slice(0, 28)}`,
                ]),
              ]}
            />
          )}
        </div>
      </div>
    </div>
  );
}
function MemorySection() {
  const bots = useBots();
  return (
    <>
      <section className="scard-w">
        <h2>Team memory</h2>
        <p className="sintro">
          Facts every bot sees. A bot adds to it with remember, or you write here. Restoring an old
          version keeps the current one in History too.
        </p>
        <div className="scard">
          <MemEditor
            scope={TEAM}
            title="Shared by the team"
            desc="Preferences and decisions for all bots."
          />
        </div>
      </section>
      <section className="scard-w">
        <h2>Each bot</h2>
        <p className="sintro">What one bot remembers across chats. Only that bot sees it.</p>
        <div className="scard">
          {bots.map((b) => (
            <MemEditor key={b} scope={b} title={b} desc="Kept across chats." />
          ))}
        </div>
      </section>
    </>
  );
}

// ---- Skills ---------------------------------------------------------------------------------------------------------------------
function Skills() {
  const skills = useStore((s) => s.skills);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const find = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setNote("");
    setFound(null);
    if (!input.trim()) return;
    setBusy(true);
    try {
      const f = await discover(input);
      setFound(f);
      setPick(
        new Set(
          f
            .filter((x) => !x.skip)
            .slice(0, Math.max(0, MAX_SKILLS - get().skills.length))
            .map((x) => x.path),
        ),
      ); // a big repo is not all ticked: only as many as still fit
    } catch (x: any) {
      setErr(String(x?.message ?? x));
    }
    setBusy(false);
  };
  const add = () => {
    const chosen = (found ?? [])
      .filter((f) => pick.has(f.path) && !f.skip)
      .map((f) => ({ name: f.name, description: f.description, body: f.body, source: f.source }));
    const r = install(get().skills, chosen);
    set({ skills: r.skills });
    setNote(
      `Installed ${chosen.length - r.dropped}.${r.dropped ? ` ${r.dropped} not added: the limit is ${MAX_SKILLS} skills.` : ""}`,
    );
    setFound(null);
    setInput("");
  };
  return (
    <>
      <Card
        title="Add skills"
        intro="A skill is a folder with a SKILL.md that tells bots how to do one kind of task. Paste a GitHub address; nothing is run, only the text is read."
      >
        <div className="srow stack">
          <form className="skform" onSubmit={find}>
            <input
              className="in"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label="Skill address"
              placeholder="owner/repo or a GitHub link"
              spellCheck={false}
            />
            <button className="btn pri" disabled={busy || !input.trim()}>
              {busy ? "Looking…" : "Find skills"}
            </button>
          </form>
          <small className="mut">
            Also works with an npx skills add line. Up to {MAX_SKILLS} skills, 30 KB each.
          </small>
          {err && (
            <div className="err" role="alert">
              {err}
            </div>
          )}
          {note && (
            <div className="okline" role="status">
              {note}
            </div>
          )}
          {found && (
            <div className="found" role="group" aria-label="Skills found">
              {found.map((f) => (
                <label key={f.path} className="fnd" data-off={!!f.skip}>
                  <input
                    type="checkbox"
                    disabled={!!f.skip}
                    checked={pick.has(f.path) && !f.skip}
                    onChange={(e) =>
                      setPick((p) => {
                        const n = new Set(p);
                        if (e.target.checked) n.add(f.path);
                        else n.delete(f.path);
                        return n;
                      })
                    }
                  />
                  <span>
                    <b>{f.name}</b>
                    <small>{f.skip ? f.skip : f.description || "No description."}</small>
                  </span>
                </label>
              ))}
              <div className="fndact">
                <button className="btn pri sm" disabled={![...pick].length} onClick={add}>
                  Install {pick.size ? pick.size : ""}
                </button>
                <button className="btn quiet sm" onClick={() => setFound(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </Card>
      <Card title={`Installed (${skills.length} of ${MAX_SKILLS})`}>
        {skills.length === 0 && (
          <Row
            title="No skills yet"
            desc="Every bot sees the list and loads a skill when a task fits it."
          />
        )}
        {skills.map((k) => (
          <Row
            key={k.name}
            title={k.name}
            desc={
              <>
                <span className="skd">{k.description || "No description."}</span>
                <span className="skfrom">{k.source}</span>
              </>
            }
          >
            <button
              className="btn quiet sm bad"
              onClick={() => set((s) => ({ skills: s.skills.filter((x) => x.name !== k.name) }))}
            >
              Remove
            </button>
          </Row>
        ))}
      </Card>
    </>
  );
}

function General() {
  const [th, setTh] = useState(theme());
  const [notif, setNotif] = useState(
    "Notification" in globalThis ? Notification.permission : "denied",
  );
  return (
    <>
      <Card title="This device">
        <Row title="Appearance" desc="Follow your system or pick one.">
          <Pick
            label="Appearance"
            value={th}
            onChange={(v) => {
              setTh(v);
              applyTheme(v);
            }}
            options={[
              ["system", "System"],
              ["light", "Light"],
              ["dark", "Dark"],
            ]}
          />
        </Row>
        <Row
          title="Notifications"
          desc={
            notif === "denied"
              ? "Blocked in your browser's site settings."
              : "A browser notification when a bot needs you and this tab is in the background."
          }
        >
          {notif === "denied" || notif === "granted" ? (
            <span className="pstat tight">
              <Dot on={notif === "granted"} />
              {notif === "granted" ? "On" : "Blocked"}
            </span>
          ) : (
            <button
              className="btn sm"
              onClick={async () => {
                await askNotifications();
                setNotif(Notification.permission);
              }}
            >
              Turn on
            </button>
          )}
        </Row>
      </Card>
      <Card title="Data">
        <Row
          title="Delete all history"
          desc="Chats, spend and settings in this browser. Your providers stay connected."
        >
          <ConfirmBtn
            label="Delete all history"
            confirm="Delete everything?"
            onConfirm={async () => {
              await resetAll();
              resetConversations();
            }}
          />
        </Row>
      </Card>
    </>
  );
}

// ---- the page -------------------------------------------------------------------------------------------------------------------
export function SettingsPage({
  section,
  onSection,
  onClose,
}: {
  section: SectionId;
  onSection: (s: SectionId) => void;
  onClose: () => void;
}) {
  // On a phone the nav is a scrolling row of pills: keep the current one in view.
  useEffect(() => {
    document
      .querySelector(".setnav [aria-current]")
      ?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [section]);
  return (
    <main className="main settings">
      <header className="hd">
        <button className="btn quiet sm backbtn" onClick={onClose}>
          <Back />
          Back to team
        </button>
        <b>Settings</b>
      </header>
      <div className="setw">
        <nav className="setnav" aria-label="Settings sections">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              aria-current={section === s.id ? "page" : undefined}
              onClick={() => onSection(s.id)}
            >
              {s.icon}
              <span>{s.label}</span>
            </button>
          ))}
        </nav>
        <div className="setbody">
          <div className="setcol" key={section}>
            {section === "models" && <Models />}
            {section === "environments" && <Environments />}
            {section === "permissions" && <Permissions />}
            {section === "memory" && <MemorySection />}
            {section === "skills" && <Skills />}
            {section === "general" && <General />}
          </div>
        </div>
      </div>
    </main>
  );
}
