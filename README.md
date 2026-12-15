# StoffWende

A regional marketplace for surplus fabrics. This first implementation serves a searchable catalogue of supplier-held stock. Prices use integer euro cents per metre. Quantities are in metres and widths in centimetres.

## Start with GitHub Codespaces

[Open StoffWende in GitHub Codespaces](https://codespaces.new/OdinakaDico/stoffwende?quickstart=1)

Create the codespace on main. Docker Compose starts the catalogue automatically and seeds three sample fabrics on the first empty database. Open port 8000 in the Ports tab to view the API documentation. Try GET /api/fabrics with the city Augsburg. Each codespace has its own persistent development database. For an existing codespace, pull main and run **Codespaces: Rebuild Container**.

## Start with local Docker

Run `docker compose up --build` in the repository root and open http://localhost:8000. Stop with `docker compose down`. The named volume preserves catalogue edits on restart.

## Frontend integration

The current frontend directory contains the catalogue client. Push the frontend application on a feature branch with its dependency manifest, lockfile and start command. Once available, add its development server to Compose and proxy browser requests under /api to the API service (http://api:8000 from another Compose service).

## Run locally with Python

Use Python 3.11 or newer in a virtual environment. From the repository root:

    python -m pip install -r requirements-dev.txt
    python -m backend.database
    python -m uvicorn backend.main:app --reload

Open http://127.0.0.1:8000/docs to try the API. Seeding is optional and adds the three example listings visible in the prototype screenshot. Numbered SQL migrations in backend/migrations run automatically on startup. Migration 001 creates missing tables and adopts the existing StoffWende schema. Applied versions are recorded in schema_migrations. To change the schema, add the next numbered SQL file (for example 002_orders.sql) and leave applied files intact. Each statement must end with a semicolon. The runner manages the transaction. Set STOFFWENDE_DB to change the SQLite file location.

## Components

- backend/database.py and backend/migrations/ manage supplier and fabric records.
- backend/main.py serves GET /api/fabrics and GET /api/fabrics/{id}.
- frontend/catalogue.mjs connects a same-origin web client to the search API. Example: findFabrics({q: "wool", city: "Augsburg", max_price_cents: 500}). The existing hosted demo is a separate application.
- tests/ covers combined filters, detail lookup, input validation and safe demo seeding.
- .github/workflows/test.yml runs the tests on pushes and pull requests.

Run tests with python -m unittest discover -s tests -v.

## Next implementation milestones

1. Buyer and supplier accounts, supplier profile and authenticated listing management.
2. Bag with metre quantities, pickup or delivery eligibility, and an order estimate.
3. Order confirmation with atomic stock reservation, buyer order history and supplier dispatch updates.
