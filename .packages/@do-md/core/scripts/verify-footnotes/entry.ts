/**
 * Footnote definition blocks: byte-exact round trip, shape and edits.
 * Run: sh scripts/verify-footnotes/run.sh
 *
 * `[^label]: body` is one FootnoteDef block shaped like a heading
 * (MdSymbol + Plain body). Lines indented by 4 spaces or a tab continue it;
 * a lazy line ends it. The `[^x]` reference is not a kernel rule.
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
const md = (s: Store) => toMarkdown(s.renderData_);
const all = (n: any): any[] => [n, ...(n.children_ || []).flatMap(all)];
const find = (s: Store, type: string) => all(s.renderData_).find((n) => n.htmlType_ === type);
const count = (s: Store, type: string) => all(s.renderData_).filter((n) => n.htmlType_ === type).length;
const leaves = (n: any) => (n?.children_ || []).map((c: any) => `${c.htmlType_}:${c.text_ ?? ""}`);
/** Type, label and text of a subtree; ids left out. */
const sig = (n: any): string =>
    !n
        ? "none"
        : `${n.htmlType_}` +
          `${n.htmlProps_?.["data-footnote-label"] ? "{" + n.htmlProps_["data-footnote-label"] + "}" : ""}` +
          (n.text_ !== undefined ? `(${JSON.stringify(n.text_)})` : "") +
          (n.children_ ? `[${n.children_.map(sig).join(",")}]` : "");

// —— parse matrix ——
roundTrip("single", "[^1]: 這是註腳內容。", "FootnoteDef");
roundTrip("after reference", "註腳[^1]。\n\n[^1]: 這是註腳內容。", "P|LineBrBr|FootnoteDef");
roundTrip("tight after paragraph", "段落\n[^1]: x", "P|LineBr|FootnoteDef");
roundTrip("two definitions", "[^1]: a\n[^2]: b", "FootnoteDef|LineBr|FootnoteDef");
roundTrip("blank line between", "[^1]: a\n\n[^2]: b", "FootnoteDef|LineBrBr|FootnoteDef");
roundTrip("indented continuation", "[^1]: a\n    more", "FootnoteDef");
roundTrip("tab continuation", "[^1]: a\n\tmore", "FootnoteDef");
roundTrip("two continuation lines", "[^1]: a\n    b\n    c", "FootnoteDef");
roundTrip("continuation then block", "[^1]: a\n    more\n\nnext", "FootnoteDef|LineBrBr|P");
roundTrip("lazy line ends it", "[^1]: x\n段落", "FootnoteDef|LineBr|P");
roundTrip("continuation, then lazy line", "[^1]: a\n    b\nlazy", "FootnoteDef|LineBr|P");
roundTrip("blank line ends it", "[^1]: a\n\n    code", "FootnoteDef|LineBrBr|Pre");
for (const [name, input, shape] of [
    ["in blockquote", "> [^1]: x", "Blockquote"],
    ["in list item", "- [^1]: x", "Ul"],
]) {
    const s = roundTrip(name, input, shape);
    check(`${name}: FootnoteDef inside`, count(s, "FootnoteDef") === 1, sig(s.renderData_));
}
roundTrip("empty body", "[^1]:", "FootnoteDef");
roundTrip("empty body, trailing space", "[^1]: ", "FootnoteDef");
roundTrip("after heading", "# h\n[^1]: x", "H1|LineBr|FootnoteDef");
roundTrip("before heading", "[^1]: x\n# h", "FootnoteDef|LineBr|H1");
roundTrip("inline body", "[^1]: **b** and `c`", "FootnoteDef");
roundTrip("unicode label", "[^註]: x", "FootnoteDef");
roundTrip("no space after colon", "[^1]:x", "P");
roundTrip("reference line", "[^1] x", "P");
roundTrip("label with a space", "[^a b]: x", "P");
roundTrip("empty label", "[^]: x", "P");
roundTrip("after paragraph, label with a space", "a\n[^a b]: x", "P");
roundTrip("after paragraph, no space", "a\n[^1]:x", "P");
roundTrip("reference after paragraph", "a\n[^1] x", "P");

// An edit leaves a caret marker in the text it reparses; it must not change the block.
const delRange = (name: string, input: string, find_: (s: Store) => any, from: number, to: number, want: string, shape: string) => {
    const s = load(input);
    const node = find_(s);
    if (!node) {
        check(`${name}: block found`, false, types(s));
        return;
    }
    s.chainProduceParsedData_((chain) => {
        chain.replaceSelect_([{ uuid: node.uuid_, offset: from }, { uuid: node.uuid_, offset: to }], "");
    });
    check(`${name}: text`, md(s) === want, { got: md(s), want });
    check(`${name}: shape`, types(s) === shape, { got: types(s), want: shape });
    return s;
};
delRange("caret at the block start", "y[^1]: x", (s) => find(s, "P"), 0, 1, "[^1]: x", "FootnoteDef");
delRange("caret at a line start", "a\ny[^1]: x", (s) => find(s, "P"), 2, 3, "a\n[^1]: x", "P|LineBr|FootnoteDef");
// The same text must give the same blocks whether loaded or reached by an edit.
delRange("caret between [ and ^: deleted letter", "[a^1]: x", (s) => find(s, "P"), 1, 2, "[^1]: x", "FootnoteDef");
{
    const s = load("^1]: x");
    s.insertText("[", { uuid: find(s, "P")?.uuid_, offset: 0 });
    check("caret between [ and ^: typed [: text", md(s) === "[^1]: x", md(s));
    check("caret between [ and ^: typed [: shape", types(s) === "FootnoteDef", types(s));
}
{
    const s = load("[^1]: x");
    s.insertText("2", { uuid: find(s, "FootnoteDef")?.uuid_, offset: 3 });
    check("caret in the label: text", md(s) === "[^12]: x", md(s));
    check("caret in the label: shape", types(s) === "FootnoteDef", types(s));
    check("caret in the label: label prop", find(s, "FootnoteDef")?.htmlProps_?.["data-footnote-label"] === "12", find(s, "FootnoteDef")?.htmlProps_);
}

// A prefix with an empty first line body, then a continuation: must parse, not throw.
const safe = (name: string, run: () => void) => {
    try {
        run();
    } catch (e) {
        check(`${name}: no throw`, false, String(e));
    }
};
safe("empty first line, continuation", () => roundTrip("empty first line, continuation", "[^1]:\n    more", "FootnoteDef"));
safe("empty first line, tab continuation", () => roundTrip("empty first line, tab continuation", "[^1]:\n\tmore", "FootnoteDef"));
safe("empty first line after paragraph", () => roundTrip("empty first line after paragraph", "段落\n[^1]:\n    more", "P|LineBr|FootnoteDef"));
safe("empty first line in blockquote", () => roundTrip("empty first line in blockquote", "> [^1]:\n>     more", "Blockquote"));
safe("empty first line, typed", () => {
    const s = load("[^1]:");
    s.insertText("\n    m", { uuid: find(s, "FootnoteDef")?.uuid_, offset: 5 });
    check("empty first line, typed: text", md(s) === "[^1]:\n    m", md(s));
    check("empty first line, typed: shape", types(s) === "FootnoteDef", types(s));
});

// —— the block's shape ——
{
    const s = load("[^1]: a\n    more");
    const f = find(s, "FootnoteDef");
    check("shape: label prop", f?.htmlProps_?.["data-footnote-label"] === "1", f?.htmlProps_);
    check("shape: render id prop", !!f && f.htmlProps_?.["data-render-id"] === f.uuid_, f?.htmlProps_);
    const want = ["MdSymbol:[^1]: ", "Plain:"];
    const got = leaves(f);
    check("shape: symbol then body", JSON.stringify(got) === JSON.stringify(want), { got, want });
    const plain = f?.children_?.[1];
    const body = (plain?.children_ || []).map((c: any) => c.text_).join("");
    check("shape: body keeps the continuation", body === "a\n    more", body);
    check("shape: no Pre", count(s, "Pre") === 0, sig(s.renderData_));
    // The body's text leaves are split like a paragraph's (finer edit granularity).
    const pLeaves = leaves(find(load("a\n    more"), "P")).join();
    check("shape: body split like a paragraph", leaves(plain).join() === pLeaves && leaves(plain).length === 2, {
        got: leaves(plain),
        want: pLeaves,
    });
    const e = find(load("[^7]:"), "FootnoteDef");
    check("shape: empty body is a Br", e?.children_?.[1]?.htmlType_ === "Br", e && sig(e));
}

// —— edits ——
const bodyOffset = (prefix: string, n: number) => prefix.length + n;
{
    const s = load("[^1]: abc");
    const before = find(s, "FootnoteDef")?.uuid_;
    check("type in body: FootnoteDef found", !!before, types(s));
    s.insertText("x", { uuid: before, offset: bodyOffset("[^1]: ", 2) });
    check("type in body: text", md(s) === "[^1]: abxc", md(s));
    check("type in body: shape", types(s) === "FootnoteDef", types(s));
    check("type in body: keeps the block uuid", find(s, "FootnoteDef")?.uuid_ === before, {
        before,
        after: find(s, "FootnoteDef")?.uuid_,
    });
    s.insertText("y");
    check("type in body: caret follows", md(s) === "[^1]: abxyc", md(s));
}
{
    const s = load("[^1]: ab");
    const id = find(s, "FootnoteDef")?.uuid_;
    s.insertText("\n\n", { uuid: id, offset: bodyOffset("[^1]: ", 1) });
    check("blank line mid-body: applied", md(s) !== "[^1]: ab", md(s));
    check("blank line mid-body: text", md(s) === "[^1]: a\n\nb", md(s));
    check("blank line mid-body: shape", types(s) === "FootnoteDef|LineBrBr|P", types(s));
}
{
    const s = load("x");
    const p = find(s, "P");
    check("prefix typed: P found", !!p, types(s));
    s.insertText("[^1]: ", { uuid: p?.uuid_, offset: 0 });
    check("prefix typed: text", md(s) === "[^1]: x", md(s));
    check("prefix typed: shape", types(s) === "FootnoteDef", types(s));
}
{
    const s = load("[^1]: x");
    const id = find(s, "FootnoteDef")?.uuid_;
    s.insertText("a", { uuid: id, offset: 1 });
    check("typing into the prefix: text", md(s) === "[a^1]: x", md(s));
    check("typing into the prefix: back to a paragraph", types(s) === "P", types(s));
}
{
    const s = load("para\nline");
    const p = find(s, "P");
    check("prefix on a lazy line: P found", !!p, types(s));
    s.insertText("[^1]: ", { uuid: p?.uuid_, offset: 5 });
    check("prefix on a lazy line: text", md(s) === "para\n[^1]: line", md(s));
    check("prefix on a lazy line: shape", types(s) === "P|LineBr|FootnoteDef", types(s));
}

// —— format(): the prefix stays, only the selection is marked ——
const fmt = (name: string, input: string, mark: "bold" | "italic" | "strike", from: number, to: number, want: string) =>
    safe(name, () => {
        const s = load(input);
        const uuid = find(s, "FootnoteDef")?.uuid_;
        check(`${name}: FootnoteDef found`, !!uuid, types(s));
        s.format(mark, [{ uuid, offset: from }, { uuid, offset: to }]);
        check(`${name}: text`, md(s) === want, { got: md(s), want });
        check(`${name}: still a FootnoteDef`, count(s, "FootnoteDef") === 1, types(s));
    });
fmt("bold a word", "[^1]: note body", "bold", 6, 10, "[^1]: **note** body");
fmt("italic a word", "[^1]: note body", "italic", 11, 15, "[^1]: note *body*");
fmt("bold off", "[^1]: **note** body", "bold", 8, 12, "[^1]: note body");
fmt("strike the whole body", "[^1]: note body", "strike", 6, 15, "[^1]: ~~note body~~");
fmt("bold from the block start", "[^1]: note body", "bold", 0, 10, "[^1]: **note** body");
fmt("bold in a quote", "> [^1]: note body", "bold", 6, 10, "> [^1]: **note** body");
fmt("bold in a list item", "- [^1]: note body", "bold", 6, 10, "- [^1]: **note** body");
fmt("bold beside a continuation", "[^1]: note\n    more", "bold", 6, 10, "[^1]: **note**\n    more");
/** Toggles over the store's own selection, as repeated Ctrl+B does. */
const again = (name: string, input: string, type: string, sel: string) =>
    safe(name, () => {
        const s = load(input);
        const at = (text: string) => text.indexOf(sel);
        const node = () => find(s, type);
        const from = at(toMarkdown(node()));
        s.setCursorInfo_({ uuid: node().uuid_, offset: from }, { uuid: node().uuid_, offset: from + sel.length });
        /** The selected text; "" for a caret. */
        const selected = () => {
            const [a, b] = [s.startCursorInfo, s.endCursorInfo_];
            return b && a?.uuid === node().uuid_ && b.uuid === a.uuid ? toMarkdown(node()).slice(a.offset, b.offset) : "";
        };
        s.format("bold");
        check(`${name}: bold`, md(s) === input.replace(sel, `**${sel}**`), md(s));
        check(`${name}: same word selected`, selected() === sel, [selected(), s.startCursorInfo, s.endCursorInfo_]);
        check(`${name}: can toggle off`, s.formatState.bold.active && s.formatState.bold.can, s.formatState.bold);
        s.format("bold");
        check(`${name}: bold twice`, md(s) === input, md(s));
        check(`${name}: same word after the second`, selected() === sel, [selected(), s.startCursorInfo, s.endCursorInfo_]);
        s.format("bold");
        s.format("italic");
        check(`${name}: bold then italic`, md(s) === input.replace(sel, `***${sel}***`), md(s));
        check(`${name}: no CursorMarker`, !md(s).includes("\uE000"));
        s.insertText("X");
        check(`${name}: typing replaces it`, md(s).replaceAll("*", "") === input.replace(sel, "X"), md(s));
    });
again("format again", "[^1]: note body", "FootnoteDef", "note");
again("format again, in a quote", "> [^1]: note body", "FootnoteDef", "body");
again("format again, on a continuation", "[^1]: note\n    more", "FootnoteDef", "more");
safe("format undo", () => {
    const s = load("[^1]: note body");
    const uuid = find(s, "FootnoteDef")?.uuid_;
    s.format("bold", [{ uuid, offset: 6 }, { uuid, offset: 10 }]);
    check("format undo: formatted first", md(s) === "[^1]: **note** body", md(s));
    s.undo();
    check("format undo: text back", md(s) === "[^1]: note body", md(s));
});

// —— typing over or deleting text right after the label keeps the label ——
class FakeElement {
    nodeType = 1;
    parentElement = null;
    childNodes: any[] = [];
    constructor(
        public uuid: string,
        public text: string,
    ) {
        this.childNodes = [{ nodeType: 3, textContent: text, childNodes: [] }];
    }
    closest = (sel: string) => (sel.includes("data-render-id") ? this : null);
    getAttribute = () => this.uuid;
    hasAttribute = () => false;
    querySelector = () => null;
    querySelectorAll = () => [];
}
/** One edit through the controller; the selection runs from the note's `from` to `to` of `last`. */
const over = (name: string, input: string, from: number, to: number, inputType: "insertText" | "deleteContentForward", want: string, last = "FootnoteDef") =>
    safe(name, () => {
        const g = globalThis as any;
        g.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
        g.HTMLElement = FakeElement;
        const s = load(input);
        const [a, b] = ["FootnoteDef", last].map((type) => find(s, type));
        const start = new FakeElement(a.uuid_, toMarkdown(a));
        const end = a === b ? start : new FakeElement(b.uuid_, toMarkdown(b));
        const rangeTo = (endContainer: FakeElement, endOffset: number) => ({
            collapsed: endContainer === start && endOffset === from,
            startContainer: start,
            startOffset: from,
            endContainer,
            endOffset,
            commonAncestorContainer: start,
            setStart() {},
            setEnd() {},
            cloneRange: () => {
                let text = "";
                return {
                    selectNodeContents: (node: FakeElement) => (text = node.text),
                    setEnd: (_: unknown, offset: number) => (text = text.slice(0, offset)),
                    toString: () => text,
                    commonAncestorContainer: start,
                };
            },
        });
        const range = rangeTo(end, to);
        const live = inputType === "insertText" ? range : rangeTo(start, from);
        g.document = {
            getSelection: () => ({ rangeCount: 1, isCollapsed: live.collapsed, anchorNode: null, getRangeAt: () => live }),
            createRange: () => range,
        };
        const c = new EditorController({ textAreaDom: { querySelector: () => null } as any, editorStore: s });
        (c as any).handleBeforeInput_({ inputType, data: "Z", preventDefault() {}, getTargetRanges: () => [range] });
        check(name, md(s) === want, { got: md(s), want });
    });
over("type over the first word", "[^1]: he b", 6, 8, "insertText", "[^1]: Z b");
over("type over the whole note", "[^1]: he b", 6, 10, "insertText", "[^1]: Z");
over("delete the first word", "[^1]: he b", 6, 8, "deleteContentForward", "[^1]:  b");
over("delete the whole note", "[^1]: he b", 6, 10, "deleteContentForward", "[^1]: ");
over("type over the first word, in a quote", "> [^1]: he b", 6, 8, "insertText", "> [^1]: Z b");
over("type over the first word, long label", "[^note]: he b", 9, 11, "insertText", "[^note]: Z b");
over("type over the note into the next block", "[^1]: he\n\nnext", 6, 2, "insertText", "[^1]: Zxt", "P");
over("delete in an empty note", "[^1]: \n\n# next", 6, 0, "deleteContentForward", "# next", "H1");
over("type over the label too", "[^1]: he b", 0, 8, "insertText", "Z b");

// —— text the browser wrote into the label's node: the label remounts ——
for (const [name, at, remounts] of [["after the label", 6, true], ["in the note", 8, false]] as const) {
    safe(`typed ${name}`, () => {
        const s = load("[^1]: note");
        const label = () => find(s, "FootnoteDef").children_[0];
        const { domVersion_ } = label();
        s.setPendingInput_({ uuid_: find(s, "FootnoteDef").uuid_, text_: "[^1]: note".slice(0, at) + "ab" + "[^1]: note".slice(at), offset_: at + 2 });
        s.applyPendingText_();
        check(`typed ${name}: remounts`, (label().domVersion_ !== domVersion_) === remounts, [domVersion_, label().domVersion_]);
    });
}

rawLog(`footnotes: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
