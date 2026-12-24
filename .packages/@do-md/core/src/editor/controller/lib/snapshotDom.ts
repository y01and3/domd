/**
 * Records a subtree's structure and text, and returns the function that puts
 * it back. For the one case where the browser has to edit the DOM first and
 * the model follows (an input method replacing a selection): it removes and
 * joins elements React still owns, and React then throws on the next commit.
 * Put back, the DOM is what React last rendered.
 */
export const snapshotDom = (root: Node): (() => void) => {
    const texts: [Node, string][] = [];
    const parents: [Node, Node[]][] = [];
    const walk = (node: Node) => {
        if (node.nodeType === Node.TEXT_NODE) {
            texts.push([node, node.textContent ?? ""]);
            return;
        }
        const children = Array.from(node.childNodes);
        parents.push([node, children]);
        children.forEach(walk);
    };
    walk(root);
    return () => {
        for (const [node, text] of texts) {
            if (node.textContent !== text) node.textContent = text;
        }
        for (const [node, children] of parents) {
            if (
                children.length !== node.childNodes.length ||
                children.some((child, i) => child !== node.childNodes[i])
            ) {
                (node as Element).replaceChildren(...children);
            }
        }
    };
};
