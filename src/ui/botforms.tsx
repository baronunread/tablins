// Small dialogs for your own bots: create, rename, delete. One plain modal (focus goes in, Escape closes), no new dependency.
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MAX_CUSTOM, createBot, type BotTool } from "../store";
import { deleteBot, renameBot } from "../runtime";

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    box.current?.querySelector<HTMLElement>("textarea,input,button")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    addEventListener("keydown", key);
    return () => {
      removeEventListener("keydown", key);
      prev?.focus?.();
    };
  }, []);
  return createPortal(
    <div
      className="modal"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={box} className="mbox" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

const TOOLS: { id: BotTool; label: string; hint: string }[] = [
  {
    id: "computer",
    label: "Computer",
    hint: "Its own Linux computer with Chrome, to search and read the web. You approve it.",
  },
  {
    id: "github",
    label: "GitHub",
    hint: "Look at your repos, push a branch, open a pull request. You approve pushes.",
  },
  {
    id: "handoff",
    label: "Message teammates",
    hint: "Hand work to other bots and read their reply.",
  },
];

export function NewBotDialog({ onClose }: { onClose: () => void }) {
  const [job, setJob] = useState("");
  const [tools, setTools] = useState<Set<BotTool>>(new Set());
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    if (!job.trim()) return;
    if (createBot(job, [...tools])) {
      dispatchEvent(new Event("tablins:settings-close"));
      onClose();
    }
  };
  return (
    <Modal title="New bot" onClose={onClose}>
      <form className="mform" onSubmit={go}>
        <label className="mlab">
          What should it do?
          <textarea
            className="in mta"
            rows={4}
            required
            maxLength={1500}
            value={job}
            onChange={(e) => setJob(e.target.value)}
            placeholder="Write the weekly newsletter from my notes, in a friendly voice."
          />
        </label>
        <fieldset className="mtools">
          <legend>What can it use?</legend>
          {TOOLS.map((t) => (
            <label key={t.id} className="chk">
              <input
                type="checkbox"
                checked={tools.has(t.id)}
                onChange={(e) =>
                  setTools((p) => {
                    const n = new Set(p);
                    if (e.target.checked) n.add(t.id);
                    else n.delete(t.id);
                    return n;
                  })
                }
              />
              <span>
                <b>{t.label}</b>
                <small>{t.hint}</small>
              </span>
            </label>
          ))}
          <small className="mut">
            It can always read and write files in its own folder. It picks its own name from your
            first task, and you can rename it later. Up to {MAX_CUSTOM} extra bots.
          </small>
        </fieldset>
        <div className="mact">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn pri" disabled={!job.trim()}>
            Create bot
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function RenameDialog({ bot, onClose }: { bot: string; onClose: () => void }) {
  const [name, setName] = useState(bot);
  const [err, setErr] = useState("");
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const r = renameBot(bot, name);
    if (r) setErr(r);
    else onClose();
  };
  return (
    <Modal title="Rename bot" onClose={onClose}>
      <form className="mform" onSubmit={go}>
        <label className="mlab">
          Name
          <input
            className="in"
            value={name}
            maxLength={28}
            onChange={(e) => {
              setName(e.target.value);
              setErr("");
            }}
            onFocus={(e) => e.currentTarget.select()}
          />
        </label>
        {err && (
          <div className="err" role="alert">
            {err}
          </div>
        )}
        <div className="mact">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn pri" disabled={!name.trim()}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function DeleteDialog({ bot, onClose }: { bot: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`Delete ${bot}?`} onClose={onClose}>
      <div className="mform">
        <p className="mp">
          It stops, and its chat and memory are removed. Its computer, if it has one, is put to
          sleep but not deleted. Chief of Staff, Builder and Scout stay.
        </p>
        <div className="mact">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await deleteBot(bot);
              onClose();
            }}
          >
            Delete bot
          </button>
        </div>
      </div>
    </Modal>
  );
}
