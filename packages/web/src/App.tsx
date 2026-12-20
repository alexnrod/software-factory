import { EpicsView } from "./components/EpicsView";
import { Overview } from "./components/Overview";
import { Shell, useRoute } from "./components/Shell";

export function App() {
  const route = useRoute();
  return <Shell route={route}>{route.view === "epics" ? <EpicsView route={route} /> : <Overview route={route} />}</Shell>;
}
