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
