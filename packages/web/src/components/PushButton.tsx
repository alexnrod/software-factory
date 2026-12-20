import { useEffect, useState } from "react";
import { getJson, postJson } from "./Board";
import "./forms.css";

// Subscribing again returns the browser's existing subscription; the API stores it once per endpoint.
async function subscribe() {
  const { publicKey } = await getJson<{ publicKey: string }>("/api/push/key");
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  await postJson("/api/push/subscribe", subscription.toJSON());
}

/** "Enable notifications" until the user grants permission; after that it keeps the subscription registered on every load. */
export function PushButton() {
  // iOS exposes PushManager only in the installed app.
  const supported = "PushManager" in window && "serviceWorker" in navigator && "Notification" in window;
  const [permission, setPermission] = useState<NotificationPermission>(supported ? Notification.permission : "denied");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (permission !== "granted") return;
    subscribe().catch((e: unknown) => {
      setError(e instanceof Error ? e.message : String(e));
    });
  }, [permission]);

  if (error) return <p role="alert">Notifications: {error}</p>;
  if (permission !== "default") return null;
  return (
    <button className="btn btn-quiet" type="button" onClick={() => void Notification.requestPermission().then(setPermission)}>
      Enable notifications
    </button>
  );
}
