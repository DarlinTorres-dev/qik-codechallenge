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
