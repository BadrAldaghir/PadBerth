import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const commonConfig = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'info',
};

await Promise.all([
  esbuild.build({
    ...commonConfig,
    entryPoints: [path.join(rootDir, 'electron/main.ts')],
    outfile: path.join(rootDir, 'dist-electron/main.cjs'),
  }),
  esbuild.build({
    ...commonConfig,
    entryPoints: [path.join(rootDir, 'electron/preload.ts')],
    outfile: path.join(rootDir, 'dist-electron/preload.cjs'),
  }),
]);

// Compile native Win32 ConsoleCurtain.exe using built-in Windows .NET C# compiler
if (process.platform === 'win32') {
  const cscPaths = [
    'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
    'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
  ];
  const csc = cscPaths.find((p) => fs.existsSync(p));
  const csSource = path.join(rootDir, 'electron/native/ConsoleCurtain.cs');
  const outExe = path.join(rootDir, 'dist-electron/ConsoleCurtain.exe');

  if (csc && fs.existsSync(csSource)) {
    execFileSync(
      csc,
      [
        '/nologo',
        '/target:winexe',
        '/optimize+',
        `/out:${outExe}`,
        '/r:System.Windows.Forms.dll',
        '/r:System.Drawing.dll',
        csSource,
      ],
      { stdio: 'inherit' }
    );
    console.log('[build-electron] Compiled native ConsoleCurtain.exe successfully.');
  } else {
    console.warn('[build-electron] csc.exe not found; skipping native ConsoleCurtain.exe build.');
  }
}

console.log('[build-electron] Compiled main.cjs and preload.cjs successfully.');
