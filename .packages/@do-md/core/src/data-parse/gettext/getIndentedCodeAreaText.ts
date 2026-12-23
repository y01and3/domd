import { CursorMarker } from "../../editor/constant";
import { CODE_INDENT_REG } from "../reg";
import { collectAreaLines } from "./collectAreaLines";

const BLANK_LINE_REG = /^[ \t]*$/;

/**
 * An indented code block at the head of `text`: indented or blank lines,
 * starting with a non-blank indented one. Trailing blank lines are not part
 * of it, unless an indented one holds the caret (a line just opened by Enter).
 */
export const getIndentedCodeAreaText = (text: string): string | null => {
    let first = true;
    const lines = collectAreaLines(text, (line) => {
        const bare = line.replaceAll(CursorMarker, "");
        if (first) {
            first = false;
            return CODE_INDENT_REG.test(bare) && !BLANK_LINE_REG.test(bare)
                ? "push"
                : "stop";
        }
        return CODE_INDENT_REG.test(bare) || BLANK_LINE_REG.test(bare)
            ? "push"
            : "stop";
    });
    while (lines.length > 1) {
        const last = lines[lines.length - 1];
        const bare = last.replaceAll(CursorMarker, "");
        if (!BLANK_LINE_REG.test(bare)) break;
        if (last.includes(CursorMarker) && CODE_INDENT_REG.test(bare)) break;
        lines.pop();
    }
    return lines.length ? lines.join("\n") : null;
};
