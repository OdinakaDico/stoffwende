async function loadBag() {
  const title = document.querySelector("[data-bag-title]");
  const emptyPanel = document.querySelector("[data-bag-empty]");
  title.textContent = "Loading your bag…";
  emptyPanel.hidden = true;

  try {
    const response = await fetch("/api/bag", { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`Bag request failed (${response.status})`);
    }

    const saved = await response.json();
    const items = saved.items.map((item) => ({
      id: item.line_id,
      fabricId: item.fabric_id,
      name: item.name,
      supplierId: item.supplier_id,
      supplierName: item.supplier,
      quantity: item.quantity_metres,
      minimum: item.minimum_order_metres,
      step: 1,
      stock: item.available_metres,
      unitPrice: item.price_cents_per_metre / 100,
      subtotal: item.subtotal_cents / 100,
      fulfilment: item.fulfilment,
      pickup: Boolean(item.pickup),
      delivery: item.delivery_from_metres !== null,
      deliveryMinimum: Math.max(
        item.minimum_order_metres,
        item.delivery_from_metres ?? 0
      ),
    }));

    const subtotal = saved.subtotal_cents / 100;
    window.StoffwendePageData.render({
      bag: {
        items,
        subtotal,
        shipping: 0,
        total: subtotal,
        canCheckout: false,
      },
    });
  } catch (error) {
    console.error("Could not load the buyer bag.", error);
    title.textContent = "Your bag could not be loaded. Refresh to try again.";
  }
}

loadBag();