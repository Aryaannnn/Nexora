import {
  ArrowUp,
  CloudUpload,
  FileText,
  FileType,
  ScrollText,
  Trash2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useRef, useState } from 'react';
import { Button, IconButton, Page, SearchField } from '../../components/controls';
import { addDocuments, deleteDocument, send, useApp } from '../../data/store';
import type { DocumentFile } from '../../data/types';

const ICONS = { PDF: FileText, DOCX: FileType, TXT: ScrollText };
const TINTS = {
  PDF: 'bg-[#ff8a8a]/14 text-[#ffa3a3]',
  DOCX: 'bg-electric/16 text-[#8db6ff]',
  TXT: 'bg-violet/16 text-[#bcaaff]',
};

export function DocumentsPage() {
  const documents = useApp((state) => state.documents);
  const [search, setSearch] = useState('');
  const [isOver, setIsOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const shown = documents.filter(({ name }) =>
    name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const readyCount = documents.filter(({ status }) => status === 'ready').length;

  return (
    <Page
      title="My documents"
      intro="Add files, then ask about them. Nexora answers with the file and page."
    >
      <AskBar readyCount={readyCount} />

      <div
        onDragOver={(event) => {
          event.preventDefault();
          setIsOver(true);
        }}
        onDragLeave={() => setIsOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setIsOver(false);
          addDocuments([...event.dataTransfer.files]);
        }}
        className={`mt-5 flex flex-col items-center gap-4 rounded-3xl border border-dashed px-6 py-8 text-center transition-colors sm:flex-row sm:text-left ${
          isOver ? 'border-cyan bg-cyan/8' : 'border-line-bright'
        }`}
      >
        <CloudUpload className={`size-9 ${isOver ? 'text-cyan' : 'text-electric'}`} />
        <div className="flex-1">
          <p className="font-medium">
            {isOver ? 'Let go to add the files' : 'Drop PDF, DOCX or TXT files here'}
          </p>
          <p className="text-soft">
            In this preview, files stay in your browser and are not read.
          </p>
        </div>
        <Button onClick={() => picker.current?.click()}>Choose files</Button>
        <input
          ref={picker}
          type="file"
          multiple
          accept=".pdf,.docx,.txt"
          className="hidden"
          onChange={(event) => {
            addDocuments([...(event.target.files ?? [])]);
            event.target.value = '';
          }}
        />
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Files</h2>
        <div className="w-full sm:w-72">
          <SearchField label="Search files" value={search} onChange={setSearch} />
        </div>
      </div>
      <ul className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <AnimatePresence mode="popLayout" initial={false}>
          {shown.map((document) => (
            <motion.li
              key={document.id}
              layout
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="glass rounded-2xl p-4"
            >
              <DocumentCard document={document} />
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {shown.length === 0 && (
        <p className="py-10 text-center text-soft">
          {documents.length === 0
            ? 'No files yet. Add your first one above.'
            : 'No file matches.'}
        </p>
      )}
    </Page>
  );
}

function AskBar({ readyCount }: { readyCount: number }) {
  const [question, setQuestion] = useState('');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!question.trim()) return;
        useApp.setState({ chatId: null });
        send(`From my documents: ${question.trim()}`);
      }}
      className="glass-float flex items-center gap-2 rounded-2xl p-2 pl-5"
    >
      <input
        aria-label="Ask about your documents"
        placeholder={`Ask about your ${readyCount} ready ${readyCount === 1 ? 'file' : 'files'}`}
        value={question}
        disabled={readyCount === 0}
        onChange={(event) => setQuestion(event.target.value)}
        className="min-w-0 flex-1 bg-transparent py-2 text-[1.05rem] outline-none placeholder:text-soft"
      />
      <Button type="submit" kind="primary" icon={ArrowUp} disabled={!question.trim()}>
        Ask
      </Button>
    </form>
  );
}

function DocumentCard({ document }: { document: DocumentFile }) {
  const { id, name, type, sizeKb, pages, status, progress } = document;
  const Icon = ICONS[type];
  const size = sizeKb < 1000 ? `${sizeKb} KB` : `${(sizeKb / 1000).toFixed(1)} MB`;
  const isWorking = status === 'reading' || status === 'indexing';

  return (
    <>
      <div className="flex items-start gap-3">
        <span
          className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${TINTS[type]}`}
        >
          <Icon className="size-5.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium" title={name}>
            {name}
          </p>
          <p className="text-sm text-soft">
            {type}, {size}
            {pages && `, ${pages} pages`}
          </p>
        </div>
        <IconButton
          icon={Trash2}
          size="small"
          label={`Delete ${name}`}
          onClick={() => deleteDocument(id)}
        />
      </div>
      <div className="mt-4 flex min-h-6 items-center text-sm">
        {status === 'ready' && <span className="text-good">Ready for questions</span>}
        {status === 'failed' && (
          <span className="text-bad">No text found. This looks like a scan.</span>
        )}
        {isWorking && (
          <span className="w-full text-soft">
            <span className="flex justify-between">
              {status === 'reading' ? 'Reading the text' : 'Making it searchable'}
              <span className="tabular-nums">{progress}%</span>
            </span>
            <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/8">
              <span
                className="block h-full rounded-full bg-linear-to-r from-electric to-cyan transition-[width]"
                style={{ width: `${progress}%` }}
              />
            </span>
          </span>
        )}
      </div>
    </>
  );
}
