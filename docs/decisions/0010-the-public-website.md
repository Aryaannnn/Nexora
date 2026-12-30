# 10. A public website, with a demo that sends nothing

**Status:** accepted, December 2026

## Context

People should be able to see Nexora without installing it. Nexora itself runs on one computer and holds private data, so it must not be on the internet.

## Decision

- The website is only files on GitHub Pages. There is no server of ours, no account and no tracker.
- The first page is plain HTML, so it opens fast and search engines can read it. A small script moves the orb. Everything else works without it.
- The demo is built from the real screens in `apps/web`, not from a copy. `apps/site/src/demo/fake-api.ts` takes the place of `fetch` inside the page and follows the same contracts.
- The answers of the demo are prepared, and a bar on every screen says so. Another question gets the reply that there is no AI.
- The browser gets the rule `connect-src 'none'`. So the scripts of the page cannot send or load data, even if a mistake in our code tried to.
- Voice mode in the demo is the real screen with one prepared conversation. `voice-example.ts` takes the place of the part that opens the microphone. The sign says "Example: no microphone". The level while "listening" is made up, and the level while "speaking" comes from the sound.
- The only sound is `public/hello.mp3`, 3 seconds and 22 KB. Nexora's own voice said it, with one stress mark added, because the "I" in "I run" was too quiet. The browser rule `media-src 'self'` allows sound from our own site. The page loads it only after a click.
- The Memory page has made-up memories. It refuses secrets with the same code as our API.
- Adding files is switched off, so that nobody puts a private file there. Changes stay in the tab, in `sessionStorage`. Only the theme is kept longer.
- Addresses in the demo look like `/demo/#/tasks`. GitHub sees only `/demo/`, so a refresh never gives a 404.
- The test scores on the page are compared with [note 8](0008-answers-with-sources.md) and [note 9](0009-the-receipt.md) by a test.
- GitHub publishes the website after all checks have passed, and only from `main`.

## Consequences

- A change of a screen in `apps/web` also changes the demo. Its tests run with all others.
- A new address in the API needs a line in the fake API, if the demo shows that screen.
- GitHub sees who visits, as every host does.
- The address contains the name of the repository. If that changes, change `base` in `apps/site/vite.config.ts` and the full addresses in `apps/site`.
- GitHub Pages cannot send its own security headers. The rules are in the page itself, which cannot forbid other sites to show it in a frame. The demo has nothing worth stealing, so we accept that.
