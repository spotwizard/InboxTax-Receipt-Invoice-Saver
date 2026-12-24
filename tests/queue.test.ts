import { describe, expect, it } from 'vitest';
import {
  BatchExtractionQueue,
  computeThrottleDelayMs,
  formatErrorsLog,
  MAX_THROTTLE_MS,
  MIN_THROTTLE_MS,
} from '../src/lib/queue';

describe('queue.ts', () => {
  it('computes throttle delays strictly within 800ms–1500ms', () => {
    expect(computeThrottleDelayMs(() => 0)).toBe(MIN_THROTTLE_MS);
    expect(computeThrottleDelayMs(() => 1)).toBe(MAX_THROTTLE_MS);
    expect(computeThrottleDelayMs(() => 0.5)).toBe(1150);
  });

  it('continues processing after item timeout and records error entry', async () => {
    const queue = new BatchExtractionQueue<{ id: string; subject: string; slow?: boolean }, string>();
    const recordedDelays: number[] = [];

    const outcome = await queue.run({
      items: [
        { id: '1', subject: 'Fast Receipt 1' },
        { id: '2', subject: 'Hanging Receipt', slow: true },
        { id: '3', subject: 'Fast Receipt 2' },
      ],
      getItemId: (item) => item.id,
      getItemSubject: (item) => item.subject,
      timeoutMs: 30,
      sleep: async (ms) => {
        recordedDelays.push(ms);
      },
      randomFn: () => 0.5,
      processItem: async (item) => {
        if (item.slow) {
          await new Promise((resolve) => setTimeout(resolve, 120));
        }
        return `ok:${item.id}`;
      },
    });

    expect(outcome.status).toBe('completed');
    expect(outcome.results).toEqual(['ok:1', 'ok:3']);
    expect(outcome.errors).toHaveLength(1);
    expect(outcome.errors[0].itemId).toBe('2');
    expect(outcome.errors[0].reason).toContain('Timeout after 30ms');
    expect(recordedDelays).toEqual([1150, 1150]);
    expect(formatErrorsLog(outcome.errors)[0]).toContain('[2] Hanging Receipt');
  });

  it('supports Pause -> Resume and Cancel returning partial completed results', async () => {
    const queue = new BatchExtractionQueue<{ id: string; subject: string }, string>();
    const events: string[] = [];

    const runPromise = queue.run({
      items: [
        { id: '1', subject: 'Item 1' },
        { id: '2', subject: 'Item 2' },
        { id: '3', subject: 'Item 3' },
      ],
      getItemId: (i) => i.id,
      getItemSubject: (i) => i.subject,
      sleep: async () => {},
      processItem: async (item) => {
        events.push(`start:${item.id}`);
        if (item.id === '1') {
          queue.pause();
          setTimeout(() => {
            events.push(`status:${queue.getStatus()}`);
            queue.resume();
          }, 15);
        } else if (item.id === '2') {
          queue.cancel();
        }
        return item.id;
      },
    });

    const outcome = await runPromise;
    expect(outcome.status).toBe('cancelled');
    expect(outcome.results).toEqual(['1', '2']);
    expect(events).toContain('status:paused');
    expect(events).not.toContain('start:3');
  });

  it('emits paused and running progress immediately when paused/resumed during throttle sleep', async () => {
    const queue = new BatchExtractionQueue<{ id: string; subject: string }, string>();
    const observedStatuses: string[] = [];

    const outcome = await queue.run({
      items: [
        { id: '1', subject: 'Item 1' },
        { id: '2', subject: 'Item 2' },
      ],
      getItemId: (i) => i.id,
      getItemSubject: (i) => i.subject,
      onProgress: (p) => {
        observedStatuses.push(p.status);
      },
      sleep: async () => {
        queue.pause();
        queue.resume();
      },
      processItem: async (item) => item.id,
    });

    expect(outcome.status).toBe('completed');
    expect(observedStatuses).toContain('paused');
    expect(observedStatuses[observedStatuses.length - 1]).toBe('completed');
  });
});
