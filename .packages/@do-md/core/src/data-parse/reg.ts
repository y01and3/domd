import { CursorMarker } from "../editor/constant";

// A CursorMarker directly after the closing ``` is absorbed into the
// code block so the cursor stays inside it.
export const CODE_AREA_REG = new RegExp(
    `\`\`\`[\\s\\S]*?(?:\`\`\`${CursorMarker}?|$)`,
);
// A `$$` math fence: anchored and closed-only, so an unclosed `$$` stays
// text instead of eating the document (unlike ```).
export const MATH_AREA_REG = new RegExp(
    `^\\$\\$${CursorMarker}?\\n[\\s\\S]*?\\n\\$\\$${CursorMarker}?(?=\\n|$)`,
);
// export const UL_AREA_REG = /^\s*[-+*]\s+(.*)(\n\s*[-+*]\s+.*)*/gm;
export const UL_AREA_REG = /^(\s*[-*+]\s+.*|\s*[-*+]\s*)$/gm;
export const OL_LINE_REG = /^\d+\.\s/;
// CommonMark indented code: 4 columns of indentation (tab stops of 4).
export const CODE_INDENT_REG = /^(?: {4}| {0,3}\t)/;
