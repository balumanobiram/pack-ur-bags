import { useEffect, useState } from "react";

export function ApiWaitNotice() {
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    const show = () => setWaiting(true);
    const hide = () => setWaiting(false);
    window.addEventListener("api:slow", show);
    window.addEventListener("api:done", hide);
    return () => {
      window.removeEventListener("api:slow", show);
      window.removeEventListener("api:done", hide);
    };
  }, []);

  if (!waiting) return null;
  return (
    <div className="fixed inset-x-0 top-0 z-50 bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-950 dark:bg-amber-900 dark:text-amber-50">
      Starting server, please wait…
    </div>
  );
}
