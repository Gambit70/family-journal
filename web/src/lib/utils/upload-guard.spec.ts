import { describe, expect, it } from 'vitest';
import { warnBeforeUnload } from './upload-guard';

// A real BeforeUnloadEvent, as rewind-day.spec.ts does for its own guard: on a plain Event `returnValue` is
// the legacy boolean, not the prompt string.
const beforeUnloadEvent = () => {
  const event = document.createEvent('BeforeUnloadEvent');
  event.initEvent('beforeunload', false, true);
  return event;
};

describe('warnBeforeUnload', () => {
  it('asks the browser to confirm leaving while uploads remain', () => {
    const event = beforeUnloadEvent();

    warnBeforeUnload(event, 2);

    expect(event.defaultPrevented).toBe(true);
    expect(event.returnValue).toBe('');
  });

  it('stays silent when nothing is uploading', () => {
    const event = beforeUnloadEvent();

    warnBeforeUnload(event, 0);

    expect(event.defaultPrevented).toBe(false);
  });
});
