import { memo, ReactNode, useCallback, useRef, useState } from "react";
import styles from "../../../../../../style/DOMD.module.css";
import { ParentRenderData } from "../../../../../../type";
import Renderer from "../../index";
import { toMarkdown } from "../../../../../../model/serialize/toMarkdown";
import { CopiedIcon } from "./CopiedIcon";
import { CopyIcon } from "./CopyIcon";
import { copyTextToClipboard } from "@do-md/utils";
import { getRenderElementProps } from "../../../../../props/getRenderElementProps";
import { useEditorStore } from "../../../../../../store";
import { MarkdownType } from "../../../../../../type/enum";
import { indentedCodeContent } from "../../../../../../../data-parse/parse/parseIndentedCode";
import { viewOnlyProps } from "../../../../../props/viewOnlyProps";

interface Props {
    parsedData: ParentRenderData;
    /** Host output drawn inside the block after the code (e.g. rendered
     *  math), wrapped in viewOnlyProps so it never enters the text. */
    footer?: ReactNode;
}

interface TopBarProps {
    language: string;
    onCopy: () => void;
}

const PreCodeTopBar = memo(function PreCodeTopBar({
    language,
    onCopy,
}: TopBarProps) {
    const [copied, setCopied] = useState(false);

    const handleClick = () => {
        onCopy();
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    };

    return (
        <div className={styles.PreCodeTopBar} contentEditable={false}>
            <div className={styles.PreCodeLanguage} data-language={language} />
            {copied ? (
                <div className={styles.PreCodeCopy}>
                    <CopiedIcon />
                    <div className={styles.PreCodeCopiedLabel}></div>
                </div>
            ) : (
                <div className={styles.PreCodeCopy} onClick={handleClick}>
                    <CopyIcon />
                    <div className={styles.PreCodeCopyLabel}></div>
                </div>
            )}
        </div>
    );
});

function CodeAreaElement({ parsedData, footer }: Props) {
    const props = getRenderElementProps(parsedData);
     const isEditable = useEditorStore((store) => store.isEditable);
    
    const parsedDataRef = useRef(parsedData);
    parsedDataRef.current = parsedData;

    const handleCopy = useCallback(() => {
        const code = parsedDataRef.current.children_.find(
            (c) =>
                c.htmlType_ === MarkdownType.PreCode ||
                c.htmlType_ === MarkdownType.PreCodeEmpty,
        );
        const text = !code
            ? ""
            : parsedDataRef.current.htmlProps_["data-indented"] === "true"
              ? indentedCodeContent(code as ParentRenderData)
              : toMarkdown(code);
        copyTextToClipboard(text);
    }, []);

    // An indented block has no fence, so no language; a `$$` fence is math.
    const opener = parsedData.children_[0].text_;
    const language =
        parsedData.htmlProps_["data-indented"] === "true"
            ? "plain"
            : opener?.startsWith("$$")
              ? "math"
              : opener?.slice(3) || "plain";

    return (
        <pre
            {...props}
            contentEditable={isEditable}
            onTouchEnd={(e) => {
                e.stopPropagation();
            }}
        >
            <PreCodeTopBar language={language} onCopy={handleCopy} />
            <div className={styles.PreCodeContent}>
                {parsedData.children_?.length
                    ? parsedData.children_.map((child) => (
                          <Renderer key={child.uuid_} parsedData={child} />
                      ))
                    : parsedData.text_}
            </div>
            {footer != null && <div {...viewOnlyProps}>{footer}</div>}
        </pre>
    );
}

export default memo(CodeAreaElement);
