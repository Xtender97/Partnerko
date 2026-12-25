import type { PartnerActivityEvent } from '@/services/notifications';
import type {
  LocalDeviceRegistrationInput,
  SharedDeviceRegistration,
  SyncResult,
} from '@/services/sync-engine';

export type SyncStatus = 'checking' | 'disconnected' | 'syncing' | 'synced' | 'error';
export type SyncTriggerReason = 'focus' | 'foreground' | 'edit' | 'manual' | 'push';

export interface SyncCoordinatorState {
  status: SyncStatus;
  error: string | null;
  syncVersion: number;
  lastSyncedAt: number | null;
}

export interface SyncCoordinatorDeps {
  hasDriveConnection: () => Promise<boolean>;
  hasPendingChanges: () => Promise<boolean>;
  getLocalDevice: (requestPermission: boolean) => Promise<LocalDeviceRegistrationInput>;
  runSync: (localDevice: LocalDeviceRegistrationInput) => Promise<SyncResult | null>;
  notifyPartner: (
    devices: SharedDeviceRegistration[],
    events: PartnerActivityEvent[],
  ) => void | Promise<void>;
  focusCooldownMs?: number;
  editDebounceMs?: number;
  now?: () => number;
  setTimeoutFn?: (fn: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  clearTimeoutFn?: (timer: ReturnType<typeof setTimeout>) => void;
}

export const DEFAULT_FOCUS_COOLDOWN_MS = 15_000;
export const DEFAULT_EDIT_DEBOUNCE_MS = 500;

export class SyncCoordinator {
  private readonly deps: SyncCoordinatorDeps;
  private readonly focusCooldownMs: number;
  private readonly editDebounceMs: number;
  private readonly now: () => number;
  private readonly setTimeoutFn: (fn: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  private readonly clearTimeoutFn: (timer: ReturnType<typeof setTimeout>) => void;

  private state: SyncCoordinatorState = {
    status: 'checking',
    error: null,
    syncVersion: 0,
    lastSyncedAt: null,
  };
  private listeners = new Set<(state: SyncCoordinatorState) => void>();
  private running = false;
  private activeRunPromise: Promise<void> | null = null;
  private pendingResync = false;
  private pendingRequestPermission = false;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingNotifyEvents: PartnerActivityEvent[] = [];

  constructor(deps: SyncCoordinatorDeps) {
    this.deps = deps;
    this.focusCooldownMs = deps.focusCooldownMs ?? DEFAULT_FOCUS_COOLDOWN_MS;
    this.editDebounceMs = deps.editDebounceMs ?? DEFAULT_EDIT_DEBOUNCE_MS;
    this.now = deps.now ?? Date.now;
    this.setTimeoutFn = deps.setTimeoutFn ?? ((fn, delay) => globalThis.setTimeout(fn, delay));
    this.clearTimeoutFn = deps.clearTimeoutFn ?? ((timer) => globalThis.clearTimeout(timer));
  }

  getState(): SyncCoordinatorState {
    return this.state;
  }

  subscribe(listener: (state: SyncCoordinatorState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  enqueueNotifyEvents(events: PartnerActivityEvent[]): void {
    if (events.length === 0) {
      return;
    }
    this.pendingNotifyEvents.push(...events);
  }

  bumpSyncVersion(): void {
    this.setState({
      ...this.state,
      syncVersion: this.state.syncVersion + 1,
    });
  }

  handleConnectionChanged(connected: boolean): void {
    this.cancelDebounceTimer();
    this.pendingResync = false;
    this.pendingNotifyEvents.length = 0;
    this.setState({
      ...this.state,
      status: connected ? 'checking' : 'disconnected',
      error: null,
      lastSyncedAt: null,
    });
  }

  async flushPendingSync(): Promise<void> {
    if (this.debounceTimer === null) {
      return this.activeRunPromise ?? Promise.resolve();
    }
    this.cancelDebounceTimer();
    return this.triggerImmediateSync(false);
  }

  async requestSync(
    reason: SyncTriggerReason,
    options?: { requestNotificationPermission?: boolean },
  ): Promise<void> {
    const requestPermission = Boolean(options?.requestNotificationPermission);

    if (reason === 'manual' || reason === 'push') {
      this.cancelDebounceTimer();
      return this.triggerImmediateSync(requestPermission);
    }

    if (reason === 'edit') {
      if (requestPermission) {
        this.pendingRequestPermission = true;
      }
      this.cancelDebounceTimer();
      this.debounceTimer = this.setTimeoutFn(() => {
        this.debounceTimer = null;
        void this.triggerImmediateSync(false);
      }, this.editDebounceMs);
      return;
    }

    // reason === 'focus' | 'foreground'
    if (reason === 'focus' && this.running) {
      if (requestPermission) {
        this.pendingRequestPermission = true;
      }
      return this.activeRunPromise ?? Promise.resolve();
    }

    let connected = false;
    try {
      connected = await this.deps.hasDriveConnection();
    } catch (error) {
      this.setState({
        ...this.state,
        status: 'error',
        error: error instanceof Error ? error.message : 'Failed to load Google Drive connection.',
      });
      return;
    }

    if (!connected) {
      this.cancelDebounceTimer();
      this.pendingNotifyEvents.length = 0;
      this.setState({
        ...this.state,
        status: 'disconnected',
        error: null,
        lastSyncedAt: null,
      });
      return;
    }

    if (reason === 'focus') {
      const withinCooldown =
        this.debounceTimer === null &&
        this.state.status === 'synced' &&
        this.state.lastSyncedAt !== null &&
        this.now() - this.state.lastSyncedAt < this.focusCooldownMs;

      if (
        withinCooldown &&
        this.pendingNotifyEvents.length === 0 &&
        !(await this.deps.hasPendingChanges().catch(() => true))
      ) {
        return;
      }
    }

    this.cancelDebounceTimer();
    return this.triggerImmediateSync(requestPermission);
  }

  dispose(): void {
    this.cancelDebounceTimer();
    this.listeners.clear();
  }

  private cancelDebounceTimer(): void {
    if (this.debounceTimer !== null) {
      this.clearTimeoutFn(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private triggerImmediateSync(requestPermission: boolean): Promise<void> {
    if (requestPermission) {
      this.pendingRequestPermission = true;
    }
    if (this.running) {
      this.pendingResync = true;
      return this.activeRunPromise ?? Promise.resolve();
    }

    const runPromise = this.executeSyncLoop();
    this.activeRunPromise = runPromise;
    return runPromise;
  }

  private async executeSyncLoop(): Promise<void> {
    this.running = true;
    try {
      do {
        this.pendingResync = false;
        const askPermission = this.pendingRequestPermission;
        this.pendingRequestPermission = false;

        this.setState({
          ...this.state,
          status: 'syncing',
          error: null,
        });

        try {
          const localDevice = await this.deps.getLocalDevice(askPermission);
          const result = await this.deps.runSync(localDevice);
          if (!result) {
            this.pendingNotifyEvents.length = 0;
            this.setState({
              ...this.state,
              status: 'disconnected',
              error: null,
              lastSyncedAt: null,
            });
            return;
          }

          this.setState({
            status: 'synced',
            error: null,
            syncVersion: this.state.syncVersion + 1,
            lastSyncedAt: this.now(),
          });

          const eventsToSend = this.pendingNotifyEvents.splice(0);
          if (eventsToSend.length > 0 && result.partnerDevices.length > 0) {
            void Promise.resolve(this.deps.notifyPartner(result.partnerDevices, eventsToSend)).catch(
              () => {},
            );
          }
        } catch (error) {
          this.setState({
            ...this.state,
            status: 'error',
            error: error instanceof Error ? error.message : 'Sync failed.',
          });
        }
      } while (this.pendingResync);
    } finally {
      this.running = false;
      this.activeRunPromise = null;
    }
  }

  private setState(next: SyncCoordinatorState): void {
    this.state = next;
    for (const listener of this.listeners) {
      listener(next);
    }
  }
}
