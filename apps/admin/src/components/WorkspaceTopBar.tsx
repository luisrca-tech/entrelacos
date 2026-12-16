import type { ReactNode } from "react";

/**
 * The strip above a page that draws its own header: the back link on its own
 * line, then a row led by the tutorial link with the lifecycle badge to its
 * right.
 */
export function WorkspaceTopBar({
  backLink,
  tutorial,
  badge,
}: {
  backLink?: ReactNode;
  tutorial?: ReactNode;
  badge?: ReactNode;
}) {
  if (!backLink && !tutorial && !badge) return null;
  return (
    <div className="mb-5 grid justify-items-start gap-2">
      {backLink}
      {(tutorial || badge) && (
        <div
          data-top-bar-row=""
          className="flex flex-wrap items-center gap-x-3 gap-y-2"
        >
          {tutorial}
          {badge}
        </div>
      )}
    </div>
  );
}
