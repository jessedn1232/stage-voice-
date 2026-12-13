import { useEffect, useRef, useState } from "react";
import type { RoomView, ServerMessage } from "@shared/wire";
import { reduceRoom } from "@shared/wire";

export function useRoom(code: string | null, role: "host" | "listener") {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<"connecting" | "live" | "reconnecting">("connecting");
  const pending = useRef<ServerMessage[]>([]);

  function ingest(message: ServerMessage) {
    setRoom((current) => {
      if (!current && message.type !== "state") {
        pending.current.push(message);
        return current;
      }
      let next = reduceRoom(current, message);
      if (message.type === "state") {
        for (const queued of pending.current) next = reduceRoom(next, queued);
        pending.current = [];
      }
      return next;
    });
  }

  useEffect(() => {
    if (!code) return;
    let stopped = false;
    let socket: WebSocket | null = null;
    let attempt = 0;
    let timer = 0;

    const connect = () => {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(`${protocol}//${window.location.host}/ws?room=${encodeURIComponent(code)}&role=${role}`);
      socket.onopen = () => {
        if (stopped) return;
        attempt = 0;
        setConnected(true);
        setStatus("live");
      };
      socket.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as ServerMessage;
        ingest(message);
      };
      socket.onclose = () => {
        if (stopped) return;
        setConnected(false);
        setStatus((current) => (current === "live" ? "reconnecting" : current));
        const wait = Math.min(4000, 400 * 2 ** attempt);
        attempt += 1;
        timer = window.setTimeout(connect, wait);
      };
    };

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      socket?.close();
    };
    // ingest is stable enough for the socket lifetime; code/role restart the socket.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, role]);

  return { room, connected, status, ingest };
}
