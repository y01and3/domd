import { CursorMarker } from "../../editor/constant";
import { CODE_INDENT_REG } from "../reg";
import { collectAreaLines } from "./collectAreaLines";

/** `[^label]: ` (or `[^label]:` at the end of the line); the label has no space. */
export const FOOTNOTE_DEF_PREFIX_RE = /^\[\^([^\]\s]+)\]:(?: |$)/;

/** The start of a definition line, a caret marker allowed before `[` and between `[` and `^`. */
export const FOOTNOTE_GATE_REG = new RegExp(
    `^${CursorMarker}?\\[${CursorMarker}?\\^`,
);

const BLANK_LINE_REG = /^[ \t]*$/;

/**
 * A footnote definition at the head of `text`: the `[^label]:` line plus the
 * lines after it that are indented by 4 spaces or a tab. A blank or lazy
 * (unindented) line ends it.
 */
export const getFootnoteDefAreaText = (text: string): string | null => {
    let first = true;
    const lines = collectAreaLines(text, (line) => {
        const bare = line.replaceAll(CursorMarker, "");
        if (first) {
            first = false;
            return FOOTNOTE_DEF_PREFIX_RE.test(bare) ? "push" : "stop";
        }
        return CODE_INDENT_REG.test(bare) && !BLANK_LINE_REG.test(bare)
            ? "push"
            : "stop";
    });
    return lines.length ? lines.join("\n") : null;
};
