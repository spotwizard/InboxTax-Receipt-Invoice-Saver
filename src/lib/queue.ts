import type { QueueErrorEntry, QueueProgress, QueueStatus } from './types';

export const MIN_THROTTLE_MS = 800;
export const MAX_THROTTLE_MS = 1500;
export const DEFAULT_ITEM_TIMEOUT_MS = 8000;

export function computeThrottleDelayMs(randomFn: () => number = Math.random): number {
  const r = Math.min(Math.max(randomFn(), 0), 1);
  return Math.round(MIN_THROTTLE_MS + r * (MAX_THROTTLE_MS - MIN_THROTTLE_MS));
}

export interface BatchQueueOptions<TItem, TResult> {
  items: TItem[];
  getItemId: (item: TItem) => string;
  getItemSubject: (item: TItem) => string;
  processItem: (item: TItem) => Promise<TResult>;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  randomFn?: () => number;
  onProgress?: (progress: QueueProgress) => void;
}

export interface BatchQueueResult<TResult> {
  status: QueueStatus;
  results: TResult[];
  errors: QueueErrorEntry[];
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout after ${timeoutMs}ms`));
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export class BatchExtractionQueue<TItem, TResult> {
  private status: QueueStatus = 'idle';
  private pauseWaiters: Array<() => void> = [];
  private activeEmit: (() => void) | null = null;

  public getStatus(): QueueStatus {
    return this.status;
  }

  public pause(): void {
    if (this.status === 'running') {
      this.status = 'paused';
      this.activeEmit?.();
    }
  }

  public resume(): void {
    if (this.status === 'paused') {
      this.status = 'running';
      const waiters = this.pauseWaiters.splice(0);
      for (const resolve of waiters) resolve();
      this.activeEmit?.();
    }
  }

  public cancel(): void {
    if (this.status === 'running' || this.status === 'paused') {
      this.status = 'cancelled';
      const waiters = this.pauseWaiters.splice(0);
      for (const resolve of waiters) resolve();
      this.activeEmit?.();
    }
  }

  private async waitIfPaused(): Promise<void> {
    if (this.status !== 'paused') return;
    await new Promise<void>((resolve) => {
      this.pauseWaiters.push(resolve);
    });
  }

  public async run(options: BatchQueueOptions<TItem, TResult>): Promise<BatchQueueResult<TResult>> {
    const {
      items,
      getItemId,
      getItemSubject,
      processItem,
      timeoutMs = DEFAULT_ITEM_TIMEOUT_MS,
      sleep = defaultSleep,
      randomFn = Math.random,
      onProgress,
    } = options;

    this.status = 'running';
    const results: TResult[] = [];
    const errors: QueueErrorEntry[] = [];
    let processed = 0;
    let currentSubject = '';

    const emit = (subject = currentSubject) => {
      currentSubject = subject;
      onProgress?.({
        status: this.status,
        total: items.length,
        processed,
        succeeded: results.length,
        failed: errors.length,
        currentSubject,
        errors: [...errors],
      });
    };

    this.activeEmit = () => emit(currentSubject);
    emit('');

    try {
      for (let i = 0; i < items.length; i++) {
        await this.waitIfPaused();
        if (this.getStatus() === 'cancelled') break;

        const item = items[i];
        const itemId = getItemId(item);
        const subject = getItemSubject(item);

        emit(subject);

        try {
          const result = await withTimeout(processItem(item), timeoutMs);
          results.push(result);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          errors.push({ itemId, subject, reason: message });
        }

        processed += 1;
        emit(subject);

        // Human-paced throttling between emails (skip after the last email or when cancelled)
        if (i < items.length - 1 && this.getStatus() !== 'cancelled') {
          await this.waitIfPaused();
          if (this.getStatus() === 'cancelled') break;
          const delayMs = computeThrottleDelayMs(randomFn);
          await sleep(delayMs);
        }
      }

      if (this.getStatus() !== 'cancelled') {
        this.status = 'completed';
      }
      emit('');
    } finally {
      this.activeEmit = null;
    }

    return {
      status: this.status,
      results,
      errors,
    };
  }
}

export function formatErrorsLog(errors: QueueErrorEntry[]): string[] {
  return errors.map(
    (e) => `[${e.itemId}] ${e.subject || 'Untitled'} — ${e.reason}`
  );
}
