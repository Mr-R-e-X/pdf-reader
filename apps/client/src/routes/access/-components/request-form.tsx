import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { requestAccess } from "@/lib/api";
import { myAccessQuery } from "@/queries/access";
import SignedInAs from "./signed-in-as";

const MAX_NOTE = 500;

/** First visit without access: explain, take an optional note, send the request. */
export default function RequestForm({ email }: { email: string }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const send = useMutation({
    mutationFn: () => requestAccess(note.trim()),
    onSuccess: () => queryClient.refetchQueries({ queryKey: myAccessQuery().queryKey }),
  });

  return (
    <section aria-labelledby="access-heading" className="flex flex-col gap-8 text-center">
      <div>
        <h1 id="access-heading" className="font-serif text-4xl font-light tracking-tight">
          Margin is invite-only.
        </h1>
        <p className="mt-3 text-fg-secondary">
          Ask for access and you’ll be let in once it’s approved.
        </p>
      </div>

      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate();
        }}
      >
        <label className="sr-only" htmlFor="access-note">
          Note (optional)
        </label>
        <textarea
          id="access-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          maxLength={MAX_NOTE}
          placeholder="Add a note (optional)"
          className="w-full resize-none rounded-control border border-border bg-surface-solid px-3.5 py-3 text-left text-sm outline-none placeholder:text-fg-muted focus:border-fg-muted"
        />
        <Button type="submit" variant="primary" className="h-12 w-full" disabled={send.isPending}>
          {send.isPending ? "Sending…" : "Request access"}
        </Button>
        {send.isError ? (
          <p role="alert" className="text-sm text-danger">
            {send.error.message}
          </p>
        ) : null}
      </form>

      <SignedInAs email={email} />
    </section>
  );
}
