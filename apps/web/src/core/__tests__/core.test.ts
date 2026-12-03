import { describe, expect, it, vi } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { parseJarFile, parseManifest } from '../storage/jarParser';
import { InputManager } from '../input/inputManager';
import { decodeKeyPacket, encodeKeyPacket } from '../remote/remoteTransport';
import { computeRmsHash } from '../storage/saveVault';
import { ALL_J2ME_KEYS, getPhysicalSizeMm } from '../emulator/types';

describe('JAR Manifest & Archive Parser', () => {
  it('parses standard MANIFEST.MF including multi-line continuations', () => {
    const manifest = [
      'Manifest-Version: 1.0',
      'MIDlet-Name: Gravity Defied',
      ' Trial Racing',
      'MIDlet-Vendor: Codebrew Software',
      'MIDlet-Version: 1.0.5',
      'MIDlet-1: Gravity, /icon.png, MainMidlet',
    ].join('\r\n');

    const parsed = parseManifest(manifest);
    expect(parsed['MIDlet-Name']).toBe('Gravity DefiedTrial Racing');
    expect(parsed['MIDlet-Vendor']).toBe('Codebrew Software');
    expect(parsed['MIDlet-Version']).toBe('1.0.5');
  });

  it('extracts metadata, icon data URL, and deterministic SHA-256 ID from a JAR archive', async () => {
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const manifest = [
      'MIDlet-Name: Bounce Tales',
      'MIDlet-Vendor: Nokia',
      'MIDlet-Version: 2.0',
      'MIDlet-Icon: /res/icon.png',
    ].join('\n');

    const jarBytes = zipSync({
      'META-INF/MANIFEST.MF': strToU8(manifest),
      'res/icon.png': fakePng,
    });

    const recordA = await parseJarFile('bounce.jar', jarBytes);
    const recordB = await parseJarFile('renamed_copy.jar', jarBytes);

    expect(recordA.name).toBe('Bounce Tales');
    expect(recordA.vendor).toBe('Nokia');
    expect(recordA.version).toBe('2.0');
    expect(recordA.iconDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(recordA.id).toBe(recordB.id);
    expect(recordA.id).toHaveLength(64);
  });
});

describe('Unified InputManager', () => {
  it('reference-counts simultaneous sources so releasing one source keeps key held', () => {
    const onKeyDown = vi.fn();
    const onKeyUp = vi.fn();
    const mgr = new InputManager();
    mgr.setSink({ onKeyDown, onKeyUp });

    mgr.press('LEFT', 'keyboard');
    mgr.press('LEFT', 'touch');
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    expect(onKeyDown).toHaveBeenCalledWith('LEFT');

    mgr.release('LEFT', 'keyboard');
    expect(onKeyUp).not.toHaveBeenCalled();

    mgr.release('LEFT', 'touch');
    expect(onKeyUp).toHaveBeenCalledTimes(1);
    expect(onKeyUp).toHaveBeenCalledWith('LEFT');
  });
});

describe('WebRTC Remote Binary Protocol', () => {
  it('round-trips every J2MEKeyCode in 2 bytes', () => {
    for (const key of ALL_J2ME_KEYS) {
      const down = decodeKeyPacket(encodeKeyPacket(key, true));
      const up = decodeKeyPacket(encodeKeyPacket(key, false));
      expect(down).toEqual({ code: key, pressed: true });
      expect(up).toEqual({ code: key, pressed: false });
    }
  });
});

describe('RMS Save Vault hashing', () => {
  it('computes identical hash regardless of object key order', async () => {
    const h1 = await computeRmsHash({
      'b.rms': new Uint8Array([1, 2, 3]),
      'a.rms': new Uint8Array([9, 8]),
    });
    const h2 = await computeRmsHash({
      'a.rms': new Uint8Array([9, 8]),
      'b.rms': new Uint8Array([1, 2, 3]),
    });
    expect(h1).toBe(h2);
  });
});

describe('Physical phone screen sizing', () => {
  it('computes exact Nokia 5300 XpressMusic 2.0-inch 240x320 dimensions in mm', () => {
    const { widthMm, heightMm } = getPhysicalSizeMm(240, 320, 2.0);
    expect(widthMm).toBeCloseTo(30.48, 2);
    expect(heightMm).toBeCloseTo(40.64, 2);
  });
});
