/**
 * Static build for the desktop / mobile shells (plan X1/X2): `next build` with output 'export'.
 * Route handlers (the video export endpoint) and the hub's access-code middleware need the Node
 * server, so src/app/api and src/middleware.ts are moved aside during the build and always put back.
 */
import { execSync } from 'node:child_process';
import { existsSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const api = path.join(here, '..', 'src', 'app', 'api');
// the hub's access-code gate needs the Node server too
const middleware = path.join(here, '..', 'src', 'middleware.ts');
const middlewareAside = path.join(here, '..', '.middleware-aside.ts');
const aside = path.join(here, '..', '.api-aside');
if (existsSync(aside)) throw new Error(`${aside} exists: a previous static build did not finish; move it back to src/app/api first`);
execSync('node scripts/sync-assets.mjs', { stdio: 'inherit', cwd: path.join(here, '..') });
renameSync(api, aside);
renameSync(middleware, middlewareAside);
try {
  // the hub's dev server (npm run hub) writes route types into .next-hub/types; with the API routes
  // moved aside for this build they point at missing files and fail the type check
  rmSync(path.join(here, '..', '.next-hub', 'types'), { recursive: true, force: true });
  execSync('npx next build', { stdio: 'inherit', cwd: path.join(here, '..'), env: { ...process.env, KEYSUTRA_STATIC: '1', NEXT_DIST_DIR: '.next-static' } });
} finally {
  renameSync(aside, api);
  renameSync(middlewareAside, middleware);
}
