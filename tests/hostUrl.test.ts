import assert from 'node:assert/strict';
import test from 'node:test';
import { isLoopbackHost, normalizeHostUrl, parseHost } from '../src/utils/hostUrl.ts';

test('a typed host may omit the scheme and still be parsed', () => {
  assert.deepEqual(parseHost('192.168.1.10:11434'), { hostname: '192.168.1.10', port: ':11434' });
  assert.deepEqual(parseHost('nas'), { hostname: 'nas', port: '' });
});

test('a page URL is parsed down to the host the permission layer asks about', () => {
  assert.deepEqual(parseHost('https://example.com:8443/docs/page?q=1'), {
    hostname: 'example.com',
    port: ':8443',
  });
});

test('an unparsable address returns null instead of throwing', () => {
  assert.equal(parseHost(''), null);
  assert.equal(parseHost('about:blank'), null);
});

test('normalisation keeps the stated plain-HTTP constraint and strips trailing slashes', () => {
  assert.equal(normalizeHostUrl('https://nas:11434/'), 'http://nas:11434');
  assert.equal(normalizeHostUrl(' 192.168.1.10:11434// '), 'http://192.168.1.10:11434');
});

test('loopback hosts are recognised by name, not by string prefix', () => {
  assert.equal(isLoopbackHost('http://localhost:11434'), true);
  assert.equal(isLoopbackHost('127.0.0.1'), true);
  assert.equal(isLoopbackHost('http://192.168.1.10:11434'), false);
  assert.equal(isLoopbackHost('not a host'), false);
});
