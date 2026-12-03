const key = 'gpuau.contract-handoff.v1';
let queued = null;

export function saveContractHandoff(selection) {
  queued = selection;
  try { sessionStorage.setItem(key, JSON.stringify(selection)); } catch { /* In-memory transfer is available. */ }
}

export function takeContractHandoff() {
  const value = queued;
  queued = null;
  try {
    const stored = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    return value ?? JSON.parse(stored);
  } catch {
    return value;
  }
}
