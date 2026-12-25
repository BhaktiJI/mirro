import * as Y from "yjs";
import Konva from "konva";
import { HocuspocusProvider } from "@hocuspocus/provider";

const doc = new Y.Doc();
const boardId = new URLSearchParams(location.search).get('board') || 'board-1'
const provider = new HocuspocusProvider({
  url: "ws://localhost:1234",
  name: boardId,
  document: doc,
  token: location.hash.slice(1),
  onAuthenticated: ({ scope }) => {
    if (scope !== "readonly") return;
    document.getElementById("bar")!.style.display = "none";
    layer.listening(false); // no selecting, dragging or editing
  },
});
 
const awareness = provider.awareness!;
const objects = doc.getMap<Y.Map<any>>("objects");

// Undo only my own changes
const LOCAL = "local";
const undo = new Y.UndoManager(objects, {
  trackedOrigins: new Set([LOCAL]),
  captureTimeout: 1e9,
});
const change = (fn: () => void) => doc.transact(fn, LOCAL);
const act = (fn: () => void) => {
  undo.stopCapturing();
  change(fn);
};

const stage = new Konva.Stage({
  container: "board",
  width: innerWidth,
  height: innerHeight,
  draggable: true,
});
const layer = new Konva.Layer();
const cursors = new Konva.Layer({ listening: false });
const tr = new Konva.Transformer({ rotateEnabled: false, flipEnabled: false });
layer.add(tr);
stage.add(layer, cursors);
const nodes = new Map<string, Konva.Group>();
let selected: string | null = null;
let linking = false;
let from: string | null = null;

function newObject(type: string, extra: Record<string, any>) {
  const o = new Y.Map<any>();
  const all = {
    type,
    pos: { x: 0, y: 0 },
    size: { w: 120, h: 120 },
    text: new Y.Text(),
    ...extra,
  };
  Object.entries(all).forEach(([k, v]) => o.set(k, v));
  objects.set(crypto.randomUUID(), o);
}

function add(type: string) {
  const p = stage
    .getAbsoluteTransform()
    .copy()
    .invert()
    .point({ x: innerWidth / 2, y: innerHeight / 2 });
  const size =
    type === "frame"
      ? { w: 400, h: 300 }
      : type === "text"
        ? { w: 160, h: 40 }
        : { w: 120, h: 120 };
  const start = { sticky: "Note", text: "Text", frame: "Frame" }[type] ?? "";
  const pos = {
    x: p.x - size.w / 2 + Math.random() * 60,
    y: p.y - size.h / 2 + Math.random() * 60,
  };
  act(() => newObject(type, { pos, size, text: new Y.Text(start) }));
}

function select(id: string | null) {
  selected = id;
  const o = id ? objects.get(id) : null;
  tr.nodes(o && o.get("type") !== "connector" ? [nodes.get(id!)!] : []);
}

function click(id: string) {
  if (!linking || objects.get(id)!.get("type") === "connector")
    return select(id);
  if (!from) {
    from = id;
    return select(id);
  }
  if (from !== id) {
    act(() => newObject("connector", { from, to: id }));
    linking = false;
    from = null;
  }
}

function editText(id: string) {
  const text = objects.get(id)!.get("text") as Y.Text;
  const old = text.toString();
  const next = prompt("Text", old);
  if (next === null) return;
  // change only the part that differs, so others' typing can merge
  let start = 0,
    end = 0;
  while (start < old.length && old[start] === next[start]) start++;
  while (
    end < old.length - start &&
    end < next.length - start &&
    old.at(-1 - end) === next.at(-1 - end)
  )
    end++;
  act(() => {
    text.delete(start, old.length - start - end);
    text.insert(start, next.slice(start, next.length - end));
  });
}

function create(id: string, type: string) {
  const g = new Konva.Group({ draggable: type !== "connector" });
  if (type === "connector") {
    g.add(
      new Konva.Arrow({
        points: [],
        stroke: "#333",
        fill: "#333",
        strokeWidth: 2,
        hitStrokeWidth: 15,
      }),
    );
  } else {
    const style = {
      sticky: { fill: "gold", stroke: "#333" },
      text: { fill: "rgba(0,0,0,0.001)" },
      frame: { fill: "rgba(0,0,0,0.03)", stroke: "#888", dash: [8, 4] },
    }[type] ?? { fill: "white", stroke: "#333" };
    g.add(
      type === "ellipse"
        ? new Konva.Ellipse({ ...style, radiusX: 1, radiusY: 1 })
        : new Konva.Rect(style),
    );
    g.add(
      new Konva.Text({
        align: "center",
        verticalAlign: type === "frame" ? "top" : "middle",
        padding: 8,
        fontSize: 16,
      }),
    );
    g.on("dblclick dbltap", () => editText(id));
    g.on("dragstart", () => undo.stopCapturing());
    g.on("dragmove", () =>
      change(() => objects.get(id)?.set("pos", g.position())),
    );
    g.on("transformend", () =>
      act(() => {
        const o = objects.get(id)!;
        const { w, h } = o.get("size");
        const size = {
          w: Math.max(30, w * g.scaleX()),
          h: Math.max(30, h * g.scaleY()),
        };
        g.scale({ x: 1, y: 1 });
        o.set("pos", g.position());
        o.set("size", size);
      }),
    );
  }
  g.on("click tap", () => click(id));
  layer.add(g);
  nodes.set(id, g);
  return g;
}

// Where the line from box a's centre towards box b leaves box a
function edge(a: Y.Map<any>, b: Y.Map<any>) {
  const c = (o: Y.Map<any>) => ({
    x: o.get("pos").x + o.get("size").w / 2,
    y: o.get("pos").y + o.get("size").h / 2,
  });
  const p = c(a),
    q = c(b),
    dx = q.x - p.x,
    dy = q.y - p.y;
  const t = Math.min(
    1,
    a.get("size").w / 2 / Math.abs(dx || 1),
    a.get("size").h / 2 / Math.abs(dy || 1),
  );
  return [p.x + dx * t, p.y + dy * t];
}

function render() {
  objects.forEach((o, id) => {
    const type = o.get("type");
    const g = nodes.get(id) ?? create(id, type);
    const [shape, label] = g.getChildren() as any[];
    const { x, y } = o.get("pos");
    const { w, h } = o.get("size");
    if (type === "connector") {
      const a = objects.get(o.get("from")),
        b = objects.get(o.get("to"));
      shape.points(
        a && b ? [...edge(a, b), ...edge(b, a)] : [x, y, x + w, y + h],
      );
      return;
    }
    g.position({ x, y });
    shape.setAttrs(
      type === "ellipse"
        ? { x: w / 2, y: h / 2, radiusX: w / 2, radiusY: h / 2 }
        : { width: w, height: h },
    );
    label.setAttrs({ width: w, height: h, text: o.get("text").toString() });
  });
  nodes.forEach((g, id) => {
    if (objects.has(id)) return;
    if (selected === id) select(null);
    g.destroy();
    nodes.delete(id);
  });
  // connectors go behind shapes, frames behind everything
  for (const type of ["connector", "frame"])
    objects.forEach((o, id) => {
      if (o.get("type") === type) nodes.get(id)!.moveToBottom();
    });
  tr.moveToTop();
  tr.forceUpdate();
}
objects.observeDeep(render);

// Live cursors and names
const color = `hsl(${Math.floor(Math.random() * 360)}, 70%, 45%)`;
awareness.setLocalStateField("user", {
  name: prompt("Your name") || "Guest",
  color,
});

function drawCursors() {
  cursors.destroyChildren();
  awareness.getStates().forEach((s: any, clientId: number) => {
    if (clientId === doc.clientID || !s.cursor || !s.user) return;
    const c = new Konva.Group({
      ...s.cursor,
      scaleX: 1 / stage.scaleX(),
      scaleY: 1 / stage.scaleY(),
    });
    c.add(new Konva.Circle({ radius: 5, fill: s.user.color }));
    c.add(
      new Konva.Text({
        x: 8,
        y: 4,
        text: s.user.name,
        fill: s.user.color,
        fontSize: 14,
      }),
    );
    cursors.add(c);
  });
}
awareness.on("change", drawCursors);
stage.container().addEventListener("pointermove", (e) => {
  stage.setPointersPositions(e);
  awareness.setLocalStateField("cursor", stage.getRelativePointerPosition());
});

stage.on("click tap", (e) => {
  if (e.target === stage) select(null);
});
stage.on("wheel", (e) => {
  e.evt.preventDefault();
  const old = stage.scaleX();
  const p = stage.getPointerPosition()!;
  const s = Math.min(
    4,
    Math.max(0.1, old * (e.evt.deltaY < 0 ? 1.1 : 1 / 1.1)),
  );
  stage.position({
    x: p.x - ((p.x - stage.x()) / old) * s,
    y: p.y - ((p.y - stage.y()) / old) * s,
  });
  stage.scale({ x: s, y: s });
  drawCursors();
});

for (const type of ["sticky", "rect", "ellipse", "text", "frame"])
  document.getElementById(type)!.onclick = () => add(type);
document.getElementById("connect")!.onclick = () => {
  linking = true;
  from = null;
};
document.getElementById("undo")!.onclick = () => undo.undo();
document.getElementById("redo")!.onclick = () => undo.redo();

window.onkeydown = (e) => {
  if (e.ctrlKey && e.key === "z") undo.undo();
  if (e.ctrlKey && e.key === "y") undo.redo();
  const id = selected;
  if (e.key === "Delete" && id)
    act(() => {
      objects.delete(id);
      objects.forEach((o, key) => {
        if (o.get("from") === id || o.get("to") === id) objects.delete(key);
      });
    });
};
