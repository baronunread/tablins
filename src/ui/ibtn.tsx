// A quiet icon button: named for screen readers, with a tooltip on hover and keyboard focus.
import React from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";

export function IconBtn({
  label,
  onClick,
  pressed,
  children,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger className="ibtn" aria-label={label} aria-pressed={pressed} onClick={onClick}>
        {children}
      </TooltipTrigger>
      <TooltipContent className="tip">{label}</TooltipContent>
    </Tooltip>
  );
}
