/**
 * format() beside characters of two UTF-16 units (emoji, `𠮷`): the marked
 * range is the selected one, and no character is cut in half.
 * Run: sh scripts/verify-format-emoji/run.sh
 *
 * Cursor offsets count UTF-16 units; a mark covers whole code points.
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

type Store = InstanceType<typeof EditorStore>;
type Mark = Parameters<Store["format"]>[0];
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
/** A U+E000 or half of a surrogate pair in the text. */
const broken = (text: string) =>
    text.includes("\uE000") || /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text);

/** Marks `sel` on and off through the store's own selection. */
const toggles = (input: string, sel: string, mark: Mark = "bold") => {
    const name = `${JSON.stringify(input)}, ${mark} on ${JSON.stringify(sel)}`;
    safe(name, () => {
        const [open, close] = { bold: ["**", "**"], italic: ["*", "*"], strike: ["~~", "~~"], highlight: ["==", "=="], underline: ["<u>", "</u>"] }[mark];
        const s = load(input);
        const node = () => find(s, "P");
        const from = toMarkdown(node()).indexOf(sel);
        s.setCursorInfo_({ uuid: node().uuid_, offset: from }, { uuid: node().uuid_, offset: from + sel.length });
        const selected = () => toMarkdown(node()).slice(s.startCursorInfo?.offset, s.endCursorInfo_?.offset ?? 0);
        check(`${name}: not active before`, s.formatState[mark].can && !s.formatState[mark].active, s.formatState[mark]);
        s.format(mark);
        check(`${name}: on`, md(s) === input.replace(sel, open + sel + close), md(s));
        check(`${name}: on, selected`, selected() === sel, [selected(), s.startCursorInfo, s.endCursorInfo_]);
        check(`${name}: active after`, s.formatState[mark].active, s.formatState[mark]);
        s.format(mark);
        check(`${name}: off`, md(s) === input, md(s));
        check(`${name}: off, selected`, selected() === sel, [selected(), s.startCursorInfo, s.endCursorInfo_]);
    });
};

const FAMILY = "👨‍👩‍👧";
// —— before the selection ——
for (const mark of ["bold", "italic", "strike", "highlight", "underline"] as Mark[]) toggles("😀 heading here", "heading", mark);
toggles("😀 heading here", "here");
toggles("𠮷野家 heading here", "heading");
toggles(`${FAMILY} heading here`, "heading");
toggles("🇹🇼 👍🏽 ❤️ heading here", "heading");
toggles("😀😀😀😀😀😀 a", "a");
toggles("a long first clause, 😀 a second one, and 😀 a third that runs on", "third");
toggles("😀 `co` heading", "heading");
toggles("😀 **bo** heading", "heading");
toggles("> 😀 heading here", "heading");
// —— in the selection, at its edges, after it ——
toggles("a 😀 b", "😀");
toggles("a 😀 b", "a 😀");
toggles("a 😀 b", "😀 b");
toggles("one 😀 two 𠮷 three", "😀 two 𠮷");
toggles(`a ${FAMILY} b`, FAMILY);
toggles(`a ${FAMILY} b c`, `${FAMILY} b`);
toggles("heading 😀", "heading");
toggles("😀", "😀");
toggles("😀😀", "😀😀");

// —— an offset in the middle of a pair takes the whole character ——
for (const [input, from, to, want] of [
    ["a😀b", 2, 4, "a**😀b**"],
    ["a😀b", 0, 2, "**a😀**b"],
    ["a😀b", 1, 2, "a**😀**b"],
    ["a😀b", 2, 3, "a**😀**b"],
    ["😀😀 x", 1, 3, "**😀😀** x"],
] as [string, number, number, string][]) {
    const name = `${JSON.stringify(input)} ${from}..${to}`;
    safe(name, () => {
        const s = load(input);
        const uuid = find(s, "P").uuid_;
        s.format("bold", [{ uuid, offset: from }, { uuid, offset: to }]);
        check(`${name}: text`, md(s) === want, md(s));
        check(`${name}: no half character`, !broken(md(s)), md(s));
    });
}

// —— the state of a caret after an emoji ——
safe("caret state", () => {
    const s = load("😀😀 **bold** plain");
    const uuid = find(s, "P").uuid_;
    const active = (offset: number) => {
        s.setCursorInfo_({ uuid, offset });
        return s.formatState.bold.active;
    };
    check("caret state: end of the bold word", active(11), s.formatState.bold);
    check("caret state: before the bold word", !active(5), s.formatState.bold);
});

rawLog(`format-emoji: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
