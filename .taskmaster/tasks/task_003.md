# Task ID: 3

**Title:** Create Docker Compose for Postgres

**Status:** done

**Dependencies:** 1 ✓

**Priority:** high

**Description:** Create compose.yaml with Postgres 17 bound to 127.0.0.1:54329, with factory and factory_test databases initialized on startup.

**Details:**

1. Create compose.yaml with postgres:17 image (pinned tag)
2. Bind to 127.0.0.1:54329 to prevent external access
3. Set POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB environment
4. Add init script to create factory_test database
5. Use named volume for data persistence
6. Add healthcheck for readiness

```yaml
# compose.yaml
services:
  postgres:
    image: postgres:17.2-alpine
    ports:
      - "127.0.0.1:54329:5432"
    environment:
      POSTGRES_USER: factory
      POSTGRES_PASSWORD: factory
      POSTGRES_DB: factory
    volumes:
      - pgdata:/var/lib/postgresql/data
      - ./scripts/init-db.sql:/docker-entrypoint-initdb.d/init-db.sql:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U factory"]
      interval: 5s
      timeout: 5s
      retries: 5

volumes:
  pgdata:
```

```sql
-- scripts/init-db.sql
CREATE DATABASE factory_test;
```

**Test Strategy:**

Run 'pnpm db:up', verify Postgres is healthy with 'docker compose ps', connect with psql to both factory and factory_test databases.
