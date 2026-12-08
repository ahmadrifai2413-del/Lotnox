import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempDisposableSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

test('a clean build emits the IDL and declarations for a separate package consumer', () => {
  const fixture = mkdtempDisposableSync(join(root, 'node_modules', '.perp-package-'));
  try {
    const sdk = join(fixture.path, 'node_modules', '@compute-market', 'perp');
    mkdirSync(sdk, { recursive: true });
    for (const entry of ['src', 'manifests', 'package.json', 'tsconfig.json']) {
      cpSync(join(root, entry), join(sdk, entry), { recursive: true });
    }
    execFileSync(process.execPath, [join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.json'], { cwd: sdk, stdio: 'inherit' });
    assert.deepEqual(
      JSON.parse(readFileSync(join(sdk, 'dist', 'generated', 'compute_market.json'), 'utf8')),
      JSON.parse(readFileSync(join(root, 'src', 'generated', 'compute_market.json'), 'utf8')),
    );
    assert.match(readFileSync(join(sdk, 'dist', 'index.d.ts'), 'utf8'), /createPerpAdapter/);
    execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import { createPerpAdapter } from '@compute-market/perp';
      import idl from '@compute-market/perp/idl/compute_market.json' with { type: 'json' };
      const adapter = createPerpAdapter({ mode: 'devnet' });
      assert.match(idl.address, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
      assert.equal((await adapter.getMarket('h100-perp')).availability, 'blocked');
    `], { cwd: fixture.path, stdio: 'inherit' });
  } finally {
    fixture.remove();
  }
});
