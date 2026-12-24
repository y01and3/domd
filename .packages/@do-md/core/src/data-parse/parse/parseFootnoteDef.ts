import { MarkdownType } from "../../editor/type/enum";
import { ParentRenderData, RenderData } from "../../editor/type";
import { parseInline } from "./parseInline";
import { nanoid8 } from "@do-md/utils";
import { CursorMarker } from "../../editor/constant";
import { getParseContext } from "../parseMarkdown";
import { FOOTNOTE_DEF_PREFIX_RE } from "../gettext/getFootnoteDefAreaText";

/** Shaped like a heading: MdSymbol("[^label]: ") + a Plain body. */
export const parseFootnoteDef = ({
    text_,
    parentRenderData_,
}: {
    text_: string;
    parentRenderData_: ParentRenderData;
}) => {
    const { onCursorFound_: onCursorFound } = getParseContext();
    // One marker for a caret, two for a selection, as in parseActualP.
    const cursorOffsets: number[] = [];
    let cursorIndex = text_.indexOf(CursorMarker);
    while (cursorIndex !== -1) {
        cursorOffsets.push(cursorIndex);
        text_ =
            text_.slice(0, cursorIndex) +
            text_.slice(cursorIndex + CursorMarker.length);
        cursorIndex = text_.indexOf(CursorMarker);
    }

    // First line only, as the area scan tests it: `[^1]:` then "\n" is a prefix.
    const match = FOOTNOTE_DEF_PREFIX_RE.exec(text_.split("\n", 1)[0]);
    if (!match) throw Error("no footnote prefix");

    const id = nanoid8();
    const lineRenderData: ParentRenderData = {
        htmlType_: MarkdownType.FootnoteDef,
        children_: [],
        uuid_: id,
        mdSymbols_: [],
        htmlProps_: {
            "data-render-id": id,
            "data-footnote-label": match[1],
        },
    };

    cursorOffsets.forEach((offset) =>
        onCursorFound?.({ uuid: lineRenderData.uuid_, offset }),
    );

    const mdSymbolId = nanoid8();
    const mdSymbol: RenderData = {
        htmlType_: MarkdownType.MdSymbol,
        text_: match[0],
        uuid_: mdSymbolId,
        mdSymbols_: [mdSymbolId],
        htmlProps_: {},
    };

    const remainText = text_.slice(match[0].length);

    const nextParent: ParentRenderData = {
        htmlType_: remainText.length ? MarkdownType.Plain : MarkdownType.Br,
        children_: [],
        uuid_: nanoid8(),
        mdSymbols_: [],
        htmlProps_: {},
    };
    lineRenderData.children_.push(mdSymbol, nextParent);

    const remainingLineText = parseInline({
        parseText_: remainText,
        renderData_: nextParent,
    });

    if (remainingLineText) {
        nextParent.children_.push({
            htmlType_: MarkdownType.Plain,
            text_: remainingLineText,
            uuid_: nanoid8(),
            mdSymbols_: [],
            htmlProps_: {},
        });
    }

    parentRenderData_.children_.push(lineRenderData);
};
