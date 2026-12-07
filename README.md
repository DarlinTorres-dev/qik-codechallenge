# Qik Banco Digital — Accounts & Ledger Service

Servicio de cuentas y libro mayor (ledger) con API en NestJS + GraphQL y app móvil en React Native (Expo).

> 🚧 En construcción. Este README se completará con instrucciones de ejecución, arquitectura y decisiones técnicas.

## Requisitos

- Node.js 22+ y npm
- Docker Desktop (PostgreSQL y Redis corren en contenedores)
- Expo Go en el teléfono (para la app móvil)

## Infraestructura local

```bash
docker compose up -d     # PostgreSQL 16 + Redis 7
docker compose ps        # ambos servicios deben aparecer como "healthy"
```

## Backend: configuración y seguridad

```bash
cd backend
cp .env.example .env     # en Windows: copy .env.example .env
npm ci
npm run migration:run    # aplica las migraciones (synchronize está desactivado)
npm run start:dev
```

Todas las variables están documentadas en [backend/.env.example](backend/.env.example). La aplicación **no arranca** si falta alguna obligatoria o tiene un valor inválido, y lista todos los errores a la vez.

- **`NODE_ENV` es obligatorio** (`development`, `test` o `production`); no tiene valor por defecto, para que un entorno sin configurar nunca se ejecute por error con el comportamiento de desarrollo.
- **`JWT_SECRET` en producción debe ser aleatorio y criptográficamente seguro, con al menos 32 bytes de entropía.** La aplicación solo comprueba que tenga 32 caracteres como mínimo, lo cual **no garantiza** aleatoriedad. Genéralo con una fuente segura, nunca a mano:
  ```bash
  openssl rand -hex 32
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```
  El valor de ejemplo de `.env.example` se rechaza cuando `NODE_ENV=production`.
- **Contraseñas:** se guardan con bcrypt (cost mínimo 12 en producción). bcrypt solo lee los primeros **72 bytes**, por eso el límite se valida en bytes UTF-8 y no en caracteres.
- **Límite de intentos** en `/auth/register` y `/auth/login`, por IP: `AUTH_RATE_LIMIT` (1–100; máximo 20 en producción) y `AUTH_RATE_TTL_SECONDS` (1–3600; mínimo 30 en producción).
- **En producción** Swagger, la introspección de GraphQL y los stack traces están desactivados, y los errores internos se devuelven como un `Internal server error` genérico (sin mensajes SQL ni detalles internos). Los errores de negocio conservan su mensaje y su código público.

## App móvil (Expo)

```bash
cd mobile
npm ci
npm start                # abre Expo; escanea el QR con Expo Go
```

- **El teléfono y el PC deben estar en la misma red Wi-Fi**, con el backend corriendo (`npm run start:dev` en `backend/`) y el puerto 3000 permitido en el firewall de Windows.
- La app **encuentra el backend sola**: usa la dirección LAN del PC que sirve el bundle a Expo Go (puerto 3000). En el emulador de Android usa `10.0.2.2` y en el simulador de iOS `localhost`. Para apuntar a otro servidor, define `EXPO_PUBLIC_API_URL` (ver [mobile/.env.example](mobile/.env.example)). Un build de release exige `https`.
- **Sesión:** el token JWT se guarda en `expo-secure-store` (Keychain / Keystore), nunca en AsyncStorage. Al abrir la app se restaura si no ha expirado; al expirar o recibir `UNAUTHENTICATED` del servidor se cierra la sesión y se descarta la caché de datos de ese usuario.
- **Dinero:** los montos viajan y se muestran como cadenas decimales exactas; la app nunca los convierte a `number`.
- **Funciones:** crear cuentas, ver el detalle de una cuenta (saldo, totales y movimientos más recientes primero), filtrar movimientos por tipo y fechas (`AAAA-MM-DD`, ambos extremos inclusivos), paginar de 20 en 20 y registrar créditos y débitos. Un débito mayor que el saldo muestra *Fondos insuficientes*.
- **Reintentos seguros:** cada operación lleva una clave de idempotencia; si la conexión falla y el usuario reintenta la misma operación, el servidor la aplica una sola vez. Si cambia el monto o el tipo, es otra operación con otra clave.

```bash
npm test                 # pruebas (jest-expo + Testing Library)
npm run test:cov         # con cobertura
npm run typecheck && npm run lint && npm run format:check
```