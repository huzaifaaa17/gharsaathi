"use client";

import { useEffect } from "react";
import Link from "next/link";
import { CircleAlert } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";

/**
 * Shown when a page fails to render. Server error details are never shown
 * (Next.js replaces them with a reference code), only plain next steps.
 */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-5 px-4 py-12 sm:py-20 text-center">
      <span className="flex size-16 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <CircleAlert aria-hidden className="size-8" />
      </span>
      <h1 className="text-2xl sm:text-3xl font-bold text-primary">Something went wrong</h1>
      <p className="text-lg text-muted-foreground">
        We could not open this page. Your information is safe. Please try again, or go back to the home page.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button size="lg" onClick={() => retry()}>
          Try again
        </Button>
        <Link href="/" className={buttonVariants({ variant: "outline", size: "lg" })}>
          Go to the home page
        </Link>
      </div>
      {digest && <p className="text-sm text-muted-foreground">Reference: {digest}</p>}
    </div>
  );
}
