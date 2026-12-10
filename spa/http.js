export function createApi(keycloak, log) {
  let nextId = 1;
  return async function request(path, method = 'GET', customHeaders = {}, body) {
    await keycloak.updateToken(20);
    const headers = { ...customHeaders, authorization: 'Bearer ' + keycloak.token };
    if (body) headers['content-type'] = 'application/json';
    const id = nextId++;
    const url = new URL(path, location.origin).href;
    log(id, { id, method, url, headers: { ...headers, authorization: 'Bearer [приховано]' }, body });
    const started = performance.now();
    try {
      const response = await fetch(url, { method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
      const duration = Math.round(performance.now() - started);
      const text = await response.text();
      let data = text;
      try { data = JSON.parse(text); } catch { /* Show a non-JSON response as text. */ }
      log(id, { response: { status: response.status, duration, headers: Object.fromEntries(response.headers), body: data } });
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status}: ${data?.error ?? response.statusText}`);
        error.status = response.status;
        throw error;
      }
      return data;
    } catch (error) {
      if (!error.status) log(id, { failure: error.message });
      throw error;
    }
  };
}
