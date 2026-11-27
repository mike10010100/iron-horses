import { describe, expect, it } from 'vitest';
import { RoomManager, sanitizeRoomId } from '../../server/roomState';

describe('multiplayer RoomManager', () => {
  it('sanitizes room codes cleanly and removes empty rooms on disconnect', () => {
    expect(sanitizeRoomId('  wild west! 99 ')).toBe('WILDWEST99');
    expect(sanitizeRoomId('   ')).toBe('FRONTIER1');

    const mgr = new RoomManager();
    const room = mgr.joinPlayer('test-room', 'p1', 'MIKE');
    expect(room.id).toBe('TEST-ROOM');
    expect(room.players.size).toBe(1);
    expect(room.giants.length).toBe(2);

    const remaining = mgr.removePlayer('test-room', 'p1');
    expect(remaining).toBeNull();
    expect(mgr.listRoomSummaries()).toHaveLength(0);
  });

  it('scales Giant Leviathan capture cleanly from 1 wrangler to 12 wranglers and respawns afterward', () => {
    const mgr = new RoomManager();
    mgr.joinPlayer('R1', 'p1', 'MIKE');
    mgr.joinPlayer('R1', 'p2', 'FRIEND');

    // Single human without AI posse makes very slow progress
    mgr.setGiantPull('R1', 'p1', 'giant-basin-1', true, 0);
    mgr.tick(1.0);
    const giant = mgr.getRoom('R1')!.giants[0]!;
    expect(giant.activeWranglers).toBe(1);
    expect(giant.tameProgress).toBeGreaterThan(0);
    expect(giant.tameProgress).toBeLessThan(2);

    // Rally 10 AI wranglers + 2 humans = 12 total wranglers -> fast capture!
    mgr.setGiantPull('R1', 'p1', 'giant-basin-1', true, 10);
    mgr.setGiantPull('R1', 'p2', 'giant-basin-1', true, 0);

    let tamedEvent = null;
    for (let i = 0; i < 100; i++) {
      const evs = mgr.tick(0.1);
      if (evs.length > 0) {
        tamedEvent = evs[0]!;
        break;
      }
    }
    expect(tamedEvent).not.toBeNull();
    expect(tamedEvent!.giantId).toBe('giant-basin-1');
    expect(tamedEvent!.wranglerNames).toContain('MIKE');
    expect(tamedEvent!.wranglerNames).toContain('FRIEND');
    expect(giant.tamed).toBe(true);

    // Advance past respawn timer (25s) -> fresh Giant respawns
    mgr.tick(26);
    expect(giant.tamed).toBe(false);
    expect(giant.tameProgress).toBe(0);
  });
});
