import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(cleanup);

// A busy computer needs longer than the usual second. Fast tests stay fast, because
// waiting ends as soon as the page shows what the test looks for.
configure({ asyncUtilTimeout: 3000 });

// jsdom has no canvas and cannot open a <dialog>. Without a canvas the orb shows its CSS
// ball. A test closes a dialog with its buttons, or with the "cancel" event of Escape.
HTMLCanvasElement.prototype.getContext = () => null;
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
};
