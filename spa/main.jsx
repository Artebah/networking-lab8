import React, { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Keycloak from 'keycloak-js';
import { createApi } from './http.js';
import { createMessenger } from './crypto.js';
import './style.css';

const keycloak = new Keycloak({ url: 'http://localhost:8080', realm: 'oidc-lab', clientId: 'lab-spa' });
const redirectUri = location.origin + '/';
const root = createRoot(document.querySelector('#root'));

function Frame({ children, action }) {
  return <>
    <header className="top"><div className="top-inner"><strong>Захищений обмін</strong>{action}</div></header>
    <div className="layout">{children}</div>
  </>;
}

function Guest() {
  return <Frame><section className="panel guest">
    <h1>Вхід до захищеного обміну</h1>
    <p>Увійдіть через Keycloak, щоб надіслати повідомлення та переглянути криптографічні сесії.</p>
    <div className="actions">
      <button onClick={() => keycloak.login({ redirectUri })}>Увійти</button>
      <button className="secondary" onClick={() => keycloak.register({ redirectUri })}>Зареєструватися</button>
    </div>
  </section></Frame>;
}

function ExchangeLog({ entries }) {
  return <section className="panel log">
    <h2>HTTP-обмін із сервером</h2>
    {entries.length === 0 && <p>Надішліть повідомлення або оновіть список сесій.</p>}
    {entries.map((entry) => <details key={entry.id}>
      <summary>
        <span className="method">{entry.method}</span>
        <span className="path">{new URL(entry.url).pathname}</span>
        <span className={entry.response?.status >= 400 || entry.failure ? 'status bad' : 'status'}>
          {entry.response ? entry.response.status + ' · ' + entry.response.duration + ' мс' : entry.failure ? 'Помилка' : 'Очікування'}
        </span>
      </summary>
      <div className="details">
        <h3>Запит</h3>
        <pre>{JSON.stringify({ method: entry.method, url: entry.url, headers: entry.headers, body: entry.body }, null, 2)}</pre>
        <h3>Відповідь</h3>
        <pre>{entry.response ? JSON.stringify(entry.response, null, 2) : entry.failure ?? 'Очікування'}</pre>
      </div>
    </details>)}
  </section>;
}

function Workspace() {
  const user = keycloak.idTokenParsed;
  const [entries, setEntries] = useState([]);
  const [message, setMessage] = useState('');
  const [reply, setReply] = useState(null);
  const [sessions, setSessions] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { api, send } = useMemo(() => {
    const api = createApi(keycloak, (id, change) => setEntries((previous) =>
      change.id ? [...previous, change] : previous.map((entry) => entry.id === id ? { ...entry, ...change } : entry)));
    return { api, send: createMessenger(api) };
  }, []);

  async function run(action) {
    setBusy(true);
    setError('');
    try { await action(); } catch (error) { setError(error.message); } finally { setBusy(false); }
  }

  return <Frame action={<div className="actions"><span>{user?.name || user?.preferred_username}</span>
    <button className="secondary" onClick={() => keycloak.logout({ redirectUri })}>Вийти</button></div>}>
    <h1>Обмін зашифрованими повідомленнями</h1>
    <div className="grid">
      <section className="panel">
        <h2>Повідомлення</h2>
        <form onSubmit={(event) => { event.preventDefault(); run(async () => setReply(await send(message))); }}>
          <label htmlFor="message">Текст повідомлення</label>
          <textarea id="message" required maxLength={10000} value={message} onChange={(event) => setMessage(event.target.value)} />
          <button disabled={busy}>Надіслати</button>
        </form>
        {reply && <div className="reply" aria-live="polite">
          <h3>Розшифрована відповідь</h3><p>{reply.message}</p>
          <p className="meta">Сесія {reply.sessionId} · {new Date(reply.receivedAt).toLocaleString('uk-UA')}</p>
          {reply.renewed && <p>Після HTTP 440 створено нову сесію й повідомлення надіслано повторно.</p>}
        </div>}
        {error && <p role="alert" className="error">{error}</p>}
      </section>
      <section className="panel">
        <h2>Криптографічні сесії</h2>
        <button className="secondary" disabled={busy} onClick={() => run(async () => setSessions(await api('/api/sessions')))}>Оновити список</button>
        {sessions?.length === 0 && <p>Сесій ще немає.</p>}
        {sessions?.length > 0 && <table>
          <thead><tr><th scope="col">Ідентифікатор</th><th scope="col">Стан</th><th scope="col">Дійсна до</th></tr></thead>
          <tbody>{sessions.map((session) => <tr key={session.sessionId}>
            <td>{session.sessionId}</td><td>{session.status === 'active' ? 'Активна' : 'Прострочена'}</td>
            <td>{new Date(session.expiresAt).toLocaleString('uk-UA')}</td>
          </tr>)}</tbody>
        </table>}
      </section>
    </div>
    <ExchangeLog entries={entries} />
  </Frame>;
}

root.render(<Frame><p role="status">Перевірка стану входу…</p></Frame>);
try {
  const authenticated = await keycloak.init({ flow: 'standard', pkceMethod: 'S256', checkLoginIframe: false });
  if (authenticated) {
    history.replaceState(null, '', '/workspace');
    root.render(<Workspace />);
  } else if (location.pathname === '/workspace') {
    await keycloak.login({ redirectUri });
  } else {
    root.render(<Guest />);
  }
} catch {
  root.render(<Frame><p role="alert">Не вдалося підключитися до Keycloak. Перевірте, чи запущено Docker Compose, та оновіть сторінку.</p></Frame>);
}
