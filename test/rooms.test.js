import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RoomManager, CODE_LENGTH } from '../src/rooms.js';

describe('src/rooms.js RoomManager', () => {
  it('manages IP rooms, peer metadata, and shareRoom', () => {
    const rm = new RoomManager();
    rm.addPeer({ id: 'p1', name: 'A' });
    rm.addPeer({ id: 'p2', name: 'B' });
    rm.addPeer({ id: 'p3', name: 'C' });

    const r1 = rm.joinIpRoom('p1', 'LAN-private');
    const r2 = rm.joinIpRoom('p2', 'LAN-private');
    const r3 = rm.joinIpRoom('p3', '203.0.113.5');

    assert.equal(r1.roomId, 'ip:LAN-private');
    assert.equal(r2.roomId, 'ip:LAN-private');
    assert.equal(r3.roomId, 'ip:203.0.113.5');

    assert.equal(rm.shareRoom('p1', 'p2'), true);
    assert.equal(rm.shareRoom('p1', 'p3'), false);
    assert.equal(rm.shareRoom('p1', 'p1'), false);

    assert.deepEqual(
      rm.getRoomPeers('ip:LAN-private', 'p1').map((p) => p.id),
      ['p2']
    );

    rm.updatePeerName('p2', 'B-updated');
    assert.equal(rm.getRoomPeers('ip:LAN-private', 'p1')[0].name, 'B-updated');

    const left = rm.removePeer('p2');
    assert.equal(left.length, 1);
    assert.equal(left[0].roomId, 'ip:LAN-private');
    assert.equal(rm.shareRoom('p1', 'p2'), false);
  });

  it('supports code rooms with password, errors, and capacity limits', () => {
    const rm = new RoomManager({ maxRoomPeers: 2 });
    rm.addPeer({ id: 'p1', name: 'A' });
    rm.addPeer({ id: 'p2', name: 'B' });
    rm.addPeer({ id: 'p3', name: 'C' });

    const created = rm.createCodeRoom('p1', 'secret123');
    assert.equal(created.ok, true);
    assert.equal(created.code.length, CODE_LENGTH);
    assert.equal(created.hasPassword, true);

    // Invalid code
    assert.equal(rm.joinCodeRoom('p2', '!!!').error, 'INVALID');

    // Non-existent room
    assert.equal(rm.joinCodeRoom('p2', 'AAAAAA').error, 'ROOM_NOT_FOUND');

    // Missing or wrong password
    assert.equal(rm.joinCodeRoom('p2', created.code).error, 'BAD_PASSWORD');
    assert.equal(rm.joinCodeRoom('p2', created.code, 'wrong').error, 'BAD_PASSWORD');

    // Correct password + case-insensitive code
    const joined = rm.joinCodeRoom('p2', created.code.toLowerCase(), 'secret123');
    assert.equal(joined.ok, true);
    assert.equal(rm.shareRoom('p1', 'p2'), true);

    // Room full
    const full = rm.joinCodeRoom('p3', created.code, 'secret123');
    assert.equal(full.ok, false);
    assert.equal(full.error, 'ROOM_FULL');
  });

  it('expires empty code rooms after roomTtlMs', () => {
    let clock = 1000;
    const rm = new RoomManager({ now: () => clock, roomTtlMs: 5000 });
    rm.addPeer({ id: 'p1', name: 'A' });
    rm.addPeer({ id: 'p2', name: 'B' });

    const created = rm.createCodeRoom('p1');
    rm.leaveCodeRoom('p1', created.code);

    // Not expired yet at +4999ms
    clock += 4999;
    assert.equal(rm.cleanupExpiredRooms(), 0);
    assert.equal(rm.joinCodeRoom('p2', created.code).ok, true);

    // Leave again and expire at +5000ms
    rm.leaveCodeRoom('p2', created.code);
    clock += 5000;
    assert.equal(rm.cleanupExpiredRooms(), 1);
    assert.equal(rm.joinCodeRoom('p2', created.code).error, 'ROOM_NOT_FOUND');
  });

  it('supports custom room names (Vietnamese, case/accent-insensitive lookup, duplicate rejection)', () => {
    const rm = new RoomManager();
    rm.addPeer({ id: 'p1', name: 'A' });
    rm.addPeer({ id: 'p2', name: 'B' });

    // Too short or punctuation-only rejected
    assert.equal(rm.createCodeRoom('p1', '', 'a').error, 'INVALID');
    assert.equal(rm.createCodeRoom('p1', '', '!!!').error, 'INVALID');

    // Create custom Vietnamese room name
    const created = rm.createCodeRoom('p1', 'pass', 'Phòng Họp 1');
    assert.equal(created.ok, true);
    assert.equal(created.code, 'Phòng Họp 1');
    assert.equal(created.hasPassword, true);

    // Duplicate (different case / without accents) rejected with ROOM_EXISTS
    const dup = rm.createCodeRoom('p2', '', 'phong hop 1');
    assert.equal(dup.ok, false);
    assert.equal(dup.error, 'ROOM_EXISTS');

    // Peer 2 can join using accentless / lowercase name and receives canonical display name
    const joined = rm.joinCodeRoom('p2', 'phong hop 1', 'pass');
    assert.equal(joined.ok, true);
    assert.equal(joined.code, 'Phòng Họp 1');
    assert.equal(rm.shareRoom('p1', 'p2'), true);

    // Leave using accentless name works
    const left = rm.leaveCodeRoom('p2', 'PHONG HOP 1');
    assert.equal(left.ok, true);
    assert.equal(left.wasMember, true);
    assert.equal(rm.shareRoom('p1', 'p2'), false);
  });

  it('persists room names & passwords to disk and keeps empty rooms when roomTtlMs=0', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pairdrop-rooms-'));
    const file = path.join(tmpDir, 'rooms.json');
    try {
      const rm1 = new RoomManager({ roomTtlMs: 0, persistFile: file });
      rm1.addPeer({ id: 'p1', name: 'A' });
      const created = rm1.createCodeRoom('p1', 'matkhau123', 'Phòng Cố Định');
      assert.equal(created.ok, true);
      rm1.leaveCodeRoom('p1', 'Phòng Cố Định');
      assert.equal(rm1.cleanupExpiredRooms(), 0);

      // Simulate server restart by creating a new RoomManager reading the same file
      const rm2 = new RoomManager({ roomTtlMs: 0, persistFile: file });
      rm2.addPeer({ id: 'p2', name: 'B' });
      assert.equal(rm2.joinCodeRoom('p2', 'phong co dinh', 'wrong').error, 'BAD_PASSWORD');
      const joined = rm2.joinCodeRoom('p2', 'phong co dinh', 'matkhau123');
      assert.equal(joined.ok, true);
      assert.equal(joined.code, 'Phòng Cố Định');
      assert.equal(joined.hasPassword, true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
