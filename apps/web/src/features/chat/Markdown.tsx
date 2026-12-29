import type { Source } from '@assistant/contracts';
import { memo, useRef, type ComponentProps } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { Link } from 'react-router';
import { LINK } from '../../components/controls';
import { CopyButton } from './CopyButton';
import { placeOf } from './Sources';

/**
 * Shows an answer with its formatting. The AI's text is never trusted:
 * - HTML in it stays visible text. Never add rehype-raw, which would run it.
 * - Only web and email links can be clicked, and they open in a new tab.
 * - Pictures are not loaded. Loading one would tell its server that you are reading.
 * - Without `hasLinks`, no address can be clicked, only the numbers of real sources.
 */
export const Markdown = memo(function Markdown(props: {
  text: string;
  sources?: Source[];
  hasLinks?: boolean;
}) {
  const { text, sources = [], hasLinks = true } = props;
  return (
    <div className="prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        rehypePlugins={[rehypeHighlight, [linkNumbers, sources]]}
        components={hasLinks ? COMPONENTS : WITHOUT_LINKS}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});

const COMPONENTS: Components = {
  a: SafeLink,
  img: ({ alt }) => (
    <span className="text-soft">[Picture: {alt || 'no description'}]</span>
  ),
  pre: CodeBlock,
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table>{children}</table>
    </div>
  ),
  // The page has its own main heading, so those in an answer start one level lower.
  h1: 'h2',
  h2: 'h3',
  h3: 'h4',
  h4: 'h5',
  h5: 'h6',
};

const WITHOUT_LINKS: Components = {
  ...COMPONENTS,
  a: ({ href, children }) =>
    href?.startsWith('/documents/') ? (
      <SafeLink href={href}>{children}</SafeLink>
    ) : (
      <>
        {children} ({href})
      </>
    ),
};

function SafeLink({ href = '', children }: ComponentProps<'a'>) {
  // Only linkNumbers makes these. The AI's own links must begin with "https:".
  if (href.startsWith('/documents/')) {
    return (
      <Link to={href} className={`${LINK} no-underline`}>
        {children}
      </Link>
    );
  }
  if (!/^(https?:\/\/|mailto:)/i.test(href)) return <>{children}</>;
  return (
    // The title shows where the link really goes, whatever its words claim.
    <a
      href={href}
      title={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`${LINK} underline`}
    >
      {children}
    </a>
  );
}

function CodeBlock({ children }: ComponentProps<'pre'>) {
  const ref = useRef<HTMLPreElement>(null);
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-[rgb(4_7_16/0.8)]">
      <div className="flex items-center justify-between border-b border-line py-1 pr-1.5 pl-4 text-sm text-soft">
        Code
        <CopyButton
          label="Copy code"
          getText={() => (ref.current?.textContent ?? '').replace(/\n$/, '')}
        />
      </div>
      <pre ref={ref} className="overflow-x-auto p-4 text-[0.88rem] leading-relaxed">
        {children}
      </pre>
    </div>
  );
}

interface HtmlNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, string>;
  children?: HtmlNode[];
}

/** Turns "[1]" into a link to the place in the file, but not in code. */
function linkNumbers(sources: Source[]) {
  const places = new Map(sources.map((source) => [source.number, source]));
  function visit(node: HtmlNode): void {
    if (node.tagName === 'code' || node.tagName === 'pre' || node.tagName === 'a') return;
    node.children = node.children?.flatMap((child) => {
      visit(child);
      return child.type === 'text' ? cut(child.value ?? '') : [child];
    });
  }
  const cut = (text: string): HtmlNode[] =>
    text.split(/(\[\d+\])/).map((value): HtmlNode => {
      const source = /^\[\d+\]$/.test(value) && places.get(Number(value.slice(1, -1)));
      const words: HtmlNode = { type: 'text', value };
      if (!source || source.isDeleted) return words;
      const properties = { href: placeOf(source) };
      return { type: 'element', tagName: 'a', properties, children: [words] };
    });
  return visit;
}
