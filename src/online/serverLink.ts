type Listener = (answering: boolean) => void;

/** Passes the word round when the server is found to be out of reach, or to answer. */
export type ServerLink = {
  report(answering: boolean): void;
  /** Returns the way to stop listening. */
  subscribe(listener: Listener): () => void;
};

export function createServerLink(): ServerLink {
  const listeners = new Set<Listener>();
  return {
    report: (answering) => listeners.forEach((listener) => listener(answering)),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
