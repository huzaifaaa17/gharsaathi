import Link from "next/link";
import { SearchX } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-5 px-4 py-12 sm:py-20 text-center">
      <span className="flex size-16 items-center justify-center rounded-full bg-primary-soft text-primary">
        <SearchX aria-hidden className="size-8" />
      </span>
      <h1 className="text-2xl sm:text-3xl font-bold text-primary">Page not found</h1>
      <p className="text-lg text-muted-foreground">This page does not exist, or you do not have access to it.</p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Link href="/" className={buttonVariants({ size: "lg" })}>
          Go to the home page
        </Link>
        <Link href="/find" className={buttonVariants({ variant: "outline", size: "lg" })}>
          Find help
        </Link>
      </div>
    </div>
  );
}
