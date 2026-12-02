const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// YouTube search results come from yt-dlp (one JSON object per line). The two
// helpers live in the Electron main process; load them from its source.
const mainPath = path.join(__dirname, '../electron/main.js');
const source = ts.createSourceFile('main.js', fs.readFileSync(mainPath, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
function mainFunction(name) {
  const node = source.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === name);
  assert.ok(node, `main.js defines ${name}`);
  return node.getText(source);
}
const context = {};
vm.runInNewContext(`${mainFunction('youtubeLength')}\n${mainFunction('parseYouTubeSearchResults')}\n` +
  'this.youtubeLength = youtubeLength; this.parseYouTubeSearchResults = parseYouTubeSearchResults;', context);
const { youtubeLength, parseYouTubeSearchResults } = context;

test('lengths read the way YouTube shows them', () => {
  assert.equal(youtubeLength(19), '0:19');
  assert.equal(youtubeLength(245), '4:05');
  assert.equal(youtubeLength(3723), '1:02:03');
  assert.equal(youtubeLength(36000), '10:00:00');
  for (const unknown of [undefined, null, 0, -5, Number.NaN, '19']) assert.equal(youtubeLength(unknown), '');
});

test('search results keep the fields the import panel shows', () => {
  const stdout = [
    JSON.stringify({ id: 'jNQXAC9IVRw', title: 'Me at the zoo', channel: 'jawed', duration: 19, live_status: null,
      thumbnails: [{ url: 'https://i.ytimg.com/vi/jNQXAC9IVRw/default.jpg' }, { url: 'https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg' }] }),
    JSON.stringify({ id: 'live0000001', title: 'Keynote stream', uploader: 'Events', duration: null, live_status: 'is_live', thumbnails: [] }),
  ].join('\r\n') + '\r\n';
  assert.deepEqual(JSON.parse(JSON.stringify(parseYouTubeSearchResults(stdout))), [
    { id: 'jNQXAC9IVRw', title: 'Me at the zoo', thumbnail: 'https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg',
      channelTitle: 'jawed', length: '0:19', isLive: false },
    { id: 'live0000001', title: 'Keynote stream', thumbnail: 'https://i.ytimg.com/vi/live0000001/hqdefault.jpg',
      channelTitle: 'Events', length: '', isLive: true },
  ]);
});

test('unusable lines are left out instead of failing the whole search', () => {
  const stdout = [
    'WARNING: something yt-dlp printed',
    '{"not": "a video"}',
    JSON.stringify({ id: 'bad id with spaces', title: 'x' }),
    JSON.stringify({ id: 'abcdefghijk', title: 42 }),
    JSON.stringify({ id: 'abcdefghijk', title: 'Kept', thumbnails: [{ url: 'javascript:alert(1)' }, { url: 42 }] }),
  ].join('\n');
  const results = parseYouTubeSearchResults(stdout);
  assert.equal(results.length, 1);
  assert.equal(results[0].title, 'Kept');
  assert.equal(results[0].thumbnail, 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg', 'only https thumbnails are used');
  assert.equal(parseYouTubeSearchResults('').length, 0);
});

test('search runs through yt-dlp with the query as one ytsearch argument', () => {
  const text = fs.readFileSync(mainPath, 'utf8');
  assert.match(text, /`ytsearch\$\{YOUTUBE_SEARCH_RESULTS\}:\$\{query\}`,\s*'--flat-playlist'/);
  assert.doesNotMatch(text, /youtube-search-api/, 'the scraping library that broke is gone');
});
