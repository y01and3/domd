// Every raw byte goes into a group so parseDetail can keep it in a hidden span.
const DETAILS_REG =
    /^(<details(?:\s+(open))?\s*>)(\s*<summary>)(.*?)(<\/summary>\s*)([\s\S]*?)(\s*<\/details>)(?=\n|$)/;

export function getDetailsTag(text: string) {
    const m = DETAILS_REG.exec(text);
    if (!m || m[6].includes("<details")) return null; // nesting → HTML fallback
    return {
        end: m[0].length,
        isOpen: !!m[2],
        openTag: m[1],
        summaryOpen: m[3],
        titleText: m[4],
        summaryClose: m[5],
        contentText: m[6],
        detailsClose: m[7],
    };
}
