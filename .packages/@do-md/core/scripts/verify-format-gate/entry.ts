/**
 * format() on a range obeys formatState: where `can` is false (a code block, a
 * range of symbols only) nothing changes, on every path into it.
 * Run: sh scripts/verify-format-gate/run.sh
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
type Mark = Parameters<Store["format"]>[0];
const CM = "\uE000";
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
/** Selects [from, to) of a block, in the store and in the DOM. */
const select = (s: Store, block: any, from: number, to: number) => {
    const el = new FakeElement(block.uuid_, toMarkdown(block));
    const range = {
        collapsed: from === to,
        startContainer: el,
        startOffset: from,
        endContainer: el,
        endOffset: to,
        commonAncestorContainer: el,
        cloneRange: () => {
            let end = 0;
            return {
                selectNodeContents() {},
                setEnd: (_: unknown, offset: number) => (end = offset),
                toString: () => el.text.slice(0, end),
                commonAncestorContainer: el,
            };
        },
    };
    g.document = { getSelection: () => ({ rangeCount: 1, isCollapsed: false, anchorNode: el, getRangeAt: () => range }) };
    s.setCursorInfo_({ uuid: block.uuid_, offset: from }, { uuid: block.uuid_, offset: to });
};
const beforeInput = (s: Store, inputType: string) => {
    let prevented = false;
    const c = new EditorController({ textAreaDom: {} as any, editorStore: s });
    (c as any).handleBeforeInput_({ inputType, preventDefault: () => (prevented = true) });
    return prevented;
};

const MARKS: [Mark, string | null][] = [
    ["bold", "formatBold"],
    ["italic", "formatItalic"],
    ["strike", "formatStrikeThrough"],
    ["underline", "formatUnderline"],
    ["highlight", null],
];
/** Nothing may change on any path: tree, text, selection. */
const refused = (name: string, input: string, type: string, from: number, to: number) => {
    for (const [mark, inputType] of MARKS) {
        const paths: [string, (s: Store, uuid: string) => void][] = [
            ["own selection", (s) => s.format(mark)],
            ["given cursors", (s, uuid) => s.format(mark, [{ uuid, offset: from }, { uuid, offset: to }])],
        ];
        if (inputType) {
            paths.push(["beforeinput", (s) => check(`${name}, ${mark}: taken over`, beforeInput(s, inputType))]);
        }
        for (const [path, run] of paths) {
            const id = `${name}, ${mark}, ${path}`;
            safe(id, () => {
                const s = load(input);
                const block = find(s, type);
                check(`${id}: ${type} found`, !!block, types(s));
                select(s, block, from, to);
                const before = s.renderData_;
                check(`${id}: can is false`, !s.formatState[mark].can, s.formatState[mark]);
                run(s, block.uuid_);
                check(`${id}: text`, md(s) === input, md(s));
                check(`${id}: no CursorMarker`, !md(s).includes(CM), md(s));
                check(`${id}: tree untouched`, s.renderData_ === before);
                const ends = [s.startCursorInfo, s.endCursorInfo_].map((c) => c?.offset);
                check(`${id}: selection kept`, String(ends) === `${from},${to}`, ends);
            });
        }
    }
};

// —— code blocks ——
refused("part of a fence", "```\ncode here\n```", "PreCode", 0, 2);
refused("second line of a fence", "```js\nab\ncd ef\n```", "PreCode", 3, 5);
refused("whole fence", "```\nab\ncd\n```", "PreCode", 0, 5);
refused("fence in a quote", "> ```\n> code\n> ```", "PreCode", 1, 3);
refused("text with stars in a fence", "```\n**a** b\n```", "PreCode", 2, 3);

// —— no text in the range, or no room for the stars ——
refused("closing symbols", "a **b** c", "P", 5, 7);
refused("opening symbols", "a **b** c", "P", 2, 4);
refused("closing symbols, `_` elsewhere", "_a_ **b** c", "P", 7, 9);
safe("between star runs", () => {
    const s = load("**a** **b**");
    const p = find(s, "P");
    select(s, p, 0, 11);
    s.format("italic");
    check("between star runs: refused", md(s) === "**a** **b**" && !s.formatState.italic.can, md(s));
});

// —— where `can` is true the format is written, on every path ——
for (const [mark, inputType] of MARKS) {
    const [open, close] = { bold: ["**", "**"], italic: ["*", "*"], strike: ["~~", "~~"], highlight: ["==", "=="], underline: ["<u>", "</u>"] }[mark];
    safe(`${mark} beside a fence`, () => {
        const input = "```\ncode\n```\n\ntext here";
        const s = load(input);
        select(s, find(s, "P"), 5, 9);
        check(`${mark} beside a fence: can`, s.formatState[mark].can);
        if (inputType) beforeInput(s, inputType);
        else s.format(mark);
        check(`${mark} beside a fence: on`, md(s) === input.replace("here", `${open}here${close}`), md(s));
        s.format(mark);
        check(`${mark} beside a fence: off`, md(s) === input, md(s));
    });
}

rawLog(`format-gate: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
