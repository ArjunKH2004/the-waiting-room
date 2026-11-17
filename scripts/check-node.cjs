// Runs before the server. Written in plain CommonJS so it works on any Node version
// and can explain the problem instead of crashing.
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 13)) {
  console.error(`\n  The Waiting Room needs Node.js 22.13 or newer (it uses Node's built-in SQLite).\n  You have Node ${process.versions.node}. Install the current LTS from https://nodejs.org and try again.\n`);
  process.exit(1);
}
