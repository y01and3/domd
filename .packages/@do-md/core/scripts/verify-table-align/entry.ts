/**
 * Table column alignment from the delimiter row (`:--`, `:-:`, `--:`).
 * Run: sh scripts/verify-table-align/run.sh
 *
 * TH/TD carry `htmlProps_.style.textAlign`; toMarkdown writes the colons
 * back, with a delimiter width floor (3 centre, 2 left/right, 1 none) so the
 * canonical form is a fixed point and an empty column still gets a `-`.
 * Structural ops and text edits keep the alignment.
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

/** Per row: each cell's textAlign ("-" when unset), rows joined by " / ". */
const aligns = (store: InstanceType<typeof EditorStore>) => {
    const out: string[][] = [];
    const walk = (n: any) => {
        if (n.htmlType_ === "TR") out.push(n.children_.map((c: any) => c.htmlProps_?.style?.textAlign ?? "-"));
        n.children_?.forEach(walk);
    };
    walk(store.renderData_);
    return out.map((r) => r.join(",")).join(" / ");
};
const tableOf = (store: InstanceType<typeof EditorStore>) =>
    (store.renderData_ as ParentRenderData).children_.find((c) => c.htmlType_ === "Table") as ParentRenderData;
const md = (store: InstanceType<typeof EditorStore>) => toMarkdown(store.renderData_);

// —— parse, canonical form, fixed point ——
const DOC = "| L | C | R | N |\n| :--- | :---: | ---: | --- |\n| a | b | c | d |\n| e |";
{
    const s = load(DOC);
    const canonical = md(s);
    check("canonical", canonical === "| L  | C   | R  | N |\n| :- | :-: | -: | - |\n| a  | b   | c  | d |\n| e  |", { canonical });
    check("aligns", aligns(s) === "left,center,right,- / left,center,right,- / left", { got: aligns(s) });
    check("fixed point", md(load(canonical)) === canonical, md(load(canonical)));
    roundTrip("canonical round trip", canonical, "Table");
}
{
    const t = load("| head one | h2 |\n| :------: | --:");
    check("no trailing pipe", md(t).includes("| :------: | -: |"), md(t));
    check("no trailing pipe: aligns", aligns(t) === "center,right", aligns(t));
}
roundTrip("unaligned table unchanged", "| a | b |\n| - | - |\n| 1 | 2 |", "Table");

// —— structural ops keep alignment ——
const ALIGNED = "| L  | C   | R  | N |\n| :- | :-: | -: | - |\n| a  | b   | c  | d |";
{
    const s = load(ALIGNED);
    check("addTableRow: ok", s.addTableRow(tableOf(s).uuid_));
    check("addTableRow: new row aligned", aligns(s) === "left,center,right,- / left,center,right,- / left,center,right,-", aligns(s));
    check("addTableRow: delimiter kept", md(s).split("\n")[1] === "| :- | :-: | -: | - |", md(s));
}
{
    const s = load(ALIGNED);
    check("addTableColumn(1): ok", s.addTableColumn(tableOf(s).uuid_, 1));
    check("addTableColumn(1): aligns", aligns(s) === "left,-,center,right,- / left,-,center,right,-", aligns(s));
    check("addTableColumn(1): delimiter", md(s).split("\n")[1] === "| :- | - | :-: | -: | - |", md(s));
}
{
    const s = load(ALIGNED);
    check("deleteTableColumn(0): ok", s.deleteTableColumn(tableOf(s).uuid_, 0));
    check("deleteTableColumn(0): aligns", aligns(s) === "center,right,- / center,right,-", aligns(s));
    check("deleteTableColumn(0): delimiter", md(s).split("\n")[1] === "| :-: | -: | - |", md(s));
}
{
    const s = load(ALIGNED + "\n| e  | f   | g  | h |");
    check("deleteTableRow(0): ok", s.deleteTableRow(tableOf(s).uuid_, 0));
    check("deleteTableRow(0): aligns", aligns(s) === "left,center,right,- / left,center,right,-", aligns(s));
    check("deleteTableRow(0): text", md(s) === "| L  | C   | R  | N |\n| :- | :-: | -: | - |\n| e  | f   | g  | h |", md(s));
}

// —— typing in an aligned cell, then undo ——
{
    const s = load(ALIGNED);
    const cell = (tableOf(s).children_[1] as ParentRenderData).children_[0] as ParentRenderData;
    const p = (cell.children_[1] as ParentRenderData).children_[0];
    s.insertText("x", { uuid: p.uuid_, offset: 1 });
    check("insertText: text", md(s) === "| L  | C   | R  | N |\n| :- | :-: | -: | - |\n| a  | bx  | c  | d |", md(s));
    check("insertText: aligns", aligns(s) === "left,center,right,- / left,center,right,-", aligns(s));
    s.undo();
    check("undo: back to canonical", md(s) === ALIGNED, md(s));
    check("undo: aligns", aligns(s) === "left,center,right,- / left,center,right,-", aligns(s));
}

// —— an alignment-only text edit reaches the kept cells (merge) ——
{
    const s = load("| a | b |\n| - | - |");
    const r = s.replaceText({ search: "| - | - |", replace: "| :-: | -: |" });
    check("replaceText: applied", r.applied === 1, r);
    check("replaceText: aligns", aligns(s) === "center,right", aligns(s));
    check("replaceText: text", md(s) === "| a   | b  |\n| :-: | -: |", md(s));
}
{
    const s = load("| a   | b  |\n| :-: | -: |");
    s.replaceText({ search: "| :-: | -: |", replace: "| - | - |" });
    check("replaceText: alignment removed", aligns(s) === "-,-", aligns(s));
    check("replaceText: removed text", md(s) === "| a | b |\n| - | - |", md(s));
}

// —— an empty column still serializes a valid delimiter ——
{
    const e = load("| a |  |\n| - |  |");
    check("empty column gets a dash", md(e).split("\n")[1] === "| - | - |", md(e));
}

rawLog(`table-align: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
