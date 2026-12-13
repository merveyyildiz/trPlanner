import { createReconciler } from '../reconcile-scheduler';
import { formatOffsetAmount, formatReminderOffset } from '../offset-format';

describe('createReconciler', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('collapses a burst of requests into one debounced run', async () => {
    const run = jest.fn(async () => {});
    const reconciler = createReconciler(run, 750);
    reconciler.request();
    reconciler.request();
    jest.advanceTimersByTime(700);
    reconciler.request();
    jest.advanceTimersByTime(700);
    expect(run).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(100);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('never overlaps runs: a request during a run causes exactly one more', async () => {
    let active = 0;
    let maxActive = 0;
    let release: () => void = () => {};
    const run = jest.fn(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      active -= 1;
    });
    const reconciler = createReconciler(run, 10);
    const first = reconciler.runNow();
    void reconciler.runNow();
    void reconciler.runNow();
    release();
    await Promise.resolve();
    await Promise.resolve();
    release();
    await first;
    expect(run).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);
  });

  it('keeps going after a failed run and stops after dispose', async () => {
    const run = jest.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(undefined);
    const reconciler = createReconciler(run, 10);
    await reconciler.runNow();
    await reconciler.runNow();
    expect(run).toHaveBeenCalledTimes(2);
    reconciler.dispose();
    reconciler.request();
    await jest.advanceTimersByTimeAsync(50);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe('offset labels', () => {
  it('normalises to the largest whole units', () => {
    expect(formatReminderOffset(0)).toBe('Tam saatinde');
    expect(formatReminderOffset(30)).toBe('30 dk önce');
    expect(formatReminderOffset(180)).toBe('3 saat önce');
    expect(formatReminderOffset(135)).toBe('2 sa 15 dk önce');
    expect(formatReminderOffset(1440)).toBe('1 gün önce');
    expect(formatReminderOffset(2880)).toBe('2 gün önce');
    expect(formatOffsetAmount(1500)).toBe('1 gün 1 sa');
    expect(formatOffsetAmount(10080)).toBe('7 gün');
  });
});
