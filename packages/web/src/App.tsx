import { Board } from "./components/Board";
import { Overview } from "./components/Overview";
import { Shell, useRoute } from "./components/Shell";
import { TaskDetail } from "./components/TaskDetail";

export function App() {
  const route = useRoute();
  if (route.view === "overview")
    return (
      <Shell route={route}>
        <Overview route={route} />
      </Shell>
    );
  // shortcut: the pre-design board and detail fill the body until the Board, Detail and Epics tasks (38–40) replace them.
  let body = <Board />;
  if (route.id !== null && route.view !== "epics") body = <TaskDetail key={route.id} taskId={route.id} />;
  else if (route.view === "epics") body = <div className="empty"><strong>No epics yet</strong>Epics come with the Epics view.</div>;
  return (
    <Shell route={route}>
      <main className="pane legacy">{body}</main>
    </Shell>
  );
}
