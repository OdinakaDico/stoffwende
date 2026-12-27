# StoffWende

A regional marketplace for surplus fabrics. This first implementation serves a searchable catalogue of supplier-held stock. Prices use integer euro cents per metre. Quantities are in metres and widths in centimetres.

## Open the marketplace

[**Launch StoffWende in Codespaces**](https://codespaces.new/OdinakaDico/stoffwende?quickstart=1)

Sign in to GitHub and confirm creation or resumption if prompted. Codespaces starts the API service, which serves both the backend and the shop. The homepage opens in the editor preview on port 8000. If your browser suppresses the preview, open port 8000 in the Ports tab. Each Codespace has its own persistent development database.

## Start locally on Windows

With Docker Desktop running, double-click **Start StoffWende.cmd** in your local repository folder. The launcher builds the app, waits for the backend health check, and opens the homepage in your browser. The first build can take several minutes. If startup fails, the window stays open with Docker's error message.

On any platform with Docker Compose v2, the equivalent startup command is `docker compose up --build --wait api`. Open http://localhost:8000/shop/. To stop the app, run `docker compose down` from the repository folder. The named volume preserves your development data.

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

## Accounts, storage and orders

Buyer and supplier sessions last seven days. Both roles can use separate tabs in the same browser. Signing out ends the session for that role. A guest can fill a bag and then sign in or register at checkout to keep shopping with those selections.

The supplier workspace lists that supplier’s fabrics, including sold-out stock. Publication opens the supplier marketplace. A listing can include a region, description and one JPEG, PNG or WebP photo up to 3 MiB. Pickup is free. Delivery is charged once per supplier in each order. If selected listings from one supplier specify different delivery fees, the highest applies. Checkout saves the charged fee alongside the order items.

Codespaces stores SQLite in the ignored workspace directory `.stoffwende-data/`. On first startup with this configuration, an existing database in the mounted legacy volume is copied into the workspace if available. Reopening or rebuilding the same Codespace reuses the workspace database. Each new Codespace has its own data. Deleting a Codespace deletes its workspace.

Application queries use the SQLAlchemy mappings in `backend/models.py`. Session handling lives in `backend/auth.py`, application settings in `backend/config.py`. Versioned SQL migrations and development seed data are explicit and remain separate from application queries.
