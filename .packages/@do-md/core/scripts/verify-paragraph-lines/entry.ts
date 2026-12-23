/**
 * A paragraph line that looks like a block start but is not one
 * (`#tag`, `-x`, `>x`, `1.x`) stays in the paragraph.
 * Run: sh scripts/verify-paragraph-lines/run.sh
 *
 * parseP skipped such a line without breaking, then sliced the remainder
 * by the shortened paragraph length: "a\n#foo\nb" serialized as "a\nb\noo\nb".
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

const types = (store: InstanceType<typeof EditorStore>) =>
    ((store.renderData_ as ParentRenderData).children_ || [])
        .map((c) => String(c.htmlType_))
        .filter((t) => t !== "EmptyP")
        .join("|");

const roundTrip = (name: string, md: string, shape: string) => {
    const store = new EditorStore({ editable: true, initMd: md });
    const out = toMarkdown(store.renderData_);
    check(`${name}: round trip`, out === md, { got: out, want: md });
    check(`${name}: shape`, types(store) === shape, { got: types(store), want: shape });
};

// —— look-alikes stay in the paragraph ——
roundTrip("hash without space", "a\n#foo\nb", "P");
roundTrip("lone hash", "a\n#\nb", "P");
roundTrip("CJK hashtag", "今天\n#標籤\n明天", "P");
roundTrip("hashtag on the last line", "今天\n#標籤", "P");
roundTrip("seven hashes", "a\n####### x\nb", "P");
roundTrip("dash without space", "a\n-x\nb", "P");
roundTrip("quote without space", "a\n>x\nb", "P");
roundTrip("number without dot-space", "a\n1.x\nb", "P");

// —— real block starts still close the paragraph (unchanged behaviour) ——
roundTrip("heading", "a\n# h\nb", "P|LineBr|H1|LineBr|P");
roundTrip("list", "a\n- x", "P|LineBr|Ul");
roundTrip("table", "a\n| x |\n| - |", "P|LineBr|Table");

// —— typing the line goes through the same reparse ——
{
    const store = new EditorStore({ editable: true, initMd: "今天\n明天" });
    const p = (store.renderData_ as ParentRenderData).children_[0];
    store.insertText("#標籤\n", { uuid: p.uuid_, offset: 3 });
    const md = toMarkdown(store.renderData_);
    check("typed hashtag line kept", md === "今天\n#標籤\n明天", { got: md });
}

rawLog(`paragraph-lines: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
