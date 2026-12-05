import type { ReactNode } from "react";

/**
 * The page column for every page with the dock (dashboard, library, notebook,
 * stats, members): one width everywhere, centered, with room for the dock.
 */
export function PageContent({ children }: React.PropsWithChildren) {
  return (
    <main className="mx-auto w-full max-w-[820px] px-5 pt-7 pb-32 sm:px-[clamp(20px,5vw,48px)] sm:pt-14 sm:pb-40">
      {children}
    </main>
  );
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
