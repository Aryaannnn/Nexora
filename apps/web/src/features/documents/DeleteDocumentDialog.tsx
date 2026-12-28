import type { Document } from '@assistant/contracts';
import { Button } from '../../components/controls';
import { Dialog } from '../../components/Dialog';
import { messageFor } from '../../shared/http';
import { useDeleteDocument } from './use-documents';

export function DeleteDocumentDialog(props: {
  document: Document;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { document, onClose, onDeleted } = props;
  const remove = useDeleteDocument();
  return (
    <Dialog title="Delete this file?" onClose={onClose}>
      <p className="[overflow-wrap:anywhere] text-soft">
        “{document.name}” and its text will be removed from Nexora. This cannot be undone.
        Your own copy of the file stays where it is.
      </p>
      {remove.error && (
        <p role="alert" className="mt-2 text-sm text-bad">
          {messageFor(remove.error)}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          kind="danger"
          disabled={remove.isPending}
          onClick={() => remove.mutate(document.id, { onSuccess: onDeleted })}
        >
          Delete
        </Button>
      </div>
    </Dialog>
  );
}
