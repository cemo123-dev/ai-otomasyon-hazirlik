export function singleFlight<T>() {
  const pending = new Map<string, Promise<T>>();
  return (key: string, fetchList: () => Promise<T>) => {
    const active = pending.get(key);
    if (active) return active;
    const request = Promise.resolve().then(fetchList).finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  };
}
