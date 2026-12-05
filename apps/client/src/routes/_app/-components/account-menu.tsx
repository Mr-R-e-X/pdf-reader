import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth-client";

type AccountMenuProps = {
  user: { name?: string | null; email: string };
};

/** Avatar button with the signed-in account and sign-out. */
export default function AccountMenu({ user }: AccountMenuProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState(false);
  const label = user.name || user.email;

  async function signOut() {
    setError(false);
    try {
      const result = await authClient.signOut();
      if (result.error) {
        setError(true);
        return;
      }
      queryClient.clear();
      await navigate({ to: "/login", replace: true });
    } catch {
      setError(true);
    }
  }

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
        {/* Icon centered under the avatar, label in line with the name. */}
        <DropdownMenuItem
          onClick={() => void signOut()}
          className="gap-3 rounded-control px-2.5 py-1 text-fg-secondary focus:bg-soft focus:text-fg [&_svg]:text-fg-muted focus:[&_svg]:text-fg"
        >
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center">
            <LogOut />
          </span>
          Sign out
        </DropdownMenuItem>
        {error ? (
          <p role="alert" className="px-2.5 pt-1 pb-2 text-xs text-danger">
            Couldn’t sign out. Please try again.
          </p>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
