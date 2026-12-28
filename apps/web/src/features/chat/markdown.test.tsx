import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Markdown } from './Markdown';

const show = (text: string) => render(<Markdown text={text} />).container;
afterEach(() => vi.unstubAllGlobals());

describe('an answer in Markdown', () => {
  it('shows lists, tables, bold words and headings', () => {
    show(
      '# Plan\n\n- **One**\n- Two\n\n| Day | Task |\n| --- | --- |\n| Monday | Read |',
    );
    // Not level 1: that is the title of the chat.
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Plan');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('One').tagName).toBe('STRONG');
    expect(screen.getByRole('cell', { name: 'Monday' })).toBeInTheDocument();
  });

  it('keeps single line breaks, as in older plain answers', () => {
    const page = show('Apple: red.\nBanana: yellow.');
    expect(page.querySelectorAll('br')).toHaveLength(1);
  });

  it('colours code whose language it knows, and accepts any other', () => {
    const page = show('```js\nconst a = 1;\n```\n\n```klingon\nqapla\n```');
    expect(page.querySelector('.hljs-keyword')).toHaveTextContent('const');
    expect(screen.getByText('qapla')).toBeInTheDocument();
  });
});

describe('unsafe content', () => {
  it.each([
    '<script>window.hacked = true</script>',
    '<img src=x onerror="window.hacked = true">',
    '<iframe src="https://example.com"></iframe>',
    'Hi <a href="javascript:alert(1)" onclick="alert(1)">there</a>',
    '<style>body { display: none }</style>',
  ])('shows HTML as text: %s', (html) => {
    const page = show(html);
    expect(page.querySelector('script, img, iframe, a, style')).toBeNull();
    expect(page).toHaveTextContent(html);
    expect(window).not.toHaveProperty('hacked');
  });

  it.each([
    '[click](javascript:alert(1))',
    '[click](JaVaScRiPt:alert(1))',
    '[click](java&#115;cript:alert(1))',
    '[click](data:text/html,<script>alert(1)</script>)',
    '[click](vbscript:x)',
    '[click](file:///C:/Users)',
    '[click](/api/v1/auth/logout)',
    '[click](//example.com)',
  ])('makes no link of %s', (text) => {
    const page = show(text);
    expect(page.querySelector('a')).toBeNull();
    expect(page).toHaveTextContent('click');
  });

  it('opens web links in a new tab, which cannot reach this page', () => {
    show('[the docs](https://example.com/a) and https://example.org');
    const [docs, plain] = screen.getAllByRole('link');
    expect(docs).toHaveAttribute('href', 'https://example.com/a');
    expect(docs).toHaveAttribute('title', 'https://example.com/a');
    for (const link of [docs, plain]) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
  });

  it('never loads a picture', () => {
    const page = show(
      '![a cat](https://example.com/cat.png)\n\n![][x]\n\n[x]: https://e.com/x',
    );
    expect(page.querySelector('img')).toBeNull();
    expect(page).toHaveTextContent('[Picture: a cat]');
    expect(page.innerHTML).not.toContain('example.com');
  });
});

it('survives every unfinished state while an answer arrives', () => {
  const whole =
    '# Title\n\nSome **bold** and `code` and [a link](https://example.com "x").\n\n' +
    '1. One\n   - Two\n\n| A | B |\n| --- | --- |\n| 1 | **2** |\n\n' +
    '```python\nprint("hi") # **no**\n```\n\n![p](https://example.com/p.png) <b>end</b>';
  const { container, rerender } = render(<Markdown text="" />);
  for (let length = 1; length <= whole.length; length++) {
    rerender(<Markdown text={whole.slice(0, length)} />);
    expect(container.querySelector('img, b')).toBeNull();
  }
  expect(container.querySelector('pre')).toHaveTextContent('print("hi") # **no**');
  expect(screen.getByRole('table')).toBeInTheDocument();
}, 30_000); // It draws the answer once per letter, which takes a busy computer a while.

describe('copying code', () => {
  const press = () =>
    act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy code' })));

  it('copies exactly the code', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    show('Try this:\n\n```js\nconst a = 1;\n\nif (a) b();\n```');
    await press();
    expect(writeText).toHaveBeenCalledWith('const a = 1;\n\nif (a) b();');
    expect(screen.getByRole('status')).toHaveTextContent('Copied');
  });

  it('says so when the browser does not allow it', async () => {
    vi.stubGlobal('navigator', {});
    show('```\nx\n```');
    await press();
    expect(screen.getByRole('status')).toHaveTextContent('Not copied');
  });
});
