/**
 * Math: inline-rule flags, the component `active` prop and `$$` fences.
 * Run: sh scripts/verify-math/run.sh
 *
 * The kernel has no math renderer. A host registers `$`/`$$` inline rules
 * (with the flags `capture`, `tight`, `closeEscapable`, `closeNotBefore`) and
 * draws block math under `Pre.language-math`, which a `$$` fence becomes.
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

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EditorStoreProvider } from "../../src/editor/store";
import { EditorController } from "../../src/editor/controller/EditorController";
import { checkNeedRender } from "../../src/editor/controller/lib/checkDomNeedRender";
import CodeAreaElement from "../../src/editor/render/react/components/Renderer/elements/CodeAreaElement";
import Renderer from "../../src/editor/render/react/components/Renderer";
import InlineRuleSpanElement from "../../src/editor/render/react/components/Renderer/elements/InlineRuleSpanElement";

type Store = InstanceType<typeof EditorStore>;
const ZWSP = "\u200B";
const md = (s: Store) => s.toMarkdown();
const all = (n: any): any[] => (n ? [n, ...(n.children_ || []).flatMap(all)] : []);
const find = (s: Store, type: string) => all(s.renderData_).find((n) => n.htmlType_ === type);
const count = (s: Store, type: string) => all(s.renderData_).filter((n) => n.htmlType_ === type).length;
const textOf = (n: any): string => (n.children_?.length ? n.children_.map(textOf).join("") : n.text_ ?? "");
/** Type, class and text of a subtree; ids left out. */
const sig = (n: any): string =>
    !n
        ? "none"
        : `${n.htmlType_}${n.htmlProps_?.className ? "." + n.htmlProps_.className : ""}` +
          (n.text_ !== undefined ? `(${JSON.stringify(n.text_)})` : "") +
          (n.children_ ? `[${n.children_.map(sig).join(",")}]` : "");

// The host's rules (Task 9 registers these with a KaTeX component).
const rules: any[] = [
    {
        open: "$",
        close: "$",
        exactLen: true,
        parseInner: false,
        capture: false,
        tight: true,
        closeEscapable: true,
        closeNotBefore: "0123456789",
        tagName: "span",
    },
    { open: "$$", close: "$$", parseInner: false, capture: false, tagName: "span" },
];
const loadM = (input: string, extra: Record<string, unknown> = {}) =>
    new EditorStore({ editable: true, initMd: input, inlineRules: rules, ...extra } as any);
/** Inner texts of the math spans (rule `$` or `$$`). */
const mathSpans = (s: Store) =>
    all(s.renderData_)
        .filter((n) => n.htmlType_ === "InlineRuleSpan" && ["$", "$$"].includes(n.htmlProps_?.["data-inline-rule"]))
        .map(textOf);

// A parse that throws must not cost the summary line.
const safe = (name: string, run: () => void) => {
    try {
        run();
    } catch (e) {
        check(`${name}: no throw`, false, String(e));
    }
};

// —— inline spans ——
const spans = (input: string, want: string[]) =>
    safe(input, () => {
        const s = loadM(input);
        const got = mathSpans(s);
        check(`${JSON.stringify(input)}: spans`, JSON.stringify(got) === JSON.stringify(want), { got, want });
        check(`${JSON.stringify(input)}: round trip`, md(s) === input, { got: md(s), want: input });
    });
spans("$E = mc^2$", ["E = mc^2"]);
spans("costs $5 and $10", []);
spans("$ x$", []);
spans("$x $", []);
spans("${}^{14}C$", ["{}^{14}C"]);
spans("$a\\$b$", ["a\\$b"]);
spans("from $5 to $x$", ["x"]);
spans("$x$5", []);
spans("\\$5 and \\$10", []);
spans("$\\frac{1}{3} \\, x$", ["\\frac{1}{3} \\, x"]);
// Flags default off: the same `$` rule without them keeps today's behaviour.
safe("flags off", () => {
    const s = new EditorStore({
        editable: true,
        initMd: "${a}x$ and $ y $",
        inlineRules: [{ open: "$", close: "$", exactLen: true, parseInner: false, tagName: "span" }],
    });
    const got = all(s.renderData_)
        .filter((n) => n.htmlType_ === "InlineRuleSpan")
        .map((n) => [n.htmlProps_?.["data-inline-capture"] ?? null, textOf(n)]);
    const want = [[null, "x"], [null, " y "]];
    check("flags off: capture and spaces as before", JSON.stringify(got) === JSON.stringify(want), { got, want });
});

// —— inline edits (caret marker paths) ——
safe("type in a span", () => {
    const s = loadM("a $x$ b");
    check("type in a span: span first", mathSpans(s).length === 1, mathSpans(s));
    s.insertText("y", { uuid: find(s, "P")?.uuid_, offset: 4 });
    check("type in a span: text", md(s) === "a $xy$ b", md(s));
    check("type in a span: one span", JSON.stringify(mathSpans(s)) === '["xy"]', mathSpans(s));
});
safe("type the closer", () => {
    const s = loadM("$x");
    check("type the closer: no span yet", mathSpans(s).length === 0, mathSpans(s));
    s.insertText("$", { uuid: find(s, "P")?.uuid_, offset: 2 });
    check("type the closer: text", md(s) === "$x$", md(s));
    check("type the closer: span", JSON.stringify(mathSpans(s)) === '["x"]', mathSpans(s));
});
safe("type a digit after the closer", () => {
    const s = loadM("$x$");
    check("digit after the closer: span first", mathSpans(s).length === 1, mathSpans(s));
    s.insertText("5", { uuid: find(s, "P")?.uuid_, offset: 3 });
    check("digit after the closer: text", md(s) === "$x$5", md(s));
    check("digit after the closer: no span", mathSpans(s).length === 0, mathSpans(s));
});

// —— the `active` prop ——
safe("active", () => {
    const seen: unknown[] = [];
    const Probe = (props: any) => {
        seen.push(props.active);
        return createElement("span", props.domProps, props.children);
    };
    const s = new EditorStore({
        editable: true,
        initMd: "a $x$ b",
        inlineRules: [{ ...rules[0], component: Probe }],
    } as any);
    const span = all(s.renderData_).find((n) => n.htmlType_ === "InlineRuleSpan");
    check("active: span found", !!span, sig(s.renderData_));
    if (!span) return;
    const render = () => {
        seen.length = 0;
        renderToStaticMarkup(
            createElement(EditorStoreProvider as any, { store: s }, createElement(InlineRuleSpanElement as any, { parsedData: span })),
        );
        return seen[0];
    };
    s.setPaddingMdSymbols_(null);
    check("active: false with the caret elsewhere", render() === false, seen);
    s.setPaddingMdSymbols_(span.mdSymbols_);
    check("active: padding set to the span's symbols", s.paddingMdSymbols_ === span.mdSymbols_, s.paddingMdSymbols_);
    check("active: true with the caret inside", render() === true, seen);
    s.setMode("rich");
    check("active: rich mode applied", s.mode === "rich", s.mode);
    check("active: false in rich mode", render() === false, seen);
});
safe("active, two spans", () => {
    const seen: unknown[] = [];
    const Probe = (props: any) => {
        seen.push(props.active);
        return createElement("span", props.domProps, props.children);
    };
    const s = new EditorStore({ editable: true, initMd: "$x$ $y$", inlineRules: [{ ...rules[0], component: Probe }] } as any);
    const [one, two] = all(s.renderData_).filter((n) => n.htmlType_ === "InlineRuleSpan");
    check("active, two spans: both found", !!one && !!two, sig(s.renderData_));
    if (!one || !two) return;
    const render = (span: any) => {
        seen.length = 0;
        renderToStaticMarkup(
            createElement(EditorStoreProvider as any, { store: s }, createElement(InlineRuleSpanElement as any, { parsedData: span })),
        );
        return seen[0];
    };
    s.setPaddingMdSymbols_(one.mdSymbols_);
    check("active, two spans: the caret's span", render(one) === true, seen);
    check("active, two spans: the other span", render(two) === false, seen);
});

// —— $$ fences ——
const fence = (name: string, input: string, shape: string, extra?: (s: Store) => void) =>
    safe(name, () => {
        const s = loadM(input);
        check(`${name}: round trip`, md(s) === input, { got: md(s), want: input });
        check(`${name}: shape`, types(s) === shape, { got: types(s), want: shape });
        extra?.(s);
    });
const isMath = (name: string, s: Store, code: string) => {
    const pre = find(s, "Pre");
    check(`${name}: language-math`, pre?.htmlProps_?.className === "language-math", sig(pre));
    const pc = find(s, "PreCode");
    check(`${name}: code text`, !!pc && textOf(pc) === code, { got: pc && textOf(pc), want: code });
};
// Measured unpatched: a ``` block holding a $$ line.
const UNTOUCHED =
    'Pre.language-plain[MdHideSymbol("```"),HideSecondLine("\\n"),PreCode[CodeSpanText("$$")],HideSecondLine("\\n"),MdHideSymbol("```")]';
const integral = "\\int_0^1 x^2 \\, dx = \\frac{1}{3}";
fence("display math", `$$\n${integral}\n$$`, "Pre", (s) => isMath("display math", s, integral));
fence("between paragraphs", "before\n$$\nx\n$$\nafter", "P|LineBr|Pre|LineBr|P", (s) =>
    isMath("between paragraphs", s, "x"),
);
fence("unclosed", "$$\nx", "P", (s) => check("unclosed: no Pre", count(s, "Pre") === 0, sig(s.renderData_)));
fence("closer with trailing text", "$$\nx\n$$ trailing", "P", (s) =>
    check("closer with trailing text: no Pre", count(s, "Pre") === 0, sig(s.renderData_)),
);
fence("unclosed after paragraph", "a\n$$\nx", "P");
fence("$$ inside a code fence", "```\n$$\n```", "Pre", (s) => {
    const pre = find(s, "Pre");
    check("$$ inside a code fence: untouched", sig(pre) === UNTOUCHED, { got: sig(pre), want: UNTOUCHED });
});
fence("list line inside", "$$\n\\begin{aligned}a\n- c &= d\\end{aligned}\n$$", "Pre", (s) => {
    check("list line inside: one Pre", count(s, "Pre") === 1 && count(s, "Ul") === 0, sig(s.renderData_));
    isMath("list line inside", s, "\\begin{aligned}a\n- c &= d\\end{aligned}");
});
// A $$ fence right after a list item ends the list, as ``` does.
const sameAsBackticks = (name: string, withMath: string) =>
    safe(name, () => {
        const a = loadM(withMath);
        const b = loadM(withMath.replaceAll("$$", "```"));
        check(`${name}: round trip`, md(a) === withMath, { got: md(a), want: withMath });
        check(`${name}: one item, as with \`\`\``, count(a, "li") === count(b, "li") && count(a, "li") === 1, {
            math: count(a, "li"),
            backticks: count(b, "li"),
        });
    });
sameAsBackticks("fence after a ul item", "- a\n$$\n- b\n$$");
sameAsBackticks("fence after an ol item", "1. a\n$$\n2. b\n$$");
// The list splitters are left alone: a $$ line there must not swallow the next item.
for (const input of ["- a\n  $$\n- b\n  $$", "1. a\n   $$\n2. b\n   $$"]) {
    safe(input, () => {
        const s = loadM(input);
        check(`${JSON.stringify(input)}: round trip`, md(s) === input, { got: md(s), want: input });
    });
}

// —— edits inside a math fence ——
const mathInput = "$$\nx\n$$";
safe("insertText", () => {
    const s = loadM(mathInput);
    const pc = find(s, "PreCode");
    check("insertText: PreCode found", !!pc, sig(s.renderData_));
    s.insertText("y", { uuid: pc?.uuid_, offset: 1 });
    check("insertText: text", md(s) === "$$\nxy\n$$", md(s));
    check("insertText: Pre", types(s) === "Pre", types(s));
    isMath("insertText", s, "xy");
});
safe("empty by a selection delete", () => {
    const s = loadM("$$\nab\n$$");
    const pc = find(s, "PreCode");
    check("selection delete: PreCode found", !!pc, sig(s.renderData_));
    s.chainProduceParsedData_((chain) => {
        chain.replaceSelect_([{ uuid: pc?.uuid_, offset: 0 }, { uuid: pc?.uuid_, offset: 2 }], "");
    });
    check("selection delete: text", md(s) === `$$\n${ZWSP}\n$$`, md(s));
    check("selection delete: Pre", types(s) === "Pre", types(s));
    // The ZWSP pad holds the empty line, as it does (and serializes) for ``` blocks.
    const code = find(s, "PreCode");
    check("selection delete: line padded", !!code && textOf(code) === ZWSP, sig(find(s, "Pre")));
});

// A $$ that is paragraph text (or code in a ``` block) gets no ZWSP pad;
// `want` differs from the input, so the text check also proves the delete ran.
const deleteIn = (name: string, input: string, type: string, from: number, to: number, want: string) =>
    safe(name, () => {
        const s = loadM(input);
        const node = find(s, type);
        s.chainProduceParsedData_((chain) => {
            chain.replaceSelect_([{ uuid: node?.uuid_, offset: from }, { uuid: node?.uuid_, offset: to }], "");
        });
        check(`${name}: text`, md(s) === want, { got: md(s), want });
        check(`${name}: no ZWSP`, !md(s).includes(ZWSP), md(s));
    });
deleteIn("no pad, trailing text", "$$\nab\n$$ t", "P", 3, 5, "$$\n\n$$ t");
deleteIn("no pad, after a line", "q\n$$\nab\n$$ t", "P", 5, 7, "q\n$$\n\n$$ t");
deleteIn("no pad, in a ``` block", "```\n$$\nab\n$$\n```", "PreCode", 3, 5, "```\n$$\n\n$$\n```");

// Controller paths through a minimal DOM (one render element, caret in it).
const g = globalThis as any;
g.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
const fakeElement = (uuid: string, text: string) => {
    class FakeElement {
        nodeType = 1;
        parentElement = null;
        innerText = text;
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
        querySelector() {
            return null;
        }
        querySelectorAll() {
            return [];
        }
    }
    g.HTMLElement = FakeElement;
    return new FakeElement();
};
const withCaret = (uuid: string, text: string, offset: number) => {
    const el = fakeElement(uuid, text);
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
const viaController = (name: string, dom: string, offset: number, act: Act, want: string, store?: Store) =>
    safe(name, () => {
        const s = store ?? loadM(mathInput);
        const pc = find(s, "PreCode");
        if (!pc) {
            check(`${name}: PreCode found`, false, sig(s.renderData_));
            return;
        }
        withCaret(pc.uuid_, dom, offset);
        const c = new EditorController({ textAreaDom: {} as any, editorStore: s });
        act(c, s, pc);
        check(`${name}: text`, md(s) === want, { got: md(s), want });
        check(`${name}: Pre`, types(s) === "Pre", types(s));
        isMath(name, s, want.slice(3, -3));
    });
viaController("typed character", "xy", 2, (c) => c.parseInCursor_(), "$$\nxy\n$$");
viaController("backspace", "x", 1, (c) => c.deleteInCursor_(), `$$\n${ZWSP}\n$$`);
viaController(
    "composition end",
    "x",
    1,
    (c, s, pc) => {
        s.setCompositionSnapshot_({
            uuid_: pc.uuid_,
            text_: "x",
            offset_: 1,
            isPreCode_: true,
            preCodeUuid_: find(s, "Pre").uuid_,
        });
        (c as any).handleCompositionEnd_({ data: "y", preventDefault() {} });
    },
    "$$\nxy\n$$",
);
viaController("enter", "x", 1, (c) => c.handleEnterInCursor_(false), `$$\nx\n${ZWSP}\n$$`);
{
    // Enter hands codeBeautify the fence's language.
    const langs: unknown[] = [];
    const s = loadM(mathInput, {
        codeBeautify: (code: string, lang?: string) => {
            langs.push(lang);
            return undefined;
        },
    });
    viaController("enter, beautify", "x", 1, (c) => c.handleEnterInCursor_(false), `$$\nx\n${ZWSP}\n$$`, s);
    check("enter, beautify: lang is math", langs.length === 1 && langs[0] === "math", langs);
}
// Typing the closing `$$` turns the paragraph into a Pre; the caret marker
// sits right after the closer and must not stay in its text.
const CM = "\uE000";
const closeTyped = (name: string, input: string, typed: string, viaDom: boolean) =>
    safe(name, () => {
        const s = loadM(input);
        const p = find(s, "P");
        check(`${name}: P found`, !!p, sig(s.renderData_));
        if (!p) return;
        const text = input + typed;
        if (viaDom) {
            // The browser path: parseInCursor_ → render trigger → resetTextByUUID_.
            withCaret(p.uuid_, text, text.length);
            new EditorController({ textAreaDom: {} as any, editorStore: s }).parseInCursor_();
        } else {
            s.insertText(typed, { uuid: p.uuid_, offset: input.length });
        }
        check(`${name}: text`, md(s) === text, { got: md(s), want: text });
        check(`${name}: no CursorMarker`, !md(s).includes(CM) && !sig(s.renderData_).includes(CM), sig(s.renderData_));
        isMath(name, s, "x^2");
    });
closeTyped("closer typed", "$$\nx^2\n$", "$", false);
closeTyped("closer typed whole", "$$\nx^2\n", "$$", false);
closeTyped("closer typed, controller", "$$\nx^2\n$", "$", true);
// The caret must map back into the new Pre's DOM after a typed closer. The
// fence lines render no DOM, so an offset counting them is past the DOM text.
/** Server-rendered markup → a minimal DOM tree, enough for the caret replay. */
const parseHtml = (html: string) => {
    const decode = (t: string) =>
        t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
    class MiniNode {
        childNodes: any[] = [];
        parentNode: any = null;
        get parentElement() {
            return this.parentNode;
        }
        get nextSibling() {
            const siblings = this.parentNode?.childNodes ?? [];
            return siblings[siblings.indexOf(this) + 1] ?? null;
        }
    }
    class MiniText extends MiniNode {
        nodeType = 3;
        constructor(public textContent: string) {
            super();
        }
    }
    class MiniElement extends MiniNode {
        nodeType = 1;
        attrs: Record<string, string> = {};
        constructor(public tagName: string) {
            super();
        }
        get textContent(): string {
            return this.childNodes.map((c) => c.textContent).join("");
        }
        getAttribute(name: string) {
            return this.attrs[name] ?? null;
        }
        hasAttribute(name: string) {
            return name in this.attrs;
        }
        /** `[attr]` selectors only. */
        closest(sel: string) {
            let el: any = this;
            while (el && el.hasAttribute) {
                if (el.hasAttribute(sel.slice(1, -1))) return el;
                el = el.parentNode;
            }
            return null;
        }
        querySelectorAll(sel: string): any[] {
            const out: any[] = [];
            const walk = (n: any) => {
                for (const c of n.childNodes) {
                    if (c.nodeType === 1) {
                        if (c.hasAttribute(sel.slice(1, -1))) out.push(c);
                        walk(c);
                    }
                }
            };
            walk(this);
            return out;
        }
        contains(n: any) {
            for (let cur = n; cur; cur = cur.parentNode) if (cur === this) return true;
            return false;
        }
    }
    const root = new MiniElement("DIV");
    let cur: any = root;
    for (const m of html.matchAll(/<(\/?)([a-zA-Z0-9]+)((?:[^>"]|"[^"]*")*?)(\/?)>|([^<]+)/g)) {
        if (m[5] !== undefined) {
            const t = new MiniText(decode(m[5]));
            t.parentNode = cur;
            cur.childNodes.push(t);
        } else if (m[1]) {
            cur = cur.parentNode ?? root;
        } else {
            const el = new MiniElement(m[2].toUpperCase());
            el.parentNode = cur;
            cur.childNodes.push(el);
            for (const a of m[3].matchAll(/([^\s=]+)(?:="([^"]*)")?/g)) el.attrs[a[1]] = decode(a[2] ?? "");
            if (!m[4] && !["br", "img", "input", "hr"].includes(m[2].toLowerCase())) cur = el;
        }
    }
    return root;
};
const replayIn = (name: string, s: Store, want: string) => {
    const pre = find(s, "Pre");
    check(`${name}: Pre found`, !!pre, sig(s.renderData_));
    if (!pre) return;
    const html = renderToStaticMarkup(
        createElement(EditorStoreProvider as any, { store: s }, createElement(Renderer as any, { parsedData: pre })),
    );
    const calls: any[] = [];
    g.document = {
        getSelection: () => ({
            rangeCount: 0,
            isCollapsed: true,
            anchorNode: null,
            collapse: (node: any, offset: number) => calls.push([node, offset]),
            removeAllRanges: () => calls.push([null, 0]),
        }),
    };
    new EditorController({ textAreaDom: parseHtml(html) as any, editorStore: s }).replayCursor_();
    const [node, offset] = calls[calls.length - 1] ?? [];
    check(`${name}: caret placed on text`, node?.nodeType === 3, { calls: calls.length, node: node?.tagName ?? node });
    check(`${name}: at the code's end`, node?.textContent === want && offset === want.length, {
        text: node?.textContent,
        offset,
    });
};
safe("closer typed, caret replay", () => {
    const s = loadM("$$\nx^2\n$");
    const p = find(s, "P");
    withCaret(p.uuid_, "$$\nx^2\n$$", 9);
    new EditorController({ textAreaDom: {} as any, editorStore: s }).parseInCursor_();
    check("closer typed, caret replay: text", md(s) === "$$\nx^2\n$$", md(s));
    replayIn("closer typed, caret replay", s, "x^2");
});
// —— `$$` + Enter opens an empty block, as ``` + Enter does ——
/** The caret goes at `offset` of the last block whose text is `text`; Enter through the controller. */
const enterAt = (s: Store, text: string, offset: number) => {
    const block = all(s.renderData_).filter((n) => n.htmlProps_?.["data-render-id"] && n.htmlType_ !== "Pre" && textOf(n) === text).at(-1);
    if (!block) throw Error(`no block ${JSON.stringify(text)}: ${sig(s.renderData_)}`);
    withCaret(block.uuid_, text, offset);
    new EditorController({ textAreaDom: {} as any, editorStore: s }).handleEnterInCursor_(false);
};
/** Where the caret replay puts the DOM caret, on the whole rendered document. */
const replayed = (s: Store) => {
    const html = renderToStaticMarkup(
        createElement(EditorStoreProvider as any, { store: s }, createElement(Renderer as any, { parsedData: s.renderData_ })),
    );
    let last: any[] = [];
    g.document = {
        getSelection: () => ({
            rangeCount: 0,
            isCollapsed: true,
            anchorNode: null,
            collapse: (node: any, offset: number) => (last = [node, offset]),
            removeAllRanges: () => (last = []),
        }),
    };
    new EditorController({ textAreaDom: parseHtml(html) as any, editorStore: s }).replayCursor_();
    const [node, offset] = last;
    let el = node?.parentNode;
    while (el && !el.hasAttribute("data-render-id")) el = el.parentNode;
    return { isText: node?.nodeType === 3, text: node?.textContent, offset, uuid: el?.getAttribute("data-render-id") };
};
const enterOpens = (name: string, input: string, want: string, typedWant: string, extra: Record<string, unknown> = {}) =>
    safe(name, () => {
        const s = loadM(input, extra);
        enterAt(s, "$$", 2);
        check(`${name}: text`, md(s) === want, { got: md(s), want });
        const ticks = loadM(input.replace("$$", "```"), extra);
        enterAt(ticks, "```", 3);
        // Unserialized filler left out: a typed ``` already had one below it.
        const tree = (x: Store) => sig({ ...x.renderData_, children_: x.renderData_.children_.filter((n) => !n.isAutoFill_) });
        const swapped = tree(ticks).replaceAll("```", "$$$$").replace("language-plain", "language-math");
        check(`${name}: same tree as with \`\`\``, tree(s) === swapped, { got: tree(s), want: swapped });
        const code = find(s, "PreCode");
        const at = replayed(s);
        check(`${name}: caret in the empty line`, !!code && at.isText && at.uuid === code.uuid_ && at.text === ZWSP && at.offset === 0, at);
        // The browser writes the next character at the caret.
        withCaret(code?.uuid_, `x${ZWSP}`, 1);
        new EditorController({ textAreaDom: {} as any, editorStore: s }).parseInCursor_();
        check(`${name}: then typing`, md(s) === typedWant, { got: md(s), want: typedWant });
        s.undo();
        s.undo();
        check(`${name}: undo`, md(s) === input, { got: md(s), want: input });
    });
const opened = (code: string) => `$$\n${code}\n$$\n\n`;
enterOpens("$$ enter", "$$", opened(ZWSP), opened("x"));
enterOpens("$$ enter, rich mode", "$$", opened(ZWSP), opened("x"), { mode: "rich" });
enterOpens("$$ enter, between paragraphs", "a\n\n$$", `a\n\n${opened(ZWSP)}`, `a\n\n${opened("x")}`);
enterOpens("$$ enter, in a quote", "> $$", `> $$\n> ${ZWSP}\n> $$\n\n> `, "> $$\n> x\n> $$\n\n> ");
enterOpens("$$ enter, in a list item", "- $$", `- $$\n  ${ZWSP}\n  $$\n\n`, "- $$\n  x\n  $$\n\n");
enterOpens("$$ enter, in an ordered item", "1. $$", `1. $$\n   ${ZWSP}\n   $$\n\n`, "1. $$\n   x\n   $$\n\n");
enterOpens("$$ enter, in a checkbox item", "- [ ] $$", `- [ ] $$\n  ${ZWSP}\n  $$\n\n`, "- [ ] $$\n  x\n  $$\n\n");
safe("$$ enter, block after it", () => {
    const s = loadM("$$\n\nafter");
    enterAt(s, "$$", 2);
    check("$$ enter, block after it: text", md(s) === `${opened(ZWSP)}\n\nafter`, md(s));
    check("$$ enter, block after it: kept apart", count(s, "Pre") === 1 && textOf(find(s, "PreCode")) === ZWSP, sig(s.renderData_));
});
safe("$$ enter, model behind the DOM", () => {
    // `$$` is in the DOM, the model still has the empty paragraph.
    const s = loadM("");
    const p = find(s, "EmptyP");
    s.setPendingInput_({ uuid_: p?.uuid_, text_: "$$", offset_: 2 });
    withCaret(p?.uuid_, "$$", 2);
    new EditorController({ textAreaDom: {} as any, editorStore: s }).handleEnterInCursor_(false);
    check("$$ enter, model behind the DOM: nothing pending", s.pendingInput_ === null, s.pendingInput_);
    check("$$ enter, model behind the DOM: text", md(s) === opened(ZWSP), md(s));
});
// Anything but a bare `$$` with the caret after it: Enter splits as before.
const enterSplits = (name: string, input: string, block: string, offset: number, want: string) =>
    safe(name, () => {
        const s = loadM(input);
        enterAt(s, block, offset);
        check(`${name}: text`, md(s) === want, { got: md(s), want });
        check(`${name}: no block opened`, count(s, "Pre") === (input.startsWith("```") ? 1 : 0), sig(s.renderData_));
    });
enterSplits("$$ x enter after $$", "$$ x", "$$ x", 2, "$$\n\n x");
enterSplits("$$ x enter at the end", "$$ x", "$$ x", 4, "$$ x\n\n");
enterSplits("$$x$$ enter", "$$x$$", "$$x$$", 5, "$$x$$\n\n");
enterSplits("text before $$", "a $$", "a $$", 4, "a $$\n\n");
enterSplits("$$ on a second line", "a\n$$", "a\n$$", 4, "a\n$$\n\n");
enterSplits("$$ with a line after it", "$$\nb", "$$\nb", 2, "$$\n\n\nb");
enterSplits("caret between the $", "$$", "$$", 1, "$\n\n$");
enterSplits("enter mid-paragraph", "ab", "ab", 1, "a\n\nb");
enterSplits("$$ in a code block", "```\n$$\n```", "$$", 2, `\`\`\`\n$$\n${ZWSP}\n\`\`\``);

safe("code top bar", () => {
    const s = loadM(mathInput);
    const pre = find(s, "Pre");
    check("code top bar: Pre found", !!pre, sig(s.renderData_));
    if (!pre) return;
    const html = renderToStaticMarkup(
        createElement(EditorStoreProvider as any, { store: s }, createElement(CodeAreaElement as any, { parsedData: pre })),
    );
    check("code top bar: math label", html.includes('data-language="math"'), html.match(/data-language="[^"]*"/)?.[0]);
});
safe("render trigger", () => {
    check("render trigger: $$ block", checkNeedRender(fakeElement("u", "$$\nx\n$$") as any, null) === true);
    check("render trigger: plain text", checkNeedRender(fakeElement("u", "x") as any, null) === false);
});

safe("format in a $$ block", () => {
    for (const mark of ["bold", "italic", "strike", "underline"] as const) {
        const input = "$$\nx + y\n$$";
        const s = loadM(input);
        const uuid = find(s, "PreCode")?.uuid_;
        s.format(mark, [{ uuid, offset: 0 }, { uuid, offset: 1 }]);
        check(`format in a $$ block, ${mark}: untouched`, !!uuid && md(s) === input, md(s));
    }
});

rawLog(`math: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
