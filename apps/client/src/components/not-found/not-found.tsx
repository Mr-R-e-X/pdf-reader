import { Link } from "@tanstack/react-router";
import { buttonClasses } from "@/components/ui/button";

type NotFoundProps = {
  /** Headline; defaults to the generic missing-page line. */
  title?: string;
  description?: string;
};

/**
 * Quiet 404: the wordmark, a large light "404", a brass rule, one line of
 * explanation and a way back. Used for unknown routes and missing documents.
 */
export default function NotFound({
  title = "This page isn’t on the shelf.",
  description = "The link may be out of date, or the page has moved.",
}: NotFoundProps) {
  return (
    <main className="grid min-h-dvh place-items-center bg-page px-6 py-16 text-fg">
      <div className="flex max-w-md flex-col items-center text-center">
        <Link to="/" className="mb-14 font-serif text-xl italic" aria-label="Margin home">
          margin
        </Link>

        <p
          aria-hidden="true"
          className="font-serif text-8xl leading-none font-light tracking-tight text-border-strong tabular-nums sm:text-9xl"
        >
          404
        </p>
        <span aria-hidden="true" className="mt-8 h-px w-12 bg-accent" />

        <h1 className="mt-8 font-serif text-3xl leading-tight font-light tracking-tight">
          {title}
        </h1>
        <p className="mt-3 text-fg-secondary">{description}</p>

        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Link to="/" className={buttonClasses({ variant: "primary" })}>
            Back to home
          </Link>
          <Link to="/library" className={buttonClasses({ variant: "ghost" })}>
            Your library
          </Link>
        </div>
      </div>
    </main>
  );
}
