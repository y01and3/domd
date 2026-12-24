/**
 * Text typed or composed right after a heading's `# `: the browser writes it
 * into the prefix symbol's text node. The symbol has to remount, or its old
 * text stays in the DOM and the next read takes it into the model again.
 * Run: sh scripts/verify-heading-dirty-dom/run.sh
 *
 * The DOM is modelled by React's rule: a leaf with the same keys and the same
 * text is skipped and keeps whatever the browser wrote into it.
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
const safe = (name: string, run: () => void) => {
    try {
        run();
    } catch (e) {
        check(`${name}: no throw`, false, String(e));
    }
};

interface Leaf {
    key: string;
    text: string;
    dom: string;
}
/** Renders the block over the previous DOM. */
const render = (block: any, before: Leaf[] = []): Leaf[] => {
    const walk = (n: any, path: string): Leaf[] => {
        // A top-level block is keyed by its uuid alone.
        const key = path ? `${path}/${n.uuid_}@${n.domVersion_ || 0}` : n.uuid_;
        if (n.children_) return n.children_.flatMap((c: any) => walk(c, key));
        const kept = before.find((l) => l.key === key && l.text === n.text_);
        return [{ key, text: n.text_, dom: kept ? kept.dom : n.text_ }];
    };
    return walk(block, "");
};
const read = (dom: Leaf[]) => dom.map((l) => l.dom).join("");
/** The browser inserts at a text offset, in the first node that reaches it. */
const write = (dom: Leaf[], offset: number, text: string) => {
    let pos = 0;
    for (const leaf of dom) {
        const at = offset - pos;
        if (at <= leaf.dom.length) {
            leaf.dom = leaf.dom.slice(0, at) + text + leaf.dom.slice(at);
            return;
        }
        pos += leaf.dom.length;
    }
};

const g = globalThis as any;
g.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
class FakeElement {
    nodeType = 1;
    parentElement = null;
    childNodes: any[];
    constructor(
        public uuid: string,
        public innerText: string,
    ) {
        this.childNodes = [{ nodeType: 3, textContent: innerText, childNodes: [] }];
    }
    closest = (sel: string) => (sel.includes("data-render-id") ? this : null);
    getAttribute = () => this.uuid;
    hasAttribute = () => false;
    querySelector = () => null;
    querySelectorAll = () => [];
}
g.HTMLElement = FakeElement;

class Page {
    s: Store;
    dom: Leaf[];
    caret: number;
    private uuid: string;
    private c: any;
    constructor(input: string, kind: string, caret: number) {
        this.s = load(input);
        this.uuid = all(this.s.renderData_).find((n) => n.htmlType_ === kind).uuid_;
        this.dom = render(this.block);
        this.caret = caret;
        this.c = new EditorController({ textAreaDom: {} as any, editorStore: this.s });
    }
    get block() {
        return all(this.s.renderData_).find((n) => n.uuid_ === this.uuid);
    }
    get prefixKey() {
        return this.dom[0].key;
    }
    private focus() {
        const el = new FakeElement(this.uuid, read(this.dom));
        const { caret } = this;
        const range = {
            collapsed: true,
            startContainer: el,
            endContainer: el,
            commonAncestorContainer: el,
            cloneRange: () => ({ selectNodeContents() {}, setEnd() {}, toString: () => el.innerText.slice(0, caret), commonAncestorContainer: el }),
        };
        g.document = { getSelection: () => ({ rangeCount: 1, isCollapsed: true, anchorNode: el, getRangeAt: () => range }) };
    }
    /** After an edit: the block that replaced this one, a new DOM, the store's caret. */
    private settle(index: number) {
        this.s.applyPendingText_();
        if (!this.block) this.uuid = all(this.s.renderData_).filter((n) => n.htmlProps_?.["data-render-id"])[index].uuid_;
        this.dom = render(this.block, this.dom);
        if (this.s.startCursorInfo?.uuid === this.uuid) this.caret = this.s.startCursorInfo.offset;
    }
    private get index() {
        return all(this.s.renderData_).filter((n) => n.htmlProps_?.["data-render-id"]).indexOf(this.block);
    }
    type(text: string) {
        const { index } = this;
        write(this.dom, this.caret, text);
        this.caret += text.length;
        this.focus();
        this.c.parseInCursor_();
        this.settle(index);
    }
    /** A key the controller handles on the DOM's text, before the typed text was committed. */
    typeThen(text: string, key: (c: any) => void) {
        const { index } = this;
        write(this.dom, this.caret, text);
        this.caret += text.length;
        this.focus();
        key(this.c);
        this.settle(index);
    }
    compose(text: string) {
        const { index } = this;
        this.focus();
        this.c.handleCompositionStart_();
        write(this.dom, this.caret, text);
        this.c.handleCompositionEnd_({ data: text, preventDefault() {} });
        this.settle(index);
    }
    /** Composition over [from, to) of the body: the browser removes the nodes it covers. */
    composeOver(to: number, text: string) {
        const { index } = this;
        const after = read(this.dom).slice(to);
        this.dom = [{ ...this.dom[0], dom: this.dom[0].dom + text }];
        if (after) this.dom.push({ key: "browser", text: after, dom: after });
        this.caret += text.length;
        this.s.setCompositionSnapshot_(null);
        this.s.setDuringComposition_(true);
        this.focus();
        this.c.handleCompositionEnd_({ data: text, preventDefault() {} });
        this.settle(index);
    }
    is(name: string, want: string) {
        check(`${name}: text`, md(this.s) === want, { got: md(this.s), want });
        check(`${name}: DOM equals the model`, read(this.dom) === toMarkdown(this.block), [read(this.dom), toMarkdown(this.block)]);
    }
}

const PLACES: [string, string, string, number][] = [
    ...[1, 2, 3, 4, 5, 6].map((n): [string, string, string, number] => ["", "#".repeat(n) + " ", `H${n}`, n + 1]),
    ["> ", "## ", "H2", 3],
    ["- ", "# ", "H1", 2],
    ["a\n\n", "## ", "H2", 3],
];
for (const [before, prefix, kind, at] of PLACES) {
    const doc = (text: string) => before + prefix + text;
    const id = JSON.stringify(doc(""));
    safe(`${id}, typed`, () => {
        const p = new Page(doc("標題 x"), kind, at);
        p.type("ab");
        p.is(`${id}, typed`, doc("ab標題 x"));
        p.type("c");
        p.is(`${id}, typed again`, doc("abc標題 x"));
        check(`${id}, typed again: caret`, p.caret === at + 3, p.caret);
    });
    safe(`${id}, composed`, () => {
        const p = new Page(doc("標題 x"), kind, at);
        p.compose("你好");
        p.is(`${id}, composed`, doc("你好標題 x"));
        p.compose("世界");
        p.is(`${id}, composed again`, doc("你好世界標題 x"));
        check(`${id}, composed again: caret`, p.caret === at + 4, p.caret);
    });
}
safe("the text the body starts with", () => {
    // The character diff puts the change after the first equal text.
    for (const text of ["標", "標題"]) {
        const p = new Page("## 標題", "H2", 3);
        p.compose(text);
        p.type("x");
        p.is(`the text the body starts with, ${text}`, `## ${text}x標題`);
    }
});
safe("typed, then typed further on", () => {
    const p = new Page("## 標題文字", "H2", 3);
    write(p.dom, 3, "a");
    p.caret = 6;
    p.type("b");
    p.is("typed, then typed further on", "## a標題b文字");
});
safe("typed, then Backspace", () => {
    const p = new Page("## 標題", "H2", 3);
    p.typeThen("a", (c) => c.deleteInCursor_());
    p.is("typed, then Backspace", "## 標題");
});
safe("typed, then Enter", () => {
    const p = new Page("## 標題", "H2", 3);
    p.typeThen("標", (c) => c.handleEnterInCursor_(false));
    p.is("typed, then Enter", "## 標\n\n標題");
});
for (const [to, text, want] of [[5, "你好", "## 你好"], [4, "你好", "## 你好題"], [5, "標題", "## 標題"], [5, "", "## "]] as const) {
    const name = `composed over the text to ${to}, ${JSON.stringify(text)}`;
    safe(name, () => {
        const p = new Page("## 標題", "H2", 3);
        const { prefixKey } = p;
        p.composeOver(to, text);
        p.is(name, want);
        // React cannot patch a heading whose body element the browser removed.
        check(`${name}: block remounted`, p.prefixKey.split("/")[0] !== prefixKey.split("/")[0], [prefixKey, p.prefixKey]);
    });
}

// —— typing elsewhere leaves the prefix alone ——
for (const [name, input, at] of [
    ["middle", "## 標題文字", 5],
    ["end", "## 標題文字", 7],
    ["middle of a long heading", "## 標題文字很長，第二句也很長，第三句在這裡。", 14],
] as [string, string, number][]) {
    safe(name, () => {
        const p = new Page(input, "H2", at);
        const { prefixKey } = p;
        p.type("ab");
        p.compose("你好");
        p.is(name, input.slice(0, at) + "ab你好" + input.slice(at));
        check(`${name}: prefix node kept`, p.prefixKey === prefixKey, [prefixKey, p.prefixKey]);
        check(`${name}: caret`, p.caret === at + 4, p.caret);
    });
}

rawLog(`heading-dirty-dom: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
