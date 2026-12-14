export const WOODPECKER_URL = process.env.WOODPECKER_URL ?? 'http://localhost:8100';
export const FORGEJO_URL = process.env.FORGEJO_URL ?? 'http://localhost:3100';
// The test forge is addressed as http://forgejo:3100 from both containers and the browser.
export const CHROMIUM_ARGS = ['--host-resolver-rules=MAP forgejo 127.0.0.1'];
