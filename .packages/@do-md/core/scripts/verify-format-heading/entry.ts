/**
 * format() on a selection inside a heading: marks only the selection and keeps
 * the `# ` prefix, as in a paragraph.
 * Run: sh scripts/verify-format-heading/run.sh
 *
 * A heading is [MdSymbol("# "), wrapper], not a flat run of inline nodes.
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
const CM = "\uE000";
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
/** format() over [from, to) of the first block of `type`; offsets count the prefix. */
const run = (input: string, type: string, mark: Mark, from: number, to: number) => {
    const s = load(input);
    const uuid = find(s, type)?.uuid_;
    check(`${JSON.stringify(input)}: ${type} found`, !!uuid, types(s));
    s.format(mark, [{ uuid, offset: from }, { uuid, offset: to }]);
    return s;
};
const fmt = (name: string, input: string, type: string, mark: Mark, from: number, to: number, want: string) =>
    safe(name, () => {
        const s = run(input, type, mark, from, to);
        check(`${name}: text`, md(s) === want, { got: md(s), want });
        check(`${name}: no CursorMarker`, !md(s).includes(CM));
        check(`${name}: still ${type}`, !!find(s, type), types(s));
    });

// —— every mark, every level ——
for (const [mark, open, close] of [
    ["bold", "**", "**"],
    ["italic", "*", "*"],
    ["strike", "~~", "~~"],
    ["highlight", "==", "=="],
    ["underline", "<u>", "</u>"],
] as [Mark, string, string][]) {
    fmt(`${mark} on`, "# heading here", "H1", mark, 2, 9, `# ${open}heading${close} here`);
    const from = 2 + open.length;
    fmt(`${mark} off`, `# ${open}heading${close} here`, "H1", mark, from, from + 7, "# heading here");
}
for (let level = 2; level <= 6; level += 1) {
    const p = "#".repeat(level) + " ";
    fmt(`level ${level}`, `${p}heading here`, `H${level}`, "bold", p.length, p.length + 7, `${p}**heading** here`);
}

// —— selection extents ——
fmt("last word", "# heading here", "H1", "bold", 10, 14, "# heading **here**");
fmt("whole body", "# heading here", "H1", "bold", 2, 14, "# **heading here**");
fmt("whole body off", "# **heading here**", "H1", "bold", 4, 16, "# heading here");
// The controller maps an endpoint right after the prefix to offset 0.
fmt("from the block start", "# heading here", "H1", "bold", 0, 9, "# **heading** here");
fmt("whole block", "# heading here", "H1", "bold", 0, 14, "# **heading here**");
fmt("whole block off", "# **heading here**", "H1", "bold", 0, 18, "# heading here");
fmt("prefix only", "# heading here", "H1", "bold", 0, 2, "# heading here");
fmt("backwards", "# heading here", "H1", "bold", 9, 2, "# **heading** here");
const LONG = "# First clause, second clause, and a third clause that runs on for longer";
fmt("across split text leaves", LONG, "H1", "bold", 8, 22, LONG.replace("clause, second", "**$&**"));

// —— the body formats as a paragraph's text does ——
for (const [body, sel, mark] of [
    ["a **b** c", "c", "bold"],
    ["**b** c", " c", "italic"],
    ["**a b**", "a", "bold"],
    ["~~a b~~ c", "b", "bold"],
    ["a `b c` d", "d", "bold"],
    ["[t](u) d", "d", "strike"],
    ["\\* a", "a", "bold"],
    ["**a** *b*", "b", "bold"],
] as [string, string, Mark][]) {
    safe(body, () => {
        const at = body.indexOf(sel);
        const p = md(run(body, "P", mark, at, at + sel.length));
        const h = md(run(`# ${body}`, "H1", mark, at + 2, at + 2 + sel.length));
        check(`${JSON.stringify(body)}, ${mark} on ${JSON.stringify(sel)}: as in a paragraph`, h === `# ${p}`, { h, p });
    });
}

// —— nested and neighbouring blocks ——
fmt("in a quote", "> # heading here", "H1", "bold", 2, 9, "> # **heading** here");
fmt("in a list item", "- # heading here", "H1", "bold", 2, 9, "- # **heading** here");
fmt("in an ordered item", "1. ## heading here", "H2", "bold", 3, 10, "1. ## **heading** here");
fmt("between blocks", "a\n# heading here\nb", "H1", "bold", 2, 9, "a\n# **heading** here\nb");

// —— the selection survives, so a mark toggles off without reselecting ——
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
again("again, H1", "# heading here", "H1", "heading");
again("again, last word", "# heading here", "H1", "here");
again("again, whole body", "# heading here", "H1", "heading here");
again("again, H3", "### heading here", "H3", "heading");
again("again, in a quote", "> # heading here", "H1", "heading");
again("again, in a list item", "- ## heading here", "H2", "here");
again("again, between blocks", "a\n\n# heading here\n\nb", "H1", "heading");
safe("again, from the block start", () => {
    // The controller maps an endpoint right after the prefix to offset 0.
    const s = run("# heading here", "H1", "bold", 0, 9);
    const ends = () => [s.startCursorInfo?.offset, s.endCursorInfo_?.offset];
    check("again, from the block start: selection", String(ends()) === "4,11", ends());
    s.format("bold");
    check("again, from the block start: bold twice", md(s) === "# heading here", md(s));
    check("again, from the block start: selection after", String(ends()) === "2,9", ends());
});
safe("a single caret", () => {
    const s = load("# heading");
    s.insertText("X", { uuid: find(s, "H1")?.uuid_, offset: 4 });
    check("a single caret: text", md(s) === "# heXading", md(s));
    check("a single caret: no selection", s.startCursorInfo?.offset === 5 && !s.endCursorInfo_, [s.startCursorInfo, s.endCursorInfo_]);
});

// —— undo, and a selection over two blocks ——
safe("undo", () => {
    const s = run("# heading here", "H1", "bold", 2, 9);
    check("undo: formatted first", md(s) === "# **heading** here", md(s));
    s.undo();
    check("undo: text back", md(s) === "# heading here", md(s));
});
safe("heading and the next paragraph", () => {
    const input = "# heading here\n\nnext one";
    const s = load(input);
    const before = s.renderData_;
    s.format("bold", [{ uuid: find(s, "H1")?.uuid_, offset: 2 }, { uuid: find(s, "P")?.uuid_, offset: 4 }]);
    // format() takes one block: nothing may change.
    check("heading and the next paragraph: untouched", s.renderData_ === before && md(s) === input, md(s));
});

// —— the toolbar state reads the same items ——
const state = (name: string, input: string, from: number, to: number, active: boolean) =>
    safe(name, () => {
        const s = load(input);
        const uuid = find(s, "H1")?.uuid_;
        s.setCursorInfo_({ uuid, offset: from }, { uuid, offset: to });
        const got = s.formatState.bold;
        check(`${name}: active, can`, got.active === active && got.can, got);
    });
state("state on a bold word", "# **heading** here", 4, 11, true);
state("state on a plain word", "# **heading** here", 14, 18, false);

rawLog(`format-heading: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
