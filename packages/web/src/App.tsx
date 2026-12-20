import { Board } from "./components/Board";
import { Shell, useRoute } from "./components/Shell";
import { TaskDetail } from "./components/TaskDetail";

export function App() {
  const route = useRoute();
  // shortcut: the pre-design board and detail fill the body until the Overview, Board, Detail and Epics tasks (37–40) replace them.
  let body = <Board />;
  if (route.id !== null && route.view !== "epics") body = <TaskDetail key={route.id} taskId={route.id} />;
  else if (route.view === "epics") body = <div className="empty"><strong>No epics yet</strong>Epics come with the Epics view.</div>;
  return (
    <Shell route={route}>
      <main className="pane legacy">{body}</main>
    </Shell>
  );
}
