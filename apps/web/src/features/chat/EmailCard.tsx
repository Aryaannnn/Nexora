import type { EmailDraft } from '@assistant/contracts';
import { ExternalLink, Mail, Pencil } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button, buttonLook } from '../../components/controls';
import { messageFor } from '../../shared/http';
import { CopyButton } from './CopyButton';
import { mailLink } from './mail-link';
import { useCardAction, type CardPlace } from './use-cards';

interface EmailCardProps {
  email: EmailDraft;
  /** Missing while an answer is being written. Then the draft cannot be changed. */
  place?: CardPlace;
}

/** An email draft. The person edits it, copies it, or takes it to their own mail app. */
export function EmailCard({ email, place }: EmailCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const link = mailLink(email);

  return (
    <section
      aria-label="Email draft"
      className="glass w-full max-w-xl rounded-2xl p-4 text-sm sm:p-5"
    >
      <h3 className="flex items-center gap-3 font-medium">
        <Mail className="size-4 shrink-0 text-cyan" aria-hidden="true" />
        Email draft
      </h3>
      {isEditing ? (
        <EmailForm email={email} place={place} onClose={() => setIsEditing(false)} />
      ) : (
        <>
          {/* Plain text, because the model wrote it. */}
          <dl className="mt-3 space-y-1 [overflow-wrap:anywhere]">
            <div className="flex gap-2">
              <dt className="text-soft">To:</dt>
              <dd>{email.to || <span className="text-soft">Nobody yet</span>}</dd>
            </div>
            <div className="flex items-start gap-2">
              <dt className="text-soft">Subject:</dt>
              <dd className="min-w-0">
                {email.subject || <span className="text-soft">None yet</span>}
              </dd>
            </div>
          </dl>
          <p className="mt-3 border-t border-line pt-3 leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
            {email.text}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button icon={Pencil} disabled={!place} onClick={() => setIsEditing(true)}>
              Edit
            </Button>
            <CopyButton hasWords label="Copy text" getText={() => email.text} />
            {email.subject && (
              <CopyButton hasWords label="Copy subject" getText={() => email.subject} />
            )}
            {link && (
              <a href={link} className={buttonLook('primary')}>
                <ExternalLink className="size-4.5 shrink-0" aria-hidden="true" />
                Open in my mail app
              </a>
            )}
          </div>
          {!link && (
            <p className="mt-3 text-warn">
              This draft is too long to open in a mail app. Copy it and paste it there.
            </p>
          )}
        </>
      )}
      <p className="mt-3 text-soft">
        Nexora does not send emails. You send it yourself.
        {/\[[^\]]+\]/.test(`${email.subject} ${email.text}`) &&
          ' Fill in the [brackets] first.'}
      </p>
    </section>
  );
}

function EmailForm(props: EmailCardProps & { onClose: () => void }) {
  const { place, onClose } = props;
  // The version that the person started from. If it changed meanwhile, saving is refused.
  const [draft, setDraft] = useState(props.email);
  const save = useCardAction(place);

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate({ kind: 'edit-email', draft }, { onSuccess: onClose });
  }

  return (
    <form
      onSubmit={submit}
      onKeyDown={(event) => event.key === 'Escape' && onClose()}
      className="mt-3 space-y-3"
    >
      <label className="block">
        <span className="mb-1 block text-soft">To (optional)</span>
        <input
          type="email"
          autoFocus
          maxLength={254}
          value={draft.to}
          onChange={({ target }) => setDraft({ ...draft, to: target.value })}
          className="field"
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-soft">Subject</span>
        <input
          maxLength={200}
          value={draft.subject}
          onChange={({ target }) => setDraft({ ...draft, subject: target.value })}
          className="field"
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-soft">Text</span>
        <textarea
          required
          maxLength={4000}
          rows={6}
          value={draft.text}
          onChange={({ target }) => setDraft({ ...draft, text: target.value })}
          className="field field-sizing-content block max-h-96 resize-none leading-relaxed"
        />
      </label>
      {save.error && (
        <p role="alert" className="text-bad">
          {messageFor(save.error)}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          type="submit"
          kind="primary"
          disabled={!place || save.isPending || !draft.text.trim()}
        >
          Save draft
        </Button>
      </div>
    </form>
  );
}
