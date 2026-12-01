// Small shared controls: a select, a two-step confirm button, the white "Sign in with boat" button.
import React, { useEffect, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { get, set, useStore } from "../store";
import { makePkce, signInBoat, useOwnerDev, type Pkce } from "../auth";
import { Check, ChevronDown } from "./icons";

export const OPEN_SETTINGS = "tablins:settings";
export type SectionId = "models" | "environments" | "permissions" | "memory" | "skills" | "general";
export const openSettings = (section?: SectionId) =>
  dispatchEvent(new CustomEvent(OPEN_SETTINGS, { detail: section }));

/** A small right-aligned select for a handful of fixed options. */
export function Pick({
  value,
  onChange,
  options,
  label,
  width = 170,
}: {
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
  label: string;
  width?: number;
}) {
  return (
    <Select
      items={options.map(([v, l]) => ({ value: v, label: l }))}
      value={value}
      onValueChange={(v) => onChange(String(v))}
    >
      <SelectTrigger className="sel" aria-label={label} style={{ width }}>
        <SelectValue />
        <ChevronDown />
      </SelectTrigger>
      <SelectContent className="menu selc" sideOffset={4} align="end">
        {options.map(([v, l]) => (
          <SelectItem key={v} value={v} label={l}>
            <SelectItemText>{l}</SelectItemText>
            <SelectItemIndicator>
              <Check />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A quiet ghost button that asks once more before it acts: "Delete all history…" then "Delete all? Cancel / Delete". */
export function ConfirmBtn({
  label,
  confirm,
  onConfirm,
  busy,
}: {
  label: string;
  confirm: string;
  onConfirm: () => void | Promise<void>;
  busy?: boolean;
}) {
  const [ask, setAsk] = useState(false);
  if (!ask)
    return (
      <button className="btn quiet sm bad" onClick={() => setAsk(true)}>
        {label}…
      </button>
    );
  return (
    <span className="confirm" role="group" aria-label={confirm}>
      <span className="mut">{confirm}</span>
      <button className="btn sm" onClick={() => setAsk(false)}>
        Cancel
      </button>
      <button
        className="btn sm danger"
        disabled={busy}
        onClick={async () => {
          await onConfirm();
          setAsk(false);
        }}
      >
        {label}
      </button>
    </span>
  );
}

export const BoatMark = () => (
  <img className="boatmark" src="/brand/boat.svg" alt="" width="16" height="15" />
);

/** The one way to start Sign in with boat. White with the boat logo in either theme; disabled with a reason when the site has no client id. */
export function BoatSignIn({ ownerLink }: { ownerLink?: boolean }) {
  const cfg = useStore((s) => s.config);
  const [pkce, setPkce] = useState<Pkce | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    void makePkce().then(setPkce);
  }, []);
  const on = !!cfg?.clientId;
  return (
    <div className="boatin">
      <div className="boatrow">
        <button
          className="boatbtn"
          disabled={!on || !pkce}
          aria-describedby={on ? undefined : "boat-off"}
          onClick={() => {
            if (!pkce) return;
            setErr("");
            signInBoat(pkce, setErr);
            void makePkce().then(setPkce);
          }}
        >
          <BoatMark />
          Sign in with boat
        </button>
        {!on && (
          <small id="boat-off" className="mut">
            Not switched on for this site yet
          </small>
        )}
        {cfg?.ownerDev && ownerLink !== false && (
          <button
            className="btn sm"
            onClick={() => {
              try {
                localStorage.setItem("tablins.owner", "1");
              } catch {}
              useOwnerDev();
            }}
          >
            Use the owner dev account (local only)
          </button>
        )}
      </div>
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
    </div>
  );
}
