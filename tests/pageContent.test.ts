import assert from 'node:assert/strict';
import test from 'node:test';
import { PageFetchError, fetchPageHtml, htmlToText, isBlockedPageUrl, pageTitle } from '../src/api/pageContent.ts';
import { PAGE_READ_MIN_TEXT_CHARS } from '../src/constants/pageReader.ts';

const ARTICLE_TEXT = `ARTICLE_MARKER ${'useful article sentence '.repeat(20)}`;

test('the article region wins over nav, footer and scripts', () => {
  const html = `
    <html>
      <head><title>Doc</title></head>
      <body>
        <nav>NAV_ONLY</nav>
        <article><p>${ARTICLE_TEXT}</p></article>
        <div>BODY_ONLY</div>
        <script>SCRIPT_ONLY</script>
        <footer>FOOTER_ONLY</footer>
      </body>
    </html>`;

  const text = htmlToText(html);

  assert.ok(text.includes('ARTICLE_MARKER'));
  for (const excluded of ['NAV_ONLY', 'BODY_ONLY', 'SCRIPT_ONLY', 'FOOTER_ONLY']) {
    assert.equal(text.includes(excluded), false, `${excluded} leaked into the extract`);
  }
});

test('a too-short article falls back to the whole body', () => {
  assert.ok(ARTICLE_TEXT.length > PAGE_READ_MIN_TEXT_CHARS);
  const bodyText = 'BODY_FALLBACK '.repeat(30);

  const text = htmlToText(`<body><article>tiny</article><div>${bodyText}</div></body>`);

  assert.ok(text.includes('BODY_FALLBACK'));
  assert.ok(text.includes('tiny'));
});

test('block-level tags become line breaks and inline tags disappear', () => {
  const text = htmlToText('<body><p>one</p><p>two <b>bold</b></p></body>');

  assert.match(text, /^one\n+two bold$/);
});

test('entities are decoded and whitespace and control characters normalized', () => {
  assert.equal(htmlToText('<body><div>  A &amp; B  </div></body>'), 'A & B');
  assert.equal(htmlToText('<body><div>x&#8212;y</div></body>'), 'x\u2014y');
  assert.equal(htmlToText('<body><div>a\u0001b\u0007c</div></body>'), 'abc');
});

test('an empty document extracts to an empty string', () => {
  assert.equal(htmlToText('<html><body><script>only()</script></body></html>'), '');
});

test('the page title is decoded and capped', () => {
  assert.equal(pageTitle('<title>A &amp; B</title>'), 'A & B');
  assert.equal(pageTitle('<html><body>no title</body></html>'), '');
  assert.equal(pageTitle(`<title>${'x'.repeat(300)}</title>`).length, 200);
});

test('loopback, private, link-local and non-http targets are blocked', () => {
  const blocked = [
    'http://localhost:11434/api/tags',
    'http://127.0.0.1/',
    'http://0.0.0.0/',
    'http://10.1.2.3/',
    'http://172.16.0.1/',
    'http://192.168.1.10/',
    'http://169.254.169.254/latest/meta-data',
    'http://100.64.0.1/',
    'http://[::1]/',
    'http://[fe80::1]/',
    'http://[fd00::1]/',
    'http://printer.local/',
    'http://app.localhost/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@example.com/',
    'not a url',
  ];

  for (const url of blocked) {
    assert.equal(isBlockedPageUrl(url), true, `${url} should be blocked`);
  }
});

test('ordinary public pages are allowed', () => {
  const allowed = ['https://example.com/', 'http://example.com/page?q=1', 'https://93.184.216.34/', 'http://172.32.0.1/'];

  for (const url of allowed) {
    assert.equal(isBlockedPageUrl(url), false, `${url} should be allowed`);
  }
});

test('the fetch never leaves the extension for a local ollama host', async () => {
  await assert.rejects(
    fetchPageHtml('http://localhost:11434/api/tags', new AbortController().signal),
    (error: unknown) => error instanceof PageFetchError && error.code === 'blocked'
  );
});
