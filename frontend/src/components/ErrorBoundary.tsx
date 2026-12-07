import { Component, type ErrorInfo, type ReactNode } from "react";

/** If a screen crashes, show a friendly message with a reload button instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Screen crashed", error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-4xl" aria-hidden="true">🎒</p>
        <h1 className="text-xl font-bold">Something went wrong</h1>
        <p className="max-w-sm text-stone-500 dark:text-stone-400">This screen hit a problem. Reloading usually fixes it — your data is safe.</p>
        <button className="primary-button" onClick={() => window.location.reload()}>Reload</button>
      </main>
    );
  }
}
