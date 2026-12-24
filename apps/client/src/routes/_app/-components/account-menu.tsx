import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Cloud, LogOut, Users } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSignOut } from "@/hooks/use-sign-out";
import { IS_DESKTOP } from "@/lib/platform";
import { accessRequestsQuery } from "@/queries/access";

type AccountMenuProps = {
  user: { name?: string | null; email: string };
  /** Shows "Members" (with the number of waiting requests). */
  isAdmin?: boolean;
};

const ITEM =
  "gap-3 rounded-control px-2.5 py-1 text-fg-secondary focus:bg-soft focus:text-fg [&_svg]:text-fg-muted focus:[&_svg]:text-fg";

/** Avatar button with the signed-in account, members (admin) and sign-out. */
export default function AccountMenu(props: AccountMenuProps) {
  return IS_DESKTOP ? <LocalAccountMenu /> : <SignedInAccountMenu {...props} />;
}

function SignedInAccountMenu({ user, isAdmin = false }: AccountMenuProps) {
  const navigate = useNavigate();
  const signOut = useSignOut();
  const requests = useQuery({ ...accessRequestsQuery(), enabled: isAdmin });
  const waiting = requests.data?.length ?? 0;
  const label = user.name || user.email;

  const initial = label.slice(0, 1).toUpperCase();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Account: ${label}`}
        className="grid size-8 place-items-center rounded-full bg-soft font-serif text-sm text-fg transition-shadow hover:ring-1 hover:ring-border-strong data-popup-open:ring-1 data-popup-open:ring-border-strong"
      >
        {initial}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={10}
        className="w-64 rounded-card p-1.5 ring-0 border border-border"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-3 px-2.5 pt-2.5 pb-3">
            <span
              aria-hidden="true"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-soft font-serif text-base text-fg"
            >
              {initial}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="block truncate font-serif text-base leading-5 font-normal text-fg">
                {user.name || "Signed in"}
              </span>
              <span className="block truncate text-xs leading-4 font-normal text-fg-muted">
                {user.email}
              </span>
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        {/* Icons centered under the avatar, labels in line with the name. */}
        {isAdmin ? (
          <DropdownMenuItem onClick={() => void navigate({ to: "/members" })} className={ITEM}>
            <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center">
              <Users />
            </span>
            Members
            {waiting > 0 ? (
              <span
                aria-label={`${waiting} waiting`}
                className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-xs font-medium text-fg-inverse tabular-nums"
              >
                {waiting}
              </span>
            ) : null}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onClick={() => signOut.mutate()} className={ITEM}>
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center">
            <LogOut />
          </span>
          Sign out
        </DropdownMenuItem>
        {signOut.isError ? (
          <p role="alert" className="px-2.5 pt-1 pb-2 text-xs text-danger">
            {signOut.error.message}
          </p>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Desktop app: the library lives on this computer; cloud save comes later. */
function LocalAccountMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Library on this computer"
        className="grid size-8 place-items-center rounded-full bg-soft text-fg-secondary transition-shadow hover:ring-1 hover:ring-border-strong data-popup-open:ring-1 data-popup-open:ring-border-strong [&_svg]:size-4"
      >
        <Cloud aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={10}
        className="w-64 rounded-card p-1.5 ring-0 border border-border"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col gap-1 px-2.5 pt-2.5 pb-3">
            <span className="font-serif text-base leading-5 font-normal text-fg">
              On this computer
            </span>
            <span className="text-xs leading-4 font-normal text-fg-secondary">
              Your library, notes and reading stats are saved locally.
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        {/* Status, not an action: a plain row, so it isn't dimmed or skipped like a disabled item. */}
        <div className="flex items-center gap-3 px-2.5 py-1 text-sm text-fg-secondary select-none [&_svg]:size-4 [&_svg]:text-fg-muted">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center">
            <Cloud />
          </span>
          Cloud save
          <span className="ml-auto text-xs text-fg-secondary">Coming soon</span>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
