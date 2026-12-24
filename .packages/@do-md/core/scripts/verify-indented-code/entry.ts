/**
 * CommonMark indented code blocks: byte-exact round trip and edits.
 * Run: sh scripts/verify-indented-code/run.sh
 *
 * A line indented by 4 spaces or a tab opens a code block (not inside list
 * items, and never interrupting a paragraph). Each line's indent sits in a
 * hidden CodeIndent leaf, so toMarkdown gives the input back. Edits keep the
 * lines indented and never land inside an indent.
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
import { indentedCodeContent } from "../../src/data-parse/parse/parseIndentedCode";

type Store = InstanceType<typeof EditorStore>;
const md = (s: Store) => s.toMarkdown();
const ZWSP = "\u200B";

/** Every node of the tree, pre-order. */
const all = (n: any, out: any[] = []): any[] => {
    if (!n) return out;
    out.push(n);
    for (const c of n.children_ || []) all(c, out);
    return out;
};
const find = (s: Store, type: string) => all(s.renderData_).find((n) => n.htmlType_ === type);
const count = (s: Store, type: string) => all(s.renderData_).filter((n) => n.htmlType_ === type).length;
const leaves = (n: any) => (n?.children_ || []).map((c: any) => `${c.htmlType_}:${c.text_}`);
/** Type, class, data-indented and text of a subtree; ids left out. */
const sig = (n: any): string =>
    !n
        ? "none"
        : `${n.htmlType_}${n.htmlProps_?.className ? "." + n.htmlProps_.className : ""}` +
          `${n.htmlProps_?.["data-indented"] ? "[indented]" : ""}` +
          (n.text_ !== undefined ? `(${JSON.stringify(n.text_)})` : "") +
          (n.children_ ? `[${n.children_.map(sig).join(",")}]` : "");

// —— parse matrix ——
roundTrip("after paragraph", "para\n\n    code\n    more", "P|LineBrBr|Pre");
roundTrip("4 spaces", "    code", "Pre");
roundTrip("tab", "\tcode", "Pre");
roundTrip("spaces then tab", "  \tcode", "Pre");
roundTrip("extra indent kept", "    a\n     b", "Pre");
roundTrip("blank line inside, paragraph after", "    a\n\n    b\n\nfoo", "Pre|LineBrBr|P");
roundTrip("whitespace-only lines inside", "    a\n  \n      \n    b", "Pre");
roundTrip("unindented line ends it", "    code\nmore", "Pre|LineBr|P");
roundTrip("after heading", "# h\n    code", "H1|LineBr|Pre");
roundTrip("lazy continuation", "para\n    lazy", "P");
{
    const s = roundTrip("in blockquote", "> a\n>\n>     code", "Blockquote");
    check("in blockquote: Pre inside", count(s, "Pre") === 1, sig(s.renderData_));
}
// The line right after a quote is code (no lazy quote continuation), on load and on edit.
roundTrip("line after a quote", "> a\n    lazy", "Blockquote|LineBr|Pre");
roundTrip("hr-like line", "    ---", "Pre");
roundTrip("3 spaces", "   x", "P");
roundTrip("blank only", "    ", "P");
{
    const s = roundTrip("list continuation", "- a\n    cont", "Ul");
    check("list continuation: no Pre", count(s, "Pre") === 0, sig(s.renderData_));
    // An li drops 2 columns of each line, so these reach parseBlock with 4.
    for (const [name, input] of [
        ["li continuation, 6 spaces", "- a\n      cont"],
        ["checkbox continuation, 6 spaces", "- [ ] a\n      cont"],
    ]) {
        const l = roundTrip(name, input, "Ul");
        check(`${name}: no Pre`, count(l, "Pre") === 0, sig(l.renderData_));
    }
}
{
    // A summary is one line of text: pinned to its shape on 7cbbd79.
    const s = roundTrip("indented summary", "<details>\n<summary>    s</summary>\nx\n</details>", "Detail");
    const want = 'Summary[P[Plain("    s")]]';
    check("indented summary: no code", sig(find(s, "Summary")) === want, { got: sig(find(s, "Summary")), want });
}
{
    // Pinned to what unpatched scribble (7cbbd79) produces.
    const fenced = "```js\nconst a = 1;\n```";
    const s = roundTrip("fenced", fenced, "Pre");
    const want =
        'Pre.language-js[MdHideSymbol("```js"),HideSecondLine("\\n"),PreCode[CodeSpanText("const a = 1;")],HideSecondLine("\\n"),MdHideSymbol("```")]';
    check("fenced: tree unchanged", sig(find(s, "Pre")) === want, { got: sig(find(s, "Pre")), want });
}

// —— the block's shape ——
{
    const s = load("    a\n     b");
    const pre = find(s, "Pre");
    check(
        "shape: Pre props",
        pre?.htmlProps_?.className === "language-plain" && pre?.htmlProps_?.["data-indented"] === "true",
        pre?.htmlProps_,
    );
    check(
        "shape: Pre holds one PreCode",
        pre?.children_?.length === 1 && pre.children_[0].htmlType_ === "PreCode",
        pre && sig(pre),
    );
    const want = ["CodeIndent:    ", "CodeSpanText:a\n", "CodeIndent:    ", "CodeSpanText: b"];
    const got = leaves(find(s, "PreCode"));
    check("shape: leaves", JSON.stringify(got) === JSON.stringify(want), { got, want });
    const ind = find(s, "CodeIndent");
    check("shape: CodeIndent mdSymbols_ is its own id", ind?.mdSymbols_?.length === 1 && ind.mdSymbols_[0] === ind.uuid_, ind);
    // Copy gives the content: the lines without their indents.
    const pc = find(load("    a\n      b\n  \n\tc"), "PreCode");
    const content = pc ? indentedCodeContent(pc) : null;
    check("shape: content without indents", content === "a\n  b\n\nc", content);
    const t = leaves(find(load("  \tcode"), "PreCode"));
    check("shape: tab indent leaf", JSON.stringify(t) === JSON.stringify(["CodeIndent:  \t", "CodeSpanText:code"]), t);
}

// —— insertText ——
const editAt = (name: string, input: string, offset: number, text: string, want: string, shape = "Pre") => {
    const s = load(input);
    const pc = find(s, "PreCode");
    if (!pc) {
        check(`${name}: PreCode found`, false, types(s));
        return s;
    }
    s.insertText(text, { uuid: pc.uuid_, offset });
    check(`${name}: text`, md(s) === want, { got: md(s), want });
    check(`${name}: shape`, types(s) === shape, types(s));
    return s;
};
editAt("type at line end", "    ab\n    cd", 6, "x", "    abx\n    cd");
editAt("type after a quote", "> a\n    lazy", 8, "x", "> a\n    lazyx", "Blockquote|LineBr|Pre");
editAt("offset 0 lands after the indent", "    code", 0, "x", "    xcode");
editAt("offset inside the indent", "    code", 2, "x", "    xcode");
editAt("line 2 start lands after its indent", "    a\n    b", 6, "x", "    a\n    xb");

/** "\n" at the end of line 1, then "b": the new line carries the prefix. */
const newline = (name: string, input: string, offset: number, want: string, shape = "Pre") => {
    const s = load(input);
    const pc = find(s, "PreCode");
    if (!pc) {
        check(`${name}: PreCode found`, false, types(s));
        return;
    }
    s.insertText("\n", { uuid: pc.uuid_, offset });
    check(`${name}: newline applied`, md(s) !== input, md(s));
    s.insertText("b");
    check(`${name}: text`, md(s) === want, { got: md(s), want });
    check(`${name}: one Pre`, types(s) === shape && count(s, "Pre") === 1, sig(s.renderData_));
};
newline("newline", "    a\n    cd", 5, "    a\n    b\n    cd");
newline("newline in quote", ">     a\n>     cd", 5, ">     a\n>     b\n>     cd", "Blockquote");
newline("newline on tab line", "\ta\n\tcd", 2, "\ta\n\tb\n\tcd");

{
    const s = load("o");
    const p = find(s, "P");
    check("indent typed: P found", !!p, types(s));
    s.insertText("    ", { uuid: p?.uuid_, offset: 0 });
    check("indent typed: text", md(s) === "    o", md(s));
    s.insertText("f");
    check("indent then f: text", md(s) === "    fo", md(s));
    check("indent then f: shape", types(s) === "Pre", types(s));
}
{
    const s = load("para\nlazy");
    const p = find(s, "P");
    check("indent on lazy line: P found", !!p, types(s));
    s.insertText("    ", { uuid: p?.uuid_, offset: 5 });
    check("indent on lazy line: text", md(s) === "para\n    lazy", md(s));
    check("indent on lazy line: shape", types(s) === "P", types(s));
}

// —— controller paths, through a minimal DOM: one render element, caret in it ——
const g = globalThis as any;
g.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
const withCaret = (uuid: string, text: string, offset: number) => {
    class FakeElement {
        nodeType = 1;
        parentElement = null;
        childNodes = [{ nodeType: 3, textContent: text, childNodes: [] }];
        closest(sel: string) {
            return sel.includes("data-render-id") ? this : null;
        }
        getAttribute() {
            return uuid;
        }
        hasAttribute() {
            return false;
        }
        querySelectorAll() {
            return [];
        }
    }
    g.HTMLElement = FakeElement;
    const el = new FakeElement();
    const range = {
        collapsed: true,
        startContainer: el,
        endContainer: el,
        endOffset: offset,
        commonAncestorContainer: el,
        cloneRange: () => ({
            selectNodeContents() {},
            setEnd() {},
            toString: () => text.slice(0, offset),
            commonAncestorContainer: el,
        }),
    };
    g.document = { getSelection: () => ({ rangeCount: 1, getRangeAt: () => range }) };
    return el;
};
type Act = (c: EditorController, s: Store, pc: any) => void;
const viaController = (
    name: string,
    input: string,
    dom: string,
    offset: number,
    act: Act,
    want: string,
    shape = "Pre",
    store?: Store,
) => {
    const s = store ?? load(input);
    const pc = find(s, "PreCode");
    if (!pc) {
        check(`${name}: PreCode found`, false, types(s));
        return s;
    }
    withCaret(pc.uuid_, dom, offset);
    const c = new EditorController({ textAreaDom: {} as any, editorStore: s });
    act(c, s, pc);
    check(`${name}: text`, md(s) === want, { got: md(s), want });
    check(`${name}: shape`, types(s) === shape, types(s));
    return s;
};
const backspace: Act = (c) => c.deleteInCursor_();

// The DOM text holds the hidden indents, so DOM offsets count them.
viaController("backspace in a line", "    ab\n    cd", "    ab\n    cd", 6, backspace, "    a\n    cd");
viaController("backspace at line 2 start", "    a\n    b", "    a\n    b", 10, backspace, "    ab");
viaController("backspace before line 2 indent", "    a\n    b", "    a\n    b", 6, backspace, "    ab");
viaController("backspace after a blank line", "    a\n\n    b", "    a\n\n    b", 11, backspace, "    a\n    b");
viaController("backspace at line 1 start", "    a\n    b", "    a\n    b", 4, backspace, "a\n    b", "P");
viaController(
    "typed character",
    "    ab\n    cd",
    "    abx\n    cd",
    7,
    (c) => c.parseInCursor_(),
    "    abx\n    cd",
);
viaController(
    "composition end",
    "    ab\n    cd",
    "    ab\n    cd",
    6,
    (c, s, pc) => {
        s.setCompositionSnapshot_({
            uuid_: pc.uuid_,
            text_: "    ab\n    cd",
            offset_: 6,
            isPreCode_: true,
            preCodeUuid_: find(s, "Pre").uuid_,
        });
        (c as any).handleCompositionEnd_({ data: "x", preventDefault() {} });
    },
    "    abx\n    cd",
);
{
    // Enter: the new line gets the indent; the caret line keeps its ZWSP as in fenced code.
    const s = viaController(
        "enter",
        "    a\n    cd",
        "    a\n    cd",
        5,
        (c) => c.handleEnterInCursor_(false),
        `    a\n    ${ZWSP}\n    cd`,
    );
    s.insertText("b");
    check("enter then b: text", md(s) === "    a\n    b\n    cd", md(s));
}
{
    // A beautifier must not touch indented code (it has no language).
    const s = new EditorStore({
        editable: true,
        initMd: "    a\n    cd",
        codeBeautify: (code: string) => code.replaceAll("    ", "  "),
    });
    viaController(
        "enter skips codeBeautify",
        "",
        "    a\n    cd",
        5,
        (c) => c.handleEnterInCursor_(false),
        `    a\n    ${ZWSP}\n    cd`,
        "Pre",
        s,
    );
}

{
    // Selection endpoints (adjustCursor_): the indent leaf's end is not the block start.
    const input = "    code\n    more";
    const s = load(input);
    const pc = find(s, "PreCode");
    check("adjustCursor_: PreCode found", !!pc, types(s));
    if (pc) {
        const el = withCaret(pc.uuid_, input, 4);
        const c = new EditorController({ textAreaDom: {} as any, editorStore: s });
        const at = (offset: number) =>
            c.adjustCursor_({ offset, renderUUID: pc.uuid_, renderElement: el as any, commonAncestorContainer: el as any });
        check("adjustCursor_: indent end kept", at(4).offset === 4, at(4));
        check("adjustCursor_: inside the indent snaps past it", at(2).offset === 4, at(2));
        s.chainProduceParsedData_((chain) => {
            chain.replaceSelect_([at(4), at(6)], "X");
        });
        check("replace selection: text", md(s) === "    Xde\n    more", md(s));
        check("replace selection: shape", types(s) === "Pre", types(s));
    }
}

{
    for (const mark of ["bold", "italic", "strike", "highlight", "underline"] as const) {
        const input = "    code here\n    more";
        const s = load(input);
        const uuid = find(s, "PreCode")?.uuid_;
        s.format(mark, [{ uuid, offset: 4 }, { uuid, offset: 8 }]);
        check(`format in indented code, ${mark}: untouched`, !!uuid && md(s) === input, md(s));
    }
}

rawLog(`indented-code: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
