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

test('only superseded PRs are cancelled and Windows checks run alongside packaging', () => {
  const windows = read('windows-preview');
  for (const workflow of [read('ci'), windows]) {
    assert.match(workflow, /group: .*github.event.pull_request.number \|\| github.run_id/);
    assert.match(workflow, /cancel-in-progress: \$\{\{ github.event_name == 'pull_request' \}\}/);
  }
  assert.match(read('release'), /cancel-in-progress: false/);
  const [checks, rest] = windows.split('\n  build:\n');
  const [installer, benchmark] = rest.split('\n  benchmark:\n');
  assert.match(checks, /cargo clippy/);
  assert.doesNotMatch(installer, /needs:|transcription_bench/);
  assert.match(benchmark, /github.event_name == 'workflow_dispatch'/);
  assert.match(benchmark, /--example transcription_bench/);
  assert.match(installer, /if: inputs.rehearse != true/);
  assert.equal(installer.match(/!inputs.preview && !inputs.rehearse/g)?.length, 2);
});

test('cache warmup covers both platforms and Windows checks downloaded archives', () => {
  const timing = read('build-timing');
  assert.match(timing, /branches: \[main,/);
  assert.match(timing, /mac-build.yml/);
  assert.match(timing, /windows-preview.yml/);
  const setup = readFileSync('.github/actions/windows-build/action.yml', 'utf8');
  assert.match(setup, /shared-key: windows-\$\{\{ inputs.profile \}\}/);
  assert.match(setup, /Get-FileHash -LiteralPath \$installer -Algorithm SHA256/);
  assert.match(setup, /setup-windows.ps1/);
  assert.match(read('mac-build'), /shared-key: mac-bundle-\$\{\{ matrix.target \}\}/);
});
