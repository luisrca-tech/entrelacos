import type { ReactNode } from "react";

/**
 * The strip above every panel page: the back link on the left and, on the
 * right edge, the page's tutorial link followed by the lifecycle badge.
 */
export function WorkspaceTopBar({
  backLink,
  tutorial,
  badge,
  className = "mb-5",
}: {
  backLink?: ReactNode;
  tutorial?: ReactNode;
  badge?: ReactNode;
  className?: string;
}) {
  if (!backLink && !tutorial && !badge) return null;
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 ${className}`.trim()}
    >
      {backLink}
      {(tutorial || badge) && (
        <div
          data-top-bar-end=""
          className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-2"
        >
          {tutorial}
          {badge}
        </div>
      )}
    </div>
  );
}
