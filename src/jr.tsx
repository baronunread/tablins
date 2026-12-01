// Generative UI: a json-render catalog on our own ui-sdk-based parts, and the show_ui tool.
// Gotchas from the spike: catalog.jsonSchema() has loose props and no `on`, so we add `on` by hand and put
// catalog.prompt() in the system prompt; the renderer needs all four providers and an error boundary.
import React from "react";
import { z } from "zod";
import { defineCatalog } from "@json-render/core";
import { schema } from "@json-render/react/schema";
import {
  defineRegistry,
  Renderer,
  StateProvider,
  ActionProvider,
  VisibilityProvider,
  ValidationProvider,
} from "@json-render/react";
import { Meter, MeterLabel, MeterValue, MeterTrack, MeterIndicator } from "@ui-sdk/react/meter";
import { Button } from "@ui-sdk/react/button";

// SAFETY: json-render's catalog generics reject a zod-built definition that the library itself accepts at runtime.
const catalog = defineCatalog(schema, {
  components: {
    Card: {
      props: z.object({ title: z.string() }),
      description: "A titled container; put other elements in children",
    },
    Text: { props: z.object({ text: z.string() }), description: "A short paragraph" },
    Table: {
      props: z.object({ columns: z.array(z.string()), rows: z.array(z.array(z.string())) }),
      description: "A simple table",
    },
    Meter: {
      props: z.object({
        label: z.string(),
        value: z.number(),
        max: z.number(),
        unit: z.string().nullable(),
      }),
      description: "A value within a range",
    },
    Button: {
      props: z.object({ label: z.string() }),
      description: "A button; wire its press event to an action via `on.press`",
    },
  },
  actions: {
    remember: {
      description: "Save a note to the team's shared notes",
      params: z.object({ what: z.string() }),
    },
  },
} as any);
export { catalog };

// Press once: the button then reads as done, so a second click cannot repeat the action.
function PressButton({ label, emit }: { label: string; emit: (e: string) => void }) {
  const [done, setDone] = React.useState(false);
  return (
    <Button
      className="btn sm"
      disabled={done}
      onClick={() => {
        if (done) return;
        setDone(true);
        emit("press");
      }}
    >
      {done ? "Saved" : label}
    </Button>
  );
}

const { registry } = defineRegistry(
  // SAFETY: same json-render generics gap as the catalog above; the registry keys mirror the catalog's components.
  catalog as any,
  // SAFETY: the component and action maps are keyed by the catalog's names, which the library's types cannot express.
  {
    components: {
      Card: ({ props, children }: any) => (
        <section className="jr-card">
          <h4>{props.title}</h4>
          {children}
        </section>
      ),
      Text: ({ props }: any) => <p className="jr-text">{props.text}</p>,
      Table: ({ props }: any) => (
        <div className="jr-scroll">
          <table className="jr-table">
            <thead>
              <tr>
                {(props.columns ?? []).map((c: string, i: number) => (
                  <th key={i}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(props.rows ?? []).map((r: string[], i: number) => (
                <tr key={i}>
                  {(r ?? []).map((c, j) => (
                    <td key={j}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ),
      Meter: ({ props }: any) => (
        <Meter value={props.value ?? 0} min={0} max={props.max ?? 100} className="jr-meter">
          <MeterLabel>{props.label}</MeterLabel>{" "}
          <MeterValue>
            {() => `${props.value ?? 0}${props.unit ? " " + props.unit : ""}`}
          </MeterValue>
          <MeterTrack className="track">
            <MeterIndicator className="ind" />
          </MeterTrack>
        </Meter>
      ),
      Button: ({ props, emit }: any) => <PressButton label={props.label} emit={emit} />,
    },
    actions: { remember: async () => {} },
  } as any,
);
export { registry };

// Partial specs arrive while the tool call's JSON is still streaming: drop children that haven't arrived yet.
type Json = z.infer<ReturnType<typeof z.json>>;
const SpecDoc = z.object({ root: z.string(), elements: z.record(z.string(), z.json()) });
const SpecElement = z
  .object({
    type: z.string(),
    props: z.record(z.string(), z.json()).nullish(),
    children: z.array(z.string()).nullish(),
  })
  .loose();

export function sanitize(spec: Json) {
  const doc = SpecDoc.safeParse(spec).data;
  if (!doc?.elements[doc.root]) return null;
  const els: Record<string, z.infer<typeof SpecElement>> = {};
  for (const [k, raw] of Object.entries(doc.elements)) {
    const e = SpecElement.safeParse(raw).data;
    if (!e) continue;
    els[k] = {
      ...e,
      props: e.props ?? {},
      children: (e.children ?? []).filter((c) => SpecElement.safeParse(doc.elements[c]).data?.type),
    };
  }
  return els[doc.root] ? { root: doc.root, elements: els } : null;
}

class Boundary extends React.Component<{ children: any }, { bad: boolean }> {
  state = { bad: false };
  static getDerivedStateFromError() {
    return { bad: true };
  }
  render() {
    return this.state.bad ? (
      <p className="jr-text mut">This card could not be drawn.</p>
    ) : (
      this.props.children
    );
  }
}

export function UI({
  spec,
  onAction,
}: {
  spec: any;
  onAction: (name: string, params: any) => void;
}) {
  const clean = sanitize(spec);
  if (!clean) return null;
  // SAFETY: clean is a sanitized json-render spec and registry is the one defineRegistry built for this catalog.
  const rendered = <Renderer spec={clean as any} registry={registry as any} />;
  return (
    <Boundary>
      <StateProvider initialState={{}}>
        <ActionProvider handlers={{ remember: (p: any) => onAction("remember", p) }}>
          <VisibilityProvider>
            <ValidationProvider>{rendered}</ValidationProvider>
          </VisibilityProvider>
        </ActionProvider>
      </StateProvider>
    </Boundary>
  );
}

function withEvents(sc: any) {
  const el = sc.properties.elements.additionalProperties;
  el.properties.on = { type: "object", additionalProperties: {} };
  return sc;
}
export const catalogPrompt = () => {
  // SAFETY: defineCatalog's result has prompt() returning a string, but its types hide it.
  return (catalog as any).prompt() as string;
};
export const showUiSchema = () => {
  // SAFETY: defineCatalog's result has jsonSchema(), but its types hide it.
  return withEvents((catalog as any).jsonSchema());
};
