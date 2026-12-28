interface RunningAnswer {
  stop: AbortController;
  /** Resolves when the answer is saved and the chat is free again. */
  ended: Promise<void>;
}

/**
 * The answers that this API is working on right now, so that another request can stop
 * them. They live in memory only, which is enough while one copy of the API runs.
 */
export function createRunningAnswers() {
  const running = new Map<string, RunningAnswer>();

  async function stop(conversationId: string): Promise<void> {
    const answer = running.get(conversationId);
    answer?.stop.abort();
    await answer?.ended;
  }

  return {
    /** Call `end` when everything is saved, whatever happened. */
    begin: (conversationId: string): { stopped: AbortSignal; end: () => void } => {
      let resolve!: () => void;
      const ended = new Promise<void>((done) => (resolve = done));
      const answer = { stop: new AbortController(), ended };
      running.set(conversationId, answer);
      return {
        stopped: answer.stop.signal,
        end: () => {
          // After a very slow answer, a newer one may have taken its place.
          if (running.get(conversationId) === answer) running.delete(conversationId);
          resolve();
        },
      };
    },

    /** Stops the answer in this conversation, if there is one, and waits for its end. */
    stop,

    stopAll: async (): Promise<void> => {
      await Promise.all([...running.keys()].map(stop));
    },
  };
}
