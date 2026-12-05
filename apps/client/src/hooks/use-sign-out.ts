import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { authClient } from "@/lib/auth-client";

/** Sign out, forget every cached answer, and go to /login. */
export function useSignOut() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ["sign-out"],
    mutationFn: async () => {
      const result = await authClient.signOut();
      if (result.error) throw new Error("Couldn’t sign out. Please try again.");
    },
    onSuccess: async () => {
      queryClient.clear();
      await navigate({ to: "/login", replace: true });
    },
  });
}
