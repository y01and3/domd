/**
 * Replacing text at the start of a list's first item keeps its bullet, number
 * or checkbox, as in every later item.
 * Run: sh scripts/verify-first-list-item/run.sh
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
    return new EditorController({ textAreaDom: { querySelector: () => ({}), childNodes: [] } as any, editorStore: s }) as any;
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

const compose = (s: Store, ends: Ends) => {
    const c = select(s, ends);
    c.handleCompositionStart_();
    c.handleCompositionEnd_({ data: "Z", preventDefault() {} });
};
const EDITS: [string, string, (s: Store, ends: Ends) => void][] = [
    ["typed", "Z", (s, ends) => type(s, ends)],
    ["composed", "Z", compose],
    ["deleted", "", (s, ends) => deleteRange(s, ends, "deleteContentForward")],
];
const item = (s: Store, text: string) => all(s.renderData_).find((n) => n.htmlType_ === "P" && toMarkdown(n) === text);
const LISTS: [string, string, string][] = [
    ["bullet", "- ", "\n- 四"],
    ["number", "1. ", "\n2. 四"],
    ["checkbox", "- [ ] ", "\n- [x] 四"],
    ["only item", "- ", ""],
    ["nested", "- 甲\n  - ", "\n  - 四"],
    ["in a quote", "> - ", "\n> - 四"],
];
for (const [where, before, after] of LISTS)
    for (const [how, text, edit] of EDITS)
        for (const [part, to] of [["a part", 2], ["all of it", 3]] as const) {
            const id = `${where}, ${part} ${how}`;
            safe(id, () => {
                const s = load(`${before}一二三${after}`);
                const p = item(s, "一二三");
                edit(s, [p, 0, p, to]);
                const want = before + text + "一二三".slice(to) + after;
                check(id, md(s) === want, { got: md(s), want });
                s.insertText("Y");
                const on = before + text + "Y" + "一二三".slice(to) + after;
                check(`${id}: type on`, md(s) === on, { got: md(s), want: on });
            });
        }

// —— unchanged: an end in another block, and the clipboard ——
for (const [how, text, edit] of EDITS)
    safe(`to the next item, ${how}`, () => {
        const s = load("- 一二三\n- 四五");
        edit(s, [item(s, "一二三"), 0, item(s, "四五"), 1]);
        check(`to the next item, ${how}`, md(s) === `${text}五`, md(s));
    });
for (const how of ["handleCopy_", "handleCut_"] as const)
    safe(how, () => {
        const s = load("- 一二三\n- 四");
        const p = item(s, "一二三");
        const got = clip(s, [p, 0, p, 2], how);
        check(`${how}: the marker is copied`, got === "- 一二", got);
        check(`${how}: text`, md(s) === (how === "handleCut_" ? "三\n- 四" : "- 一二三\n- 四"), md(s));
    });

rawLog(`first-list-item: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
