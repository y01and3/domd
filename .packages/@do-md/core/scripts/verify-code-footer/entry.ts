/**
 * Code block footer: `CodeAreaElement` is exported for a
 * renderComponent[MarkdownType.Pre] override, and its `footer` renders
 * inside the <pre> under viewOnlyProps (e.g. rendered math under the source).
 * Run: sh scripts/verify-code-footer/run.sh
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
import * as api from "../../src";

const MD = "```js\nconst a = 1;\n```";
const render = (footer?: (parsedData: any) => unknown) =>
    renderToStaticMarkup(
        createElement(
            api.DOMDProvider as any,
            {
                editable: false,
                initMd: MD,
                renderComponent: footer
                    ? {
                          [api.MarkdownType.Pre]: ({ parsedData }: any) =>
                              createElement((api as any).CodeAreaElement, { parsedData, footer: footer(parsedData) }),
                      }
                    : undefined,
            },
            createElement(api.DOMD as any),
        ),
    );
/** The <pre> element's markup, render ids blanked (each render mints new ones). */
const preOf = (html: string) =>
    html.slice(html.indexOf("<pre"), html.indexOf("</pre>") + 6).replace(/(render-id)="[^"]*"/g, '$1=""');

check("CodeAreaElement is exported", !!(api as any).CodeAreaElement, Object.keys(api).length);

const safe = (name: string, run: () => void) => {
    try {
        run();
    } catch (e) {
        check(`${name}: no throw`, false, String(e));
    }
};
safe("footer", () => {
    const base = preOf(render());
    const withFooter = preOf(render((p) => createElement("span", { className: "out" }, `lang=${p.htmlProps_.className}`)));
    check("footer: block still renders its code", withFooter.includes("const a = 1;") && withFooter.includes('data-language="js"'), withFooter);
    check("footer: drawn inside the pre", withFooter.includes('<span class="out">lang=language-js</span>'), withFooter);
    const at = withFooter.indexOf('<span class="out">');
    const wrapper = withFooter.slice(withFooter.lastIndexOf("<div", at), at);
    check("footer: wrapper is view-only", wrapper.includes('data-domd-view-only="true"') && wrapper.includes('contentEditable="false"'), wrapper);
    check("footer: after the code", withFooter.indexOf("const a = 1;") < at, withFooter);
    check("footer: none without one", !base.includes("data-domd-view-only"), base);
});
rawLog(`code-footer: ${passes} passed, ${failures} failed`);
if (failures) process.exitCode = 1;
