# StoffWende

A regional marketplace for surplus fabrics. This first implementation serves a searchable catalogue of supplier-held stock. Prices use integer euro cents per metre. Quantities are in metres and widths in centimetres.

## Run locally

Use Python 3.11 or newer in a virtual environment. From the repository root:

    python -m pip install -r requirements-dev.txt
    python -m backend.database
    python -m uvicorn backend.main:app --reload

Open http://127.0.0.1:8000/docs to try the API. Seeding is optional and adds the three example listings visible in the prototype screenshot. The schema is created on startup. Set STOFFWENDE_DB to change the SQLite file location.

## Components

- backend/database.py and schema.sql manage supplier and fabric records.
- backend/main.py serves GET /api/fabrics and GET /api/fabrics/{id}.
- frontend/catalogue.mjs connects a same-origin web client to the search API. Example: findFabrics({q: "wool", city: "Augsburg", max_price_cents: 500}). The existing hosted demo is a separate application.
- tests/ covers combined filters, detail lookup, input validation and safe demo seeding.
- .github/workflows/test.yml runs the tests on pushes and pull requests.

Run tests with python -m unittest discover -s tests -v.

## Next implementation milestones

1. Buyer and supplier accounts, supplier profile and authenticated listing management.
2. Bag with metre quantities, pickup or delivery eligibility, and an order estimate.
3. Order confirmation with atomic stock reservation, buyer order history and supplier dispatch updates.
