import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createPasscodeSalt,
  createPoseQuotaScheduler,
  createThrottledErrorReporter,
  ensurePeerDocOnVisibilityReturn,
  FIRESTORE_ERROR_THROTTLE_MS,
  FIRESTORE_HEARTBEAT_MS,
  FIRESTORE_PEER_STALE_MS,
  FIRESTORE_POSE_THROTTLE_MS,
  hashRoomPasscode,
  hasSignificantPoseChange,
  isPeerStale,
  mapFirestoreErrorMessage,
  mapFirestorePeerDoc,
  POSE_ORIENTATION_THRESHOLD_RAD,
  POSE_POSITION_THRESHOLD_UNITS,
  sanitizePasscode,
  verifyPasscodeLock,
} from './firestoreRooms.ts';
import type { RoomPosePayload } from './roomClient.ts';

describe('FirestoreRooms visible error reporting (Slice 2)', () => {
  it('maps permission-denied, resource-exhausted, and unavailable to plain-language messages', () => {
    const perm = mapFirestoreErrorMessage(
      Object.assign(new Error('PERMISSION_DENIED'), { code: 'permission-denied' }),
      'Position sync failed'
    );
    assert.match(perm, /permission denied/i);

    const quota = mapFirestoreErrorMessage(
      Object.assign(new Error('Resource exhausted'), { code: 'resource-exhausted' }),
      'Chat sync'
    );
    assert.match(quota, /quota reached/i);

    const unavail = mapFirestoreErrorMessage(
      Object.assign(new Error('Service unavailable'), { code: 'unavailable' }),
      'Room sync'
    );
    assert.match(unavail, /temporarily unavailable/i);
  });

  it('emits at most one alert per 10 seconds for repeated failures and zero alerts on success', () => {
    assert.equal(FIRESTORE_ERROR_THROTTLE_MS, 10_000);
    let now = 100_000;
    const alerts: string[] = [];
    const reporter = createThrottledErrorReporter(
      (msg) => alerts.push(msg),
      FIRESTORE_ERROR_THROTTLE_MS,
      () => now
    );

    assert.equal(alerts.length, 0);

    for (let i = 0; i < 5; i++) {
      reporter.report({ code: 'unavailable', message: 'offline' }, 'Heartbeat sync');
      now += 1500;
    }
    assert.equal(alerts.length, 1);

    now += 10_000;
    const emittedSecond = reporter.report(
      { code: 'permission-denied', message: 'denied' },
      'Position sync'
    );
    assert.equal(emittedSecond, true);
    assert.equal(alerts.length, 2);
    assert.match(alerts[1], /permission denied/i);
  });
});

describe('FirestoreRooms presence & visibility lifecycle (Slice 3)', () => {
  it('exports 10s heartbeat and 30s stale cutoff constants and evicts peers past 30s', () => {
    assert.equal(FIRESTORE_HEARTBEAT_MS, 10_000);
    assert.equal(FIRESTORE_PEER_STALE_MS, 30_000);

    const now = 500_000;
    assert.equal(isPeerStale(now - 29_999, now), false);
    assert.equal(isPeerStale(now - 30_001, now), true);

    const fresh = mapFirestorePeerDoc(
      'peer-fresh',
      {
        callsign: 'Voyager',
        tier: 'solar',
        targetLabel: 'Jupiter',
        joinedAt: now - 40_000,
        lastSeenAt: now - 15_000,
        shipActive: true,
        shipHull: 'interceptor',
        shipBoosting: false,
      },
      now
    );
    assert.ok(fresh);
    assert.equal(fresh.id, 'peer-fresh');

    const stale = mapFirestorePeerDoc(
      'peer-ghost',
      {
        callsign: 'Ghost',
        tier: 'solar',
        targetLabel: 'Mars',
        joinedAt: now - 45_000,
        lastSeenAt: now - 31_000,
        shipActive: false,
        shipHull: 'interceptor',
        shipBoosting: false,
      },
      now
    );
    assert.equal(stale, null);
  });

  it('re-creates peer doc when returning to visible tab with missing doc, refreshes when present, ignores hidden', async () => {
    let recreated = 0;
    let refreshed = 0;

    const hiddenOutcome = await ensurePeerDocOnVisibilityReturn({
      visibilityState: 'hidden',
      peerExists: async () => false,
      recreatePeerDoc: async () => {
        recreated += 1;
      },
      touchHeartbeat: async () => {
        refreshed += 1;
      },
    });
    assert.equal(hiddenOutcome, 'ignored');
    assert.equal(recreated, 0);
    assert.equal(refreshed, 0);

    const missingOutcome = await ensurePeerDocOnVisibilityReturn({
      visibilityState: 'visible',
      peerExists: async () => false,
      recreatePeerDoc: async () => {
        recreated += 1;
      },
      touchHeartbeat: async () => {
        refreshed += 1;
      },
    });
    assert.equal(missingOutcome, 'recreated');
    assert.equal(recreated, 1);
    assert.equal(refreshed, 0);

    const presentOutcome = await ensurePeerDocOnVisibilityReturn({
      visibilityState: 'visible',
      peerExists: async () => true,
      recreatePeerDoc: async () => {
        recreated += 1;
      },
      touchHeartbeat: async () => {
        refreshed += 1;
      },
    });
    assert.equal(presentOutcome, 'refreshed');
    assert.equal(recreated, 1);
    assert.equal(refreshed, 1);
  });
});

describe('FirestoreRooms quota protection (Slice 4)', () => {
  const basePose: RoomPosePayload = {
    tier: 'solar',
    targetLabel: 'Earth',
    exoplanetName: null,
    exoplanetMode: null,
    cameraPos: [10, 2, -20],
    cameraTarget: [10, 2, -30],
    shipActive: true,
    shipHull: 'interceptor',
    shipBoosting: false,
  };

  it('exports position and orientation thresholds and suppresses sub-threshold pose changes', () => {
    assert.ok(POSE_POSITION_THRESHOLD_UNITS > 0);
    assert.ok(POSE_ORIENTATION_THRESHOLD_RAD > 0);

    // Sub-threshold position micro-drift
    const tinyShift: RoomPosePayload = {
      ...basePose,
      cameraPos: [10 + POSE_POSITION_THRESHOLD_UNITS * 0.4, 2, -20],
      cameraTarget: [10 + POSE_POSITION_THRESHOLD_UNITS * 0.4, 2, -30],
    };
    assert.equal(hasSignificantPoseChange(basePose, tinyShift), false);

    // Significant translation
    const moved: RoomPosePayload = {
      ...basePose,
      cameraPos: [10 + POSE_POSITION_THRESHOLD_UNITS * 1.5, 2, -20],
      cameraTarget: [10 + POSE_POSITION_THRESHOLD_UNITS * 1.5, 2, -30],
    };
    assert.equal(hasSignificantPoseChange(basePose, moved), true);

    // Significant rotation (0.05 rad > 0.015 rad threshold)
    const rotated: RoomPosePayload = {
      ...basePose,
      cameraTarget: [10 + Math.sin(0.05) * 10, 2, -20 - Math.cos(0.05) * 10],
    };
    assert.equal(hasSignificantPoseChange(basePose, rotated), true);
  });

  it('produces zero pose writes and only heartbeat writes during 60 simulated idle seconds, while moving ship updates', () => {
    let simNow = 0;
    let poseWrites = 0;
    let heartbeatWrites = 0;

    const scheduler = createPoseQuotaScheduler({
      poseThrottleMs: FIRESTORE_POSE_THROTTLE_MS,
      heartbeatMs: FIRESTORE_HEARTBEAT_MS,
      nowFn: () => simNow,
      onWritePose: () => {
        poseWrites += 1;
      },
      onWriteHeartbeat: () => {
        heartbeatWrites += 1;
      },
    });
    scheduler.setInitialPose(basePose, simNow);

    // Simulate 60 seconds in 100 ms ticks while ship sits idle with sub-threshold jitter
    for (let step = 1; step <= 600; step++) {
      simNow = step * 100;
      const jitter = Math.sin(step) * (POSE_POSITION_THRESHOLD_UNITS * 0.25);
      scheduler.trySendPose({
        ...basePose,
        cameraPos: [10 + jitter, 2, -20],
        cameraTarget: [10 + jitter, 2, -30],
      });
      if (simNow % FIRESTORE_HEARTBEAT_MS === 0) {
        scheduler.tickHeartbeat();
      }
    }

    assert.equal(poseWrites, 0);
    assert.equal(heartbeatWrites, 6);

    // Now move the ship by 2 units per second over 3 seconds -> updates cleanly
    for (let s = 1; s <= 3; s++) {
      simNow += 1000;
      scheduler.trySendPose({
        ...basePose,
        cameraPos: [10 + s * 2, 2, -20],
        cameraTarget: [10 + s * 2, 2, -30],
      });
    }
    assert.equal(poseWrites, 3);
  });
});

describe('FirestoreRooms casual room passcodes & rules coverage (Slice 8)', () => {
  it('verifies correct passcode, wrong passcode, and missing/no passcode against salted SHA-256 lock hash', async () => {
    const salt = createPasscodeSalt();
    assert.match(salt, /^[a-f0-9]{32}$/);

    const secret = 'apollo-11';
    const expectedHash = await hashRoomPasscode(salt, secret);
    assert.match(expectedHash, /^[a-f0-9]{64}$/);

    // 1. Correct passcode (with surrounding whitespace trimmed cleanly)
    assert.equal(await verifyPasscodeLock(salt, expectedHash, '  apollo-11  '), 'allow');

    // 2. Wrong passcode
    assert.equal(await verifyPasscodeLock(salt, expectedHash, 'voyager-2'), 'wrong_passcode');

    // 3. No passcode / empty string
    assert.equal(await verifyPasscodeLock(salt, expectedHash, ''), 'missing_passcode');
    assert.equal(await verifyPasscodeLock(salt, expectedHash, null), 'missing_passcode');
    assert.equal(sanitizePasscode('   '), '');
  });

  it('enforces write-only lock doc and room membership across firestore.rules subcollections and room updates', () => {
    const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');

    // Write-only lock config unreadable by clients
    assert.match(rules, /match \/lock\/\{lockId\}[\s\S]*allow read: if false;/);
    // Lock verification during peer join
    assert.match(
      rules,
      /match \/peers\/\{peerUid\}[\s\S]*request\.resource\.data\.joinHash == get\(\/databases\/\$\(database\)\/documents\/rooms\/\$\(roomCode\)\/lock\/config\)\.data\.passcodeHash/
    );
    // Membership checks on peers, waypoints, messages, and room updates/deletes
    const membershipMatches = rules.match(/isRoomMember\(roomCode\)/g) ?? [];
    assert.ok(membershipMatches.length >= 12);
    assert.doesNotMatch(rules, /\(isOwner\(peerUid\) \|\| isRoomMember\(roomCode\)\)/);
  });
});

