import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// ─── Minimal faithful React hooks runtime for headless hook testing ──────────
interface EffectRecord {
  deps: any[] | undefined;
  create: () => void | (() => void);
  cleanup?: void | (() => void);
  pending: boolean;
}

const hookRuntime = (() => {
  let cursor = 0;
  let slots: any[] = [];
  let effects: EffectRecord[] = [];
  let currentProps: any = null;
  let hookFn: ((props: any) => any) | null = null;
  let lastResult: any = null;

  const depsChanged = (prev: any[] | undefined, next: any[] | undefined): boolean => {
    if (!prev || !next || prev.length !== next.length) return true;
    for (let i = 0; i < prev.length; i += 1) {
      if (!Object.is(prev[i], next[i])) return true;
    }
    return false;
  };

  return {
    useState<T>(initial: T | (() => T)): [T, (val: T | ((prev: T) => T)) => void] {
      const idx = cursor++;
      if (!(idx in slots)) {
        slots[idx] = typeof initial === 'function' ? (initial as () => T)() : initial;
      }
      const setState = (val: T | ((prev: T) => T)) => {
        const nextVal = typeof val === 'function' ? (val as (p: T) => T)(slots[idx]) : val;
        if (!Object.is(slots[idx], nextVal)) {
          slots[idx] = nextVal;
          // Flush re-render synchronously on state updates in tests when mounted
          if (hookFn) {
            hookRuntime.rerender(currentProps);
          }
        }
      };
      return [slots[idx], setState];
    },
    useRef<T>(initial: T): { current: T } {
      const idx = cursor++;
      if (!(idx in slots)) {
        slots[idx] = { current: initial };
      }
      return slots[idx];
    },
    useCallback<T extends (...args: any[]) => any>(fn: T, deps: any[]): T {
      const idx = cursor++;
      const existing = slots[idx];
      if (!existing || depsChanged(existing.deps, deps)) {
        slots[idx] = { fn, deps };
      }
      return slots[idx].fn;
    },
    useEffect(create: () => void | (() => void), deps?: any[]) {
      const idx = cursor++;
      const prev: EffectRecord | undefined = slots[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        const rec: EffectRecord = {
          deps,
          create,
          cleanup: prev?.cleanup,
          pending: true,
        };
        slots[idx] = rec;
        if (!effects.includes(rec)) effects.push(rec);
      }
    },
    mount(fn: (props: any) => any, props: any) {
      slots = [];
      effects = [];
      hookFn = fn;
      return this.rerender(props);
    },
    rerender(props: any) {
      currentProps = props;
      cursor = 0;
      lastResult = hookFn!(props);
      for (const eff of effects) {
        if (eff.pending) {
          eff.pending = false;
          if (typeof eff.cleanup === 'function') {
            eff.cleanup();
          }
          eff.cleanup = eff.create();
        }
      }
      return lastResult;
    },
    unmount() {
      hookFn = null;
      for (const eff of effects) {
        if (typeof eff.cleanup === 'function') {
          eff.cleanup();
          eff.cleanup = undefined;
        }
      }
      slots = [];
      effects = [];
    },
  };
})();

// ─── Mocks for browser & socket APIs ─────────────────────────────────────────
interface MockSocketInstance {
  id: string;
  connected: boolean;
  handlers: Record<string, Array<(...args: any[]) => void>>;
  emit: ReturnType<typeof vi.fn>;
  on: (event: string, cb: (...args: any[]) => void) => void;
  disconnect: ReturnType<typeof vi.fn>;
  trigger: (event: string, ...args: any[]) => void;
}

const mockSockets: MockSocketInstance[] = [];
const mockCreateSocket = vi.fn((_url: string, _opts?: any) => {
  const handlers: Record<string, Array<(...args: any[]) => void>> = {};
  const instance: MockSocketInstance = {
    id: `sock_${mockSockets.length + 1}`,
    connected: true,
    handlers,
    emit: vi.fn(),
    on(event: string, cb: (...args: any[]) => void) {
      handlers[event] = handlers[event] || [];
      handlers[event].push(cb);
    },
    disconnect: vi.fn(() => {
      instance.connected = false;
    }),
    trigger(event: string, ...args: any[]) {
      for (const cb of handlers[event] || []) {
        cb(...args);
      }
    },
  };
  mockSockets.push(instance);
  return instance;
});

const mockChannels: Array<{ close: ReturnType<typeof vi.fn>; postMessage: ReturnType<typeof vi.fn> }> = [];

const mockGetIceServers = vi.fn();

vi.mock('react', () => ({
  useState: (init: any) => hookRuntime.useState(init),
  useRef: (init: any) => hookRuntime.useRef(init),
  useCallback: (fn: any, deps: any[]) => hookRuntime.useCallback(fn, deps),
  useEffect: (fn: any, deps?: any[]) => hookRuntime.useEffect(fn, deps),
}));

vi.mock('socket.io-client', () => ({
  io: (...args: any[]) => (mockCreateSocket as any)(...args),
}));

vi.mock('../../node_modules/socket.io-client', () => ({
  io: (...args: any[]) => (mockCreateSocket as any)(...args),
}));

vi.mock('react-hot-toast', () => {
  const toastFn: any = vi.fn();
  toastFn.success = vi.fn();
  toastFn.error = vi.fn();
  return { default: toastFn };
});

vi.mock('../../node_modules/react-hot-toast', () => {
  const toastFn: any = vi.fn();
  toastFn.success = vi.fn();
  toastFn.error = vi.fn();
  return { default: toastFn };
});

vi.mock('@/lib/config', () => ({
  API_BASE_URL: 'http://localhost:5000/api',
  SOCKET_URL: 'http://localhost:5000',
  IS_DEMO_MODE: false,
}));

vi.mock('@/services/interview.api', () => ({
  interviewApi: {
    getIceServers: (...args: any[]) => mockGetIceServers(...args),
  },
}));

import { useLiveWebRTC } from '../../src/hooks/useLiveWebRTC';

describe('AUD-P0-03 Regression: useLiveWebRTC Socket.IO Lifecycle Stability', () => {
  beforeEach(() => {
    mockSockets.length = 0;
    mockChannels.length = 0;
    mockCreateSocket.mockClear();
    mockGetIceServers.mockReset().mockResolvedValue({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });

    (globalThis as any).BroadcastChannel = class MockBroadcastChannel {
      name: string;
      onmessage: ((ev: any) => void) | null = null;
      postMessage = vi.fn();
      close = vi.fn();
      constructor(name: string) {
        this.name = name;
        mockChannels.push(this);
      }
    };

    (globalThis as any).RTCPeerConnection = class MockRTCPeerConnection {
      signalingState = 'have-local-offer';
      connectionState = 'new';
      remoteDescription: any = null;
      ontrack: any = null;
      onicecandidate: any = null;
      onconnectionstatechange: any = null;
      addTrack = vi.fn();
      getSenders = vi.fn(() => []);
      createOffer = vi.fn().mockResolvedValue({ type: 'offer', sdp: 'mock-sdp-offer' });
      createAnswer = vi.fn().mockResolvedValue({ type: 'answer', sdp: 'mock-sdp-answer' });
      setLocalDescription = vi.fn().mockResolvedValue(undefined);
      setRemoteDescription = vi.fn().mockResolvedValue(undefined);
      addIceCandidate = vi.fn().mockResolvedValue(undefined);
      close = vi.fn();
    };

    (globalThis as any).RTCSessionDescription = class MockRTCSessionDescription {
      type: string;
      sdp: string;
      constructor(init: any) {
        this.type = init.type;
        this.sdp = init.sdp;
      }
    };
  });

  afterEach(() => {
    hookRuntime.unmount();
    vi.clearAllMocks();
  });

  it('1-2. Repeated parent re-renders (elapsedSeconds ticks recreating inline callbacks) do NOT disconnect or re-join room', () => {
    hookRuntime.mount(useLiveWebRTC, {
      roomCode: 'apti-meet-901',
      role: 'candidate' as const,
      userName: 'Alice Candidate',
      userEmail: 'alice@example.com',
      enabled: true,
      onQuestionSync: () => {},
      onStageSync: () => {},
      onCodeSync: () => {},
      onCallEnded: () => {},
    });

    expect(mockCreateSocket).toHaveBeenCalledTimes(1);
    const socket = mockSockets[0];
    socket.trigger('connect');

    expect(socket.emit).toHaveBeenCalledTimes(1);
    expect(socket.emit).toHaveBeenCalledWith('join_room', {
      roomCode: 'apti-meet-901',
      name: 'Alice Candidate',
    });

    // Simulate 10 consecutive 1-second timer ticks creating brand-new inline callbacks every render
    for (let elapsedSeconds = 1; elapsedSeconds <= 10; elapsedSeconds += 1) {
      hookRuntime.rerender({
        roomCode: 'apti-meet-901',
        role: 'candidate' as const,
        userName: 'Alice Candidate',
        userEmail: 'alice@example.com',
        enabled: true,
        onQuestionSync: (idx: number) => void (elapsedSeconds + idx),
        onStageSync: (stage: string) => void `${elapsedSeconds}:${stage}`,
        onCodeSync: (code: string) => void `${elapsedSeconds}:${code}`,
        onCallEnded: () => void elapsedSeconds,
      });
    }

    // Socket and BroadcastChannel must remain connected with zero reconnects or duplicate joins
    expect(mockCreateSocket).toHaveBeenCalledTimes(1);
    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(mockChannels[0].close).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledTimes(1);
  });

  it('3. Invokes updated parent callbacks (not stale closures) and keeps socket stable on role resolution & WebRTC sync', async () => {
    const receivedLog: string[] = [];

    hookRuntime.mount(useLiveWebRTC, {
      roomCode: 'apti-meet-902',
      role: 'candidate' as const,
      userName: 'Bob',
      userEmail: 'bob@example.com',
      enabled: true,
      onQuestionSync: (idx: number) => receivedLog.push(`stale-q:${idx}`),
      onStageSync: (stage: string) => receivedLog.push(`stale-stage:${stage}`),
      onCodeSync: (code: string) => receivedLog.push(`stale-code:${code}`),
      onCallEnded: () => receivedLog.push('stale-end'),
    });

    const socket = mockSockets[0];
    socket.trigger('connect');

    // Re-render with updated callbacks (as happens when elapsedSeconds or parent state updates)
    hookRuntime.rerender({
      roomCode: 'apti-meet-902',
      role: 'candidate' as const,
      userName: 'Bob',
      userEmail: 'bob@example.com',
      enabled: true,
      onQuestionSync: (idx: number) => receivedLog.push(`latest-q:${idx}`),
      onStageSync: (stage: string) => receivedLog.push(`latest-stage:${stage}`),
      onCodeSync: (code: string) => receivedLog.push(`latest-code:${code}`),
      onCallEnded: () => receivedLog.push('latest-end'),
    });

    // Server resolves candidate role via session_details (must keep same socket)
    socket.trigger('session_details', { role: 'candidate', isHost: false });
    expect(mockCreateSocket).toHaveBeenCalledTimes(1);
    expect(socket.disconnect).not.toHaveBeenCalled();

    // Sync events must execute the latest callbacks
    socket.trigger('sync_question', { questionIndex: 3 });
    socket.trigger('sync_stage', { stage: 'coding' });
    socket.trigger('sync_code', { code: 'const x = 42;' });

    // WebRTC offer handling on existing socket
    await socket.trigger('webrtc_offer', { offer: { type: 'offer', sdp: 'fake' }, senderSocketId: 'host_1' });

    socket.trigger('call_ended');

    expect(receivedLog).toEqual([
      'latest-q:3',
      'latest-stage:coding',
      'latest-code:const x = 42;',
      'latest-end',
    ]);
    expect(mockCreateSocket).toHaveBeenCalledTimes(1);
  });

  it('4-5. Disconnects and reconnects when roomCode/auth state changes, and disconnects cleanly on unmount', () => {
    const noop = () => {};
    hookRuntime.mount(useLiveWebRTC, {
      roomCode: 'apti-meet-100',
      role: 'interviewer' as const,
      userName: 'Host',
      userEmail: 'host@example.com',
      enabled: true,
      onQuestionSync: noop,
      onStageSync: noop,
      onCodeSync: noop,
      onCallEnded: noop,
    });

    expect(mockCreateSocket).toHaveBeenCalledTimes(1);
    const firstSocket = mockSockets[0];
    firstSocket.trigger('connect');

    // Change roomCode -> previous socket & channel must close and a new socket must connect
    hookRuntime.rerender({
      roomCode: 'apti-meet-200',
      role: 'interviewer' as const,
      userName: 'Host',
      userEmail: 'host@example.com',
      enabled: true,
      onQuestionSync: noop,
      onStageSync: noop,
      onCodeSync: noop,
      onCallEnded: noop,
    });

    expect(firstSocket.disconnect).toHaveBeenCalledTimes(1);
    expect(mockChannels[0].close).toHaveBeenCalledTimes(1);
    expect(mockCreateSocket).toHaveBeenCalledTimes(2);

    const secondSocket = mockSockets[1];
    secondSocket.trigger('connect');
    expect(secondSocket.emit).toHaveBeenCalledWith('join_room', {
      roomCode: 'apti-meet-200',
      name: 'Host',
    });

    // Change authentication state (enabled: false) -> disconnects cleanly without creating a 3rd socket
    hookRuntime.rerender({
      roomCode: 'apti-meet-200',
      role: 'interviewer' as const,
      userName: 'Host',
      userEmail: 'host@example.com',
      enabled: false,
      onQuestionSync: noop,
      onStageSync: noop,
      onCodeSync: noop,
      onCallEnded: noop,
    });

    expect(secondSocket.disconnect).toHaveBeenCalledTimes(1);
    expect(mockCreateSocket).toHaveBeenCalledTimes(2);

    // Re-authenticate with guestToken -> connects 3rd socket
    hookRuntime.rerender({
      roomCode: 'apti-meet-200',
      role: 'candidate' as const,
      userName: 'Guest User',
      guestToken: 'guest_tok_123',
      enabled: true,
      onQuestionSync: noop,
      onStageSync: noop,
      onCodeSync: noop,
      onCallEnded: noop,
    });

    expect(mockCreateSocket).toHaveBeenCalledTimes(3);
    const thirdSocket = mockSockets[2];
    expect(thirdSocket.disconnect).not.toHaveBeenCalled();

    // Unmount -> disconnects active socket and closes channel
    hookRuntime.unmount();
    expect(thirdSocket.disconnect).toHaveBeenCalledTimes(1);
    expect(mockChannels[mockChannels.length - 1].close).toHaveBeenCalledTimes(1);
  });
});
