import { EventEmitter } from 'node:events';

export interface AppRealtimeEvent {
  type: 'listings' | 'schedule';
  timestamp: string;
}

class AppEventBus extends EventEmitter {
  emitListingsChanged() {
    this.emit('update', {
      type: 'listings',
      timestamp: new Date().toISOString(),
    } satisfies AppRealtimeEvent);
  }

  emitScheduleChanged() {
    this.emit('update', {
      type: 'schedule',
      timestamp: new Date().toISOString(),
    } satisfies AppRealtimeEvent);
  }
}

export const appEvents = new AppEventBus();
appEvents.setMaxListeners(50);
