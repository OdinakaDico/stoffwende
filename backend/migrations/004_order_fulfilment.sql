ALTER TABLE order_items ADD COLUMN status TEXT NOT NULL DEFAULT 'confirmed'
CHECK (
    status = 'confirmed'
    OR (fulfilment = 'pickup' AND status = 'ready_for_pickup')
    OR (fulfilment = 'delivery' AND status = 'dispatched')
);
