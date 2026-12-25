import { DATA_BLOCK, DATA_RENDER_ID } from "../../../data-parse/constant";
import { ZeroWidthSpace } from "../../constant";
import { getClosestRenderDom } from "./getClosestRenderDom";
import { isElementVisible } from "./isElementVisible";
import { isViewOnlyDom } from "./isViewOnlyDom";

/** Something for the caret to stand behind. At the start of a text node the
 *  browser may compose into another one; after a line break Chrome puts the
 *  text on the line before and breaks the composition off. */
const CARET_HOST = ZeroWidthSpace;

/** What the kernel renders into the root: blocks (their wrapper may carry no
 *  id itself) and the spacers of a render window. */
const BLOCK = `[${DATA_RENDER_ID}],[${DATA_BLOCK}],[data-domd-virtual-spacer]`;

/** Blocks whose content is one run of inline text. */
const LINE = "p,h1,h2,h3,h4,h5,h6,[data-footnote-label]";

const elementOf = (node: Node) =>
    (node.nodeType === Node.ELEMENT_NODE
        ? node
        : node.parentElement) as HTMLElement;

/** Whether anything in the node can be seen, a code block's footer aside. */
const hasContent = (node: Node): boolean => {
    if (node.nodeType === Node.TEXT_NODE) {
        return (
            !!node.textContent?.replaceAll(ZeroWidthSpace, "").trim() &&
            isElementVisible(node.parentElement!)
        );
    }
    if (isViewOnlyDom(node) && (node as Element).closest("pre")) return false;
    return (
        node.nodeName === "IMG" ||
        node.nodeName === "HR" ||
        Array.from(node.childNodes).some(hasContent)
    );
};

/**
 * Deletes the selection (or the `whole` document) from the DOM and returns the
 * text position where it started, for an input method to compose at. The DOM
 * only stays like this until compositionend, which puts the recorded one back
 * (snapshotDom).
 */
export const clearSelectionDom = (
    root: HTMLElement,
    range: Range,
    whole: boolean,
): [Node, number] => {
    if (whole) {
        // Only the blocks: hosts portal their own layers into the root.
        const blocks = Array.from(root.children).filter(
            (el) => el.matches(BLOCK) || el.querySelector(BLOCK),
        );
        if (blocks.length) range.setStartBefore(blocks[0]);
        range.collapse(true);
        blocks.forEach((el) => el.remove());
    }
    const { startContainer: start, startOffset: offset } = range;
    let el = elementOf(range.endContainer);
    range.deleteContents();

    // The rest of the last line joins the first, as it will in the document.
    const first = getClosestRenderDom(elementOf(start));
    const last = getClosestRenderDom(el);
    if (first !== last && first?.matches(LINE) && last?.matches(LINE)) {
        first.append(...last.childNodes);
        el = last;
    }
    // What is left of the last blocks goes when there is nothing to see in it.
    while (el !== root && !el.contains(start)) {
        const parent = el.parentElement!;
        if (!hasContent(el)) {
            el.remove();
        } else if (
            el.nodeName === "DETAILS" &&
            !el.querySelector(":scope > summary")
        ) {
            // The browser would label it "Details" itself.
            el.replaceWith(...el.childNodes);
        }
        el = parent;
    }

    const host = elementOf(start);
    const symbol = host.closest("span[data-active]");
    if (start.nodeType === Node.TEXT_NODE && !symbol) {
        const kept = start.textContent!;
        start.textContent =
            kept.slice(0, offset) + CARET_HOST + kept.slice(offset);
        return [start, offset + 1];
    }
    const text = document.createTextNode(CARET_HOST);
    if (symbol) {
        // Syntax is hidden or faded: write after it.
        symbol.after(text);
    } else if (host.nodeName === "BR") {
        // An empty paragraph: the caret is in its placeholder.
        host.before(text);
    } else if (host === root) {
        const line = document.createElement("div");
        line.append(text);
        root.insertBefore(line, root.childNodes[offset] ?? null);
    } else {
        host.insertBefore(text, host.childNodes[offset] ?? null);
    }
    return [text, 1];
};
