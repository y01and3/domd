/**
 * Typing over or deleting text at the start of a heading keeps the `# `, as in
 * the middle of the heading; only a selection that reaches into it removes it.
 * Run: sh scripts/verify-heading-type-over/run.sh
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
const all = (n: any): any[] => [n, ...(n.children_ || []).flatMap(all)];
const find = (s: Store, type: string) => all(s.renderData_).find((n) => n.htmlType_ === type);
const safe = (name: string, run: () => void) => {
    try {
        run();
    } catch (e) {
        check(`${name}: no throw`, false, String(e));
    }
};

// Controller input through a minimal DOM: one element per block, holding its text.
const g = globalThis as any;
g.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
class FakeElement {
    nodeType = 1;
    parentElement = null;
    childNodes: any[];
    constructor(
        public uuid: string,
        public text: string,
    ) {
        this.childNodes = [{ nodeType: 3, textContent: text, childNodes: [] }];
    }
    closest(sel: string) {
        return sel.includes("data-render-id") ? this : null;
    }
    getAttribute() {
        return this.uuid;
    }
    hasAttribute() {
        return false;
    }
    querySelector() {
        return null;
    }
    querySelectorAll() {
        return [];
    }
}
g.HTMLElement = FakeElement;

type Ends = [any, number, any, number];
/** A DOM range over two block offsets. */
const rangeOf = ([a, from, b, to]: Ends) => {
    const start = new FakeElement(a.uuid_, toMarkdown(a));
    const end = a === b ? start : new FakeElement(b.uuid_, toMarkdown(b));
    return {
        collapsed: a === b && from === to,
        startContainer: start,
        startOffset: from,
        endContainer: end,
        endOffset: to,
        commonAncestorContainer: start,
        setStart() {},
        setEnd() {},
        cloneRange: () => {
            let el = start;
            let offset = 0;
            return {
                selectNodeContents: (node: FakeElement) => (el = node),
                setEnd: (_: unknown, value: number) => (offset = value),
                toString: () => el.text.slice(0, offset),
                commonAncestorContainer: start,
            };
        },
    };
};
/** Selects in the store and in the DOM, and returns a controller. */
const select = (s: Store, ends: Ends) => {
    const range = rangeOf(ends);
    g.document = {
        getSelection: () => ({ rangeCount: 1, isCollapsed: range.collapsed, anchorNode: null, getRangeAt: () => range }),
        createRange: () => range,
    };
    const [a, from, b, to] = ends;
    if (range.collapsed) s.setCursorInfo_({ uuid: a.uuid_, offset: from });
    else s.setCursorInfo_({ uuid: a.uuid_, offset: from }, { uuid: b.uuid_, offset: to });
    return new EditorController({ textAreaDom: { querySelector: () => ({}) } as any, editorStore: s }) as any;
};
const type = (s: Store, ends: Ends, text = "Z") =>
    select(s, ends).handleBeforeInput_({ inputType: "insertText", data: text, preventDefault() {} });
/** Word or character delete from a caret: the browser names the range. */
const deleteRange = (s: Store, [a, from, b, to]: Ends, inputType: string) => {
    const c = select(s, [a, from, a, from]);
    const range = rangeOf([a, from, b, to]);
    g.document.createRange = () => range;
    c.handleBeforeInput_({ inputType, preventDefault() {}, getTargetRanges: () => [range] });
};
/** Copy or cut; returns the clipboard text. */
const clip = (s: Store, ends: Ends, how: "handleCopy_" | "handleCut_") => {
    let out = "";
    const setData = (_: string, value: string) => (out = value);
    select(s, ends)[how]({ preventDefault() {}, clipboardData: { setData } });
    return out;
};

const MODES = ["markdown", "rich"] as const;
/** Runs `edit` over [from, to) of the first `type` block, offsets counting the prefix. */
const over = (name: string, input: string, kind: string, from: number, to: number, edit: (s: Store, ends: Ends) => void, want: string, shape?: string) => {
    for (const mode of MODES)
        safe(`${mode}, ${name}`, () => {
            const s = new EditorStore({ editable: true, initMd: input, mode });
            const block = find(s, kind);
            edit(s, [block, from, block, to]);
            check(`${mode}, ${name}`, md(s) === want, { got: md(s), want });
            check(`${mode}, ${name}: caret`, s.startCursorInfo?.uuid === find(s, shape ?? kind)?.uuid_ && !s.endCursorInfo_, [s.startCursorInfo, types(s)]);
            s.insertText("Y");
            const on = want.includes("Z") ? want.replace("Z", "ZY") : want.slice(0, from) + "Y" + want.slice(from);
            check(`${mode}, ${name}: type on`, md(s) === on, { got: md(s), want: on });
            s.undo();
            s.undo();
            check(`${mode}, ${name}: undo`, md(s) === input, md(s));
        });
};
const typed = (s: Store, ends: Ends) => type(s, ends);
const deleted = (s: Store, ends: Ends) => deleteRange(s, ends, "deleteContentForward");

for (let level = 1; level <= 6; level += 1) {
    const p = "#".repeat(level) + " ";
    const n = p.length;
    const h = `H${level}`;
    over(`${h}, first word`, `${p}he b`, h, n, n + 2, typed, `${p}Z b`);
    over(`${h}, whole text`, `${p}he b`, h, n, n + 4, typed, `${p}Z`);
    over(`${h}, first word deleted`, `${p}he b`, h, n, n + 2, deleted, `${p} b`);
    over(`${h}, first letter deleted`, `${p}he b`, h, n, n + 1, deleted, `${p}e b`);
    over(`${h}, whole text deleted`, `${p}he b`, h, n, n + 4, deleted, p);
    over(`${h}, with its prefix`, `${p}he b`, h, 0, n + 2, typed, "Z b", "P");
}
over("in a quote", "> # he b", "H1", 2, 4, typed, "> # Z b");
over("in a list item", "- # he b", "H1", 2, 4, typed, "- # Z b");
over("in an ordered item", "1. ## he b", "H2", 3, 5, typed, "1. ## Z b");
over("after a paragraph", "a\n\n# he b", "H1", 2, 4, typed, "a\n\n# Z b");
over("last word", "# he b", "H1", 5, 6, typed, "# he Z");
over("bold first word", "# **he** b", "H1", 4, 6, typed, "# **Z** b");
over("over the bold word with its symbols", "# **he** b", "H1", 2, 8, typed, "# Z b");
over("to the end of a bold last word", "# a **he**", "H1", 2, 8, typed, "# Z");
over("from inside the prefix", "## he b", "H2", 1, 5, typed, "#Z b", "P");

// —— an end in the next block ——
const across = (name: string, input: string, from: number, to: number, edit: (s: Store, ends: Ends) => void, want: string) =>
    safe(name, () => {
        const s = load(input);
        edit(s, [find(s, "H1"), from, find(s, "P"), to]);
        check(name, md(s) === want, { got: md(s), want });
    });
across("typed into the next block", "# he\n\nnext", 2, 2, typed, "# Zxt");
across("deleted into the next block", "# he\n\nnext", 2, 2, deleted, "# xt");
across("the whole heading into the next block", "# he\n\nnext", 0, 2, typed, "Zxt");
across("from a bold last word", "# **he**\n\nnext", 6, 2, typed, "# **he**Zxt");

// —— Delete in an empty heading: the next block takes its place ——
// The range ends at the next block's start (Chromium) or at its text (Firefox).
for (const [next, kind, ends] of [["# next", "H1", [0, 2]], ["## next", "H2", [0, 3]], ["next", "P", [0]]] as const)
    for (const [end, gap] of ends.flatMap((end) => ["\n\n", "\n"].map((gap) => [end, gap] as const))) {
        const name = `empty heading, ${JSON.stringify(gap + next)}, to ${end}`;
        safe(name, () => {
            const s = load(`# ${gap}${next}`);
            const [heading, after] = [find(s, "H1"), all(s.renderData_).filter((n) => n.htmlType_ === kind).at(-1)];
            deleted(s, [heading, 2, after, end]);
            check(name, md(s) === next, { got: md(s), want: next });
        });
    }
safe("empty heading, range inside it", () => {
    // Rich mode, Chromium: a range over hidden DOM only, both ends at one offset.
    const s = load("# \n\n# next");
    const h = find(s, "H1");
    const c = select(s, [h, 2, h, 2]);
    const range = { ...rangeOf([h, 2, h, 2]), collapsed: false };
    g.document.createRange = () => range;
    c.handleBeforeInput_({ inputType: "deleteContentForward", preventDefault() {}, getTargetRanges: () => [range] });
    check("empty heading, range inside it: text", md(s) === "# \n\n# next", md(s));
});

// —— the clipboard still takes the prefix along ——
safe("copy", () => {
    const s = load("# he b");
    const h = find(s, "H1");
    const got = clip(s, [h, 2, h, 4], "handleCopy_");
    check("copy: prefix copied", got === "# he", got);
});
safe("cut", () => {
    const s = load("# he b");
    const h = find(s, "H1");
    const got = clip(s, [h, 2, h, 4], "handleCut_");
    check("cut: prefix copied", got === "# he", got);
    check("cut: nothing of it left", md(s) === " b", md(s));
});

rawLog(`heading-type-over: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
