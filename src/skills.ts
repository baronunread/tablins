// Agent Skills (a folder with a SKILL.md that starts with `name:` and `description:` in YAML frontmatter), installed from GitHub.
// Nothing is executed: an address (even an `npx skills add ...` line) is only parsed; we read SKILL.md over HTTPS and keep its text.
// The parts that need no network are pure, so they are tested.
import { z } from "zod";
import type { Skill } from "./store";

const RepoInfo = z.object({ default_branch: z.string().optional() });

export const MAX_SKILLS = 20;
export const MAX_SKILL_BYTES = 30 * 1024;
const API = "https://api.github.com",
  RAW = "https://raw.githubusercontent.com";

export type SkillSource = {
  owner: string;
  repo: string;
  branch?: string;
  path?: string;
  skill?: string;
}; // path: a skill folder; skill: a name to pick from the repo

/** Understand what the user typed: a folder URL, a repo URL, owner/repo, or an `npx skills add` line. Null when it is none of them. */
export function parseSkillInput(raw: string): SkillSource | null {
  let s = raw.trim().replace(/^["'`]|["'`]$/g, "");
  let skill: string | undefined;
  const add =
    /^(?:npx|bunx|pnpm dlx|npm exec)\s+(?:-y\s+)?skills(?:@\S+)?\s+(?:add|a|install|i)\s+(.+)$/i.exec(
      s,
    );
  if (add) {
    const parts = add[1]!.trim().split(/\s+/);
    const rest: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]!;
      const eq = /^(?:--skill|-s)=(.+)$/.exec(p);
      if (eq) skill = eq[1]!.replace(/^["']|["']$/g, "");
      else if (p === "--skill" || p === "-s")
        skill = (parts[++i] ?? "").replace(/^["']|["']$/g, "");
      else if (!p.startsWith("-")) rest.push(p);
    }
    s = (rest[0] ?? "").replace(/^["']|["']$/g, "");
    const at = /^([\w.-]+\/[\w.-]+)@([\w.-]+)$/.exec(s); // owner/repo@skill
    if (at) {
      s = at[1]!;
      skill ??= at[2];
    }
  }
  const ok = (v: string) => /^[\w.-]+$/.test(v) && v !== "." && v !== "..";
  let m =
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s?#]+)(?:\/(?:tree|blob)\/([^/\s?#]+)(?:\/([^\s?#]*))?)?\/?(?:[?#].*)?$/i.exec(
      s,
    );
  if (!m) m = /^([\w.-]+)\/([\w.-]+)()()$/.exec(s);
  if (!m) return null;
  const owner = m[1]!,
    repo = m[2]!.replace(/\.git$/, "");
  if (!ok(owner) || !ok(repo)) return null;
  const branch = m[3] ? decodeURIComponent(m[3]) : undefined;
  let path = (m[4] ?? "").replace(/^\/+|\/+$/g, "");
  if (/(^|\/)SKILL\.md$/i.test(path)) path = path.replace(/\/?SKILL\.md$/i, ""); // a link to the file itself means its folder
  if (path.split("/").some((p) => p === ".." || p === ".")) return null;
  const ref: SkillSource = { owner, repo };
  if (branch) ref.branch = branch;
  if (path) ref.path = path;
  if (skill) ref.skill = skill;
  return ref;
}

/** Split a SKILL.md into its frontmatter fields and its body. Null when there is no frontmatter with a name. */
export function parseSkill(md: string): { name: string; description: string; body: string } | null {
  const t = md.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(t);
  if (!m) return null;
  const f: Record<string, string> = {};
  const lines = m[1]!.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(lines[i]!);
    if (!kv) continue;
    let v = kv[2]!.trim();
    if (/^[>|][+-]?$/.test(v)) {
      // a block: the indented lines that follow
      const folded = v[0] === ">",
        parts: string[] = [];
      while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]!) || lines[i + 1] === ""))
        parts.push(lines[++i]!.trim());
      v = parts.join(folded ? " " : "\n").trim();
    } else if (v === "" && /^\s+\S/.test(lines[i + 1] ?? "")) {
      // a plain value continued on indented lines
      const parts: string[] = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]!)) parts.push(lines[++i]!.trim());
      v = parts.join(" ");
    } else if (/^"[\s\S]*"$|^'[\s\S]*'$/.test(v))
      v = v.slice(1, -1).replace(/\\"/g, '"').replace(/''/g, "'");
    f[kv[1]!.toLowerCase()] = v;
  }
  const name = (f.name ?? "").trim().slice(0, 64);
  if (!name) return null;
  return {
    name,
    description: (f.description ?? "").replace(/\s+/g, " ").trim(),
    body: t.slice(m[0].length).replace(/^\n+/, "").trimEnd(),
  };
}

export type Found = {
  path: string;
  name: string;
  description: string;
  body: string;
  source: string;
  skip?: string;
};
export class SkillError extends Error {}
const rawUrl = (s: SkillSource, branch: string, path: string) =>
  `${RAW}/${s.owner}/${s.repo}/${branch}/${path ? path + "/" : ""}SKILL.md`;
const sourceOf = (s: SkillSource, branch: string, path: string) =>
  `github.com/${s.owner}/${s.repo}${path ? "/" + path : ""}@${branch}`;

async function gh(url: string, what: string): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(url, { headers: { accept: "application/vnd.github+json" } });
  } catch {
    throw new SkillError("Could not reach GitHub. Check your connection.");
  }
  if (r.status === 403 || r.status === 429)
    throw new SkillError(
      "GitHub says too many requests from this browser (60 an hour without signing in). Try again later.",
    );
  if (r.status === 404)
    throw new SkillError(`Not found: ${what}. Check the address; private repos are not supported.`);
  if (!r.ok) throw new SkillError(`GitHub answered ${r.status} for ${what}.`);
  return r;
}
async function fetchSkill(s: SkillSource, branch: string, path: string): Promise<Found> {
  const r = await fetch(rawUrl(s, branch, path)).catch(() => null);
  const base = {
    path,
    name: path.split("/").pop() || s.repo,
    description: "",
    body: "",
    source: sourceOf(s, branch, path),
  };
  if (!r) return { ...base, skip: "Could not reach GitHub." };
  if (r.status === 404) return { ...base, skip: "No SKILL.md there." };
  if (r.status === 403 || r.status === 429)
    throw new SkillError("GitHub says too many requests from this browser. Try again later.");
  if (!r.ok) return { ...base, skip: `GitHub answered ${r.status}.` };
  const t = await r.text();
  if (new TextEncoder().encode(t).length > MAX_SKILL_BYTES)
    return { ...base, skip: "SKILL.md is bigger than 30 KB." };
  const p = parseSkill(t);
  if (!p) return { ...base, skip: "SKILL.md has no name in its frontmatter." };
  return { ...base, ...p };
}

/** Look up the skills an address points at: one folder, or every folder of a repo that holds a SKILL.md. */
export async function discover(input: string): Promise<Found[]> {
  const s = parseSkillInput(input);
  if (!s)
    throw new SkillError(
      "That is not a GitHub address. Try owner/repo or a github.com link to a skill folder.",
    );
  if (s.path !== undefined && !s.skill) {
    if (!s.branch)
      throw new SkillError(
        "Add the branch to the link: github.com/owner/repo/tree/main/path-to-skill.",
      );
    return [await fetchSkill(s, s.branch, s.path)];
  }
  const branch =
    s.branch ??
    String(
      RepoInfo.safeParse(
        await (await gh(`${API}/repos/${s.owner}/${s.repo}`, `${s.owner}/${s.repo}`)).json(),
      ).data?.default_branch ?? "main",
    );
  const tree: any = await (
    await gh(
      `${API}/repos/${s.owner}/${s.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      `${s.owner}/${s.repo} on ${branch}`,
    )
  ).json();
  let dirs: string[] = (tree.tree ?? [])
    .filter((e: any) => e.type === "blob" && /(^|\/)SKILL\.md$/.test(e.path))
    .map((e: any) => String(e.path).replace(/\/?SKILL\.md$/, ""));
  if (s.path) dirs = dirs.filter((d) => d === s.path || d.startsWith(s.path + "/"));
  if (s.skill) {
    // by folder name first: that needs no downloads
    const q = s.skill.toLowerCase(),
      byDir = dirs.filter((d) => d.split("/").pop()!.toLowerCase() === q);
    if (byDir.length) dirs = byDir;
  }
  if (!dirs.length) throw new SkillError("No skills found: no folder there has a SKILL.md.");
  const found: Found[] = [];
  for (const d of dirs.slice(0, 60)) found.push(await fetchSkill(s, branch, d));
  const out = s.skill
    ? found.filter(
        (f) =>
          f.name.toLowerCase() === s.skill!.toLowerCase() ||
          f.path.split("/").pop()!.toLowerCase() === s.skill!.toLowerCase(),
      )
    : found;
  if (!out.length) throw new SkillError(`No skill called "${s.skill}" in ${s.owner}/${s.repo}.`);
  return out;
}

/** What goes into every bot's prompt: the skills it can load. */
export function skillsBlock(skills: Skill[]): string {
  if (!skills.length) return "";
  return (
    "\n\nSkills you can load with load_skill {name} (load one when the task fits its description):\n" +
    skills
      .map((k) => `- ${k.name}: ${k.description.slice(0, 220) || "(no description)"}`)
      .join("\n")
  );
}
/** Add found skills to the installed ones: a skill with the same name is replaced; the total stops at the cap. */
type Installed = { skills: Skill[]; dropped: number };
export function install(have: Skill[], add: Skill[]): Installed {
  const byName = new Map(have.map((k) => [k.name.toLowerCase(), k]));
  let dropped = 0;
  for (const k of add) {
    if (!byName.has(k.name.toLowerCase()) && byName.size >= MAX_SKILLS) {
      dropped++;
      continue;
    }
    byName.set(k.name.toLowerCase(), k);
  }
  return { skills: [...byName.values()], dropped };
}
