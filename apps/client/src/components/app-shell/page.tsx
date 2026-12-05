import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type ContentBaseProps = React.PropsWithChildren<{ width: string }>;

// Shared page frame: centered column with room for the dock at the bottom.
function ContentBase({ width, children }: ContentBaseProps) {
  return (
    <main
      className={cn(
        "mx-auto w-full px-5 pt-7 pb-32 sm:px-[clamp(20px,5vw,48px)] sm:pt-14 sm:pb-40",
        width,
      )}
    >
      {children}
    </main>
  );
}

/** Wide page column (library, notebook). */
export function PageContent({ children }: React.PropsWithChildren) {
  return <ContentBase width="max-w-[1120px]">{children}</ContentBase>;
}

/** Narrow page column (dashboard, stats). */
export function PageContentNarrow({ children }: React.PropsWithChildren) {
  return <ContentBase width="max-w-[820px]">{children}</ContentBase>;
}

type PageHeaderProps = {
  title: ReactNode;
  actions?: ReactNode;
};

/** In-flow page title row; Quiet has no top bar. */
export function PageHeader({ title, actions }: PageHeaderProps) {
  return (
    <div className="mb-7 flex flex-wrap items-center gap-x-6 gap-y-4 sm:mb-12">
      <h1 className="font-serif text-4xl font-light tracking-tight sm:text-5xl">{title}</h1>
      {actions ? <div className="w-full sm:ml-auto sm:w-auto">{actions}</div> : null}
    </div>
  );
}
