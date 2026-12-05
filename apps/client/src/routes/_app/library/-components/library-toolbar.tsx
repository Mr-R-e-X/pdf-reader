import { ArrowDownUp, LayoutGrid, List } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { LibraryFilter, LibrarySort } from "@/lib/library";
import { cn } from "@/lib/utils";

const FILTER_LABELS: Record<LibraryFilter, string> = {
  all: "All",
  reading: "Reading",
  finished: "Finished",
  unread: "Unread",
};

const SORT_LABELS: Record<LibrarySort, string> = {
  recent: "Recent",
  title: "Title",
  added: "Date added",
};

type LibraryToolbarProps = {
  filter: LibraryFilter;
  sort: LibrarySort;
  view: "grid" | "list";
  onChange: (patch: { filter?: LibraryFilter; sort?: LibrarySort; view?: "grid" | "list" }) => void;
};

/** Text filters on the left; sort and grid/list on the right. */
export default function LibraryToolbar({ filter, sort, view, onChange }: LibraryToolbarProps) {
  return (
    <div className="mb-7 flex items-center gap-4 text-fg-muted sm:gap-[22px]">
      <div role="tablist" aria-label="Filter" className="flex gap-4 overflow-x-auto sm:gap-[22px]">
        {(Object.keys(FILTER_LABELS) as LibraryFilter[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            onClick={() => onChange({ filter: key })}
            className={cn(
              "text-base transition-colors hover:text-fg",
              filter === key && "font-medium text-fg",
            )}
          >
            {FILTER_LABELS[key]}
          </button>
        ))}
      </div>
      <div className="ml-auto hidden items-center gap-4 sm:flex [&_svg]:size-[18px]">
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Sort: ${SORT_LABELS[sort]}`}
            className="flex items-center gap-1.5 text-base hover:text-fg data-popup-open:text-fg"
          >
            <ArrowDownUp aria-hidden="true" />
            {SORT_LABELS[sort]}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Sort by</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={sort}
                onValueChange={(value) => onChange({ sort: value as LibrarySort })}
              >
                {(Object.keys(SORT_LABELS) as LibrarySort[]).map((key) => (
                  <DropdownMenuRadioItem key={key} value={key}>
                    {SORT_LABELS[key]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <button
          type="button"
          aria-label="Grid view"
          aria-pressed={view === "grid"}
          onClick={() => onChange({ view: "grid" })}
          className={cn("hover:text-fg", view === "grid" && "text-fg")}
        >
          <LayoutGrid />
        </button>
        <button
          type="button"
          aria-label="List view"
          aria-pressed={view === "list"}
          onClick={() => onChange({ view: "list" })}
          className={cn("hover:text-fg", view === "list" && "text-fg")}
        >
          <List />
        </button>
      </div>
    </div>
  );
}
