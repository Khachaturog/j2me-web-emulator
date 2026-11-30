import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT ?? 8787);
const wss = new WebSocketServer({ port: PORT });

/** @type {Map<string, { host?: import('ws').WebSocket, controller?: import('ws').WebSocket }>} */
const rooms = new Map();

function safeSend(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

wss.on('connection', (ws) => {
  let joinedRoom = null;
  let joinedRole = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'join' && msg.roomId) {
      joinedRoom = String(msg.roomId);
      joinedRole = msg.role === 'host' ? 'host' : 'controller';
      const room = rooms.get(joinedRoom) ?? {};
      room[joinedRole] = ws;
      rooms.set(joinedRoom, room);

      if (joinedRole === 'controller' && room.host) {
        safeSend(room.host, { type: 'peer-joined', roomId: joinedRoom });
      }
      return;
    }

    if (!joinedRoom) return;
    const room = rooms.get(joinedRoom);
    if (!room) return;
    const peer = joinedRole === 'host' ? room.controller : room.host;
    safeSend(peer, msg);
  });

  ws.on('close', () => {
    if (!joinedRoom) return;
    const room = rooms.get(joinedRoom);
    if (!room) return;
    const peer = joinedRole === 'host' ? room.controller : room.host;
    safeSend(peer, { type: 'peer-left', roomId: joinedRoom });
    delete room[joinedRole];
    if (!room.host && !room.controller) {
      rooms.delete(joinedRoom);
    }
  });
});

console.log(`[PocketJava Signaling] WebSocket server listening on ws://0.0.0.0:${PORT}`);
