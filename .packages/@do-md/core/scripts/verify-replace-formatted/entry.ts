/**
 * Editing over a selection inside one formatted word: its symbols stay,
 * wherever the word stands in the block. A selection that reaches in from
 * outside leaves no symbol behind at the block's edge, and neither does
 * deleting, cutting or copying the whole text of a word that fills its block.
 * Run: sh scripts/verify-replace-formatted/run.sh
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
import { defaultInlineRules } from "../../src/data-parse/inline-rules";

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
const open = (input: string, mode: (typeof MODES)[number]) => new EditorStore({ editable: true, initMd: input, mode });
/** Tables are re-padded, so compare with what `want` serializes to. */
const same = (name: string, s: Store, want: string) =>
    check(name, md(s) === load(want).toMarkdown(), { got: md(s), want });
/** The last block of `kind` whose text holds `word`, and the word's offsets. */
const locate = (s: Store, word: string, kind = "P"): Ends => {
    const block = all(s.renderData_).filter((n) => n.htmlType_ === kind && toMarkdown(n).includes(word)).at(-1);
    const from = toMarkdown(block).lastIndexOf(word);
    return [block, from, block, from + word.length];
};

// —— the word `here` at the edge of its block, or filling it: every edit keeps its symbols ——
const MARKED: [string, string][] = [
    ["***", "***"],
    ["**", "**"],
    ["*", "*"],
    ["_", "_"],
    ["__", "__"],
    ["~~", "~~"],
    ["==", "=="],
    ["`", "`"],
    ["<u>", "</u>"],
    ["~~**", "**~~"],
    ["==_", "_=="],
    ["~~so **", "**~~"],
];
const BLOCKS: [string, string, string, string][] = [
    ["paragraph", "a ", "", "P"],
    ["whole paragraph", "", "", "P"],
    ["whole heading", "# ", "", "H1"],
    ["whole list item", "- x\n- ", "", "P"],
    ["whole first list item", "- ", "\n- x", "P"],
    ["whole quote", "> ", "", "P"],
    ["whole table cell", "| ", " | b |\n| - | - |\n| c | d |", "P"],
    ["start of a paragraph", "", " tail", "P"],
    ["start of a list item", "- ", " tail", "P"],
    ["start of a table cell", "| ", " tail | b |\n| - | - |\n| c | d |", "P"],
    ["heading", "# a ", "", "H1"],
    ["list item", "- x\n- a ", "", "P"],
    ["ordered item before another", "1. a ", "\n2. x", "P"],
    ["quote", "> a ", "", "P"],
    ["table cell", "| a ", " | b |\n| - | - |\n| c | d |", "P"],
    ["paragraph before another", "a ", "\n\nb", "P"],
    ["last line of a paragraph", "b\na ", "", "P"],
];
for (const mode of MODES)
    for (const [where, before, after, kind] of BLOCKS)
        for (const [on, off] of MARKED) {
            const word = "here";
            const doc = (text: string) => before + on + text + off + after;
            const id = `${mode}, ${where}, ${on}`;
            safe(id, () => {
                let s = open(doc(word), mode);
                const at = () => locate(s, word, kind);
                const from = at()[1];
                type(s, at());
                same(`${id}: type`, s, doc("Z"));
                check(`${id}: type, caret`, s.startCursorInfo?.offset === from + 1 && !s.endCursorInfo_, s.startCursorInfo);
                s.insertText("Y");
                same(`${id}: type on`, s, doc("ZY"));
                s.undo();
                s.undo();
                same(`${id}: undo`, s, doc(word));

                s = open(doc(word), mode);
                const [block, , , to] = at();
                deleteRange(s, [block, to - 2, block, to], "deleteWordBackward");
                same(`${id}: delete the end of the word`, s, doc(word.slice(0, -2)));

                s = open(doc(word), mode);
                // A word that fills its block is copied with its symbols: see below.
                if (!where.startsWith("whole")) check(`${id}: copy`, clip(s, at(), "handleCopy_") === word);
                const [cutBlock, , , cutTo] = at();
                check(`${id}: cut, clipboard`, clip(s, [cutBlock, cutTo - 2, cutBlock, cutTo], "handleCut_") === "re");
                same(`${id}: cut`, s, doc(word.slice(0, -2)));

                s = open(doc(word), mode);
                select(s, at());
                s.insertText("PP");
                same(`${id}: paste`, s, doc("PP"));
            });
        }

// —— the edits give the same text at the end, in the middle and at the start ——
for (const [on, off] of MARKED) {
    safe(`middle, ${on}`, () => {
        const edits: [string, (s: Store, ends: Ends) => void][] = [
            ["type", (s, ends) => type(s, ends)],
            ["delete", (s, ends) => deleteRange(s, ends, "deleteContentForward")],
            ["cut", (s, ends) => clip(s, ends, "handleCut_")],
        ];
        for (const [name, edit] of edits) {
            const got = [["a ", ""], ["a ", " tail"], ["", " tail"]].map(([lead, tail]) => {
                const s = load(lead + on + "here" + off + tail);
                edit(s, locate(s, "here"));
                return md(s).slice(lead.length).replace(tail, "");
            });
            check(`middle, ${on}: ${name} the same everywhere`, new Set(got).size === 1, got);
        }
    });
}

// —— the whole text of a word that fills its block: only typing keeps the symbols ——
const TAG = [{ open: "[[", close: "]]", parseInner: false, tagName: "span" }, ...defaultInlineRules];
const loadTag = (input: string, mode?: (typeof MODES)[number]) =>
    new EditorStore({ editable: true, initMd: input, mode, inlineRules: TAG });
for (const mode of MODES)
    for (const [where, before, after, kind] of [
        ["paragraph", "", "", "P"],
        ["paragraph before another", "", "\n\nb", "P"],
        ["list item", "- x\n- ", "", "P"],
        ["first list item", "- ", "\n- x", "P"],
        ["quote", "> ", "", "P"],
        ["table cell", "| ", " | b |\n| - | - |\n| c | d |", "P"],
        // A heading's body never lost its symbols: its start is not the block's.
        ["heading", "# ", "", "H1"],
    ])
        for (const [on, off] of [["**", "**"], ["__", "__"], ["==", "=="], ["`", "`"], ["[[", "]]"]]) {
            const doc = (text: string) => before + text + after;
            const left = kind === "H1" ? on + off : "";
            const taken = kind === "H1" ? "here" : on + "here" + off;
            const edits: [string, string, (s: Store, ends: Ends) => void][] = [
                ["type", on + "Z" + off, (s, ends) => type(s, ends)],
                ["empty replacement", left, (s, ends) => type(s, ends, "")],
                ["forward delete", left, (s, ends) => deleteRange(s, ends, "deleteContentForward")],
                ["word delete", left, (s, ends) => deleteRange(s, ends, "deleteWordBackward")],
                ["cut", left, (s, ends) => check(`${mode}, whole ${where}, ${on}: cut, clipboard`, clip(s, ends, "handleCut_") === taken)],
                ["copy", "", (s, ends) => check(`${mode}, whole ${where}, ${on}: copy, clipboard`, clip(s, ends, "handleCopy_") === taken)],
            ];
            for (const [name, want, edit] of edits) {
                const id = `${mode}, whole ${where}, ${on}: ${name}`;
                safe(id, () => {
                    const s = loadTag(doc(on + "here" + off), mode);
                    edit(s, locate(s, "here", kind));
                    if (name === "copy") return;
                    check(id, md(s) === loadTag(doc(want)).toMarkdown(), { got: md(s), want: doc(want) });
                    if (name === "type") return;
                    const reloaded = all(loadTag(md(s)).renderData_).map((n) => String(n.htmlType_));
                    check(`${id}: no rule on reload`, !reloaded.some((t) => t.startsWith("Hr")), [md(s), reloaded]);
                });
            }
        }
safe("whole paragraph, nested symbols", () => {
    const s = load("~~a **b**~~");
    const p = find(s, "P");
    check("whole paragraph, nested symbols: copy", clip(s, [p, 2, p, 9], "handleCopy_") === "~~a **b**~~");
    clip(s, [p, 2, p, 9], "handleCut_");
    same("whole paragraph, nested symbols: cut", s, "");
});

// —— a selection that reaches in from outside takes the symbols at the block's edge ——
const takes = (name: string, input: string, from: number, to: number, want: string, kind = "P") => {
    for (const mode of MODES)
        safe(`${mode}, ${name}`, () => {
            const s = open(input, mode);
            const block = find(s, kind);
            type(s, [block, from, block, to]);
            same(`${mode}, ${name}`, s, want);
        });
};
takes("from the block start to the word's end", "a **here**", 0, 8, "Z");
takes("from the plain text to the word's end", "ab **here**", 1, 9, "aZ");
takes("from the opening symbols to the word's end", "a **here**", 2, 8, "a Z");
takes("the construct with its symbols", "a **here**", 2, 10, "a Z");
takes("from the first word's text to the plain text", "**here** b", 2, 9, "Zb");
takes("from the first word to the last", "**ab** `cd`", 2, 10, "Z");
takes("the first word with its closing symbols", "**here** b", 2, 8, "Z b");
takes("the whole-block word with its symbols", "**here**", 0, 8, "Z");
takes("from another construct", "**ab** `cd`", 3, 10, "**aZ");
takes("in a heading", "# a **here**", 4, 10, "# a Z", "H1");
takes("inner symbols of a nested word", "a ~~**b**~~", 4, 9, "a ~~Z~~");
for (const mode of MODES) {
    const id = `${mode}, across blocks`;
    const two = (input: string, from: number, to: number, want: string) =>
        safe(id, () => {
            const s = open(input, mode);
            const [a, b] = all(s.renderData_).filter((n) => n.htmlType_ === "P");
            type(s, [a, from, b, to]);
            same(`${id}: ${JSON.stringify(input)} ${from}..${to}`, s, want);
        });
    two("one two\n\na **here**", 5, 8, "one tZ");
    // The start sits before the closing symbols: they stay in the first block.
    two("a **here**\n\nnext", 8, 2, "a **here**Zxt");
    two("**here** b\n\nnext", 2, 2, "Zxt");
}

// —— copying the text of a heading takes its prefix along ——
safe("copy a heading", () => {
    const s = load("# he b");
    const h = find(s, "H1");
    const got = clip(s, [h, 2, h, 4], "handleCopy_");
    check("copy a heading: prefix copied", got === "# he", got);
});
safe("offset 0 of a list's first item", () => {
    const s = load("- **he**\n- c");
    const p = find(s, "P");
    type(s, [p, 0, p, 4]);
    same("offset 0 of a list's first item", s, "- Z\n- c");
});

rawLog(`replace-formatted: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
