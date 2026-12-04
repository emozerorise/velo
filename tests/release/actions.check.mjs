import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => readFileSync('.github/workflows/' + name + '.yml', 'utf8');

test('the timing workflow has read-only access and no publishing or signing inputs', () => {
  const rehearsal = read('build-timing');
  assert.match(rehearsal, /contents: read/);
  assert.doesNotMatch(rehearsal, /secrets:|gh release|release\.yml|contents: write/);
  assert.match(rehearsal, /rehearse: true/);
  assert.match(read('mac-build'), /if: inputs.attach && !inputs.preview/);
});

test('release waits for both platforms and keeps signature checks on final packages', () => {
  assert.equal(read('release').match(/needs: \[prepare, build, windows\]/g)?.length, 2);
  for (const workflow of ['mac-build', 'windows-preview']) {
    assert.match(read(workflow), /scripts\/verify-update\/Cargo.toml/);
    assert.match(read(workflow), /VELO_UPDATE_ARCHIVE/);
  }
  assert.match(read('windows-preview'), /Verify production installer alongside Preview/);
  assert.match(read('windows-preview'), /cargo clippy/);
  assert.match(read('windows-preview'), /cargo test --manifest-path src-tauri/);
});
