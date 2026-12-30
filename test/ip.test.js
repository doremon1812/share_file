import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeIp,
  getClientIp,
  isPrivateOrLoopback,
  ipGroupKey,
} from '../src/ip.js';

describe('src/ip.js', () => {
  it('normalizeIp strips ::ffff:, brackets, zone-id and normalizes loopback', () => {
    assert.equal(normalizeIp('::ffff:192.168.1.42'), '192.168.1.42');
    assert.equal(normalizeIp('::FFFF:10.0.0.5'), '10.0.0.5');
    assert.equal(normalizeIp('::1'), '127.0.0.1');
    assert.equal(normalizeIp('[::1]'), '127.0.0.1');
    assert.equal(normalizeIp('127.0.0.1'), '127.0.0.1');
    assert.equal(normalizeIp('127.12.34.56'), '127.0.0.1');
    assert.equal(normalizeIp('fe80::1%eth0'), 'fe80::1');
    assert.equal(normalizeIp('[2001:DB8::1]'), '2001:db8::1');
    assert.equal(normalizeIp(''), '127.0.0.1');
    assert.equal(normalizeIp(null), '127.0.0.1');
  });

  it('getClientIp respects trustProxy flag', () => {
    const req = {
      headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' },
      socket: { remoteAddress: '::ffff:192.168.1.2' },
    };
    assert.equal(getClientIp(req, false), '192.168.1.2');
    assert.equal(getClientIp(req, true), '203.0.113.9');
  });

  it('isPrivateOrLoopback identifies RFC1918, CGNAT, loopback, ULA and link-local', () => {
    assert.equal(isPrivateOrLoopback('127.0.0.1'), true);
    assert.equal(isPrivateOrLoopback('10.20.30.40'), true);
    assert.equal(isPrivateOrLoopback('172.16.0.1'), true);
    assert.equal(isPrivateOrLoopback('172.31.255.254'), true);
    assert.equal(isPrivateOrLoopback('172.15.0.1'), false);
    assert.equal(isPrivateOrLoopback('172.32.0.1'), false);
    assert.equal(isPrivateOrLoopback('192.168.0.10'), true);
    assert.equal(isPrivateOrLoopback('100.64.0.1'), true);
    assert.equal(isPrivateOrLoopback('100.127.255.1'), true);
    assert.equal(isPrivateOrLoopback('100.63.0.1'), false);
    assert.equal(isPrivateOrLoopback('fc00::1'), true);
    assert.equal(isPrivateOrLoopback('fd12:3456::1'), true);
    assert.equal(isPrivateOrLoopback('fe80::1234%en0'), true);
    assert.equal(isPrivateOrLoopback('::1'), true);

    assert.equal(isPrivateOrLoopback('8.8.8.8'), false);
    assert.equal(isPrivateOrLoopback('203.0.113.5'), false);
    assert.equal(isPrivateOrLoopback('2001:4860:4860::8888'), false);
  });

  it('ipGroupKey groups LAN/private, public IPv4, and IPv6 /64 prefix', () => {
    assert.equal(ipGroupKey('192.168.1.5'), 'LAN-private');
    assert.equal(ipGroupKey('::ffff:10.0.0.2'), 'LAN-private');
    assert.equal(ipGroupKey('::1'), 'LAN-private');
    assert.equal(ipGroupKey('203.0.113.5'), '203.0.113.5');
    assert.equal(ipGroupKey('2001:db8:85a3::8a2e:370:7334'), '2001:0db8:85a3:0000::/64');
    assert.equal(ipGroupKey('2001:db8:85a3::1'), '2001:0db8:85a3:0000::/64');
  });
});
