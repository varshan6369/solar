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
});
