#!/usr/bin/env node
// Plee Music → Discord Rich Presence bridge.
//
// A web page can't talk to the Discord app on your computer; this small program can. Plee Music (with "Rich Presence
// bridge" switched on in Settings) tells it what is playing over a local connection, and it sets your Discord status
// to "Listening to …" with the song, the artist, the cover and a progress bar.
//
//   node plee-presence-bridge.mjs <your Discord application id>
//
// The id is the "Application ID" of an application you make at https://discord.com/developers/applications (it is
// free, and its name is what Discord shows after "Listening to"). Needs Node 18 or newer and nothing else.
// Options: --port 6473   --origin https://your-site.example (may be given more than once)
// It listens on this computer only (127.0.0.1) and takes connections only from Plee Music's pages.

import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name) => args.flatMap((a, i) => (a === `--${name}` && args[i + 1] ? [args[i + 1]] : []));
const clientId = args.find((a) => /^\d{15,22}$/.test(a));
const port = Number(opt('port')[0]) || 6473;
const origins = ['https://xojnek.vercel.app', ...opt('origin')];
const allowed = (o) => !!o && (origins.includes(o) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o));
if (!clientId) {
  console.error('Give your Discord application id:  node plee-presence-bridge.mjs 123456789012345678\nMake one (free) at https://discord.com/developers/applications and copy its "Application ID".');
  process.exit(1);
}

/* ------------------------------- Discord, over its local pipe ------------------------------- */

let pipe = null;
let ready = false;
let wanted = null; // the activity to show, or null for none
const pipePaths = () => {
  if (process.platform === 'win32') return Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`);
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || os.tmpdir();
  const dirs = [base, path.join(base, 'app/com.discordapp.Discord'), path.join(base, 'snap.discord')];
  return dirs.flatMap((d) => Array.from({ length: 10 }, (_, i) => path.join(d, `discord-ipc-${i}`)));
};
const frame = (op, data) => {
  const body = Buffer.from(JSON.stringify(data));
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
};
function show() {
  if (!pipe || !ready) return;
  pipe.write(frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: wanted }, nonce: crypto.randomUUID() }));
}
function connectDiscord(paths = pipePaths()) {
  if (pipe) return;
  const [first, ...rest] = paths;
  if (!first) return void setTimeout(connectDiscord, 10000); // Discord isn't running: look again in ten seconds
  const sock = net.createConnection(first);
  sock.once('error', () => connectDiscord(rest));
  sock.once('connect', () => {
    pipe = sock;
    sock.removeAllListeners('error');
    sock.on('error', () => {});
    sock.write(frame(0, { v: 1, client_id: clientId }));
    let buf = Buffer.alloc(0);
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 8 && buf.length >= 8 + buf.readInt32LE(4)) {
        const len = buf.readInt32LE(4);
        let msg = {};
        try {
          msg = JSON.parse(buf.subarray(8, 8 + len).toString());
        } catch {
          /* not for us */
        }
        buf = buf.subarray(8 + len);
        if (msg.evt === 'READY') {
          ready = true;
          console.log(`Connected to Discord as ${msg.data?.user?.username || 'you'}.`);
          show();
        } else if (msg.evt === 'ERROR') console.error('Discord says:', msg.data?.message || 'error');
      }
    });
    sock.on('close', () => {
      pipe = null;
      ready = false;
      console.log('Discord closed the connection. Looking for it again…');
      setTimeout(connectDiscord, 5000);
    });
  });
}

/* ------------------------------ Plee Music, over a local WebSocket ------------------------------ */

function activityOf(m) {
  if (!m || m.type !== 'activity' || !m.playing || !m.title) return null;
  const text = (v, max = 128) => String(v || '').slice(0, max).padEnd(2, ' ');
  const start = Math.round(Number(m.start) || Date.now());
  const act = { type: 2, details: text(m.title), state: text(m.artist || 'Unknown artist'), timestamps: { start } };
  if (Number(m.end) > start) act.timestamps.end = Math.round(Number(m.end));
  if (/^https:\/\//.test(m.cover || '')) act.assets = { large_image: String(m.cover).slice(0, 256), large_text: text(m.album || m.title) };
  if (/^https:\/\//.test(m.url || '')) act.buttons = [{ label: 'Listen on Plee Music', url: String(m.url).slice(0, 512) }];
  return act;
}
function onMessage(text) {
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return;
  }
  wanted = activityOf(m);
  console.log(wanted ? `♪ ${wanted.details.trim()} · ${wanted.state.trim()}` : '(nothing playing)');
  show();
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': allowed(req.headers.origin) ? req.headers.origin : 'null' });
  res.end('Plee Music presence bridge is running.\n');
});
server.on('upgrade', (req, sock) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || !allowed(req.headers.origin)) return sock.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  const accept = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  console.log('Plee Music connected.');
  const send = (op, payload = Buffer.alloc(0)) => sock.write(Buffer.concat([Buffer.from([0x80 | op, payload.length]), payload]));
  send(1, Buffer.from(JSON.stringify({ type: 'hello', discord: ready })));
  let buf = Buffer.alloc(0);
  sock.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const op = buf[0] & 15;
      let len = buf[1] & 127;
      let at = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        at = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        at = 10;
      }
      const masked = !!(buf[1] & 128);
      if (len > 65536 || !masked) return sock.destroy(); // a page always masks, and never sends this much
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4);
      const data = Buffer.from(buf.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(at + 4 + len);
      if (op === 1) onMessage(data.toString('utf8'));
      else if (op === 9) send(10, data.subarray(0, 125));
      else if (op === 8) return sock.end();
    }
  });
  const gone = () => {
    console.log('Plee Music disconnected.');
    wanted = null;
    show();
  };
  sock.on('close', gone);
  sock.on('error', () => {});
});
server.listen(port, '127.0.0.1', () => {
  console.log(`Plee Music presence bridge: waiting for Plee Music on 127.0.0.1:${port} and looking for Discord…`);
  connectDiscord();
});
