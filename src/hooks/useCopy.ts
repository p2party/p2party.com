import { useState } from "react";

/**
 * Copy text for someone and remember how it went: "copied", or "manual" when
 * the browser refused the clipboard and the text has to be selected by hand.
 */
export function useCopy() {
  const [result, setResult] = useState<"idle" | "copied" | "manual">("idle");
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setResult("copied");
    } catch {
      setResult("manual");
    }
  };
  return { result, copy };
}
