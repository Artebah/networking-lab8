# Лабораторна робота № 8. Інтеграція OpenID Connect

**Виконав** — Літвін Артем, КС-42

React SPA та консольний клієнт використовують Web API з лабораторних № 6–7. Keycloak видає токени доступу. Обидва клієнти зберігають RSA-OAEP, AES-256-GCM, SHA-256 та повторне надсилання після HTTP 440.

## Запуск

Потрібні Docker Compose та Node.js 24 для консольного клієнта.

```powershell
npm run setup
docker compose up -d --build
```

- SPA і Web API — <http://localhost:4200/>.
- Keycloak — <http://localhost:8080/admin/>. Ім’я адміністратора `admin`. Пароль створюється локально в `.env` як `KEYCLOAK_ADMIN_PASSWORD`.
- OIDC discovery — <http://localhost:8080/realms/oidc-lab/.well-known/openid-configuration>.
- OpenAPI — <http://localhost:4200/openapi.json>.

Використовуйте саме `localhost` для SPA, бо ця адреса зареєстрована як redirect URI. На першому запуску дочекайтеся, доки Keycloak завершить імпорт realm. Іменований Docker-том зберігає realm та користувачів. Локальний `.env` зберігайте разом із томом, щоб локальний секрет збігався з конфігурацією клієнта.

## Realm та перевірка в браузері

`realm.json` автоматично створює `oidc-lab` із самореєстрацією. Публічний `lab-spa` використовує Standard Flow, S256 PKCE і redirect та post-logout URI `http://localhost:4200/`. Конфіденційний `lab-console` використовує Client ID and Secret, має ввімкнений службовий обліковий запис і вимкнені браузерні потоки. Обидва клієнти додають `lab-api` в аудиторію access token.

1. На головній сторінці зареєструйте тестового користувача, вийдіть і ввійдіть знову через Keycloak. Панель після входу показує ім’я з ID token.
2. Відкрийте в DevTools вкладку Network з увімкненим Preserve log. Відстежте запит авторизації з `response_type=code`, `scope=openid` та `code_challenge_method=S256`, повернення до SPA з кодом і POST до token endpoint з `code_verifier`. При поширенні знімка приховайте значення коду, verifier і токенів.
3. Надішліть повідомлення та відкрийте запис POST /api/messages. У формі видно текст, у журналі видно зашифроване тіло, а блок відповіді показує розшифрований результат.
4. Зачекайте довше за `SESSION_TTL_MS` і надішліть новий текст. Типовий строк дії становить 60 секунд. У журналі з’являться 440, нова сесія та повторний POST із результатом 200. Кнопка «Оновити список» відображає стан обох сесій.
5. Вийдіть через Keycloak. Головна сторінка повертається в стан гостя, а прямий перехід до `/workspace` відкриває форму входу.

API перевіряє RS256, підпис за JWKS, issuer, audience, строк дії, наявність subject і тип Bearer. Усі маршрути `/api/` повертають 401 без коректного access token. API показує сесії лише поточного власника. SPA та API мають спільний origin, тому CORS для прикладних запитів не потрібен.

## Консольний клієнт

```powershell
npm run client -- --sessions
npm run client
```

Перша команда виводить HTTP 200 та список службових сесій. Друга відкриває введення повідомлень. Для виходу введіть `/exit`. Консольний клієнт зчитує `LAB_CONSOLE_CLIENT_SECRET` з локального середовища або `.env`, автентифікується через HTTP Basic із `grant_type=client_credentials` і оновлює токен перед завершенням строку дії. Значення токена та секрету не виводяться.

Перевірка відмови без токена:

```powershell
curl.exe -i http://localhost:4200/api/sessions
```

Для перевірки відмови запустіть команду з тестовим значенням секрету в окремому процесі PowerShell. Keycloak 26.8.2 повертає HTTP 401 із кодом `unauthorized_client` для цього запиту.

```powershell
pwsh -NoProfile -Command '$env:LAB_CONSOLE_CLIENT_SECRET="invalid"; npm run client -- --sessions'
```

## Збірка й тести

```powershell
npm ci
npm run check
npm run build
npm test
```

GitHub Actions запускає ті самі перевірки. Для зупинки локальних контейнерів виконайте `docker compose down`.


