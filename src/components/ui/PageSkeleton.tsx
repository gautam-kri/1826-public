import { PageHeader } from "@/components/ui/PageHeader";

/**
 * Shown the instant a tab is tapped, while the server builds the real page:
 * the page title, and a small geometric loader to watch for the second or two
 * it takes — four squares in the category colours racing round a frame, one
 * in the middle turning through the colours (`.tab-loader` in globals.css).
 */
export function PageSkeleton({ title }: { title?: string }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      {title ? <PageHeader title={title} /> : null}
      <div className="flex h-40 items-center justify-center rounded-box border border-border bg-surface">
        <div className="tab-loader" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <b />
        </div>
      </div>
      <div className="mt-6 h-48 rounded-box border border-border bg-surface" />
    </div>
  );
}
