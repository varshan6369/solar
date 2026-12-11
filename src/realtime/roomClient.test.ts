import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PLANETARIUM_STATE,
  ExplorationRoomClient,
  extrapolateSyncedJd,
  extractRoomCode,
  generateRoomCode,
  isServerlessHost,
  resolveRoomWsOrigin,
} from './roomClient.ts';

describe('ExplorationRoomClient & Utilities', () => {
  it('normalizes configured VITE_WS_ORIGIN schemes cleanly', () => {
    assert.equal(resolveRoomWsOrigin('https://ws.helios.app/'), 'wss://ws.helios.app');
    assert.equal(resolveRoomWsOrigin('http://localhost:3000/'), 'ws://localhost:3000');
    assert.equal(resolveRoomWsOrigin('wss://rooms.example.com'), 'wss://rooms.example.com');
    assert.equal(resolveRoomWsOrigin('rooms.example.com'), 'wss://rooms.example.com');
    assert.equal(resolveRoomWsOrigin(''), 'ws://localhost:3000');
    assert.equal(resolveRoomWsOrigin('not-a-url@invalid'), 'ws://localhost:3000');
    assert.equal(resolveRoomWsOrigin('bad host with spaces'), 'ws://localhost:3000');
  });

  it('extracts room codes from plain input and pasted invite URLs', () => {
    assert.equal(extractRoomCode('xk92mp'), 'XK92MP');
    assert.equal(extractRoomCode('https://lucifer-solar.vercel.app/?room=xk92mp'), 'XK92MP');
    assert.equal(extractRoomCode('https://lucifer-solar.vercel.app/?foo=1&room=AB12CD#x'), 'AB12CD');
    assert.equal(extractRoomCode('https://lucifer-solar.vercel.app/'), '');
  });

  it('detects serverless deployment hostnames accurately', () => {
    assert.equal(isServerlessHost('lucifer-solar.vercel.app'), true);
    assert.equal(isServerlessHost('helios.netlify.app'), true);
    assert.equal(isServerlessHost('localhost'), false);
    assert.equal(isServerlessHost('example.run.app'), false);
  });

  it('generates valid 6-character alphanumeric room codes', () => {
    const code = generateRoomCode();
    assert.match(code, /^[A-Z2-9]{6}$/);
  });

  it('extrapolates synced Julian Date only while playing and bounded by 30s', () => {
    const base = {
      ...DEFAULT_PLANETARIUM_STATE,
      simJd: 2460000,
      speedDaysPerSec: 2,
      isPlaying: true,
      updatedAt: 1000,
    };
    assert.equal(extrapolateSyncedJd(base, 3000), 2460004);
    assert.equal(extrapolateSyncedJd({ ...base, isPlaying: false }, 3000), 2460000);
    // Clamped at 30 seconds elapsed
    assert.equal(extrapolateSyncedJd(base, 120_000), 2460060);
  });

  it('initializes with disconnected snapshot and null transport', () => {
    const client = new ExplorationRoomClient();
    const snap = client.getSnapshot();
    assert.equal(snap.status, 'disconnected');
    assert.equal(snap.transport, null);
    assert.equal(snap.diagnostic, null);
    assert.equal(snap.roomCode, null);
  });

  it('rejects short room codes on client join with an explicit error snapshot', () => {
    const client = new ExplorationRoomClient();
    client.join('ab', 'Pilot');
    const snap = client.getSnapshot();
    assert.equal(snap.status, 'error');
    assert.match(snap.error ?? '', /4–10/);
  });

  it('clears state cleanly on leave()', () => {
    const client = new ExplorationRoomClient();
    client.join('ab', 'Pilot');
    client.leave();
    const snap = client.getSnapshot();
    assert.equal(snap.status, 'disconnected');
    assert.equal(snap.transport, null);
    assert.equal(snap.error, null);
    assert.equal(snap.roomCode, null);
  });

  it('signs in anonymously as guest on serverless hosts (success)', async () => {
    let authCb: ((u: { uid: string; isAnonymous?: boolean } | null) => void) | null = null;
    const authObj: { currentUser: { uid: string; isAnonymous?: boolean } | null } = {
      currentUser: null,
    };
    const client = new ExplorationRoomClient({
      firebaseLoader: async () => ({
        auth: authObj,
        googleProvider: {},
        onAuthStateChanged: (_auth, cb) => {
          authCb = cb;
          return () => {
            authCb = null;
          };
        },
        signInAnonymously: async () => {
          const user = { uid: 'guest-uid-1', isAnonymous: true };
          authObj.currentUser = user;
          authCb?.(user);
          return { user };
        },
        signInWithPopup: async () => {
          throw new Error('should not call Google popup during guest sign-in');
        },
      }),
    });

    const ok = await client.signInAsGuestForServerlessRooms();
    assert.equal(ok, true);
    const snap = client.getSnapshot();
    assert.equal(snap.error, null);
    assert.equal(snap.guestAuthDisabled, false);
  });

  it('surfaces disabled anonymous provider explanation on auth/operation-not-allowed while keeping Google sign-in working', async () => {
    let authCb: ((u: { uid: string; displayName?: string | null } | null) => void) | null = null;
    const authObj: { currentUser: { uid: string; displayName?: string | null } | null } = {
      currentUser: null,
    };
    const client = new ExplorationRoomClient({
      firebaseLoader: async () => ({
        auth: authObj,
        googleProvider: {},
        onAuthStateChanged: (_auth, cb) => {
          authCb = cb;
          return () => {
            authCb = null;
          };
        },
        signInAnonymously: async () => {
          throw Object.assign(new Error('Firebase: Error (auth/operation-not-allowed).'), {
            code: 'auth/operation-not-allowed',
          });
        },
        signInWithPopup: async () => {
          const user = { uid: 'google-uid-1', displayName: 'Cassini' };
          authObj.currentUser = user;
          authCb?.(user);
          return { user };
        },
      }),
    });

    const guestOk = await client.signInAsGuestForServerlessRooms();
    assert.equal(guestOk, false);
    const afterDisabled = client.getSnapshot();
    assert.equal(afterDisabled.guestAuthDisabled, true);
    assert.match(afterDisabled.error ?? '', /Anonymous/i);
    assert.match(afterDisabled.error ?? '', /Google/i);

    const googleOk = await client.signInForServerlessRooms();
    assert.equal(googleOk, true);
    assert.equal(client.getSnapshot().guestAuthDisabled, false);
    assert.equal(client.getSnapshot().error, null);
  });

  it('surfaces popup-blocked guidance cleanly when Google popup is blocked', async () => {
    const client = new ExplorationRoomClient({
      firebaseLoader: async () => ({
        auth: { currentUser: null },
        googleProvider: {},
        onAuthStateChanged: () => () => {},
        signInAnonymously: async () => ({ user: { uid: 'guest-2' } }),
        signInWithPopup: async () => {
          throw Object.assign(new Error('Popup blocked'), { code: 'auth/popup-blocked' });
        },
      }),
    });

    const ok = await client.signInForServerlessRooms();
    assert.equal(ok, false);
    assert.match(client.getSnapshot().error ?? '', /popup/i);
  });
});
