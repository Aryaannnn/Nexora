import type {
  Document,
  DocumentText,
  SearchProgress,
  SearchResults,
} from '@assistant/contracts';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useState } from 'react';
import { apiGet, apiSend, apiUpload } from '../../shared/api-client';
import { messageFor } from '../../shared/http';
import { useSession } from '../../shared/session-store';
import { findProblem } from './describe';

const ASK_AGAIN_MS = 1500;
const isUnfinished = (document?: Document) =>
  document?.status === 'waiting' || document?.status === 'reading';

const currentUser = () => useSession.getState().session?.user.id;
/** The user's ID keeps two people's documents apart in the cache. */
const useKey = () => [
  'documents',
  useSession((state) => state.session?.user.id) ?? 'nobody',
];

/** Asks again every moment while a file is being read, and is quiet otherwise. */
export function useDocuments() {
  return useQuery({
    queryKey: [...useKey(), 'list'],
    queryFn: ({ signal }) => apiGet<Document[]>('/documents', signal),
    refetchInterval: ({ state }) => state.data?.some(isUnfinished) && ASK_AGAIN_MS,
    retry: false,
  });
}

/** How far the search is prepared. Asks again while there is something left to do. */
export function useSearchProgress(documents: Document[] | undefined) {
  // Every step of a file can change something here, so it asks again then.
  const states = documents?.map(({ id, status }) => `${id} ${status}`);
  const isReading = documents?.some(isUnfinished);
  return useQuery({
    queryKey: [...useKey(), 'progress', states],
    queryFn: ({ signal }) => apiGet<SearchProgress>('/documents/progress', signal),
    enabled: !!documents?.length,
    refetchInterval: ({ state }) =>
      (isReading || state.data?.documents.some(({ hasFailed }) => !hasFailed)) &&
      ASK_AGAIN_MS,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useSearch(question: string) {
  return useQuery({
    queryKey: [...useKey(), 'search', question],
    queryFn: () => apiSend<SearchResults>('POST', '/documents/search', { question }),
    enabled: question !== '',
    staleTime: 60_000, // Coming back from a page shows the same results at once.
    retry: false,
  });
}

export function useDocument(id: string) {
  return useQuery({
    queryKey: [...useKey(), id],
    queryFn: ({ signal }) =>
      apiGet<Document>(`/documents/${encodeURIComponent(id)}`, signal),
    refetchInterval: ({ state }) => isUnfinished(state.data) && ASK_AGAIN_MS,
    retry: false,
  });
}

export function useDocumentText(id: string, first: number, isReady: boolean) {
  return useQuery({
    queryKey: [...useKey(), id, 'text', first],
    queryFn: ({ signal }) =>
      apiGet<DocumentText>(
        `/documents/${encodeURIComponent(id)}/text?first=${first}`,
        signal,
      ),
    enabled: isReady,
    retry: false,
  });
}

/** Gives a file that failed another chance. */
export function useRetryDocument() {
  const client = useQueryClient();
  const key = useKey();
  return useMutation({
    mutationFn: (id: string) => apiSend<Document>('POST', `/documents/${id}/retry`),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
}

export function useDeleteDocument() {
  const client = useQueryClient();
  const key = useKey();
  return useMutation({
    mutationFn: (id: string) => apiSend<void>('DELETE', `/documents/${id}`),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: [...key, 'search'] });
      // Saved answers lose their quotes from this file.
      void client.invalidateQueries({ queryKey: ['chat'] });
      return client.invalidateQueries({ queryKey: [...key, 'list'] });
    },
  });
}

export interface UploadingFile {
  key: string;
  name: string;
  /** Undefined while it is waiting or being sent. */
  error?: string;
}

/** Sends the chosen files one after another. A bad one does not hold up the rest. */
export function useUploads() {
  const client = useQueryClient();
  const key = useKey();
  const [uploads, setUploads] = useState<UploadingFile[]>([]);
  const dismiss = (upload: string) =>
    setUploads((all) => all.filter((one) => one.key !== upload));

  const { mutateAsync: send } = useMutation({
    mutationFn: async ({ file, owner }: { file: File; owner?: string }) => {
      // The files wait for each other. Never send one as somebody who logged in since.
      if (currentUser() !== owner) throw new Error('someone else is logged in');
      return apiUpload<Document>('/documents', file);
    },
    scope: { id: 'uploads' }, // One at a time, also after leaving this page.
    onSuccess: () => client.invalidateQueries({ queryKey: [...key, 'list'] }),
  });

  function add(files: File[]) {
    const owner = currentUser();
    for (const file of files) {
      const upload = { key: crypto.randomUUID(), name: file.name };
      const error = findProblem(file);
      setUploads((all) => [...all, { ...upload, error }]);
      if (error) continue;
      send({ file, owner }).then(
        () => dismiss(upload.key),
        (problem: Error) =>
          setUploads((all) =>
            all.map((one) =>
              one.key === upload.key ? { ...one, error: messageFor(problem) } : one,
            ),
          ),
      );
    }
  }

  return { uploads, add, dismiss };
}
