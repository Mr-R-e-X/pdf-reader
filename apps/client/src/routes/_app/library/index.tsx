import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { PageContent, PageHeader } from "@/components/app-shell";
import { ErrorMessage } from "@/components/ui/error-message";
import { Skeleton } from "@/components/ui/skeleton";
import {
  documentTitle,
  inProgress,
  matchesFilter,
  sortItems,
  type LibraryFilter,
  type LibrarySort,
} from "@/lib/library";
import { IS_DESKTOP } from "@/lib/platform";
import { foldersQuery, libraryQuery } from "@/queries/document";
import LibraryFolders from "./-components/library-folders";
import LibraryGrid from "./-components/library-grid";
import LibraryRows from "./-components/library-rows";
import LibrarySearch from "./-components/library-search";
import LibraryToolbar from "./-components/library-toolbar";
import NightstandShelf from "./-components/nightstand-shelf";
import ShareDialog from "./-components/share-dialog";

// All optional so links to /library need no search params; defaults below.
type LibrarySearchParams = {
  q?: string;
  filter?: LibraryFilter;
  sort?: LibrarySort;
  view?: "grid" | "list";
  /** Open folder's id (desktop app). */
  folder?: string;
};

const FILTERS: LibraryFilter[] = ["all", "reading", "finished", "unread"];
const SORTS: LibrarySort[] = ["recent", "title", "added"];

export const Route = createFileRoute("/_app/library/")({
  validateSearch: (search: Record<string, unknown>): LibrarySearchParams => ({
    ...(typeof search.q === "string" && search.q ? { q: search.q } : {}),
    ...(FILTERS.includes(search.filter as LibraryFilter) && search.filter !== "all"
      ? { filter: search.filter as LibraryFilter }
      : {}),
    ...(SORTS.includes(search.sort as LibrarySort) && search.sort !== "recent"
      ? { sort: search.sort as LibrarySort }
      : {}),
    ...(search.view === "list" ? { view: "list" as const } : {}),
    ...(IS_DESKTOP && typeof search.folder === "string" && search.folder
      ? { folder: search.folder }
      : {}),
  }),
  head: () => ({ meta: [{ title: "Library · Margin" }] }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(libraryQuery()),
      IS_DESKTOP ? context.queryClient.ensureQueryData(foldersQuery()) : null,
    ]).catch(() => undefined),
  component: Library,
});

function Library() {
  const raw = Route.useSearch();
  const search = {
    q: raw.q,
    filter: raw.filter ?? "all",
    sort: raw.sort ?? "recent",
    view: raw.view ?? "grid",
  };
  const navigate = Route.useNavigate();
  const library = useQuery(libraryQuery());
  const folders = useQuery(foldersQuery()).data ?? [];

  function update(patch: LibrarySearchParams) {
    void navigate({
      search: (prev) => {
        const next = { ...prev, ...patch };
        // Keep URLs short: drop values equal to their defaults.
        if (next.filter === "all") delete next.filter;
        if (next.sort === "recent") delete next.sort;
        if (next.view === "grid") delete next.view;
        if (!next.q) delete next.q;
        if (!next.folder) delete next.folder;
        return next;
      },
      replace: true,
    });
  }

  if (library.status === "pending") {
    return (
      <PageContent>
        <PageHeader title="Library" />
        <div className="grid grid-cols-2 gap-x-7 gap-y-10 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="aspect-[3/4.3]" />
          ))}
        </div>
      </PageContent>
    );
  }

  if (library.status === "error") {
    return (
      <PageContent>
        <PageHeader title="Library" />
        <ErrorMessage message={library.error.message} onRetry={() => void library.refetch()} />
      </PageContent>
    );
  }

  const items = library.data.items;
  // A folder that no longer exists (deleted, stale link) shows the whole library.
  const folder = folders.find((f) => f.id === raw.folder);
  const inFolder = folder ? items.filter((item) => item.folderId === folder.id) : items;
  const query = search.q?.trim().toLowerCase() ?? "";
  const highlightTotal = items.reduce((sum, item) => sum + (item.highlightCount ?? 0), 0);
  const visible = sortItems(
    inFolder.filter(
      (item) =>
        matchesFilter(item, search.filter) &&
        (!query || documentTitle(item).toLowerCase().includes(query)),
    ),
    search.sort,
  );
  const shelf = inProgress(items).slice(0, 3);
  const showShelf = shelf.length > 0 && !query && search.filter === "all" && !folder;
  const showAddTile = !query && search.filter === "all";

  return (
    <PageContent>
      <PageHeader
        title="Library"
        actions={
          <div className="flex items-center gap-4">
            <LibrarySearch
              value={search.q ?? ""}
              documents={items.length}
              highlights={highlightTotal}
              onChange={(q) => update({ q })}
            />
            {IS_DESKTOP ? <ShareDialog /> : null}
          </div>
        }
      />

      {showShelf ? <NightstandShelf items={shelf} total={inProgress(items).length} /> : null}

      {IS_DESKTOP ? (
        <LibraryFolders
          folders={folders}
          items={items}
          active={folder?.id}
          onSelect={(id) => update({ folder: id })}
        />
      ) : null}

      <LibraryToolbar
        filter={search.filter}
        sort={search.sort}
        view={search.view}
        onChange={update}
      />

      {search.view === "grid" ? (
        <LibraryGrid items={visible} showAddTile={showAddTile} folderId={folder?.id} />
      ) : (
        <LibraryRows
          items={visible}
          emptyText={
            folder
              ? `Nothing in ${folder.name} yet.`
              : "Your library is empty. Add a PDF to start reading."
          }
        />
      )}

      {visible.length === 0 && (query || search.filter !== "all") ? (
        <p className="mt-10 text-fg-muted">Nothing matches. Try another filter or search.</p>
      ) : null}
      {visible.length === 0 && folder && showAddTile && search.view === "grid" ? (
        <p className="mt-6 text-sm text-fg-muted">
          Add PDFs here, or drag covers from All PDFs onto this folder.
        </p>
      ) : null}
    </PageContent>
  );
}
