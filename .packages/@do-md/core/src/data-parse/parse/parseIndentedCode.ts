import { nanoid8 } from "@do-md/utils";
import { MarkdownType } from "../../editor/type/enum";
import { ParentRenderData, RenderData } from "../../editor/type";
import { CursorMarker, ZeroWidthSpace } from "../../editor/constant";
import { getParseContext } from "../parseMarkdown";
import { DATA_ATOMIC_RENDER_ID, DATA_RENDER_ID } from "../constant";
import { CODE_INDENT_REG } from "../reg";
import { createTextRenderData } from "../create-render-data/createTextRenderData";

/** A code line's CodeIndent text: its 4-column indent, or a blank line. */
export const codeIndentOf = (line: string) =>
    line.match(CODE_INDENT_REG)?.[0] ?? (/^[ \t]*$/.test(line) ? line : "");

/** The line of `code` holding `offset`: its start offset and its text. */
export const codeLineAt = (code: string, offset: number) => {
    const start = offset > 0 ? code.lastIndexOf("\n", offset - 1) + 1 : 0;
    const end = code.indexOf("\n", start);
    return {
        start_: start,
        text_: code.slice(start, end === -1 ? undefined : end),
    };
};

/** An offset inside a line's indent, in an indented block's code text,
 *  moves to the end of that indent. */
export const snapPastCodeIndent = (code: string, offset: number) => {
    const line = codeLineAt(code, offset);
    return Math.max(offset, line.start_ + codeIndentOf(line.text_).length);
};

/** An indented block's content (what copy gives): its lines without indents. */
export const indentedCodeContent = (code: ParentRenderData) =>
    code.children_
        .filter((c) => c.htmlType_ !== MarkdownType.CodeIndent)
        .map((c) => c.text_ ?? "")
        .join("");

/**
 * Indented code text → Pre[PreCode[CodeIndent, CodeSpanText, …]], one pair
 * per line. The indents are hidden leaves, so the block serializes back to
 * its source byte for byte. No tokenizer: an indented block has no language.
 */
export function parseIndentedCode({ text_ }: { text_: string }) {
    const { onCursorFound_: onCursorFound } = getParseContext();
    const preUUID = nanoid8();
    const codeUUID = nanoid8();
    const code: ParentRenderData = {
        htmlType_: MarkdownType.PreCode,
        children_: [],
        uuid_: codeUUID,
        mdSymbols_: [],
        htmlProps_: {
            [DATA_RENDER_ID]: codeUUID,
        },
    };
    let offset = 0;
    let cursorOffset = -1;
    const lines = text_.split("\n");
    lines.forEach((line, index) => {
        const markerAt = line.indexOf(CursorMarker);
        const bare = line.replace(CursorMarker, "");
        const indent = codeIndentOf(bare);
        // A caret inside the indent moves to the start of the content.
        let rest = bare.slice(indent.length);
        if (markerAt !== -1) {
            const at = Math.max(0, markerAt - indent.length);
            rest = rest.slice(0, at) + CursorMarker + rest.slice(at);
        }
        // Zero-width space: as parseCode, kept only when it is the whole line.
        if (
            rest !== ZeroWidthSpace &&
            rest !== CursorMarker + ZeroWidthSpace
        ) {
            rest = rest.replaceAll(ZeroWidthSpace, "");
        }
        const restMarkerAt = rest.indexOf(CursorMarker);
        if (restMarkerAt !== -1) {
            rest = rest.replace(CursorMarker, "");
            cursorOffset = offset + indent.length + restMarkerAt;
        }
        if (indent) {
            const indentId = nanoid8();
            const indentData: RenderData = {
                htmlType_: MarkdownType.CodeIndent,
                text_: indent,
                uuid_: indentId,
                mdSymbols_: [indentId],
                // Never revealed: getDomByCursor moves a caret out of it.
                htmlProps_: { "data-active": "false" },
            };
            code.children_.push(indentData);
        }
        const lineText = index === lines.length - 1 ? rest : rest + "\n";
        if (lineText) {
            code.children_.push(
                createTextRenderData({
                    htmlType_: MarkdownType.CodeSpanText,
                    text_: lineText,
                }),
            );
        }
        offset += indent.length + lineText.length;
    });

    if (cursorOffset !== -1) {
        onCursorFound?.({ uuid: codeUUID, offset: cursorOffset });
    }

    const pre: ParentRenderData = {
        htmlType_: MarkdownType.Pre,
        children_: [code],
        uuid_: preUUID,
        mdSymbols_: [],
        htmlProps_: {
            [DATA_RENDER_ID]: preUUID,
            [DATA_ATOMIC_RENDER_ID]: preUUID,
            className: "language-plain",
            "data-indented": "true",
        },
    };
    return pre;
}
