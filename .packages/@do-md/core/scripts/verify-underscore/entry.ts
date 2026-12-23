/**
 * `_` / `__` / `___` emphasis: headless assertion matrix.
 * Run: sh scripts/verify-underscore/run.sh
 *
 * `_` runs use the same loose matching as `*`, plus CommonMark's intraword
 * rule: a run cannot open after a letter or digit, nor close before one, so
 * `snake_case`, `1_000_000` and `中_斜_文` stay literal.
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

/** Em/Bold/EmBold nodes in document order, after asserting the round trip. */
const emphasis = (md: string) => {
    const store = roundTrip(JSON.stringify(md), md);
    const seen: string[] = [];
    const walk = (n: any) => {
        if (["Em", "Bold", "EmBold"].includes(String(n.htmlType_))) seen.push(String(n.htmlType_));
        n.children_?.forEach(walk);
    };
    walk(store.renderData_);
    return seen.join(",");
};
const em = (md: string, want: string) => {
    const got = emphasis(md);
    check(`${JSON.stringify(md)} → ${want || "literal"}`, got === want, { got });
};

// —— emphasis ——
em("_em_", "Em");
em("__bold__", "Bold");
em("___both___", "EmBold");
em("__粗體__ 與 _斜體_", "Bold,Em");
em("：__粗體__", "Bold");
em("(_x_)", "Em");
em("「_x_」", "Em");
em("_x_，", "Em");
em("__init__.py", "Bold");
em("# _h_ and snake_case", "Em");
em("- _li_ __b__", "Em,Bold");
em("~~_x_~~", "Em");
em("_x snake__case_", "Em");
em("_a*b*c_", "Em,Em");
em("**a_b**", "Bold");

// —— literal: intraword, unclosed, escaped, code, URL ——
for (const lit of [
    "snake_case_name",
    "中_斜_文",
    "𠀀_x_𠀀",
    "1_000_000",
    "_x_1",
    "a__b__c",
    "snake__case__name",
    "foo_bar_ baz",
    "a_b_c_ d",
    "__",
    "\\_not em\\_",
    "`snake_case`",
    "https://e.com/a_b_c",
    "_unclosed",
    "a _b",
]) {
    em(lit, "");
}

// —— typing char by char keeps `snake_case_name` literal ——
{
    const store = load("x");
    const p = (store.renderData_ as ParentRenderData).children_[0];
    let offset = 1;
    for (const ch of " snake_case_name") {
        const at = store.startCursorInfo;
        store.insertText(ch, { uuid: at?.uuid ?? p.uuid_, offset: at?.offset ?? offset });
        offset += 1;
    }
    const md = toMarkdown(store.renderData_);
    check("typed snake_case stays literal", md === "x snake_case_name", { got: md });
    check("typed snake_case: no emphasis", emphasis(md) === "", { got: emphasis(md) });
}

rawLog(`underscore: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
