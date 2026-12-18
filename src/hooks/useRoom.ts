import { useEffect, useRef, useState } from "react";
import type { LangCode } from "@shared/languages";
import type { RoomView, ServerMessage } from "@shared/wire";
import { reduceRoom } from "@shared/wire";

export function useRoom(code: string | null, role: "host" | "listener", hear?: LangCode | null) {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<"connecting" | "live" | "reconnecting">("connecting");
  const pending = useRef<ServerMessage[]>([]);
  const hearRef = useRef(hear);
  hearRef.current = hear;
  const socketRef = useRef<WebSocket | null>(null);

  function publishHear(socket: WebSocket | null) {
    if (role !== "listener" || !socket || socket.readyState !== WebSocket.OPEN) return;
    const lang = hearRef.current;
    socket.send(JSON.stringify({ type: "hear", lang: lang ?? null }));
  }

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
      socketRef.current = socket;
      socket.onopen = () => {
        if (stopped) return;
        attempt = 0;
        setConnected(true);
        setStatus("live");
        publishHear(socket);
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
      if (socketRef.current === socket) socketRef.current = null;
    };
    // ingest is stable enough for the socket lifetime; code/role restart the socket.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, role]);

  useEffect(() => {
    publishHear(socketRef.current);
    // publishHear reads the latest language from hearRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hear, code, role]);

  return { room, connected, status, ingest };
}
