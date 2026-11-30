import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 64 * 1024;

function encodeWsFrame(opcode, payloadBuffer) {
  const len = payloadBuffer.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuffer]);
}

class WsPeer {
  constructor(socket, onMessage, onClose) {
    this.socket = socket;
    this.onMessage = onMessage;
    this.onClose = onClose;
    this.closed = false;
    this.buffer = Buffer.alloc(0);

    socket.setNoDelay(true);
    socket.on('data', (chunk) => this.handleData(chunk));
    socket.on('close', () => this.close());
    socket.on('error', () => this.close());
  }

  sendJson(obj) {
    if (this.closed || this.socket.destroyed) return;
    try {
      const payload = Buffer.from(JSON.stringify(obj), 'utf8');
      this.socket.write(encodeWsFrame(0x1, payload));
    } catch {
      this.close();
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      if (!this.socket.destroyed) this.socket.end();
    } catch {
      // ignore
    }
    this.onClose();
  }

  handleData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        payloadLen = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }

      if (payloadLen > MAX_PAYLOAD) {
        this.close();
        return;
      }

      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + payloadLen) return;

      const maskKey = masked ? this.buffer.subarray(offset, offset + 4) : null;
      offset += maskLen;
      const payload = Buffer.from(this.buffer.subarray(offset, offset + payloadLen));
      this.buffer = this.buffer.subarray(offset + payloadLen);

      if (maskKey) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      if (opcode === 0x8) {
        this.close();
        return;
      }
      if (opcode === 0x9) {
        if (!this.socket.destroyed) {
          this.socket.write(encodeWsFrame(0xA, payload));
        }
        continue;
      }
      if (opcode === 0x1) {
        this.onMessage(payload.toString('utf8'));
      }
    }
  }
}

/** @type {Map<string, { host?: WsPeer, controller?: WsPeer }>} */
const rooms = new Map();

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  res.writeHead(426, { 'Content-Type': 'text/plain' });
  res.end('WebSocket Upgrade Required');
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || typeof key !== 'string') {
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash('sha1')
    .update(key + WS_GUID)
    .digest('base64');

  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      '',
    ].join('\r\n')
  );

  let joinedRoom = null;
  let joinedRole = null;

  const peer = new WsPeer(
    socket,
    (text) => {
      let msg;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }

      if (msg.type === 'join' && msg.roomId) {
        joinedRoom = String(msg.roomId);
        joinedRole = msg.role === 'host' ? 'host' : 'controller';
        const room = rooms.get(joinedRoom) ?? {};
        room[joinedRole] = peer;
        rooms.set(joinedRoom, room);

        if (joinedRole === 'controller' && room.host) {
          room.host.sendJson({ type: 'peer-joined', roomId: joinedRoom });
        }
        return;
      }

      if (!joinedRoom) return;
      const room = rooms.get(joinedRoom);
      if (!room) return;
      const other = joinedRole === 'host' ? room.controller : room.host;
      other?.sendJson(msg);
    },
    () => {
      if (!joinedRoom) return;
      const room = rooms.get(joinedRoom);
      if (!room) return;
      const other = joinedRole === 'host' ? room.controller : room.host;
      other?.sendJson({ type: 'peer-left', roomId: joinedRoom });
      delete room[joinedRole];
      if (!room.host && !room.controller) {
        rooms.delete(joinedRoom);
      }
    }
  );
});

server.listen(PORT, HOST, () => {
  console.log(`[PocketJava Signaling] Zero-dep WS server listening on ws://${HOST}:${PORT}`);
});
