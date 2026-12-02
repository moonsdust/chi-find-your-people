// Same size everywhere (see tagSmall in styles.ts)
import type { ReactNode } from "react";
import { tagSmall } from "./styles";

export function Tag({
  children,
  dim = false,
  className = "",
}: {
  children: ReactNode;
  // Light blue fill, for tags on white
  dim?: boolean;
  className?: string;
}) {
  return <span className={`${tagSmall} ${dim ? "bg-paper-dim" : "bg-paper"} text-fg ${className}`}>{children}</span>;
}
