# Task ID: 24

**Title:** Implement web push notifications

**Status:** done

**Dependencies:** 19 ✓, 23 ✓

**Priority:** medium

**Description:** Add web push notifications for 'plan ready', 'PR ready', and 'failed' events. VAPID keys from environment.

**Details:**

1. Install web-push in engine package
2. Create packages/engine/src/api/push.ts for push subscription management
3. Add /api/push/subscribe endpoint
4. Store subscriptions in database (new table: push_subscriptions)
5. Send notifications from task state change handlers
6. Client: request permission, subscribe to push, handle notifications

```typescript
// packages/engine/src/api/push.ts
import webpush from 'web-push';

webpush.setVapidDetails(
  'mailto:factory@example.com',
  process.env.VAPID_PUBLIC_KEY!,
  process.env.VAPID_PRIVATE_KEY!,
);

export async function sendNotification(subscription: PushSubscription, payload: NotificationPayload) {
  await webpush.sendNotification(subscription, JSON.stringify(payload));
}

// In task state machine hooks:
if (newStatus === 'awaiting_approval') {
  await notifyAll({ title: 'Plan Ready', body: `Task: ${task.title}`, url: `/tasks/${task.id}` });
}
if (newStatus === 'review') {
  await notifyAll({ title: 'PR Ready', body: `Task: ${task.title}`, url: task.prUrl });
}
if (newStatus === 'failed') {
  await notifyAll({ title: 'Task Failed', body: `Task: ${task.title}`, url: `/tasks/${task.id}` });
}
```

```typescript
// packages/web/src/services/push.ts
export async function subscribeToPush() {
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: VAPID_PUBLIC_KEY,
  });
  await fetch('/api/push/subscribe', {
    method: 'POST',
    body: JSON.stringify(subscription),
  });
}
```

**Test Strategy:**

API tests: subscribe endpoint stores subscription, send notification with mock web-push. Client tests: permission request flow, subscription sent to API. Integration: state change triggers notification send.
