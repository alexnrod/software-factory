import { useEffect, useState } from "react";
import { Board } from "./components/Board";
import { TaskDetail } from "./components/TaskDetail";

const taskIdFromHash = () => {
  const match = /^#\/tasks\/(\d+)$/.exec(location.hash);
  return match ? Number(match[1]) : null;
};

export function App() {
  const [taskId, setTaskId] = useState(taskIdFromHash);
  useEffect(() => {
    const onChange = () => {
      setTaskId(taskIdFromHash());
    };
    addEventListener("hashchange", onChange);
    return () => {
      removeEventListener("hashchange", onChange);
    };
  }, []);
  return taskId === null ? <Board /> : <TaskDetail key={taskId} taskId={taskId} />;
}
