/**
 * An input method over a selection. The browser replaces the selection in the
 * DOM first, and removes or joins elements React owns; React throws on the
 * next commit and the editor is gone. So compositionend has to put the DOM
 * back as it was, node for node, and edit the model as typing does.
 * Run: sh scripts/verify-compose-over-selection/run.sh
 */
import { EditorStore } from "../../src/editor/store";
import { toMarkdown } from "../../src/editor/model/serialize/toMarkdown";
import { ParentRenderData } from "../../src/editor/type";

/* eslint-disable no-console */
const rawLog = console.log.bind(console);
console.log = () => {};
console.time = () => {};
console.timeEnd = () => {};

let passes = 0;
let failures = 0;
const check = (name: string, cond: boolean, detail?: unknown) => {
    if (cond) {
        passes += 1;
    } else {
        failures += 1;
        rawLog(`✗ ${name}`, detail !== undefined ? JSON.stringify(detail) : "");
    }
};

const load = (md: string) => new EditorStore({ editable: true, initMd: md });

/** Top-level block types joined by "|", autofill EmptyP dropped. */
const types = (store: InstanceType<typeof EditorStore>) =>
    ((store.renderData_ as ParentRenderData).children_ || [])
        .map((c) => String(c.htmlType_))
        .filter((t) => t !== "EmptyP")
        .join("|");

const roundTrip = (name: string, md: string, shape?: string) => {
    const store = load(md);
    const out = toMarkdown(store.renderData_);
    check(`${name}: round trip`, out === md, { got: out, want: md });
    if (shape !== undefined) check(`${name}: shape`, types(store) === shape, { got: types(store), want: shape });
    return store;
};

import { EditorController } from "../../src/editor/controller/EditorController";

type Store = InstanceType<typeof EditorStore>;
const md = (s: Store) => s.toMarkdown();
const safe = (name: string, run: () => void) => {
    try {
        run();
    } catch (e) {
        check(`${name}: no throw`, false, String(e));
    }
};

// —— a small DOM: one element per model node, text in the leaves ——
const g = globalThis as any;
g.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
class El {
    nodeType = 1;
    parentElement: El | null = null;
    childNodes: (El | Txt)[] = [];
    constructor(public id: string | null = null) {}
    get textContent(): string {
        return this.childNodes.map((c) => c.textContent).join("");
    }
    get innerText() {
        return this.textContent;
    }
    replaceChildren(...nodes: (El | Txt)[]) {
        this.childNodes = nodes;
        for (const node of nodes) node.parentElement = this;
    }
    remove(node: El | Txt) {
        this.childNodes = this.childNodes.filter((c) => c !== node);
        node.parentElement = null;
    }
    closest(sel: string): El | null {
        if (sel.includes("data-render-id") && this.id) return this;
        return this.parentElement?.closest(sel) ?? null;
    }
    getAttribute = () => this.id;
    hasAttribute = () => false;
    querySelector = () => null;
    querySelectorAll = () => [];
}
class Txt {
    nodeType = 3;
    parentElement: El | null = null;
    childNodes = [];
    constructor(public textContent: string) {}
}
g.HTMLElement = El;
const texts = (n: El | Txt): Txt[] => (n instanceof Txt ? [n] : n.childNodes.flatMap(texts));
const nodes = (n: El | Txt): (El | Txt)[] => [n, ...(n as El).childNodes.flatMap(nodes)];
const mount = (n: any): El => {
    const el = new El(n.htmlProps_?.["data-render-id"] ? n.uuid_ : null);
    el.replaceChildren(...(n.children_ ? n.children_.map(mount) : n.text_ ? [new Txt(n.text_)] : []));
    return el;
};

type Point = [Txt, number];
const TEXT = "你好";
class Page {
    s: Store;
    root: El;
    c: any;
    constructor(input: string, mode: "markdown" | "rich" = "markdown") {
        this.s = new EditorStore({ editable: true, initMd: input, mode });
        this.root = mount(this.s.renderData_);
        this.root.id = null;
        this.c = new EditorController({ textAreaDom: this.root as any, editorStore: this.s });
    }
    /** Selects from before `first` to after `last`, a text node each. */
    select(first: string, last: string): [Point, Point] {
        const all = texts(this.root);
        const a = all.find((t) => t.textContent.includes(first))!;
        const b = all.findLast((t) => t.textContent.includes(last))!;
        const start: Point = [a, a.textContent.indexOf(first)];
        const end: Point = [b, b.textContent.lastIndexOf(last) + last.length];
        const upTo = (el: El, [node, offset]: Point) => {
            let out = "";
            for (const t of texts(el)) {
                if (t === node) return out + t.textContent.slice(0, offset);
                out += t.textContent;
            }
            return out;
        };
        const range = {
            collapsed: false,
            startContainer: start[0],
            startOffset: start[1],
            endContainer: end[0],
            endOffset: end[1],
            commonAncestorContainer: this.root,
            cloneRange: () => {
                let el = this.root;
                let text = "";
                return { selectNodeContents: (n: El) => (el = n), setEnd: (n: Txt, o: number) => (text = upTo(el, [n, o])), toString: () => text, commonAncestorContainer: this.root };
            },
        };
        g.document = { getSelection: () => ({ rangeCount: 1, isCollapsed: false, anchorNode: a, getRangeAt: () => range }) };
        const at = ([node]: Point) => node.parentElement!.closest("[data-render-id]")!;
        this.s.setCursorInfo_({ uuid: at(start).id!, offset: upTo(at(start), start).length }, { uuid: at(end).id!, offset: upTo(at(end), end).length });
        return [start, end];
    }
    /** What a browser does to the DOM: covered elements go, the last block joins the first. */
    private native([a, from]: Point, [b, to]: Point, text: string) {
        const all = texts(this.root);
        const [i, j] = [all.indexOf(a), all.indexOf(b)];
        const rest = b.textContent.slice(to);
        const blockOf = (t: Txt) => t.parentElement!.closest("[data-render-id]")!;
        const [first, last] = [blockOf(a), blockOf(b)];
        for (const t of all.slice(i + 1, j + 1)) t.parentElement!.parentElement!.remove(t.parentElement!);
        if (i === j) a.textContent = a.textContent.slice(0, from) + text + rest;
        else {
            a.textContent = a.textContent.slice(0, from) + text;
            // The start's element goes too when all of it was selected.
            if (from === 0) {
                const el = a.parentElement!;
                el.parentElement!.replaceChildren(...el.parentElement!.childNodes.filter((c) => c !== el), new Txt(text));
            }
            first.replaceChildren(...first.childNodes, new Txt(rest));
        }
        if (first !== last) last.parentElement!.remove(last);
        // Chrome, all of a code block's text: the inner element goes as well.
        else if (first.parentElement !== this.root && first.textContent === text) {
            first.parentElement!.replaceChildren(...first.parentElement!.childNodes.filter((c) => c !== first), new Txt(text));
        }
    }
    compose(ends: [Point, Point], text: string) {
        this.c.handleCompositionStart_();
        this.native(ends[0], ends[1], text);
        this.c.handleCompositionEnd_({ data: text, preventDefault() {} });
    }
    type(text: string) {
        this.c.handleBeforeInput_({ inputType: "insertText", data: text, preventDefault() {} });
    }
}

const LINE = "一段話很長，有 **粗體字** 也有 `程式碼` 結尾。";
const CASES: [string, string, string, string][] = [
    ["sentences", "第一句話很長，第二句也很長，第三句。", "第一句", "第三句。"],
    ["one word", LINE, "粗體", "粗體"],
    ["two formatted words", LINE, "體字", "程式"],
    ["formatted words, whole line", "**粗體** 和 `程式碼`", "粗體", "程式碼"],
    ["link and tag", "前 [連結](u) 和 **粗** 尾", "連", "粗"],
    ["heading", `## ${LINE}`, "一段", "結尾。"],
    ["from the heading's prefix", `## ${LINE}`, "## ", "程式碼"],
    ["list item", `- 前\n- ${LINE}\n- 後`, "一段", "結尾。"],
    ["checkbox item", `- [ ] ${LINE}\n- [x] 後`, "一段", "結尾。"],
    ["quote", `> ${LINE}\n\n後`, "一段", "結尾。"],
    ["table cell", `| 欄 | ${LINE} |\n| --- | --- |\n| c | d |`, "一段", "結尾。"],
    ["summary", `<details>\n<summary>${LINE}</summary>\n\n內文\n</details>`, "一段", "結尾。"],
    ["in details", `<details>\n<summary>標</summary>\n\n${LINE}\n\n後\n</details>`, "一段", "結尾。"],
    ["code block", "```js\nconst a = 1;\nlet b = 2;\n```", "const", "2;"],
    ["indented code", "    const a = 1;\n    let b = 2;", "const", "2;"],
    ["math block", "$$\nx + y\na = b\n$$", "x", "= b"],
    ["across blocks", `${LINE}\n\n後面 **一段**。`, "話很長", "後面"],
    ["across a list and a paragraph", "- 前項\n- 後項\n\n段落", "後", "段"],
];
for (const mode of ["markdown", "rich"] as const)
    for (const [where, input, first, last] of CASES)
        for (const text of [TEXT, ""]) {
            const id = `${mode}, ${where}, ${text ? "composed" : "cancelled"}`;
            safe(id, () => {
                const typed = new Page(input, mode);
                typed.select(first, last);
                typed.type(text);
                const p = new Page(input, mode);
                const ends = p.select(first, last);
                const [before, words] = [nodes(p.root), texts(p.root).map((t) => t.textContent)];
                p.compose(ends, text);
                const after = nodes(p.root);
                check(`${id}: every node back in place`, after.length === before.length && after.every((n, i) => n === before[i]), [before.length, after.length]);
                check(`${id}: their text back`, String(texts(p.root).map((t) => t.textContent)) === String(words), texts(p.root).map((t) => t.textContent));
                check(`${id}: as typed`, md(p.s) === md(typed.s) && md(p.s) !== input, [md(p.s), md(typed.s)]);
                check(`${id}: caret as typed`, p.s.startCursorInfo?.offset === typed.s.startCursorInfo?.offset && !p.s.endCursorInfo_, [p.s.startCursorInfo, typed.s.startCursorInfo]);
                check(`${id}: composition closed`, !p.s.duringComposition);
                p.s.undo();
                check(`${id}: one undo`, md(p.s) === load(input).toMarkdown(), md(p.s));
            });
        }
safe("select all", () => {
    const p = new Page(`${LINE}\n\n後面`);
    const ends = p.select("一段", "後面");
    const before = nodes(p.root);
    p.s.setSelectAll_();
    p.compose(ends, TEXT);
    check("select all: replaced", md(p.s) === TEXT, md(p.s));
    check("select all: every node back in place", nodes(p.root).every((n, i) => n === before[i]) && nodes(p.root).length === before.length);
});
safe("the editor root selected", () => {
    // Firefox's own select-all puts both ends on the root. The page around the
    // editor is not part of the snapshot: the host may render meanwhile.
    const p = new Page(LINE);
    const host = new El();
    const title = new Txt("title");
    host.replaceChildren(title, p.root);
    p.root.id = p.s.renderData_.uuid_;
    const ends = p.select("一段", "結尾。");
    const range = g.document.getSelection().getRangeAt(0);
    Object.assign(range, { startContainer: p.root, endContainer: p.root });
    const before = nodes(p.root);
    p.c.handleCompositionStart_();
    title.textContent = "new title";
    host.replaceChildren(title, p.root, new El());
    (p as any).native(ends[0], ends[1], TEXT);
    p.c.handleCompositionEnd_({ data: TEXT, preventDefault() {} });
    check("the editor root selected: the page keeps its text", title.textContent === "new title", title.textContent);
    check("the editor root selected: the page keeps its nodes", host.childNodes.length === 3, host.childNodes.length);
    check("the editor root selected: the editor's nodes back", nodes(p.root).length === before.length && nodes(p.root).every((n, i) => n === before[i]));
});
safe("read-only during the composition", () => {
    const p = new Page(LINE);
    const ends = p.select("一段", "結尾。");
    const before = nodes(p.root);
    p.c.handleCompositionStart_();
    (p as any).native(ends[0], ends[1], TEXT);
    p.s.setEditable(false);
    p.c.handleCompositionEnd_({ data: TEXT, preventDefault() {} });
    check("read-only during the composition: every node back in place", nodes(p.root).length === before.length && nodes(p.root).every((n, i) => n === before[i]));
    check("read-only during the composition: text unchanged", md(p.s) === LINE, md(p.s));
});
safe("typed just before", () => {
    // Typed text not in the model yet: the DOM and the offsets already count it.
    const p = new Page("一段話");
    const [t] = texts(p.root);
    t.textContent = "xy一段話";
    p.s.setPendingInput_({ uuid_: (p.root.childNodes[0] as El).id!, text_: "xy一段話", offset_: 2 });
    p.compose(p.select("一段", "一段"), TEXT);
    check("typed just before: kept", md(p.s) === `xy${TEXT}話`, md(p.s));
});

rawLog(`compose-over-selection: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
