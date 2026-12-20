import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFolder, deleteFolder, moveToFolder, renameFolder, type Folder } from "@/lib/api";
import { foldersQuery, libraryQuery } from "@/queries/document";

/** Library folders (desktop app): create, rename, delete, and filing PDFs. */

export function useCreateFolder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => createFolder(name),
    onSuccess: (folder) => {
      queryClient.setQueryData(foldersQuery().queryKey, (folders) =>
        sortByName([...(folders ?? []), folder]),
      );
      return queryClient.invalidateQueries({ queryKey: foldersQuery().queryKey });
    },
  });
}

export function useRenameFolder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => renameFolder(id, name),
    onSuccess: (folder) => {
      queryClient.setQueryData(foldersQuery().queryKey, (folders) =>
        sortByName((folders ?? []).map((f) => (f.id === folder.id ? folder : f))),
      );
      return queryClient.invalidateQueries({ queryKey: foldersQuery().queryKey });
    },
  });
}

/** Deletes the folder only; its PDFs stay in the library. */
export function useDeleteFolder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteFolder(id),
    onSuccess: (_, id) => {
      queryClient.setQueryData(foldersQuery().queryKey, (folders) =>
        folders?.filter((f) => f.id !== id),
      );
      queryClient.setQueryData(libraryQuery().queryKey, (data) =>
        data
          ? {
              ...data,
              items: data.items.map((i) => (i.folderId === id ? { ...i, folderId: null } : i)),
            }
          : data,
      );
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: foldersQuery().queryKey }),
        queryClient.refetchQueries({ queryKey: ["library"] }),
      ]);
    },
  });
}

/** Put a PDF in a folder (or take it out with null), showing it at once. */
export function useMoveToFolder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, folderId }: { id: string; folderId: string | null }) =>
      moveToFolder(id, folderId),
    onMutate: async ({ id, folderId }) => {
      const key = libraryQuery().queryKey;
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData(key);
      queryClient.setQueryData(key, (data) =>
        data
          ? { ...data, items: data.items.map((i) => (i.id === id ? { ...i, folderId } : i)) }
          : data,
      );
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(libraryQuery().queryKey, context.previous);
    },
    onSettled: () =>
      Promise.all([
        queryClient.refetchQueries({ queryKey: ["library"] }),
        queryClient.invalidateQueries({ queryKey: foldersQuery().queryKey }),
      ]),
  });
}

function sortByName(folders: Folder[]) {
  return [...folders].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}
