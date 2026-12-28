import { CloudUpload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button, IconButton } from '../../components/controls';
import { ACCEPT } from './describe';
import { useUploads } from './use-documents';

export function UploadArea() {
  const { uploads, add, dismiss } = useUploads();
  const [isOver, setIsOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  return (
    <>
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setIsOver(true);
        }}
        onDragLeave={() => setIsOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setIsOver(false);
          add([...event.dataTransfer.files]);
        }}
        className={`mt-7 flex flex-col items-center gap-4 rounded-3xl border border-dashed px-6 py-8 text-center transition-colors sm:flex-row sm:text-left ${
          isOver ? 'border-cyan bg-cyan/8' : 'border-line-bright'
        }`}
      >
        <CloudUpload
          className={`size-9 shrink-0 ${isOver ? 'text-cyan' : 'text-electric'}`}
          aria-hidden="true"
        />
        <div className="flex-1">
          <p className="font-medium">
            {isOver ? 'Let go to add the files' : 'Drop PDF, TXT or MD files here'}
          </p>
          <p className="text-soft">
            Up to 20 MB and 300 pages each. They stay on this computer.
          </p>
        </div>
        <Button onClick={() => picker.current?.click()}>Choose files</Button>
        <input
          ref={picker}
          type="file"
          multiple
          accept={ACCEPT}
          aria-label="Files to add"
          className="hidden"
          onChange={(event) => {
            add([...(event.target.files ?? [])]);
            event.target.value = ''; // So that the same file can be chosen again.
          }}
        />
      </div>

      <ul className="mt-3 flex flex-col gap-2" aria-label="Uploads">
        {uploads.map(({ key, name, error }) => (
          <li
            key={key}
            className="glass flex min-h-11 items-center gap-3 rounded-xl py-1.5 pr-2 pl-4 text-sm"
          >
            <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <span className="font-medium">{name}</span>{' '}
              {error ? (
                <span role="alert" className="text-bad">
                  {error}
                </span>
              ) : (
                <span className="text-soft">Uploading…</span>
              )}
            </p>
            {error && (
              <IconButton
                icon={X}
                size="small"
                label={`Hide the message about ${name}`}
                onClick={() => dismiss(key)}
              />
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
