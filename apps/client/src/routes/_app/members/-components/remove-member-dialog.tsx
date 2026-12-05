import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { removeMember, type Member, type RemoveMode } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useRefreshMembers } from "./use-refresh-members";

type RemoveMemberDialogProps = {
  member: Member;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * Asks how to remove someone: only revoke access (their library stays for a
 * re-invite) or delete their account with everything in it. An invite that
 * was never used has nothing to delete, so it's simply withdrawn.
 */
export default function RemoveMemberDialog({
  member,
  open,
  onOpenChange,
}: RemoveMemberDialogProps) {
  const refresh = useRefreshMembers();
  const [mode, setMode] = useState<RemoveMode>("revoke");
  const remove = useMutation({
    mutationFn: (chosen: RemoveMode) => removeMember(member.email, chosen),
    onSuccess: refresh,
  });
  const who = member.name ?? member.email;
  const hasAccount = member.name !== null;

  function confirm() {
    const chosen = hasAccount ? mode : "revoke";
    onOpenChange(false);
    toast.promise(remove.mutateAsync(chosen), {
      loading: chosen === "delete" ? `Deleting ${who}…` : `Removing ${who}…`,
      success: !hasAccount
        ? { message: `Withdrew the invite for ${who}` }
        : chosen === "delete"
          ? { message: `Deleted ${who}`, description: "Their account and library are gone." }
          : {
              message: `Revoked access for ${who}`,
              description: "Their library is kept if you invite them again.",
            },
      error: (error: Error) => ({ message: `Couldn’t remove ${who}`, description: error.message }),
    });
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (next) setMode("revoke");
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {hasAccount ? `Remove ${who}?` : "Withdraw this invite?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {hasAccount
              ? `Choose what happens to ${member.email}.`
              : `${member.email} hasn’t signed in yet, so there’s nothing else to remove.`}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {hasAccount ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">How to remove</legend>
            <Choice
              checked={mode === "revoke"}
              onSelect={() => setMode("revoke")}
              title="Revoke access"
              detail="They can’t sign in. Their library, highlights and reading history are kept, in case you invite them again."
            />
            <Choice
              checked={mode === "delete"}
              onSelect={() => setMode("delete")}
              danger
              title="Delete account and data"
              detail={`Permanently deletes ${dataSummary(member)} and their reading history. This can’t be undone.`}
            />
          </fieldset>
        ) : null}

        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button
            variant={hasAccount && mode === "delete" ? "danger" : "primary"}
            onClick={confirm}
          >
            {!hasAccount
              ? "Withdraw invite"
              : mode === "delete"
                ? "Delete permanently"
                : "Revoke access"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

type ChoiceProps = {
  checked: boolean;
  onSelect: () => void;
  title: string;
  detail: string;
  danger?: boolean;
};

function Choice({ checked, onSelect, title, detail, danger = false }: ChoiceProps) {
  return (
    <label
      className={cn(
        "flex cursor-pointer gap-3 rounded-control border px-4 py-3 transition-colors",
        checked
          ? danger
            ? "border-danger/50 bg-danger/5"
            : "border-fg-muted bg-soft/50"
          : "border-border hover:bg-soft/40",
      )}
    >
      <input
        type="radio"
        name="remove-mode"
        checked={checked}
        onChange={onSelect}
        className={cn("mt-0.5 size-4 shrink-0", danger ? "accent-danger" : "accent-inverse")}
      />
      <span className="flex flex-col gap-0.5">
        <span className={cn("text-sm font-medium", danger && checked ? "text-danger" : "text-fg")}>
          {title}
        </span>
        <span className="text-xs leading-5 text-fg-secondary">{detail}</span>
      </span>
    </label>
  );
}

/** "3 documents and 12 highlights", or "all their documents" when the counts are unknown. */
function dataSummary(member: Member) {
  const docs = member.documentCount;
  const marks = member.highlightCount;
  if (docs === undefined || marks === undefined) return "all their documents, highlights";
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  return `${plural(docs, "document")}, ${plural(marks, "highlight")}`;
}
