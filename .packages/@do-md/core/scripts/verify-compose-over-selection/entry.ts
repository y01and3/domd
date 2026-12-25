/**
 * An input method over a selection. The browser replaces the selection in the
 * DOM first, and removes or joins elements React owns; React throws on the
 * next commit and the editor is gone. So compositionend has to put the DOM
 * back as it was, node for node, and edit the model as typing does. Across
 * blocks the browser may even compose into hidden syntax, so compositionstart
 * deletes the selection itself and gives the browser a visible caret.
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
import { CaretlessBlocks, HtmlTags, NonRenderedElements } from "../../src/editor/constant";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as api from "../../src";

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
const HIDDEN = ["MdSymbol", "HideSecondLine", "CodeIndent"];
class Leaf {
    parentElement: El | null = null;
    childNodes: (El | Txt)[] = [];
    replaceWith(...nodes: (El | Txt)[]) {
        const at = this.parentElement!;
        at.replaceChildren(...at.childNodes.flatMap((c) => ((c as Leaf) === this ? nodes : [c])));
        if (!nodes.includes(this as any)) this.parentElement = null;
    }
    before(node: El | Txt) {
        this.replaceWith(node, this as any);
    }
    after(node: El | Txt) {
        this.replaceWith(this as any, node);
    }
    remove() {
        this.replaceWith();
    }
}
class El extends Leaf {
    nodeType = 1;
    constructor(public id: string | null = null, public nodeName = "DIV", public type = "") {
        super();
    }
    get textContent(): string {
        return this.childNodes.map((c) => c.textContent).join("");
    }
    get innerText() {
        return this.textContent;
    }
    get children() {
        return this.childNodes.filter((c) => c instanceof El);
    }
    replaceChildren(...nodes: (El | Txt)[]) {
        for (const node of nodes) if (node.parentElement && node.parentElement !== this) node.remove();
        this.childNodes = nodes;
        for (const node of nodes) node.parentElement = this;
    }
    append(...nodes: (El | Txt)[]) {
        this.replaceChildren(...this.childNodes, ...nodes);
    }
    insertBefore(node: El | Txt, next: El | Txt | null) {
        const i = next ? this.childNodes.indexOf(next) : this.childNodes.length;
        this.replaceChildren(...this.childNodes.slice(0, i), node, ...this.childNodes.slice(i));
    }
    contains(node: any): boolean {
        return node === this || (!!node.parentElement && this.contains(node.parentElement));
    }
    checkVisibility(): boolean {
        return !HIDDEN.includes(this.type) && (this.parentElement?.checkVisibility() ?? true);
    }
    matches(sel: string) {
        return sel.split(",").some((one) => {
            if (one === "[data-render-id]") return !!this.id;
            if (one === "[data-domd-block]") return CaretlessBlocks.has(this.type as any);
            if (one === "[data-domd-virtual-spacer]") return this.type === "spacer";
            if (one === "span[data-active]") return this.type === "MdSymbol";
            if (one === "[data-footnote-label]") return this.type === "FootnoteDef";
            return this.nodeName === one.toUpperCase();
        });
    }
    closest(sel: string): El | null {
        return this.matches(sel) ? this : (this.parentElement?.closest(sel) ?? null);
    }
    getAttribute = () => this.id;
    hasAttribute = (name: string) => name === "data-render-id" && !!this.id;
    querySelector(sel: string): El | null {
        if (sel === ":scope > summary") return this.children.find((c) => c.nodeName === "SUMMARY") ?? null;
        for (const c of this.children) {
            const found = c.matches(sel) ? c : c.querySelector(sel);
            if (found) return found;
        }
        return null;
    }
    querySelectorAll = () => [];
}
class Txt extends Leaf {
    nodeType = 3;
    nodeName = "#text";
    constructor(public textContent: string) {
        super();
    }
}
g.HTMLElement = El;
const texts = (n: El | Txt): Txt[] => (n instanceof Txt ? [n] : n.childNodes.flatMap(texts));
const nodes = (n: El | Txt): (El | Txt)[] => [n, ...(n as El).childNodes.flatMap(nodes)];
const mount = (n: any): El => {
    const el = new El(n.htmlProps_?.["data-render-id"] ? n.uuid_ : null, HtmlTags[n.htmlType_ as keyof typeof HtmlTags]?.toUpperCase(), n.htmlType_);
    el.replaceChildren(...(n.children_ ? n.children_.filter((c: any) => !NonRenderedElements.has(c.htmlType_)).map(mount) : n.text_ && !["HR", "IMG", "BR"].includes(el.nodeName) ? [new Txt(n.text_)] : []));
    return el;
};

type Point = [Txt, number];
const TEXT = "你好";
class Page {
    s: Store;
    root: El;
    c: any;
    /** Where the kernel put the caret at compositionstart. */
    caret: Point | null = null;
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
                return {
                    startContainer: range.startContainer as El | Txt,
                    startOffset: range.startOffset,
                    endContainer: range.endContainer as El | Txt,
                    selectNodeContents: (n: El) => (el = n),
                    setEnd: (n: Txt, o: number) => (text = upTo(el, [n, o])),
                    toString: () => text,
                    commonAncestorContainer: this.root,
                    collapsed: false,
                    setStartBefore(n: El) {
                        this.startContainer = n.parentElement!;
                        this.startOffset = n.parentElement!.childNodes.indexOf(n);
                    },
                    collapse() {
                        this.endContainer = this.startContainer;
                        this.collapsed = true;
                    },
                    deleteContents() {
                        if (this.collapsed) return;
                        const all = nodes(el).filter((n) => !n.childNodes.length);
                        for (const t of all.slice(all.indexOf(a) + 1, all.indexOf(b))) {
                            if (!el.contains(t) || t === this.startContainer) continue;
                            // The outermost element without an end of the range.
                            let gone: El | Txt = t;
                            while (![a, b].some((x) => gone.parentElement!.contains(x))) gone = gone.parentElement!;
                            gone.remove();
                        }
                        const rest = b.textContent.slice(end[1]);
                        if (a !== b) b.textContent = rest;
                        a.textContent = a.textContent.slice(0, start[1]) + (a === b ? rest : "");
                    },
                };
            },
        };
        this.caret = null;
        g.document = {
            activeElement: this.root,
            getSelection: () => ({ rangeCount: 1, isCollapsed: false, anchorNode: a, getRangeAt: () => range, collapse: (n: Txt, o: number) => (this.caret = [n, o]) }),
            createTextNode: (text: string) => new Txt(text),
            createElement: (tag: string) => new El(null, tag.toUpperCase()),
        };
        const at = ([node]: Point) => node.parentElement!.closest("[data-render-id]")!;
        this.s.setCursorInfo_({ uuid: at(start).id!, offset: upTo(at(start), start).length }, { uuid: at(end).id!, offset: upTo(at(end), end).length });
        return [start, end];
    }
    /** What a browser does to the DOM: covered elements go, the last block joins the first. */
    private native([a, from]: Point, [b, to]: Point, text: string) {
        if (this.caret) {
            const [node, at] = this.caret;
            node.textContent = node.textContent.slice(0, at) + text + node.textContent.slice(at);
            return;
        }
        const all = texts(this.root);
        const [i, j] = [all.indexOf(a), all.indexOf(b)];
        const rest = b.textContent.slice(to);
        const blockOf = (t: Txt) => t.parentElement!.closest("[data-render-id]")!;
        const [first, last] = [blockOf(a), blockOf(b)];
        for (const t of all.slice(i + 1, j + 1)) t.parentElement!.remove();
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
        if (first !== last) last.remove();
        // Chrome, all of a code block's text: the inner element goes as well.
        else if (first.parentElement !== this.root && first.textContent === text) {
            first.parentElement!.replaceChildren(...first.parentElement!.childNodes.filter((c) => c !== first), new Txt(text));
        }
    }
    compose(ends: [Point, Point], text: string, during?: () => void) {
        this.c.handleCompositionStart_();
        this.native(ends[0], ends[1], text);
        during?.();
        this.c.handleCompositionEnd_({ data: text, preventDefault() {} });
    }
    type(text: string) {
        this.c.handleBeforeInput_({ inputType: "insertText", data: text, preventDefault() {} });
    }
}

const LINE = "一段話很長，有 **粗體字** 也有 `程式碼` 結尾。";
const DETAILS = "<details open>\n<summary>標</summary>\n\n內文\n\n後文\n\n</details>";
/** Across blocks, from and to every kind of block that has hidden syntax. */
const ACROSS: [string, string, string, string][] = [
    ["over a details", `前段\n\n${DETAILS}`, "前", "後文"],
    ["into a details body", `前段\n\n${DETAILS}\n\n尾`, "段", "內"],
    ["into a summary", `前段\n\n<details>\n<summary>標題</summary>\n\n內文\n\n</details>`, "段", "標"],
    ["from a summary", `${DETAILS}\n\n尾段`, "標", "尾"],
    ["into a code block", "前段\n\n```js\nconst a = 1;\nlet b;\n```", "段", "const"],
    ["over a code block", "前段\n\n```js\nconst a;\n```\n\n尾", "段", "const a;"],
    ["from a code block", "```js\nconst a;\n```\n\n尾段", "a;", "尾"],
    ["into a table", "前段\n\n| 甲 | 乙 |\n| --- | --- |\n| 丙丙 | 丁 |", "段", "丙"],
    ["heading to heading", "## 標題\n\n段\n\n### 小標", "題", "小"],
    ["from the start of a heading", "## 標題\n\n段落", "標題", "段"],
    ["from a formatted word", "**粗體** 字\n\n有 *斜體* 尾", "粗體", "斜"],
    ["from a line of code", "```js\nconst a;\nlet b;\n```\n\n尾段", "let", "尾"],
    ["footnotes", "[^1]: 甲乙\n[^2]: 丙丁", "乙", "丙"],
];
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
    ...ACROSS,
];
// —— while composing: what is on screen, block by block ——
const shown = (n: El | Txt): string =>
    n instanceof Txt ? (n.parentElement!.checkVisibility() ? n.textContent.replaceAll("\u200B", "") : "") : n.childNodes.map(shown).join("");
for (const [where, input, first, last] of CASES) {
    const id = `composing, ${where}`;
    safe(id, () => {
        const p = new Page(input);
        const ends = p.select(first, last);
        const [[a, from], [b, to]] = ends;
        const all = texts(p.root);
        const cut = (list: Txt[]) => list.map(shown).join("");
        const want = cut(all.slice(0, all.indexOf(a))) + shown(a).slice(0, from) + TEXT + shown(b).slice(to) + cut(all.slice(all.indexOf(b) + 1));
        p.compose(ends, TEXT, () => {
            const [node, at] = p.caret ?? [];
            // Never at the start of a text node or after a line break.
            check(`${id}: a caret behind its own character, not in syntax`, node?.textContent[at! - 1] === "\u200B" && !node.parentElement!.closest("span[data-active]"), [node?.textContent, at]);
            check(`${id}: the text is in sight, and nothing else changed`, shown(p.root) === want, [shown(p.root), want]);
            const empty = nodes(p.root).filter((n) => n instanceof El && n.id && n !== p.root && n.type !== "EmptyP" && !shown(n));
            check(`${id}: no empty block left`, !empty.length, empty.map((n) => n.nodeName));
            check(`${id}: no details without a summary`, nodes(p.root).every((n) => n.nodeName !== "DETAILS" || (n as El).querySelector(":scope > summary")));
        });
    });
}
safe("from an empty paragraph", () => {
    const p = new Page("前\n\n後面");
    const ends = p.select("前", "後");
    const br = new El(null, "BR");
    ends[0][0].parentElement!.append(br);
    Object.assign(g.document.getSelection().getRangeAt(0), { startContainer: br, startOffset: 0 });
    p.compose(ends, TEXT, () => check("from an empty paragraph: composed beside its <br>, not in it", !!p.caret && !br.childNodes.length && shown(p.root) === `${TEXT}面`, shown(p.root)));
});
safe("the rest of the last line", () => {
    const p = new Page("一段話\n\n後面");
    p.compose(p.select("段話", "後"), TEXT, () => {
        const lines = p.root.children.filter((c) => shown(c)).map(shown).join("|");
        check("the rest of the last line joins the first", lines === `一${TEXT}面`, lines);
    });
});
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
// Every block a document can have at its top level. The kernel has to know its
// own nodes there: what is not one stays on screen as a host's layer.
const BLOCKS: Record<string, string> = {
    paragraph: "段", "blank lines": "段\n\n\n\n段", heading: "# 標", quote: "> 引", footnote: "[^1]: 註",
    rule: "---", "raw HTML": "<div>\n碼\n</div>", list: "- 項", "empty item": "- ", "ordered list": "1. 項", checkboxes: "- [ ] 項",
    table: "| 甲 |\n| --- |\n| 乙 |", code: "```js\na\n```", "empty code": "```\n\n```", "indented code": "    a", math: "$$\nx\n$$",
    details: "<details open>\n<summary>標</summary>\n\n文\n\n</details>", "empty details": "<details>\n<summary></summary>\n\n</details>",
    image: "![圖](u)",
};
for (const [name, input] of Object.entries(BLOCKS))
    safe(`${name} at the top level`, () => {
        const html = renderToStaticMarkup(createElement(api.DOMDProvider as any, { initMd: input, editable: true }, createElement(api.DOMD as any)));
        // The markup of each child of the root.
        const inner = html.slice(html.indexOf(">", html.indexOf("data-domd-root")) + 1);
        const children: string[] = [];
        let [depth, from] = [0, 0];
        for (const tag of inner.matchAll(/<(\/?)([a-z0-9]+)[^>]*?(\/?)>/g)) {
            if (tag[1]) depth -= 1;
            else if (!tag[3]) depth += 1;
            if (depth < 0) break;
            if (!depth) children.push(inner.slice(from, (from = tag.index + tag[0].length)));
        }
        const unknown = children.filter((c) => !/ data-(render-id|domd-block)="/.test(c));
        check(`${name} at the top level: known as the kernel's`, children.length > 0 && !unknown.length, unknown.map((c) => c.slice(0, 80)));
        const p = new Page(`前段\n\n${input}\n\n後段`);
        const ends = p.select("前", "後段");
        p.s.setSelectAll_();
        p.root.append(new El(null, "ASIDE"));
        p.compose(ends, TEXT, () => check(`select all, ${name}: nothing of it left`, p.root.children.map((c) => c.nodeName).join() === "DIV,ASIDE", p.root.children.map((c) => c.nodeName)));
        const q = new Page(`前段\n\n${input}\n\n後段`);
        q.compose(q.select("段", "後"), TEXT, () => check(`composing over ${name}: nothing of it left`, q.root.children.length === 1 && shown(q.root) === `前${TEXT}段`, q.root.children.map((c) => c.nodeName)));
    });
safe("into an empty code block", () => {
    // Its only text is a zero-width pad: nothing to see.
    const p = new Page("前段\n\n```\n\n```");
    const pre = p.root.children.find((c) => c.nodeName === "PRE")!;
    const code = nodes(pre).find((n) => n.nodeName === "CODE") as El;
    code.replaceChildren(new Txt("末\u200B"));
    p.compose(p.select("段", "末"), TEXT, () => check("into an empty code block: no block left", !p.root.children.includes(pre), p.root.children.map((c) => c.nodeName)));
});
for (const [name, input, tag] of [["rule", "---", "HR"], ["image", "![圖](u)", "IMG"]])
    safe(`${name} after the selection`, () => {
        const p = new Page(`前段\n\n<details open>\n<summary>標</summary>\n\n內文\n\n${input}\n\n</details>`);
        p.compose(p.select("段", "內文"), TEXT, () => check(`${name} after the selection: stays`, nodes(p.root).some((n) => n.nodeName === tag), p.root.children.map((c) => c.nodeName)));
    });
safe("select all in a render window", () => {
    const p = new Page("前段\n\n後段");
    const ends = p.select("前", "後段");
    p.s.setSelectAll_();
    p.root.replaceChildren(new El(null, "DIV", "spacer"), ...p.root.childNodes, new El(null, "DIV", "spacer"));
    p.compose(ends, TEXT, () => check("select all in a render window: no spacer left", p.root.children.length === 1, p.root.children.length));
});
for (const [where, input, first, last] of [
    ["two blocks", `${LINE}\n\n後面`, "一段", "後面"],
    ["one paragraph", "一段話", "一段話", "一段話"],
    ["only a code block", "```js\nconst a;\n```", "const a;", "const a;"],
])
    safe(`select all, ${where}`, () => {
        const id = `select all, ${where}`;
        const p = new Page(input);
        const ends = p.select(first, last);
        p.s.setSelectAll_();
        // A layer the host puts into the root (its own caret).
        p.root.append(new El(null, "ASIDE"));
        const before = nodes(p.root);
        p.compose(ends, TEXT, () => {
            const left = p.root.children.filter((c) => c.checkVisibility()).map((c) => `${c.nodeName}:${shown(c)}`).join();
            check(`${id}: only the composed text and the host's layer left`, left === `DIV:${TEXT},ASIDE:`, left);
        });
        check(`${id}: replaced`, md(p.s) === TEXT, md(p.s));
        check(`${id}: every node back in place`, nodes(p.root).every((n, i) => n === before[i]) && nodes(p.root).length === before.length);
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
safe("a selection into another editor", () => {
    const p = new Page(LINE);
    const ends = p.select("一段", "結尾。");
    Object.assign(g.document.getSelection().getRangeAt(0), { commonAncestorContainer: new El() });
    const before = nodes(p.root);
    p.c.handleCompositionStart_();
    check("a selection into another editor: nothing deleted", !p.caret && nodes(p.root).length === before.length && ends[0][0].textContent.includes("一段"), nodes(p.root).length);
});
safe("removed during the composition", () => {
    // Firefox then ends the composition with no text, on the detached editor.
    const p = new Page(LINE);
    p.select("一段", "結尾。");
    p.s.setSelectAll_();
    p.c.handleCompositionStart_();
    Object.assign(p.root, { isConnected: false });
    p.c.handleCompositionEnd_({ data: "", preventDefault() {} });
    check("removed during the composition: text unchanged", md(p.s) === LINE, md(p.s));
    check("removed during the composition: composition closed", !p.s.duringComposition);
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

// Firefox focuses a clicked <summary>. Setting the caret then moves the focus
// and ends the composition, so the editor takes the focus back beforehand.
const summaryFocused = (focus: () => void) => {
    const p = new Page(`${DETAILS}\n\n尾段`);
    const ends = p.select("標", "尾");
    Object.assign(g.document, { activeElement: nodes(p.root).find((n) => n.nodeName === "SUMMARY") });
    Object.assign(p.root, { focus });
    return { p, ends };
};
safe("a focused summary", () => {
    const { p, ends } = summaryFocused(() => {});
    p.compose(ends, TEXT, () => check("a focused summary: the caret is left alone", !p.caret));
});
g.requestAnimationFrame = (run: () => void) => setTimeout(run, 0);
g.cancelAnimationFrame = clearTimeout;
for (const editable of [true, false]) {
    let taken = 0;
    const { p } = summaryFocused(() => (taken += 1));
    p.s.setEditable(editable);
    p.c.handleSelectionChange_();
    await new Promise((done) => setTimeout(done, 200));
    check(`a selection from a focused summary, ${editable ? "editable" : "read-only"}: focus`, taken === (editable ? 1 : 0), taken);
}

rawLog(`compose-over-selection: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
