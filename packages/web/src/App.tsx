import { Overview } from "./components/Overview";
import { Shell, useRoute } from "./components/Shell";

export function App() {
  const route = useRoute();
  return (
    <Shell route={route}>
      {route.view === "epics" ? (
        // shortcut: a placeholder until the Epics task (40) builds the view.
        <main className="body">
          <div className="empty">
            <strong>No epics yet</strong>Epics come with the Epics view.
          </div>
        </main>
      ) : (
        <Overview route={route} />
      )}
    </Shell>
  );
}
