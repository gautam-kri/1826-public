"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";

import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";

/**
 * What a page shows when something on it throws, instead of the browser's
 * blank crash screen. The journal, meal and expense notes and their proposals
 * are kept on this device, so they are there again after trying.
 */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto w-full max-w-[960px]">
      <PageHeader title="Something went wrong" />
      <p className="text-body text-text-2">
        The page stopped, most often because the connection dropped. Your ticks are saved as you make them; anything
        half-typed may need typing again.
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        <Button
          variant="primary"
          onClick={() =>
            startTransition(() => {
              router.refresh();
              reset();
            })
          }
        >
          Try again
        </Button>
        <Button onClick={() => window.location.reload()}>Reload the app</Button>
      </div>
      {error.message || error.digest ? (
        <p className="num mt-6 text-sec break-words text-text-3">
          {error.message}
          {error.digest ? ` · ${error.digest}` : ""}
        </p>
      ) : null}
    </div>
  );
}
