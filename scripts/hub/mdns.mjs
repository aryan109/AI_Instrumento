/**
 * The hub's own fixed name on the local network: keysutra.local (multicast DNS).
 *
 * Windows already answers to <computer name>.local, but with every address it has: Tailscale,
 * Hyper-V and WSL ones included, so a phone may get an address it cannot reach. This answers only
 * with the address on the asking device's own network (the Wi-Fi or Ethernet one).
 *
 * iPhone, iPad, Mac, Windows and Linux resolve .local names out of the box; Android Chrome does on
 * recent versions. Devices that do not can still use the plain address the hub prints.
 */
import dgram from 'node:dgram';
import os from 'node:os';

const GROUP = '224.0.0.251';
const PORT = 5353;
const TYPE_A = 1;
const TYPE_ANY = 255;

/** addresses phones on the same network can reach: no loopback, link-local, Tailscale (100.64/10) or virtual adapters */
export function reachableAddresses(interfaces = os.networkInterfaces()) {
  const out = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (/vEthernet|WSL|VirtualBox|VMware|Hyper-V|Tailscale|ZeroTier|utun|tun\d/i.test(name)) continue;
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      const [x, y] = a.address.split('.').map(Number);
      if (x === 100 && y >= 64 && y < 128) continue;
      out.push({ name, address: a.address, netmask: a.netmask });
    }
  }
  return out;
}

const toInt = (ip) => ip.split('.').reduce((n, p) => (n << 8) + Number(p), 0) >>> 0;
const sameNet = (a, b, mask) => ((toInt(a) & toInt(mask)) >>> 0) === ((toInt(b) & toInt(mask)) >>> 0);

/** the addresses to give someone asking from `from`: the one on their network, or all reachable ones */
export function addressesFor(from, list) {
  const mine = list.filter((a) => sameNet(a.address, from, a.netmask));
  return (mine.length ? mine : list).map((a) => a.address);
}

function readName(buf, off) {
  const labels = [];
  let jumped = false;
  let end = off;
  for (let guard = 0; guard < 64; guard++) {
    const len = buf[off];
    if (len === undefined) return null;
    if (len === 0) {
      if (!jumped) end = off + 1;
      return { name: labels.join('.').toLowerCase(), end };
    }
    if ((len & 0xc0) === 0xc0) {
      if (!jumped) end = off + 2;
      off = ((len & 0x3f) << 8) | buf[off + 1];
      jumped = true;
      continue;
    }
    labels.push(buf.toString('utf8', off + 1, off + 1 + len));
    off += 1 + len;
  }
  return null;
}

/** the questions in a DNS message: [{ name, type, unicast }], or null for responses and junk */
export function parseQuery(buf) {
  if (buf.length < 12 || buf[2] & 0x80) return null;
  const qd = buf.readUInt16BE(4);
  const out = [];
  let off = 12;
  for (let i = 0; i < qd; i++) {
    const n = readName(buf, off);
    if (!n || n.end + 4 > buf.length) return null;
    const type = buf.readUInt16BE(n.end);
    const cls = buf.readUInt16BE(n.end + 2);
    out.push({ name: n.name, type, unicast: !!(cls & 0x8000) });
    off = n.end + 4;
  }
  return out;
}

function encodeName(name) {
  const parts = name.split('.').map((l) => {
    const b = Buffer.from(l, 'utf8');
    return Buffer.concat([Buffer.from([b.length]), b]);
  });
  return Buffer.concat([...parts, Buffer.from([0])]);
}

/** an mDNS answer with one A record per address; `legacy` echoes the id and question for plain DNS clients */
export function encodeAnswer(name, addresses, { id = 0, legacy = false, ttl = 120 } = {}) {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(legacy ? id : 0, 0);
  header.writeUInt16BE(0x8400, 2);
  header.writeUInt16BE(legacy ? 1 : 0, 4);
  header.writeUInt16BE(addresses.length, 6);
  const n = encodeName(name);
  const question = legacy ? Buffer.concat([n, Buffer.from([0, TYPE_A, 0, 1])]) : Buffer.alloc(0);
  const answers = addresses.map((ip) => {
    const rr = Buffer.alloc(14);
    rr.writeUInt16BE(TYPE_A, 0);
    rr.writeUInt16BE(legacy ? 1 : 0x8001, 2); // class IN, cache-flush for mDNS
    rr.writeUInt32BE(legacy ? 10 : ttl, 4);
    rr.writeUInt16BE(4, 8);
    ip.split('.').forEach((p, i) => rr.writeUInt8(Number(p), 10 + i));
    return Buffer.concat([n, rr]);
  });
  return Buffer.concat([header, question, ...answers]);
}

/** answer `name` (e.g. keysutra.local) on the local network until stop() */
export function publishName(name, { log = () => {} } = {}) {
  name = name.toLowerCase();
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  let list = reachableAddresses();
  const refresh = setInterval(() => (list = reachableAddresses()), 30_000);

  const announce = () => {
    for (const a of list) {
      try {
        sock.setMulticastInterface(a.address);
        sock.send(encodeAnswer(name, [a.address]), PORT, GROUP);
      } catch {}
    }
  };

  sock.on('message', (msg, rinfo) => {
    const qs = parseQuery(msg);
    if (!qs?.some((q) => q.name === name && (q.type === TYPE_A || q.type === TYPE_ANY))) return;
    const addrs = addressesFor(rinfo.address, list);
    if (!addrs.length) return;
    if (rinfo.port !== PORT) {
      // a plain DNS client asking the multicast address directly: answer it alone
      sock.send(encodeAnswer(name, addrs, { id: msg.readUInt16BE(0), legacy: true }), rinfo.port, rinfo.address);
      return;
    }
    const iface = list.find((a) => addrs.includes(a.address));
    try {
      if (iface) sock.setMulticastInterface(iface.address);
    } catch {}
    if (qs.some((q) => q.unicast)) sock.send(encodeAnswer(name, addrs), PORT, rinfo.address);
    else sock.send(encodeAnswer(name, addrs), PORT, GROUP);
  });
  sock.on('error', (e) => log(`mDNS error: ${e.message}`));
  sock.bind(PORT, () => {
    sock.setMulticastTTL(255);
    sock.setMulticastLoopback(true);
    for (const a of list) {
      try {
        sock.addMembership(GROUP, a.address);
      } catch (e) {
        log(`mDNS: could not listen on ${a.address}: ${e.message}`);
      }
    }
    announce();
    setTimeout(announce, 1000);
    log(`${name} → ${list.map((a) => a.address).join(', ') || '(no network)'}`);
  });
  return {
    addresses: () => list.map((a) => a.address),
    stop: () => {
      clearInterval(refresh);
      try {
        sock.close();
      } catch {}
    },
  };
}
