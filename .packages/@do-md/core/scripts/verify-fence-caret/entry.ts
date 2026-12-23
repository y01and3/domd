/**
 * Caret after a typed closing code fence: the closing ``` is typed on the last
 * line of an unclosed block, which then closes with the caret marker right
 * after the closer. The fence lines render no DOM, so the caret must be
 * reported where the DOM can hold it (the code's end), or the replay
 * collapses the selection onto nothing.
 * Run: sh scripts/verify-fence-caret/run.sh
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
import Renderer from "../../src/editor/render/react/components/Renderer";

type Store = InstanceType<typeof EditorStore>;
const all = (n: any): any[] => (n ? [n, ...(n.children_ || []).flatMap(all)] : []);
const find = (s: Store, type: string) => all(s.renderData_).find((n) => n.htmlType_ === type);
const sig = (n: any): string =>
    !n
        ? "none"
        : `${n.htmlType_}` +
          (n.text_ !== undefined ? `(${JSON.stringify(n.text_)})` : "") +
          (n.children_ ? `[${n.children_.map(sig).join(",")}]` : "");
const safe = (name: string, run: () => void) => {
    try {
        run();
    } catch (e) {
        check(`${name}: no throw`, false, String(e));
    }
};

// Controller input through a minimal DOM (one render element, caret in it).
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
for (const [name, input, dom] of [
    ["closing ``` typed", "```\nx^2\n``", "x^2\n```"],
    ["closing ``` typed, with a language", "```js\nx^2\n``", "x^2\n```"],
]) {
    safe(name, () => {
        const s = load(input);
        const pc = find(s, "PreCode");
        check(`${name}: PreCode found`, !!pc, sig(s.renderData_));
        if (!pc) return;
        withCaret(pc.uuid_, dom, dom.length);
        new EditorController({ textAreaDom: {} as any, editorStore: s }).parseInCursor_();
        check(`${name}: closed`, s.toMarkdown().startsWith(input + "`"), s.toMarkdown());
        replayIn(name, s, "x^2");
    });
}

rawLog(`fence-caret: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
