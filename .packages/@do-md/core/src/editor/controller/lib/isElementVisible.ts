/** The direct `display` check matches how MdSymbol hides syntax;
 *  checkVisibility additionally covers hidden ancestors where supported. */
export const isElementVisible = (el: Element): boolean =>
    (el as HTMLElement).checkVisibility?.() ??
    window.getComputedStyle(el).display !== "none";
