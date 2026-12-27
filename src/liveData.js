// Listens to everything the app keeps for one user. Nothing is reported until all
// three have arrived, so nothing can be saved over data that was never read.
import { ref, onValue } from "firebase/database";

export const LOAD_TIMEOUT_MS = 10000;

// `sources` maps each path under users/{uid} to a function that shapes its value.
export function listenToUser(database, uid, sources, { onData, onFail }) {
  const values = {};
  const stops = [];
  let stopped = false;

  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    stops.splice(0).forEach((unsubscribe) => unsubscribe());
  };
  const fail = (error) => {
    if (stopped) return;
    console.error("Load failed:", error);
    stop();
    onFail();
  };
  // Offline with nothing cached, a listener never fires or errors.
  const timer = setTimeout(() => fail(new Error("Timed out")), LOAD_TIMEOUT_MS);

  Object.entries(sources).forEach(([key, shape]) => {
    const unsubscribe = onValue(ref(database, "users/" + uid + "/" + key), (snapshot) => {
      if (stopped) return;
      values[key] = shape(snapshot.val());
      if (Object.keys(values).length < Object.keys(sources).length) return;
      clearTimeout(timer);
      onData(values);
    }, fail);
    if (stopped) unsubscribe();
    else stops.push(unsubscribe);
  });

  return stop;
}
