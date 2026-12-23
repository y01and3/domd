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

rawLog(`footnotes: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
