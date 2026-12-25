/**
 * `<details>` blocks: byte-exact round trip and edits inside the block.
 * Run: sh scripts/verify-details/run.sh
 *
 * Every raw byte of the tags sits in a hidden span, so toMarkdown gives the
 * input back. Edits inside keep the Detail's uuid (no remount), a caret
 * marker never lands in the text, Backspace at the content start keeps the
 * content, and Enter in the summary moves the caret instead of splitting.
 */
import { readFileSync } from "node:fs";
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
const MARKER = "\uE000";

const detailOf = (s: Store) =>
    (s.renderData_ as ParentRenderData).children_.find((c) => c.htmlType_ === "Detail") as
        | ParentRenderData
        | undefined;
/** First node carrying data-render-id in a subtree (the caret's block). */
const firstRender = (n: any): any => {
    if (!n) return undefined;
    if (n.htmlProps_?.["data-render-id"]) return n;
    for (const c of n.children_ || []) {
        const r = firstRender(c);
        if (r) return r;
    }
    return undefined;
};
const summaryP = (s: Store) => firstRender(detailOf(s)?.children_.find((c) => c.htmlType_ === "Summary"));
/** The content's first block: the child after the summary close span. */
const contentFirst = (s: Store) => {
    const d = detailOf(s);
    if (!d) return undefined;
    const i = d.children_.findIndex((c) => c.htmlType_ === "Summary");
    return i === -1 ? undefined : d.children_[i + 2];
};

// —— parse matrix ——
const BASE = "<details>\n<summary>可展開的區塊</summary>\n\n裡面的內容。\n\n</details>";
roundTrip("base", BASE, "Detail");
roundTrip("blank line after", BASE + "\n\nafter", "Detail|LineBrBr|P");
roundTrip("line after", BASE + "\nafter", "Detail|LineBr|P");
roundTrip("open", "<details open>\n<summary>s</summary>\nbody\n</details>", "Detail");
roundTrip("one line", "<details><summary>s</summary>body</details>", "Detail");
roundTrip("indented summary, list and code", "<details>\n  <summary>s</summary>\n- a\n- b\n\n```js\nx\n```\n</details>", "Detail");
roundTrip(
    "two blocks",
    "<details>\n<summary>**s**</summary>\n\nx\n\n</details>\n\n<details>\n<summary>t</summary>\n\ny\n\n</details>",
    "Detail|LineBrBr|Detail",
);
roundTrip("empty summary and content", "<details>\n<summary></summary>\n\n</details>", "Detail");
// Fallbacks pinned to what the parser gave before <details> was enabled.
roundTrip(
    "nested falls back to HTML",
    "<details>\n<summary>a</summary>\n<details>\n<summary>b</summary>\nx\n</details>\n</details>",
    "HTML|LineBr|P",
);
roundTrip("no close", "<details>\n<summary>s</summary>\nno close", "P");
{
    const s = load("<details open>\n<summary>s</summary>\nbody\n</details>");
    check("open: prop", detailOf(s)?.htmlProps_?.open === true, detailOf(s)?.htmlProps_);
}

// —— typing inside: text, shape, uuid kept ——
const edit = (name: string, at: (s: Store) => any, offset: number, text: string, want: string) => {
    const s = load(BASE);
    const id = detailOf(s)?.uuid_;
    const target = at(s);
    if (!target) {
        check(`${name}: target found`, false, types(s));
        return s;
    }
    s.insertText(text, { uuid: target.uuid_, offset });
    check(`${name}: text`, md(s) === want, { got: md(s), want });
    check(`${name}: shape`, types(s) === "Detail", types(s));
    check(`${name}: Detail uuid kept`, !!id && detailOf(s)?.uuid_ === id, { before: id, after: detailOf(s)?.uuid_ });
    return s;
};
edit("summary start", summaryP, 0, "X", "<details>\n<summary>X可展開的區塊</summary>\n\n裡面的內容。\n\n</details>");
edit("summary end", summaryP, 6, "X", "<details>\n<summary>可展開的區塊X</summary>\n\n裡面的內容。\n\n</details>");
edit("content start", contentFirst, 0, "X", "<details>\n<summary>可展開的區塊</summary>\n\nX裡面的內容。\n\n</details>");
const undoStore = edit(
    "content end",
    contentFirst,
    6,
    "X",
    "<details>\n<summary>可展開的區塊</summary>\n\n裡面的內容。X\n\n</details>",
);
edit("content blank line", contentFirst, 2, "\n\n", "<details>\n<summary>可展開的區塊</summary>\n\n裡面\n\n的內容。\n\n</details>");
// Guard against a vacuous pass: the edit must have changed the text first.
check("undo: edit applied", md(undoStore) !== BASE, md(undoStore));
undoStore.undo();
check("undo", md(undoStore) === BASE, md(undoStore));

// —— adding ` open` through replaceRanges ——
{
    const s = load(BASE);
    const id = detailOf(s)?.uuid_;
    const r = s.replaceRanges({ start: "<details".length, end: "<details".length, text: " open" });
    const want = BASE.replace("<details>", "<details open>");
    check("replaceRanges open: applied", r.applied === 1, r);
    check("replaceRanges open: text", md(s) === want, { got: md(s), want });
    check("replaceRanges open: prop", detailOf(s)?.htmlProps_?.open === true, detailOf(s)?.htmlProps_);
    check("replaceRanges open: Detail uuid kept", !!id && detailOf(s)?.uuid_ === id);
}

// —— a newline in the summary degrades the block without writing the caret marker ——
{
    const s = load(BASE);
    const sel = s.setSelection({ search: "可展開的區塊", collapse: "end" });
    check("summary newline: selection", sel.applied, sel);
    s.insertText("\n");
    const want = BASE.replace("可展開的區塊", "可展開的區塊\n");
    check("summary newline: no CursorMarker", !md(s).includes(MARKER), md(s));
    check("summary newline: text", md(s) === want, { got: md(s), want });
}

// —— Backspace at the content start (moveToPreSiblingLastRender_) keeps the content ——
{
    const s = load(BASE);
    const first = contentFirst(s);
    check("backspace: target found", !!first, types(s));
    if (first) {
        s.chainProduceParsedData_((chain) => {
            chain.moveToPreSiblingLastRender_(first.uuid_, true);
        });
    }
    check("backspace: content survives", md(s).includes("裡面的內容。"), md(s));
    check("backspace: text unchanged", md(s) === BASE, md(s));
}

// —— Enter in the summary moves the caret to the content, no split ——
{
    const s = load(BASE);
    const p = summaryP(s);
    const first = firstRender(contentFirst(s));
    check("enter in summary: targets found", !!p && !!first, types(s));
    if (p && first) {
        // Minimal DOM: one render element holding the summary text, caret at its end.
        const text = "可展開的區塊";
        const g = globalThis as any;
        g.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
        class FakeElement {
            nodeType = 1;
            parentElement = null;
            childNodes = [{ nodeType: 3, textContent: text, childNodes: [] }];
            closest(sel: string) {
                return sel.includes("data-render-id") ? this : null;
            }
            getAttribute() {
                return p.uuid_;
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
            endOffset: text.length,
            commonAncestorContainer: el,
            cloneRange: () => ({
                selectNodeContents() {},
                setEnd() {},
                toString: () => text,
                commonAncestorContainer: el,
            }),
        };
        g.document = { getSelection: () => ({ rangeCount: 1, getRangeAt: () => range }) };
        const controller = new EditorController({ textAreaDom: {} as any, editorStore: s });
        controller.handleEnterInCursor_(false);
        check("enter in summary: text unchanged", md(s) === BASE, md(s));
        check("enter in summary: shape", types(s) === "Detail", types(s));
        const c = s.startCursorInfo;
        check("enter in summary: caret at content start", c?.uuid === first.uuid_ && c?.offset === 0, {
            got: c,
            want: first.uuid_,
        });
    }
}

// CSS source (headless can't render): marker rules and label variables.
{
    const css = readFileSync("src/editor/style/DOMD.module.css", "utf8");
    check(
        "css: summary placeholder variable",
        css.includes('content: var(--domd-summary-placeholder, "Toggle");'),
    );
    check(
        "css: empty-body placeholder variable",
        css.includes('content: var(--domd-details-empty-placeholder, "Empty toggle");'),
    );
    check("css: closed marker", /\n\.Summary::before\s*\{[^}]*content:\s*""/.test(css));
    check(
        "css: open marker rotates",
        /\n\.Detail\[open\] > \.Summary::before\s*\{[^}]*rotate\(90deg\)/.test(css),
    );
    // The summary reaches under the marker, so a click on it toggles.
    const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0] ?? "";
    const px = (selector: string, prop: string) =>
        Number(rule(selector).match(new RegExp(`\\n    ${prop}: (-?\\d+)px;`))?.[1]);
    const gutter = px(".Detail", "padding-left");
    check("css: no browser label without a summary", rule(".Detail:not(:has(> .Summary))").includes("display: none"));
    check("css: summary covers the marker's gutter", gutter > 0 && px(".Summary", "padding-left") === gutter, gutter);
    check("css: summary text stays in place", gutter > 0 && px(".Summary", "margin-left") === -gutter, gutter);
    const left = px(".Summary::before", "left");
    check("css: marker inside the gutter", left >= 0 && left < gutter, left);
}

rawLog(`details: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
