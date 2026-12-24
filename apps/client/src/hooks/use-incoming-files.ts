import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";
import { IS_MOBILE } from "@/lib/platform";
import { libraryQuery } from "@/queries/document";

/**
 * The phone app took PDFs from another app ("Open with Margin", "Share →
 * Margin") and says so with a `margin:library-changed` event: show them.
 */
export function useIncomingFiles() {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!IS_MOBILE) return;
    const onChange = (event: Event) => {
      void queryClient.invalidateQueries({ queryKey: libraryQuery().queryKey });
      const { added = 0, failed = 0 } =
        (event as CustomEvent<{ added?: number; failed?: number }>).detail ?? {};
      if (added)
        toast.success(
          added === 1 ? "Added 1 PDF to your library." : `Added ${added} PDFs to your library.`,
        );
      if (failed)
        toast.error(
          failed === 1
            ? "Couldn’t add 1 file: it isn’t a PDF Margin can read."
            : `Couldn’t add ${failed} files.`,
        );
    };
    window.addEventListener("margin:library-changed", onChange);
    return () => window.removeEventListener("margin:library-changed", onChange);
  }, [queryClient]);
}
